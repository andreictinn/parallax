"""Figures, dates and names in a story must appear in the sources it cites."""

from __future__ import annotations

from typing import Any
from unittest.mock import MagicMock

import pytest

from pipeline.config_loader import load_pipeline_config
from pipeline.grounding import check_grounding
from pipeline.models import (
    CardSlot,
    DeckCard,
    ExplainerEntryOutput,
    FeedItem,
    SourceCitation,
    StoryDeck,
    StoryLedger,
    SynthesizedDeckOutput,
    TriageCluster,
)
from pipeline.synthesizer import GeminiSynthesizer
from pipeline.tests.conftest import DailyRun

CONFIG = load_pipeline_config()
URL = "https://example.com/port"
ITEM = FeedItem(
    item_id="core-1",
    track_id="core-geopolitics",
    outlet="BBC World",
    title="Port of Varna to double grain exports",
    summary=(
        "Bulgaria's transport minister Ivan Petrov said on Sunday the port would spend "
        "$1.25bn and cut delays by 40%. Work starts next year, he told UK investors."
    ),
    url=URL,
    published_at="2026-12-28T09:00:00Z",  # a Monday
)
OTHER = ITEM.model_copy(
    update={"item_id": "core-2", "url": "https://example.com/b", "summary": "Ankara objected."}
)


def _draft(**changes: Any) -> SynthesizedDeckOutput:
    """A story that states only what ITEM says. Change one part to break it."""
    text = {
        "headline": "Varna port plans to double grain exports",
        "signal": "The port will spend $1.25 billion, minister Ivan Petrov said.",
        "context": "Delays should fall by 40 per cent under the {{berth|berth plan}}.",
        "ripples": "Faster loading could ease prices for buyers.",
        "watch_next": "Watch for contracts once work starts.",
        "title": "The plan",
        "beat": "Varna announced a port expansion.",
        **changes,
    }
    slots: tuple[CardSlot, ...] = ("signal", "context", "ripples", "watch_next")
    return SynthesizedDeckOutput(
        slug="varna",
        kicker="BLACK SEA · TRADE",
        headline=text["headline"],
        reading_seconds=45,
        cards=[DeckCard(slot=s, label=s, title=text["title"], body=text[s]) for s in slots],
        explainers=[
            ExplainerEntryOutput(
                term_id="berth", term="Berth", category="c", definition="d", why_it_matters="w"
            )
        ],
        sources=[SourceCitation(outlet="BBC World", title="t", url=URL)],
        thread_beat_summary=text["beat"],
    )


def _problems(items: list[FeedItem] | None = None, **changes: Any) -> str:
    draft = _draft(**changes)
    deck = StoryDeck(
        id="x",
        kicker=draft.kicker,
        headline=draft.headline,
        reading_seconds=45,
        cards=draft.cards,
        sources=draft.sources,
    )
    issues = check_grounding(
        deck, draft.thread_beat_summary, items or [ITEM, OTHER], CONFIG.grounding
    )
    return " ".join(i.message for i in issues)


def test_a_story_that_sticks_to_its_source_passes() -> None:
    assert _problems() == ""


@pytest.mark.parametrize(
    ("text", "caught"),
    [
        ("The port will spend $3bn.", "$3bn"),
        ("Delays fall by 45%.", "45%"),
        ("It opened in 2004.", "2004"),
        ("Results are due in Q1 2027.", "Q1"),
        ("A vote follows on 12 January.", "12 January"),
        ("Officials in Brussels agreed.", "Brussels"),
        ("Minister Boris Petkov agreed.", "Boris Petkov"),
        ("The port runs on GPT-5 agents.", "GPT-5"),
    ],
)
def test_invented_details_are_caught(text: str, caught: str) -> None:
    assert caught in _problems(signal=text)
    assert caught in _problems(headline=text)


@pytest.mark.parametrize(
    "text",
    [
        "The cost is about $1.3bn.",
        "He spoke on Sunday 27 December.",
        "Work starts in 2027.",
        "It pitched British and United Kingdom investors.",
        "The API uses an LLM.",
        "Cloud FinOps teams track API IDs.",
    ],
)
def test_fair_rewording_is_accepted(text: str) -> None:
    assert _problems(signal=text) == ""


def test_a_name_that_starts_a_sentence_is_checked() -> None:
    assert "Brussels" in _problems(signal="Brussels agreed.")
    # Not a listed name, but the story uses it as a name elsewhere
    text = "Officials from Varnaport agreed. Varnaport declined to comment."
    assert "Varnaport" in _problems(ripples=text)
    assert _problems(signal="Faster loading helps. Buyers gain.") == ""


def test_numbers_written_as_words_in_a_source_count() -> None:
    item = ITEM.model_copy(update={"summary": "Twenty-five cranes replace forty old ones."})
    assert _problems([item], signal="It adds 25 cranes for 40 old ones.", context="Ok.") == ""


def test_only_cited_sources_count_as_evidence() -> None:
    assert "Ankara" in _problems(signal="It drew an objection from Ankara.")


def test_reader_places_are_allowed_only_when_discussing_the_effect_on_the_reader() -> None:
    text = "Prices could ease for Greater Manchester firms."
    assert _problems(ripples=text) == ""
    assert "Greater Manchester" in _problems(signal=text)
    assert "12%" in _problems(ripples="Prices could fall 12% for Greater Manchester firms.")


def test_allowed_terms_never_include_a_figure() -> None:
    grounding = CONFIG.grounding
    terms = [*grounding.common_terms, *grounding.reader_lens_names]
    assert not [t for t in terms if any(ch.isdigit() for ch in t)]


