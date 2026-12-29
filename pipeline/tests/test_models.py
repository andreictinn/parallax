"""Current model names, no retired settings, and a fair side-by-side comparison."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from pipeline import compare_models, run_daily
from pipeline.config_loader import load_pipeline_config
from pipeline.models import FeedItem, TrackTriageOutput
from pipeline.synthesizer import DEFAULT_MODEL, FALLBACK_MODEL, GeminiSynthesizer
from pipeline.tests.conftest import DailyRun


def test_models_are_named_directly() -> None:
    # Google redirects the 2.5 names, so using them hides which model really answers
    assert DEFAULT_MODEL == "gemini-3.5-flash-lite"
    assert FALLBACK_MODEL == "gemini-3.8-flash"


def test_requests_leave_out_settings_google_has_retired(monkeypatch: pytest.MonkeyPatch) -> None:
    synth = GeminiSynthesizer(api_key="test-key", config=load_pipeline_config())
    call = MagicMock(return_value=MagicMock(parsed=TrackTriageOutput(), usage_metadata=None))
    monkeypatch.setattr(synth._client.models, "generate_content", call)
    synth._generate_structured(system_instruction="s", contents="c", schema_cls=TrackTriageOutput)
    config = call.call_args.kwargs["config"]
    assert (config.temperature, config.top_p, config.top_k) == (None, None, None)
    assert config.response_schema is not None


def test_comparison_gives_each_model_the_same_articles_and_changes_no_data(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, daily_run: DailyRun
) -> None:
    daily_run({"enterprise-ai": [["The Register"]]})  # installs the stand-ins for the AI
    published = sorted(p.name for p in (tmp_path / "editions").iterdir())
    monkeypatch.setattr(compare_models, "OUTPUT_DIR", tmp_path / "compare")

    def no_fetch(*_: object, **__: object) -> None:
        raise AssertionError("saved articles must be used, not live feeds")

    monkeypatch.setattr(run_daily, "fetch_track_items", no_fetch)
    item = FeedItem(
        item_id="0-0",
        track_id="enterprise-ai",
        outlet="The Register",
        title="Story 0",
        summary="Text.",
        url="https://example.com/new",
    )
    samples = tmp_path / "samples.json"
    samples.write_text(json.dumps({"enterprise-ai": [item.model_dump()]}), encoding="utf-8")

    assert compare_models.compare(["model-a", "model-b"], samples, "2026-12-31") == 0
    for model in ("model-a", "model-b"):
        folder = tmp_path / "compare" / model
        edition = json.loads((folder / "2026-12-31.json").read_text("utf-8"))
        assert edition["tracks"][1]["decks"][0]["headline"] == "Story 0"
        assert "Gemini API Calls" in (folder / "summary.md").read_text("utf-8")
    assert sorted(p.name for p in (tmp_path / "editions").iterdir()) == published
