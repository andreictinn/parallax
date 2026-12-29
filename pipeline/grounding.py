"""Finds figures, dates and names in text, and checks a story against its sources.

This is a deterministic check with no AI in it. It catches details that appear in a
story but not in its source text. It cannot tell whether a conclusion is right.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Collection, Iterable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from pipeline.config_loader import GroundingConfig
from pipeline.ingest import normalize_https_url
from pipeline.models import CardSlot, FeedItem, StoryDeck

_MAGNITUDES = {
    "k": 1e3,
    "thousand": 1e3,
    "m": 1e6,
    "mn": 1e6,
    "million": 1e6,
    "bn": 1e9,
    "b": 1e9,
    "billion": 1e9,
    "tn": 1e12,
    "trillion": 1e12,
}
_NUMBER_WORDS = {
    word: value
    for value, word in enumerate(
        [
            "one",
            "two",
            "three",
            "four",
            "five",
            "six",
            "seven",
            "eight",
            "nine",
            "ten",
            "eleven",
            "twelve",
            "thirteen",
            "fourteen",
            "fifteen",
            "sixteen",
            "seventeen",
            "eighteen",
            "nineteen",
            "twenty",
        ],
        start=1,
    )
}
_TENS = {
    "twenty": 20,
    "thirty": 30,
    "forty": 40,
    "fifty": 50,
    "sixty": 60,
    "seventy": 70,
    "eighty": 80,
    "ninety": 90,
}
_MONTHS = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
]
_WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

# Capitalised words that are titles or grammar rather than a specific name
_GENERIC_WORDS = frozenset(
    [
        "a",
        "an",
        "and",
        "at",
        "by",
        "chancellor",
        "chief",
        "company",
        "countries",
        "country",
        "director",
        "former",
        "for",
        "foreign",
        "general",
        "government",
        "governor",
        "group",
        "i",
        "in",
        "it",
        "its",
        "king",
        "minister",
        "ministry",
        "mr",
        "mrs",
        "ms",
        "new",
        "of",
        "on",
        "or",
        "parliament",
        "president",
        "prime",
        "queen",
        "secretary",
        "state",
        "states",
        "the",
        "this",
        "that",
        "these",
        "those",
        "to",
        "watch",
        "north",
        "south",
        "east",
        "west",
        "northern",
        "southern",
        "eastern",
        "western",
        "central",
        "middle",
    ]
)

_INLINE_TOKEN_RE = re.compile(r"\{\{[a-z0-9_]+\|[^{}|]+\}\}")
_INLINE_LABEL_RE = re.compile(r"\{\{[a-z0-9_]+\|([^{}|]+)\}\}")
_UNIT = r"%|per\s?cent\b|percent\b|thousand\b|million\b|billion\b|trillion\b|bn\b|mn\b|tn\b|[kmb]\b"
_NUM = r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?"
_RANGE_RE = re.compile(rf"([$£€]?)({_NUM})\s?(?:-|to|and)\s?[$£€]?({_NUM})\s?({_UNIT})", re.I)
_CODE_RE = re.compile(r"\b[A-Za-z]+-?\d[\w.-]*\w|\b[A-Za-z]+\d\b")
_FIGURE_RE = re.compile(
    rf"(?<![\w.,])(?P<cur>[$£€])?(?P<num>{_NUM})[\s-]?(?P<unit>{_UNIT})?(?:s|st|nd|rd|th)?(?![\w])",
    re.I,
)
_MONTH_NAMES = "|".join(f"{m}|{m[:3]}" for m in _MONTHS)
_DAY_MONTH_RE = re.compile(
    rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s(?:of\s)?({_MONTH_NAMES})\b\.?(?:,?\s(\d{{4}}))?", re.I
)
_MONTH_DAY_RE = re.compile(
    rf"\b({_MONTH_NAMES})\b\.?\s(\d{{1,2}})(?:st|nd|rd|th)?\b(?!\d)(?:,?\s(\d{{4}}))?", re.I
)
_MONTH_RE = re.compile(rf"\b({'|'.join(m.capitalize() for m in _MONTHS)})\b")
_WEEKDAY_RE = re.compile(rf"\b({'|'.join(_WEEKDAYS)})\b", re.I)
_SENTENCE_RE = re.compile(r"(?<=[.!?:;])\s+|\n+")
_WORD_RE = re.compile(r"[^\W_]+(?:['\u2019.&-][^\W_]+)*")


@dataclass(frozen=True)
class Figure:
    text: str
    values: frozenset[float]
    currency: str
    is_percent: bool
    significant_digits: int
    is_year: bool


@dataclass
class TextFacts:
    figures: list[Figure] = field(default_factory=list)
    days: set[tuple[int, int]] = field(default_factory=set)
    months: set[int] = field(default_factory=set)
    weekdays: set[int] = field(default_factory=set)
    names: list[str] = field(default_factory=list)


def _fold(text: str) -> str:
    """Lower-case and remove accents, so 'Šoškić' and 'Soskic' compare as equal."""
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).lower()


def _clean(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = re.sub(r"[\u2010-\u2015\u2212]", "-", text).replace("\u2019", "'").replace("\u2018", "'")
    # Give both ends of a range the same unit: "15-20%" -> "15% to 20%"
    return _RANGE_RE.sub(r"\g<1>\g<2> \g<4> to \g<1>\g<3> \g<4>", text)


def _month_number(name: str) -> int:
    return next(i for i, m in enumerate(_MONTHS, start=1) if m.startswith(name.lower()[:3]))


def _parse_figure(match: re.Match[str]) -> Figure:
    raw = match["num"].replace(",", "")
    unit = re.sub(r"\s", "", (match["unit"] or "").lower())
    value = float(raw)
    currency = match["cur"] or ""
    is_percent = unit in {"%", "percent"}
    values = {value}
    if unit in _MAGNITUDES:
        scaled = round(value * _MAGNITUDES[unit], 4)
        # A bare "100m" may mean metres, so accept either reading
        values = {scaled} if currency or len(unit) > 1 else {value, scaled}
    return Figure(
        text=match[0].strip(" -"),
        values=frozenset(values),
        currency=currency,
        is_percent=is_percent,
        significant_digits=len(raw.replace(".", "").strip("0")) or 1,
        is_year=not unit and not currency and re.fullmatch(r"(19|20)\d\d", raw) is not None,
    )


def _extract_names(text: str, known_names: Collection[str] = ()) -> list[str]:
    """Runs of capitalised words, ignoring a capital that just starts a sentence.

    A first word is kept if it is an acronym or one of `known_names` (lower case).
    """
    names: list[str] = []
    for sentence in _SENTENCE_RE.split(text):
        run: list[str] = []
        run_starts_sentence = False
        previous_end = 0

        def close(run: list[str], starts_sentence: bool) -> None:
            is_name = _is_acronym(run[0]) or _fold(run[0]) in known_names
            words = run[1:] if starts_sentence and not is_name else run
            if any(_fold(w) not in _GENERIC_WORDS for w in words):
                names.append(" ".join(words))

        for index, match in enumerate(_WORD_RE.finditer(sentence)):
            word = re.sub(r"'s$|'$", "", match[0])
            gap = sentence[previous_end : match.start()]
            is_name = word[0].isupper() and _fold(word) not in {*_MONTHS, *_WEEKDAYS, "i"}
            if run and (not is_name or gap.strip(" ")):
                close(run, run_starts_sentence)
                run = []
            if is_name:
                if not run:
                    run_starts_sentence = index == 0 or gap.strip(" ") in {'"', "“"}
                run.append(word)
            previous_end = match.end()
        if run:
            close(run, run_starts_sentence)
    return names


def _round_figure(value: float, digits: int) -> float:
    """Round halves up, as people do: 1.25 to two digits is 1.3."""
    if value == 0:
        return 0.0
    exact = Decimal(str(value))
    step = Decimal(1).scaleb(exact.adjusted() - digits + 1)
    return float((exact / step).quantize(Decimal(1), ROUND_HALF_UP) * step)


def _spelled_numbers(folded_text: str) -> set[int]:
    """Numbers written as words, such as 'three' or 'twenty-five'."""
    found: set[int] = set()
    for word in _WORD_RE.findall(folded_text):
        tens, _, unit = word.partition("-")
        if word in _NUMBER_WORDS:
            found.add(_NUMBER_WORDS[word])
        elif tens in _TENS:
            found.add(_TENS[tens] + (_NUMBER_WORDS.get(unit, 0)))
    return found


def _is_acronym(word: str) -> bool:
    return len(word) > 1 and word.isupper()


def extract_text_facts(
    text: str, *, include_names: bool = True, known_names: Collection[str] = ()
) -> TextFacts:
    cleaned = _clean(text)
    facts = TextFacts()

    def take_day(day: str, month: str, year: str | None) -> str:
        if 1 <= int(day) <= 31:
            facts.days.add((_month_number(month), int(day)))
        return f" {year} " if year else " "

    rest = _DAY_MONTH_RE.sub(lambda m: take_day(m[1], m[2], m[3]), cleaned)
    rest = _MONTH_DAY_RE.sub(lambda m: take_day(m[2], m[1], m[3]), rest)
    for match in _MONTH_RE.finditer(rest):
        # "May" and "March" are also ordinary words when they start a sentence
        before = rest[: match.start()].rstrip()
        if match[1] not in {"May", "March"} or (before and before[-1] not in ".!?:;"):
            facts.months.add(_month_number(match[1]))
    facts.weekdays = {_WEEKDAYS.index(m[1].lower()) for m in _WEEKDAY_RE.finditer(rest)}

    if include_names:
        facts.names = _extract_names(rest, known_names)
    facts.names.extend(m[0] for m in _CODE_RE.finditer(rest))
    facts.figures = [_parse_figure(m) for m in _FIGURE_RE.finditer(_CODE_RE.sub(" ", rest))]
    return facts


def _published_date(item: FeedItem) -> date | None:
    if not item.published_at:
        return None
    try:
        parsed = datetime.fromisoformat(item.published_at.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed.astimezone(UTC).date() if parsed.tzinfo else parsed.date()


class SourceEvidence:
    """Everything a story is allowed to state, taken from its sources' text."""

    def __init__(self, items: list[FeedItem], config: GroundingConfig) -> None:
        text = "\n".join(f"{i.title}\n{i.summary}\n{i.outlet}" for i in items)
        self._allowed = _term_words(config.common_terms)
        for group in config.same_names:
            # Case matters here: "US" is a country, "us" is not
            if any(re.search(rf"(?<!\w){re.escape(n)}(?!\w)", text) for n in group):
                self._allowed |= _term_words(group)
        facts = extract_text_facts(text)
        self._figures = list(facts.figures)
        self._days = set(facts.days)
        self._weekdays = set(facts.weekdays)
        folded = _fold(_clean(text))
        self._words = {w.removesuffix("'s") for w in _WORD_RE.findall(folded)}
        self._words |= {part for w in self._words for part in re.split(r"[-.&]", w) if part}
        self._compact = re.sub(r"[^a-z0-9]", "", folded)
        self._number_words = _spelled_numbers(folded)
        self._acronyms = {
            "".join(w[0] for w in _fold(n).split() if w not in {"of", "the", "for", "and"})
            for n in facts.names
        }
        self._years = {int(v) for f in self._figures if f.is_year for v in f.values}
        for item in items:
            published = _published_date(item)
            if published is None:
                continue
            self._years.add(published.year)
            self._allow_day(published)
            item_text = f"{item.title} {item.summary}"
            if re.search(r"\byesterday\b|\bovernight\b", item_text, re.I):
                self._allow_day(published - timedelta(days=1))
            if re.search(r"\btomorrow\b", item_text, re.I):
                self._allow_day(published + timedelta(days=1))
            if re.search(r"\bnext year\b", item_text, re.I):
                self._years.add(published.year + 1)
            if re.search(r"\blast year\b", item_text, re.I):
                self._years.add(published.year - 1)
            # "On Sunday" in the source supports the calendar date it refers to
            for weekday in extract_text_facts(item_text, include_names=False).weekdays:
                back = (published.weekday() - weekday) % 7
                self._allow_day(published - timedelta(days=back))
                self._allow_day(published + timedelta(days=(7 - back) % 7))
        self._months = facts.months | {month for month, _ in self._days}

    def _allow_day(self, day: date) -> None:
        self._days.add((day.month, day.day))
        self._weekdays.add(day.weekday())

    def _has_figure(self, claim: Figure) -> bool:
        if claim.is_year and claim.values & {float(y) for y in self._years}:
            return True
        for source in self._figures:
            if claim.is_percent != source.is_percent and claim.is_percent:
                continue
            if claim.currency and source.currency and claim.currency != source.currency:
                continue
            for wanted in claim.values:
                for found in source.values:
                    rounded = (
                        _round_figure(found, claim.significant_digits)
                        if claim.significant_digits >= 2 and not claim.is_year
                        else found
                    )
                    if wanted in (found, rounded):
                        return True
        return (
            not claim.is_percent
            and not claim.currency
            and any(v in self._number_words for v in claim.values)
        )

    def _has_word(self, word: str) -> bool:
        if word in self._words:
            return True
        # Russia / Russian, Europe / European, Serb / Serbia
        stem = word[: max(4, len(word) - 3)]
        return len(word) >= 4 and any(
            w.startswith(stem) and abs(len(w) - len(word)) <= 3 for w in self._words
        )

    def _has_name(self, name: str) -> bool:
        folded = _fold(name)
        if re.sub(r"[^a-z0-9]", "", folded) in self._compact:
            return True
        words = [w for w in folded.split() if w not in _GENERIC_WORDS]
        if any(ch.isdigit() for ch in folded):
            return False
        if "".join(w[0] for w in words) in self._words or folded in self._acronyms:
            return True
        # The surname (or last word) must be there; a first name alone is not enough
        return bool(words) and self._has_word(words[-1])

    def unsupported(
        self,
        text: str,
        *,
        allowed_names: Iterable[str] = (),
        known_names: Collection[str] = (),
    ) -> list[str]:
        """Details in `text` that the sources do not contain."""
        allowed = self._allowed | _term_words(allowed_names)
        # Tap-to-Explain labels are AI background and are marked as such in the app,
        # so their names are skipped. Their figures and dates are still checked.
        label_free = _INLINE_TOKEN_RE.sub(" ; ", text)
        facts = extract_text_facts(_INLINE_LABEL_RE.sub(r"\1", text), include_names=False)
        problems = [f"figure '{f.text}'" for f in facts.figures if not self._has_figure(f)]
        problems += [
            f"date '{day} {_MONTHS[month - 1].capitalize()}'"
            for month, day in sorted(facts.days - self._days)
        ]
        problems += [
            f"month '{_MONTHS[m - 1].capitalize()}'" for m in sorted(facts.months - self._months)
        ]
        problems += [
            f"day '{_WEEKDAYS[d].capitalize()}'" for d in sorted(facts.weekdays - self._weekdays)
        ]
        for name in extract_text_facts(label_free, known_names=known_names).names:
            words = _term_words([name])
            if not words <= allowed and not self._has_name(name):
                problems.append(f"name '{name}'")
        return list(dict.fromkeys(problems))