def _synthesize(
    monkeypatch: pytest.MonkeyPatch, *drafts: SynthesizedDeckOutput
) -> tuple[tuple[StoryDeck, str] | None, MagicMock, GeminiSynthesizer]:
    synth = GeminiSynthesizer(api_key="test-key", config=CONFIG)
    generate = MagicMock(side_effect=list(drafts))
    monkeypatch.setattr(synth, "_generate_structured", generate)
    result = synth.synthesize_cluster(
        edition_date="2026-12-29",
        track=CONFIG.sources.tracks[0],
        cluster=TriageCluster(cluster_title="Varna", item_ids=["core-1"], rationale="x"),
        cluster_items=[ITEM],
        ledger=StoryLedger(updated_at="x"),
    )
    return result, generate, synth


BAD = {"signal": "The port opened in 2004."}


def test_an_unsupported_story_gets_one_repair(monkeypatch: pytest.MonkeyPatch) -> None:
    result, generate, _ = _synthesize(monkeypatch, _draft(**BAD), _draft())
    assert result is not None
    assert result[0].cards[0].body == _draft().cards[0].body
    repair = generate.call_args_list[1].kwargs["contents"]
    assert "2004" in repair
    # The AI needs to see its own draft to correct it instead of starting again
    assert "The port opened in 2004." in repair.split("PREVIOUS DRAFT")[1]


def test_a_story_still_unsupported_after_repair_is_dropped(monkeypatch: pytest.MonkeyPatch) -> None:
    result, generate, synth = _synthesize(monkeypatch, _draft(**BAD), _draft(**BAD))
    assert result is None
    assert generate.call_count == 2
    assert "2004" in " ".join(synth.last_rejection)


def test_an_unsupported_headline_also_drops_the_story(monkeypatch: pytest.MonkeyPatch) -> None:
    bad = _draft(headline="Brussels backs port plan")
    assert _synthesize(monkeypatch, bad, bad)[0] is None


def test_a_bad_card_title_is_replaced_not_published(monkeypatch: pytest.MonkeyPatch) -> None:
    bad = _draft(title="Brussels Milestones Ahead", beat="Brussels reacted.")
    result, _, _ = _synthesize(monkeypatch, bad, bad)
    assert result is not None
    deck, beat = result
    assert [c.title for c in deck.cards] == list(CONFIG.grounding.neutral_titles.values())
    assert beat == deck.headline


def test_a_good_first_draft_survives_a_worse_repair(monkeypatch: pytest.MonkeyPatch) -> None:
    first = _draft(title="Brussels Milestones Ahead")
    result, _, _ = _synthesize(monkeypatch, first, _draft(**BAD))
    assert result is not None
    assert "2004" not in result[0].cards[0].body


def test_triage_keeps_spares_to_replace_rejected_stories(
    monkeypatch: pytest.MonkeyPatch, daily_run: DailyRun
) -> None:
    synth = GeminiSynthesizer(api_key="test-key", config=CONFIG)
    clusters = [
        TriageCluster(cluster_title=str(n), item_ids=["core-1"], rationale="x") for n in range(9)
    ]
    monkeypatch.setattr(
        synth, "_generate_structured", MagicMock(return_value=MagicMock(clusters=clusters))
    )
    ai_track = CONFIG.sources.tracks[1]
    assert ai_track.daily_cap == 2
    assert len(synth.triage_track(ai_track, [ITEM], StoryLedger(updated_at="x"))) == 4

    edition, summary = daily_run(
        {"enterprise-ai": [["OpenAI News"], ["The Register"], ["Google Cloud Blog"]]},
        reject=["Story 0"],
    )
    assert [d.headline for d in edition.tracks[1].decks] == ["Story 1", "Story 2"]
    assert "a made-up reason" in summary


def test_ai_instructions_agree_with_the_check() -> None:
    prompt = CONFIG.synthesize_prompt_template
    for rule in ("sentence case", "240 characters", "from memory"):
        assert rule in prompt
    assert "only if a source states it" in CONFIG.editorial_profile


def test_names_written_in_lower_case_are_corrected(monkeypatch: pytest.MonkeyPatch) -> None:
    lower = _draft(headline="petrov says varna port will use ai", title="What petrov told buyers")
    result, generate, _ = _synthesize(monkeypatch, lower)
    assert result is not None
    assert generate.call_count == 1
    # "Varna" is only in the source's headline, which may be Title Case, so it is not used
    assert result[0].headline == "Petrov says varna port will use AI"
    assert result[0].cards[0].title == "What Petrov told buyers"


def test_ordinary_words_are_not_given_capitals(monkeypatch: pytest.MonkeyPatch) -> None:
    item = ITEM.model_copy(
        update={"summary": "In March the US President met Grain Union leaders. The grain is dry."}
    )
    headline = "It may let us march on with the president and grain"
    monkeypatch.setitem(globals(), "ITEM", item)
    result, _, _ = _synthesize(
        monkeypatch, _draft(headline=headline, signal="It is dry.", context="{{berth|Berths}}.")
    )
    assert result is not None
    assert result[0].headline == headline


def test_ai_instructions_keep_separate_stories_apart() -> None:
    synthesis = " ".join(CONFIG.synthesize_prompt_template.split())
    assert "Havana" in synthesis  # sentence case is shown with a name in it
    assert "Never credit one item's facts to another item's product" in synthesis
    assert "one person's experience" in synthesis
    assert "company or topic is not the same event" in CONFIG.triage_prompt_template


def test_topic_labels_only_get_abbreviations_corrected(monkeypatch: pytest.MonkeyPatch) -> None:
    draft = _draft()
    draft.kicker = "pc ports and ivan"
    result, _, _ = _synthesize(monkeypatch, draft)
    assert result is not None
    assert result[0].kicker == "PC ports and ivan"
