from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import MagicMock

from pipeline.config_loader import load_pipeline_config
from pipeline.models import (
    DeckCard,
    ExplainerEntryOutput,
    FeedItem,
    ParallaxDailyEdition,
    SourceCitation,
    StoryLedger,
    SynthesizedDeckOutput,
    Track,
    TriageCluster,
)
from pipeline.run_daily import TrackDiagnostics, format_job_summary, update_edition_index
from pipeline.synthesizer import GeminiSynthesizer, build_gemini_response_schema


def test_build_gemini_response_schema_strips_additional_properties() -> None:
    schema_json = json.dumps(build_gemini_response_schema(SynthesizedDeckOutput))
    assert "additionalProperties" not in schema_json
    assert "$schema" not in schema_json


def _build_draft(*, source_url: str) -> SynthesizedDeckOutput:
    return SynthesizedDeckOutput(
        slug="mock-deck",
        kicker="AI · GOVERNANCE",
        headline="Cost-bounded agents get token limits",
        reading_seconds=45,
        cards=[
            DeckCard(
                slot="signal",
                label="01 · Signal",
                title="Signal",
                body="Using {{finops|FinOps}} controls.",
                bullets=[],
            ),
            DeckCard(
                slot="context",
                label="02 · Context",
                title="Context",
                body="Context summary.",
                bullets=[],
            ),
            DeckCard(
                slot="ripples",
                label="03 · Ripples",
                title="Ripples",
                body="Ripple summary.",
                bullets=[],
            ),
            DeckCard(
                slot="watch_next",
                label="04 · Watch Next",
                title="Watch",
                body="Next milestone.",
                bullets=[],
            ),
        ],
        explainers=[
            ExplainerEntryOutput(
                term_id="finops",
                term="Agentic FinOps",
                category="Cloud",
                definition="Cost governance for AI agents.",
                why_it_matters="Prevents runaway token spend.",
            )
        ],
        sources=[
            SourceCitation(
                outlet="AWS Blog",
                title="Cost-Bounded Agents",
                url=source_url,
            )
        ],
        thread_beat_summary="Cloud vendors introduced agentic FinOps gates.",
    )


def test_synthesizer_auto_repairs_once_on_validation_failure(monkeypatch: object) -> None:
    config = load_pipeline_config()
    synth = GeminiSynthesizer(api_key="test-key", config=config)

    bad_draft = _build_draft(source_url="https://hallucinated.example.com/bad")
    good_draft = _build_draft(source_url="https://aws.amazon.com/blogs/architecture/agents")

    mock_generate = MagicMock(side_effect=[bad_draft, good_draft])
    monkeypatch.setattr(synth, "_generate_structured", mock_generate)  # type: ignore[attr-defined]

    track_cfg = next(t for t in config.sources.tracks if t.id == "enterprise-ai")
    cluster = TriageCluster(
        cluster_title="Agentic FinOps",
        item_ids=["ente-1234"],
        rationale="Direct enterprise AI governance signal.",
    )
    items = [
        FeedItem(
            item_id="ente-1234",
            track_id="enterprise-ai",
            outlet="AWS Blog",
            title="Cost-Bounded Agents",
            summary="Hard token limits.",
            url="https://aws.amazon.com/blogs/architecture/agents",
        )
    ]
    ledger = StoryLedger(updated_at="2026-12-08T05:30:00Z", threads=[])

    result = synth.synthesize_cluster(
        edition_date="2026-12-09",
        track=track_cfg,
        cluster=cluster,
        cluster_items=items,
        ledger=ledger,
    )
    assert result is not None
    deck, _ = result
    assert deck.sources[0].url == "https://aws.amazon.com/blogs/architecture/agents"
    assert synth.usage.repair_retries == 1
    assert mock_generate.call_count == 2


def test_update_edition_index_prunes_beyond_archive_window(tmp_path: Path) -> None:
    for day in ["2026-12-01", "2026-12-02", "2026-12-03"]:
        (tmp_path / f"{day}.json").write_text("{}", encoding="utf-8")

    edition = ParallaxDailyEdition(
        edition_date="2026-12-03",
        generated_at="2026-12-03T05:30:00Z",
        edition_summary="Day 3 summary.",
        tracks=[
            Track(
                id="core-geopolitics",
                title="Core: Geopolitics & IR",
                layer="push",
                daily_cap=3,
                decks=[],
            )
        ],
    )
    # Seed index with 3 dates, prune to 2
    (tmp_path / "index.json").write_text(
        json.dumps(
            {
                "schema_version": "1.0",
                "updated_at": "2026-12-02T05:30:00Z",
                "editions": [
                    {"date": "2026-12-02", "summary": "D2", "deck_count": 1, "core_count": 1},
                    {"date": "2026-12-01", "summary": "D1", "deck_count": 1, "core_count": 1},
                ],
            }
        ),
        encoding="utf-8",
    )

    updated = update_edition_index(tmp_path, edition, archive_window_days=2)
    assert [e.date for e in updated.editions] == ["2026-12-03", "2026-12-02"]
    assert not (tmp_path / "2026-12-01.json").exists()
    assert (tmp_path / "2026-12-02.json").exists()


