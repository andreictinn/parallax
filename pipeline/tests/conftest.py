"""Shared helper: run a whole day of the pipeline with stand-ins for feeds and AI."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path

import pytest

from pipeline import run_daily
from pipeline.config_loader import REPO_ROOT, TrackConfig
from pipeline.ingest import FeedHealth
from pipeline.models import (
    FeedItem,
    ParallaxDailyEdition,
    SourceCitation,
    StoryDeck,
    TriageCluster,
)
from pipeline.synthesizer import GeminiSynthesizer

# For each track, the stories on offer. Each story is the list of feeds covering it.
Offer = Mapping[str, Sequence[Sequence[str]]]
DailyRun = Callable[..., tuple[ParallaxDailyEdition, str]]


@pytest.fixture
def daily_run(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> DailyRun:
    def run(
        offer: Offer, *, cite_only_first: bool = False, reject: Sequence[str] = ()
    ) -> tuple[ParallaxDailyEdition, str]:
        monkeypatch.setenv("GEMINI_API_KEY", "test-key")
        monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary.md"))
        monkeypatch.setattr(run_daily, "DATA_DIR", tmp_path)
        monkeypatch.setattr(run_daily, "EDITIONS_DIR", tmp_path / "editions")
        monkeypatch.setattr(run_daily, "TMP_DIR", tmp_path / "tmp")
        golden = REPO_ROOT / "evals" / "fixtures" / "golden_rss.json"
        golden_deck = json.loads(golden.read_text("utf-8"))["golden_deck"]

        async def fake_fetch(
            track: TrackConfig, lookback_hours: int
        ) -> tuple[list[FeedItem], list[FeedHealth]]:
            items = [
                FeedItem(
                    item_id=f"{story}-{n}",
                    track_id=track.id,
                    outlet=outlet,
                    title=f"Story {story}",
                    summary="Text.",
                    url=f"https://example.com/{track.id}/{story}/{n}",
                )
                for story, outlets in enumerate(offer.get(track.id, []))
                for n, outlet in enumerate(outlets)
            ]
            return items, []

        def fake_triage(
            self: object, track: object, items: list[FeedItem], ledger: object
        ) -> list[TriageCluster]:
            stories: dict[str, list[str]] = {}
            for item in sorted(items, key=lambda i: i.item_id):
                stories.setdefault(item.title, []).append(item.item_id)
            return [
                TriageCluster(cluster_title=title, item_ids=ids, rationale="x")
                for title, ids in stories.items()
            ]

        def fake_synthesize(
            self: GeminiSynthesizer, *, cluster_items: list[FeedItem], **_: object
        ) -> tuple[StoryDeck, str] | None:
            if cluster_items[0].title in reject:
                self.last_rejection = ["a made-up reason"]
                return None
            cited = cluster_items[:1] if cite_only_first else cluster_items
            deck = StoryDeck.model_validate(golden_deck)
            deck.headline = cluster_items[0].title
            deck.sources = [
                SourceCitation(outlet="Name written by the AI", title="x", url=i.url) for i in cited
            ]
            return deck, "A beat."

        monkeypatch.setattr(run_daily, "fetch_track_items", fake_fetch)
        monkeypatch.setattr(GeminiSynthesizer, "triage_track", fake_triage)
        monkeypatch.setattr(GeminiSynthesizer, "synthesize_cluster", fake_synthesize)
        assert asyncio.run(run_daily.run_pipeline(edition_date="2026-12-30")) == 0
        raw = (tmp_path / "editions" / "2026-12-30.json").read_text("utf-8")
        edition = ParallaxDailyEdition.model_validate_json(raw)
        return edition, (tmp_path / "summary.md").read_text("utf-8")

    return run
