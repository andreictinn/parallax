"""Story limits are ceilings: never exceeded, never a target to fill."""

from __future__ import annotations

from pipeline.config_loader import load_pipeline_config
from pipeline.models import ParallaxDailyEdition
from pipeline.tests.conftest import DailyRun

# Two feeds from different publishers for each track, so every story clears the Core bar
FEEDS = {
    "core-geopolitics": ["BBC World", "Deutsche Welle World"],
    "enterprise-ai": ["OpenAI News", "The Register"],
    "uk-northwest-money": ["Bank of England News", "FT UK"],
    "macro-energy-climate": ["Carbon Brief", "Canary Media"],
    "frontier-science": ["Quanta Magazine", "Nature News"],
    "pc-film-sff": ["Eurogamer", "IndieWire"],
}
BUSY = {track: [feeds] * 5 for track, feeds in FEEDS.items()}


def _counts(edition: ParallaxDailyEdition) -> list[int]:
    return [len(t.decks) for t in edition.tracks]


def test_approved_ceilings_are_configured() -> None:
    sources = load_pipeline_config().sources
    assert sources.edition_settings.max_total_decks == 10
    assert [(t.id, t.daily_cap) for t in sources.tracks] == list(
        zip(FEEDS, [3, 2, 2, 2, 2, 2], strict=True)
    )


def test_busy_day_stops_at_ten_and_still_leaves_room_for_every_track(daily_run: DailyRun) -> None:
    edition, summary = daily_run(BUSY)
    assert _counts(edition) == [3, 2, 2, 1, 1, 1]
    assert "over the story limit" in summary


def test_tracks_with_no_articles_do_not_hold_a_place(daily_run: DailyRun) -> None:
    edition, _ = daily_run({**BUSY, "uk-northwest-money": [], "pc-film-sff": []})
    assert _counts(edition) == [3, 2, 0, 2, 2, 0]


def test_quiet_day_is_not_padded(daily_run: DailyRun) -> None:
    edition, _ = daily_run({"core-geopolitics": [FEEDS["core-geopolitics"]]})
    assert _counts(edition) == [1, 0, 0, 0, 0, 0]


def test_ai_instructions_describe_a_ceiling_not_a_quota() -> None:
    prompt = load_pipeline_config().triage_prompt_template
    assert "filling the track" not in prompt
    assert "ceiling, not a target" in prompt
    assert "empty list" in prompt
