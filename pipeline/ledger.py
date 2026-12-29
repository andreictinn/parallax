"""Rolling Story Ledger (`data/story_ledger.json`) management."""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from pipeline.grounding import extract_item_facts, known_item_facts
from pipeline.models import (
    CoveredSource,
    FeedItem,
    LedgerThread,
    StoryLedger,
    StoryThread,
    StoryThreadBeat,
    TrackId,
)

DEFAULT_LEDGER_PATH = Path(__file__).resolve().parent.parent / "data" / "story_ledger.json"


def load_story_ledger(path: Path = DEFAULT_LEDGER_PATH) -> StoryLedger:
    """Load `story_ledger.json`, returning an empty ledger if missing."""
    if not path.exists():
        return StoryLedger(
            updated_at=datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            threads=[],
        )
    raw = json.loads(path.read_text(encoding="utf-8"))
    return StoryLedger.model_validate(raw)


def prune_ledger(ledger: StoryLedger, reference_date: str, memory_days: int) -> StoryLedger:
    """Drop threads and covered links older than `memory_days`."""
    ref_dt = datetime.strptime(reference_date, "%Y-%m-%d").replace(tzinfo=UTC)
    cutoff = ref_dt - timedelta(days=memory_days)

    kept: list[LedgerThread] = []
    for thread in ledger.threads:
        thread_dt = datetime.strptime(thread.last_updated, "%Y-%m-%d").replace(tzinfo=UTC)
        if thread_dt >= cutoff:
            kept.append(thread)

    return StoryLedger(
        updated_at=datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        threads=kept,
        covered_sources=[
            c for c in ledger.covered_sources if c.date >= cutoff.strftime("%Y-%m-%d")
        ],
    )


def seed_covered_sources(ledger: StoryLedger, edition_date: str, urls: Iterable[str]) -> None:
    """Remember links from an already published edition whose source text is unknown."""
    known = {(c.url, c.date) for c in ledger.covered_sources}
    for url in dict.fromkeys(urls):
        if (url, edition_date) not in known:
            ledger.covered_sources.append(CoveredSource(url=url, date=edition_date))


def forget_edition(ledger: StoryLedger, edition_date: str) -> None:
    """Drop what an earlier run of the same edition recorded, so a rerun starts clean."""
    ledger.covered_sources = [c for c in ledger.covered_sources if c.date != edition_date]
    for thread in ledger.threads:
        thread.beats = [b for b in thread.beats if b.date != edition_date]
        if thread.beats:
            thread.last_updated = max(b.date for b in thread.beats)
    ledger.threads = [t for t in ledger.threads if t.beats]


def record_covered_sources(ledger: StoryLedger, edition_date: str, items: list[FeedItem]) -> None:
    """Remember every source behind the edition's stories. Call once per edition."""
    for item in {i.url: i for i in items}.values():
        ledger.covered_sources.append(
            CoveredSource(url=item.url, date=edition_date, facts=known_item_facts(item))
        )


def new_facts_since_covered(
    item: FeedItem, ledger: StoryLedger, edition_date: str
) -> list[str] | None:
    """Figures, dates and names added since an earlier edition used this link.

    None means no earlier edition used it. An empty list means it is a repeat.
    """
    earlier = [c for c in ledger.covered_sources if c.url == item.url and c.date < edition_date]
    if not earlier:
        return None
    known = [c.facts for c in earlier if c.facts is not None]
    if not known:
        return []  # The earlier text is unknown, so an update cannot be shown
    seen = {fact for facts in known for fact in facts}
    return [fact for fact in extract_item_facts(item) if fact not in seen]


def split_repeated_items(
    items: list[FeedItem], ledger: StoryLedger, edition_date: str
) -> tuple[list[FeedItem], list[FeedItem]]:
    """Split feed items into (usable, already covered with nothing new)."""
    fresh: list[FeedItem] = []
    repeated: list[FeedItem] = []
    for item in items:
        is_repeat = new_facts_since_covered(item, ledger, edition_date) == []
        (repeated if is_repeat else fresh).append(item)
    return fresh, repeated


def build_deck_thread_context(
    ledger: StoryLedger,
    matched_thread_id: str | None,
) -> StoryThread | None:
    """Build the `"Previously on..."` `StoryThread` attached to a `StoryDeck`."""
    if not matched_thread_id:
        return None
    for thread in ledger.threads:
        if thread.thread_id == matched_thread_id and thread.beats:
            return StoryThread(
                thread_id=thread.thread_id,
                thread_title=thread.thread_title,
                prior_beats=list(thread.beats),
            )
    return None


def _slugify_thread_id(title: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return f"thr-{slug[:44]}" if slug else "thr-ongoing"


def record_beat_in_ledger(
    ledger: StoryLedger,
    *,
    edition_date: str,
    track_id: TrackId,
    beat_summary: str,
    matched_thread_id: str | None,
    new_thread_title: str | None,
    fallback_title: str | None = None,
) -> None:
    """Append today's beat to an existing thread, or start a new thread.

    `fallback_title` is used when triage named no thread, so no story goes unrecorded.
    """
    beat = StoryThreadBeat(date=edition_date, summary=beat_summary)

    if matched_thread_id:
        for thread in ledger.threads:
            if thread.thread_id == matched_thread_id:
                for existing in thread.beats:
                    if existing.date == edition_date:
                        existing.summary = beat_summary
                        thread.last_updated = max(thread.last_updated, edition_date)
                        return
                thread.beats.append(beat)
                thread.last_updated = max(thread.last_updated, edition_date)
                return

    new_thread_title = new_thread_title or fallback_title
    if new_thread_title:
        new_id = _slugify_thread_id(new_thread_title)
        if any(t.thread_id == new_id for t in ledger.threads):
            new_id = f"{new_id}-{edition_date.replace('-', '')}"
        ledger.threads.append(
            LedgerThread(
                thread_id=new_id,
                thread_title=new_thread_title,
                track_id=track_id,
                last_updated=edition_date,
                beats=[beat],
            )
        )
