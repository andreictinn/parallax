"""Rolling Story Ledger (`data/story_ledger.json`) management."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

from pipeline.models import LedgerThread, StoryLedger, StoryThread, StoryThreadBeat, TrackId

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
    """Drop threads whose latest beat is older than `memory_days`."""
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
    )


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
) -> None:
    """Append today's beat to an existing thread or create a new thread if requested."""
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