def _term_words(terms: Iterable[str]) -> set[str]:
    """Single lower-case words, treating 'APIs' and 'API' as the same."""
    words = {w for term in terms for w in _fold(term).split()}
    return {w[:-1] if len(w) > 2 and w.endswith("s") else w for w in words}


@dataclass(frozen=True)
class GroundingIssue:
    """Details in one part of a story that its cited sources do not contain."""

    part: Literal["headline", "title", "card", "beat"]
    slot: CardSlot | None
    details: list[str]

    @property
    def message(self) -> str:
        where = f"{self.slot} {self.part}" if self.slot else self.part
        return (
            f"Not in the cited source text ({where}): {', '.join(self.details)}. "
            "Remove it or use only what the sources state. Write in sentence case, "
            "so ordinary words are not mistaken for names."
        )


def _cited_items(deck: StoryDeck, items: list[FeedItem]) -> list[FeedItem]:
    cited = {normalize_https_url(source.url) for source in deck.sources}
    return [i for i in items if normalize_https_url(i.url) in cited]


# Ordinary words that match a name or abbreviation once capitals are ignored
_AMBIGUOUS_WORDS = _GENERIC_WORDS | {"us", "who", "ram", "march"}


def restore_name_casing(deck: StoryDeck, items: list[FeedItem], config: GroundingConfig) -> None:
    """Put back capitals the AI dropped in the headline and card titles.

    The topic label (kicker) only gets abbreviations corrected.

    The fact check finds names by their capitals, so a lower-case name would skip it.
    Source headlines are not used, because many are in Title Case.
    """
    cited = _cited_items(deck, items)
    bodies = [_INLINE_LABEL_RE.sub(r"\1", "\n".join([c.body, *c.bullets])) for c in deck.cards]
    casing: dict[str, str] = {}
    lower_case: set[str] = set()
    for text in [*(i.summary for i in cited), *bodies]:
        for sentence in _SENTENCE_RE.split(text):
            for index, word in enumerate(re.findall(r"[^\W_]+", sentence)):
                if word.islower():
                    lower_case.add(word)
                elif index > 0:
                    casing.setdefault(word.lower(), word)
    casing = {w: c for w, c in casing.items() if w not in lower_case}
    acronyms = {t.lower(): t for t in config.common_terms if _is_acronym(t)}
    casing |= acronyms

    def fix(text: str, casing: dict[str, str]) -> str:
        return re.sub(
            r"[^\W_]+",
            lambda m: m[0] if m[0] in _AMBIGUOUS_WORDS else casing.get(m[0], m[0]),
            text,
        )

    deck.headline = fix(deck.headline, casing)
    deck.kicker = fix(deck.kicker, acronyms)
    for card in deck.cards:
        if "{{" not in card.title:
            card.title = fix(card.title, casing)