def test_synthesizer_skips_unavailable_fallback_model_gracefully(monkeypatch: object) -> None:
    from google.genai import errors as genai_errors

    config = load_pipeline_config()
    synth = GeminiSynthesizer(
        api_key="test-key",
        config=config,
        model="gemini-2.5-flash",
        fallback_model="gemini-2.5-pro",
        max_api_retries=1,
    )

    err_503 = genai_errors.ServerError(503, {"error": {"message": "Unavailable"}})
    err_429 = genai_errors.ClientError(429, {"error": {"message": "Quota exhausted"}})
    mock_call = MagicMock(side_effect=[err_503, err_429])
    monkeypatch.setattr(synth._client.models, "generate_content", mock_call)  # type: ignore[attr-defined]

    try:
        synth._generate_structured(
            system_instruction="sys",
            contents="user",
            schema_cls=SynthesizedDeckOutput,
        )
        raise AssertionError("Expected RuntimeError after primary 503 and fallback 429")
    except RuntimeError as exc:
        assert "429" in str(exc) or "Quota" in str(exc)
    assert mock_call.call_count == 2


def test_format_job_summary_includes_track_diagnostics_and_skip_reasons() -> None:
    config = load_pipeline_config()
    synth = GeminiSynthesizer(api_key="test-key", config=config)
    edition = ParallaxDailyEdition(
        edition_date="2026-12-23",
        generated_at="2026-12-23T05:30:00Z",
        edition_summary="Summary.",
        tracks=[
            Track(
                id="macro-energy-climate",
                title="Macro, Energy & Climate",
                layer="pull",
                daily_cap=4,
                decks=[],
            )
        ],
    )
    stats = [
        TrackDiagnostics(
            track_id="macro-energy-climate",
            title="Macro, Energy & Climate",
            daily_cap=4,
            ingested=42,
            healthy_feeds=8,
            total_feeds=8,
            triaged=2,
            published=0,
            dropped_validation=2,
            notes=["Cluster 'UK Grid' rejected by validation after auto-repair."],
        )
    ]

    summary = format_job_summary(
        edition=edition,
        health_reports=[],
        synthesizer=synth,
        duration_seconds=12.3,
        track_stats=stats,
    )
    assert "| Track | Decks | Ingested | Triaged | Feeds | Drops |" in summary
    assert "| Macro, Energy & Climate | 0 / 4 | 42 | 2 | 8/8 | 2 |" in summary
    assert "### Track Skip Reasons" in summary
    assert "rejected by validation after auto-repair" in summary


def _build_string_too_long_error() -> object:
    from pydantic import ValidationError

    try:
        SynthesizedDeckOutput.model_validate(
            {
                **_build_draft(
                    source_url="https://aws.amazon.com/blogs/architecture/agents"
                ).model_dump(),
                "headline": "X" * 140,
            }
        )
    except ValidationError as exc:
        return exc
    raise AssertionError("Expected ValidationError for headline > 120 chars")


def test_synthesizer_repairs_pydantic_validation_error_once(monkeypatch: object) -> None:
    config = load_pipeline_config()
    synth = GeminiSynthesizer(api_key="test-key", config=config)

    too_long_error = _build_string_too_long_error()
    good_draft = _build_draft(source_url="https://aws.amazon.com/blogs/architecture/agents")

    mock_generate = MagicMock(side_effect=[too_long_error, good_draft])
    monkeypatch.setattr(synth, "_generate_structured", mock_generate)  # type: ignore[attr-defined]

    track_cfg = next(t for t in config.sources.tracks if t.id == "enterprise-ai")
    cluster = TriageCluster(
        cluster_title="QCon AI Playbooks",
        item_ids=["ente-1234"],
        rationale="Enterprise agent guardrails.",
    )
    items = [
        FeedItem(
            item_id="ente-1234",
            track_id="enterprise-ai",
            outlet="AWS Blog",
            title="Cost-Bounded Agents",
            summary="Hard token limits.",
            url="https://aws.amazon.com/blogs/architecture/agents",
        )
    ]
    ledger = StoryLedger(updated_at="2026-12-24T05:30:00Z", threads=[])

    result = synth.synthesize_cluster(
        edition_date="2026-12-24",
        track=track_cfg,
        cluster=cluster,
        cluster_items=items,
        ledger=ledger,
    )
    assert result is not None
    assert synth.usage.repair_retries == 1
    assert mock_generate.call_count == 2
    repair_contents = mock_generate.call_args_list[1].kwargs["contents"]
    assert "headline" in repair_contents
    assert "string_too_long" in repair_contents


def test_synthesizer_returns_none_when_repair_also_fails_validation_error(
    monkeypatch: object,
) -> None:
    config = load_pipeline_config()
    synth = GeminiSynthesizer(api_key="test-key", config=config)

    too_long_first = _build_string_too_long_error()
    too_long_second = _build_string_too_long_error()

    mock_generate = MagicMock(side_effect=[too_long_first, too_long_second])
    monkeypatch.setattr(synth, "_generate_structured", mock_generate)  # type: ignore[attr-defined]

    track_cfg = next(t for t in config.sources.tracks if t.id == "enterprise-ai")
    cluster = TriageCluster(
        cluster_title="QCon AI Playbooks",
        item_ids=["ente-1234"],
        rationale="Enterprise agent guardrails.",
    )
    items = [
        FeedItem(
            item_id="ente-1234",
            track_id="enterprise-ai",
            outlet="AWS Blog",
            title="Cost-Bounded Agents",
            summary="Hard token limits.",
            url="https://aws.amazon.com/blogs/architecture/agents",
        )
    ]
    ledger = StoryLedger(updated_at="2026-12-24T05:30:00Z", threads=[])

    result = synth.synthesize_cluster(
        edition_date="2026-12-24",
        track=track_cfg,
        cluster=cluster,
        cluster_items=items,
        ledger=ledger,
    )
    assert result is None
    assert synth.usage.repair_retries == 1
    assert mock_generate.call_count == 2
