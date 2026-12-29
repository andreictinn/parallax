"""A story may only run again if a source is new, or its text has a new fact."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

import pytest

from pipeline import run_daily
from pipeline.config_loader import REPO_ROOT, TrackConfig
from pipeline.ingest import FeedHealth
from pipeline.ledger import (
    load_story_ledger,
    prune_ledger,
    record_covered_sources,
    seed_covered_sources,
    split_repeated_items,
)
from pipeline.models import FeedItem, SourceCitation, StoryDeck, StoryLedger, TriageCluster
from pipeline.synthesizer import GeminiSynthesizer

REPLAY_PATH = REPO_ROOT / "evals" / "fixtures" / "replay_2026-12.json"


def _ledger() -> StoryLedger:
    return StoryLedger(updated_at="2026-12-24T05:30:00Z")


def _item(url: str, summary: str = "Denmark cut emissions by 40% in Aarhus.") -> FeedItem:
    return FeedItem(
        item_id=f"macr-{abs(hash(url)) % 10**8}",
        track_id="macro-energy-climate",
        outlet="The Guardian Energy",
        title="Denmark keeps its climate targets",
        summary=summary,
        url=url,
        published_at="2026-12-24T06:00:00Z",
    )


URL = "https://www.theguardian.com/denmark"


def test_same_article_is_blocked_the_next_day() -> None:
    ledger = _ledger()
    record_covered_sources(ledger, "2026-12-24", [_item(URL)])
    fresh, repeated = split_repeated_items([_item(URL)], ledger, "2026-12-25")
    assert fresh == []
    assert [i.url for i in repeated] == [URL]


def test_rewording_without_a_new_fact_is_still_blocked() -> None:
    ledger = _ledger()
    record_covered_sources(ledger, "2026-12-24", [_item(URL)])
    reworded = _item(URL, "In Aarhus, emissions fell 40 per cent, officials in Denmark said.")
    fresh, _ = split_repeated_items([reworded], ledger, "2026-12-25")
    assert fresh == []


def test_updated_article_with_a_new_figure_or_name_is_allowed() -> None:
    ledger = _ledger()
    record_covered_sources(ledger, "2026-12-24", [_item(URL)])
    for update in (
        "Denmark cut emissions by 40% in Aarhus. The plan now costs $3bn.",
        "Denmark cut emissions by 40% in Aarhus, said minister Lars Aagaard.",
        "Denmark cut emissions by 40% in Aarhus and will vote on 12 January.",
    ):
        fresh, _ = split_repeated_items([_item(URL, update)], ledger, "2026-12-25")
        assert len(fresh) == 1, update


def test_new_articles_always_pass_and_rerunning_a_day_blocks_nothing() -> None:
    ledger = _ledger()
    record_covered_sources(ledger, "2026-12-24", [_item(URL)])
    other = _item("https://www.ft.com/other")
    assert split_repeated_items([other], ledger, "2026-12-25")[0] == [other]
    # Regenerating the same edition must not treat its own stories as repeats
    assert len(split_repeated_items([_item(URL)], ledger, "2026-12-24")[0]) == 1


def test_links_are_forgotten_after_the_memory_window() -> None:
    ledger = _ledger()
    record_covered_sources(ledger, "2026-12-01", [_item(URL)])
    record_covered_sources(ledger, "2026-12-24", [_item("https://www.ft.com/x")])
    pruned = prune_ledger(ledger, reference_date="2026-12-25", memory_days=21)
    assert [c.url for c in pruned.covered_sources] == ["https://www.ft.com/x"]


def test_december_replay_blocks_every_repeated_story() -> None:
    replay = json.loads(REPLAY_PATH.read_text(encoding="utf-8"))
    ledger = _ledger()
    blocked: dict[str, int] = {}
    total = 0
    for edition in replay["editions"]:
        date = edition["date"]
        seeds = []
        for deck in edition["decks"]:
            total += 1
            fresh, _ = split_repeated_items([_item(u) for u in deck["source_urls"]], ledger, date)
            blocked[date] = blocked.get(date, 0) + (not fresh)
            seeds.extend(deck["source_urls"])
        seed_covered_sources(ledger, date, seeds)
    assert blocked == {
        "2026-12-23": 0,
        "2026-12-24": 3,
        "2026-12-25": 7,
        "2026-12-26": 10,
        "2026-12-27": 3,
        "2026-12-28": 3,
        "2026-12-29": 3,
    }
    assert total == 115


def test_daily_run_removes_repeats_before_the_ai_and_records_every_story(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two runs on consecutive days: the first day's story must not reach triage again."""
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(run_daily, "DATA_DIR", tmp_path)
    monkeypatch.setattr(run_daily, "EDITIONS_DIR", tmp_path / "editions")
    monkeypatch.setattr(run_daily, "TMP_DIR", tmp_path / "tmp")
    feed = [_item(URL), _item("https://www.ft.com/sibling")]

    async def fake_fetch(
        track: TrackConfig, lookback_hours: int
    ) -> tuple[list[FeedItem], list[FeedHealth]]:
        return (list(feed) if track.id == "macro-energy-climate" else []), []

    seen_by_triage: list[list[str]] = []

    def fake_triage(
        self: object, track: object, items: list[FeedItem], ledger: object
    ) -> list[TriageCluster]:
        if not items:
            return []
        seen_by_triage.append([i.url for i in items])
        return [
            TriageCluster(
                cluster_title="Danish targets", item_ids=[i.item_id for i in items], rationale="x"
            )
        ]

    def fake_synthesize(
        self: object, *, edition_date: str, cluster_items: list[FeedItem], **_: object
    ) -> tuple[StoryDeck, str]:
        saved = json.loads((REPO_ROOT / "data/editions/2026-12-29.json").read_text("utf-8"))
        deck = StoryDeck.model_validate(saved["tracks"][0]["decks"][0])
        deck.sources = [SourceCitation(outlet="x", title="x", url=cluster_items[0].url)]
        return deck, "A beat."

    monkeypatch.setattr(run_daily, "fetch_track_items", fake_fetch)
    monkeypatch.setattr(GeminiSynthesizer, "triage_track", fake_triage)
    monkeypatch.setattr(GeminiSynthesizer, "synthesize_cluster", fake_synthesize)

    assert asyncio.run(run_daily.run_pipeline(edition_date="2026-12-30")) == 0
    ledger = load_story_ledger(tmp_path / "story_ledger.json")
    assert [t.thread_title for t in ledger.threads] == ["Danish targets"]
    # The sibling article was used but not cited; it must be remembered too
    assert {c.url for c in ledger.covered_sources} == {i.url for i in feed}

    # Rerunning the same day starts clean and does not duplicate the story
    assert asyncio.run(run_daily.run_pipeline(edition_date="2026-12-30")) == 0
    assert len(load_story_ledger(tmp_path / "story_ledger.json").threads) == 1

    feed.append(_item("https://www.bbc.co.uk/new"))
    assert asyncio.run(run_daily.run_pipeline(edition_date="2026-12-31")) == 0
    assert seen_by_triage[-1] == ["https://www.bbc.co.uk/new"]