def check_grounding(
    deck: StoryDeck, beat_summary: str, items: list[FeedItem], config: GroundingConfig
) -> list[GroundingIssue]:
    """List every part of the story that states something its cited sources do not.

    Only the sources the story cites count as evidence.
    """
    evidence = SourceEvidence(_cited_items(deck, items), config)
    issues: list[GroundingIssue] = []
    bodies = [_INLINE_TOKEN_RE.sub(" ; ", "\n".join([c.body, *c.bullets])) for c in deck.cards]
    used = [name for body in bodies for name in extract_text_facts(body).names]
    known = {w for name in [*config.known_names, *used] for w in _fold(name).split()}

    def check(
        part: Literal["headline", "title", "card", "beat"], slot: CardSlot | None, text: str
    ) -> None:
        lens = config.reader_lens_names if slot == "ripples" else ()
        if details := evidence.unsupported(text, allowed_names=lens, known_names=known):
            issues.append(GroundingIssue(part, slot, details))

    check("headline", None, deck.headline)
    for card in deck.cards:
        check("title", card.slot, card.title)
        check("card", card.slot, "\n".join([card.body, *card.bullets]))
    check("beat", None, beat_summary)
    return issues


def replace_unsupported_labels(
    deck: StoryDeck, beat_summary: str, issues: list[GroundingIssue], config: GroundingConfig
) -> tuple[str, list[GroundingIssue]]:
    """Swap unsupported card titles and ledger lines for safe text.

    Returns the ledger line to use and the issues that remain. A headline or card that
    states something unsupported cannot be fixed this way, so it stays in the list.
    """
    remaining: list[GroundingIssue] = []
    for issue in issues:
        if issue.part == "title":
            for card in deck.cards:
                if card.slot == issue.slot:
                    card.title = config.neutral_titles[card.slot]
        elif issue.part == "beat":
            beat_summary = deck.headline
        else:
            remaining.append(issue)
    return beat_summary, remaining


