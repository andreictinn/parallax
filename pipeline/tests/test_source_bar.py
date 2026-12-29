"""Single-source stories are labelled, and Core accepts at most one a day."""

from __future__ import annotations

from pipeline.config_loader import load_pipeline_config
from pipeline.models import StoryDeck
from pipeline.tests.conftest import DailyRun

CORE = "core-geopolitics"
TWO_PUBLISHERS = ["BBC World", "Deutsche Welle World"]


def _core(daily_run: DailyRun, stories: list[list[str]], **kwargs: bool) -> list[StoryDeck]:
    # A second track keeps the edition publishable when Core ends up empty
    edition, _ = daily_run({CORE: stories, "pc-film-sff": [["Eurogamer"]]}, **kwargs)
    return edition.tracks[0].decks


def test_every_story_says_whether_it_has_one_source(daily_run: DailyRun) -> None:
    edition, _ = daily_run(
        {CORE: [TWO_PUBLISHERS], "enterprise-ai": [["The Register"], ["The Register"] * 2]}
    )
    assert [d.single_source for t in edition.tracks for d in t.decks] == [False, True, True]


def test_feeds_from_one_publisher_count_as_one_source(daily_run: DailyRun) -> None:
    edition, _ = daily_run(
        {
            CORE: [["BBC World", "BBC Europe"]],
            "enterprise-ai": [["AWS Architecture Blog", "AWS Machine Learning Blog"]],
            "uk-northwest-money": [["The Guardian Economics", "The Guardian UK Business"]],
        }
    )
    assert [d.single_source for t in edition.tracks for d in t.decks] == [True, True, True]


def test_core_allows_only_one_single_source_story_a_day(daily_run: DailyRun) -> None:
    decks = _core(daily_run, [["BBC World"], ["RUSI Commentary"], TWO_PUBLISHERS])
    assert [(d.headline, d.single_source) for d in decks] == [("Story 0", True), ("Story 2", False)]


def test_core_exception_needs_a_top_tier_source(daily_run: DailyRun) -> None:
    assert _core(daily_run, [["Balkan Insight"]]) == []
    # Two separate publishers clear the bar even if both are tier 2
    assert len(_core(daily_run, [["Balkan Insight", "Romania Insider"]])) == 1


def test_core_bar_uses_the_sources_a_story_really_cites(daily_run: DailyRun) -> None:
    decks = _core(daily_run, [TWO_PUBLISHERS, TWO_PUBLISHERS], cite_only_first=True)
    assert [d.single_source for d in decks] == [True]


def test_other_tracks_are_labelled_but_not_blocked(daily_run: DailyRun) -> None:
    edition, _ = daily_run({"pc-film-sff": [["Eurogamer"], ["IndieWire"]]})
    assert [d.single_source for d in edition.tracks[5].decks] == [True, True]


def test_dropped_core_stories_are_reported(daily_run: DailyRun) -> None:
    _, summary = daily_run({CORE: [["BBC World"], ["RUSI Commentary"]]})
    assert "'Story 1' left out of Core: only one source" in summary


def test_outlet_names_come_from_the_feed_not_the_ai(daily_run: DailyRun) -> None:
    decks = _core(daily_run, [TWO_PUBLISHERS])
    assert [s.outlet for s in decks[0].sources] == TWO_PUBLISHERS


def test_ai_is_told_about_the_core_bar() -> None:
    assert "two or more separate publishers" in load_pipeline_config().triage_prompt_template
