"""The edition is made the evening before, for the right date, and only once."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import pytest
import yaml

from pipeline import run_daily
from pipeline.config_loader import REPO_ROOT

WORKFLOW = REPO_ROOT / ".github" / "workflows" / "daily-briefing.yml"


@pytest.mark.parametrize(
    ("uk_time", "edition"),
    [
        ("2026-12-30T17:17", "2026-12-31"),  # on time
        ("2026-12-30T23:59", "2026-12-31"),
        ("2026-12-31T00:30", "2026-12-31"),  # delayed past midnight: same edition
        ("2026-12-31T05:30", "2026-12-31"),
        ("2026-12-31T11:59", "2026-12-31"),
        ("2026-12-31T12:00", "2027-01-01"),  # from noon, the next day's edition
    ],
)
def test_edition_date_does_not_change_when_a_run_is_late(uk_time: str, edition: str) -> None:
    assert run_daily.resolve_edition_date(datetime.fromisoformat(uk_time)) == edition


def test_the_date_follows_uk_time_in_summer() -> None:
    try:
        london = ZoneInfo("Europe/London")
    except ZoneInfoNotFoundError:
        pytest.skip("this computer has no time zone data; CI runs this test")
    just_after_midnight = datetime(2026, 7, 1, 23, 30, tzinfo=UTC).astimezone(london)
    assert run_daily.resolve_edition_date(just_after_midnight) == "2026-07-02"


def test_backup_run_does_nothing_if_the_edition_exists(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(run_daily, "EDITIONS_DIR", tmp_path)

    def fail(*_: object, **__: object) -> None:
        raise AssertionError("the backup run must not fetch or write anything")

    monkeypatch.setattr(run_daily, "fetch_track_items", fail)
    existing = tmp_path / "2026-12-31.json"
    existing.write_text("made earlier", encoding="utf-8")
    code = asyncio.run(run_daily.run_pipeline(edition_date="2026-12-31", skip_if_exists=True))
    assert code == 0
    assert existing.read_text(encoding="utf-8") == "made earlier"
    # A manual run may still replace it
    with pytest.raises(AssertionError):
        asyncio.run(run_daily.run_pipeline(edition_date="2026-12-31"))


def test_workflow_runs_twice_in_the_evening_uk_time() -> None:
    text = WORKFLOW.read_text(encoding="utf-8")
    workflow = yaml.safe_load(text)
    # YAML reads the bare key "on" as True
    assert workflow[True]["schedule"] == [
        {"cron": "17 17 * * *", "timezone": "Europe/London"},
        {"cron": "17 20 * * *", "timezone": "Europe/London"},
    ]
    # A queued backup must wait, then see the edition the first run published
    assert workflow["concurrency"] == {"group": "daily-briefing", "cancel-in-progress": False}
    checkout = workflow["jobs"]["generate-edition"]["steps"][0]
    assert checkout["with"]["ref"] == "main"
    assert "--skip-if-exists" in text