def _fact_keys(facts: TextFacts, names: Iterable[str]) -> set[str]:
    found = {f"figure:{v:g}{'%' if f.is_percent else ''}" for f in facts.figures for v in f.values}
    found |= {f"day:{month}-{day}" for month, day in facts.days}
    found |= {f"month:{m}" for m in facts.months}
    found |= {f"name:{w}" for n in names for w in _fold(n).split() if w not in _GENERIC_WORDS}
    return found


def known_item_facts(item: FeedItem) -> list[str]:
    """Everything an article already told us, to remember once it is published.

    Deliberately generous: every capitalised word counts as a known name, so moving a
    word around inside a sentence cannot make it look new later.
    """
    text = f"{item.title}\n{item.summary}"
    capitalised = [
        re.sub(r"'s$|'$", "", w) for w in _WORD_RE.findall(_clean(text)) if w[0].isupper()
    ]
    found = _fact_keys(extract_text_facts(text, include_names=False), capitalised)
    found |= {f"figure:{value}" for value in _spelled_numbers(_fold(text))}
    return sorted(found)


def extract_item_facts(item: FeedItem) -> list[str]:
    """Clear figures, dates and names, used to spot a real update to an article."""
    text = f"{item.title}\n{item.summary}"
    # Names from the summary only: many feeds publish Title Case headlines
    names = extract_text_facts(item.summary).names
    return sorted(_fact_keys(extract_text_facts(text, include_names=False), names))
