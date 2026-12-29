"""Story limits are ceilings: never exceeded, never a target to fill."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

import pytest

from pipeline import run_daily
from pipeline.config_loader import REPO_ROOT, TrackConfig, load_pipeline_config
from pipeline.ingest import FeedHealth
from pipeline.models import FeedItem, ParallaxDailyEdition, StoryDeck, TriageCluster
from pipeline.synthesizer import GeminiSynthesizer

ORDER = [
    "core-geopolitics",
    "enterprise-ai",
    "uk-northwest-money",
    "macro-energy-climate",
    "frontier-science",
    "pc-film-sff",
]


def _run(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, offered: dict[str, int]
) -> tuple[dict[str, int], str]:
    """Run a day where each track's AI triage offers this many good stories."""
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary.md"))
    monkeypatch.setattr(run_daily, "DATA_DIR", tmp_path)
    monkeypatch.setattr(run_daily, "EDITIONS_DIR", tmp_path / "editions")
    monkeypatch.setattr(run_daily, "TMP_DIR", tmp_path / "tmp")
    golden = REPO_ROOT / "evals" / "fixtures" / "golden_rss.json"
    deck = StoryDeck.model_validate(json.loads(golden.read_text("utf-8"))["golden_deck"])

    async def fake_fetch(
        track: TrackConfig, lookback_hours: int
    ) -> tuple[list[FeedItem], list[FeedHealth]]:
        items = [
            FeedItem(
                item_id=f"{track.id}-{n}",
                track_id=track.id,
                outlet=track.feeds[0].name,
                title=f"Story {n}",
                summary="Text.",
                url=f"https://example.com/{track.id}/{n}",
            )
            for n in range(offered.get(track.id, 0))
        ]
        return items, []

    def fake_triage(
        self: object, track: object, items: list[FeedItem], ledger: object
    ) -> list[TriageCluster]:
        return [
            TriageCluster(cluster_title=i.item_id, item_ids=[i.item_id], rationale="x")
            for i in items
        ]

    def fake_synthesize(self: object, **_: object) -> tuple[StoryDeck, str]:
        return deck, "A beat."

    monkeypatch.setattr(run_daily, "fetch_track_items", fake_fetch)
    monkeypatch.setattr(GeminiSynthesizer, "triage_track", fake_triage)
    monkeypatch.setattr(GeminiSynthesizer, "synthesize_cluster", fake_synthesize)
    assert asyncio.run(run_daily.run_pipeline(edition_date="2026-12-30")) == 0
    raw = (tmp_path / "editions" / "2026-12-30.json").read_text("utf-8")
    edition = ParallaxDailyEdition.model_validate_json(raw)
    counts = {str(t.id): len(t.decks) for t in edition.tracks}
    return counts, (tmp_path / "summary.md").read_text("utf-8")


def test_approved_ceilings_are_configured() -> None:
    sources = load_pipeline_config().sources
    assert sources.edition_settings.max_total_decks == 10
    assert [(t.id, t.daily_cap) for t in sources.tracks] == list(
        zip(ORDER, [3, 2, 2, 2, 2, 2], strict=True)
    )


def test_busy_day_stops_at_ten_and_still_leaves_room_for_every_track(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    counts, summary = _run(tmp_path, monkeypatch, dict.fromkeys(ORDER, 5))
    assert sum(counts.values()) == 10
    assert list(counts.values()) == [3, 2, 2, 1, 1, 1]
    assert "over the story limit" in summary


def test_tracks_with_no_articles_do_not_hold_a_place(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    offered = {**dict.fromkeys(ORDER, 5), "uk-northwest-money": 0, "pc-film-sff": 0}
    counts, _ = _run(tmp_path, monkeypatch, offered)
    assert list(counts.values()) == [3, 2, 0, 2, 2, 0]


def test_quiet_day_is_not_padded(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    counts, _ = _run(tmp_path, monkeypatch, {"core-geopolitics": 1})
    assert list(counts.values()) == [1, 0, 0, 0, 0, 0]


def test_ai_instructions_describe_a_ceiling_not_a_quota() -> None:
    prompt = load_pipeline_config().triage_prompt_template
    assert "filling the track" not in prompt
    assert "ceiling, not a target" in prompt
    assert "empty list" in prompt
