"""Official `google-genai` structured-output synthesis with retry & auto-repair."""

from __future__ import annotations

import json
import logging
import random
import time
from dataclasses import dataclass
from typing import Any, TypeVar

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, ValidationError

from pipeline.config_loader import LoadedConfig, TrackConfig
from pipeline.grounding import check_grounding, replace_unsupported_labels
from pipeline.ingest import format_untrusted_items_xml
from pipeline.ledger import build_deck_thread_context
from pipeline.models import (
    FeedItem,
    InlineExplainer,
    StoryDeck,
    StoryLedger,
    SynthesizedDeckOutput,
    TrackTriageOutput,
    TriageCluster,
)
from pipeline.validators import validate_deck

logger = logging.getLogger(__name__)

DEFAULT_MODEL = "gemini-2.5-flash"
FALLBACK_MODEL = "gemini-2.5-pro"
# Extra stories Stage 1 may offer, to replace any that fail a check
TRIAGE_SPARES = 2
ModelT = TypeVar("ModelT", bound=BaseModel)


def _strip_unsupported_schema_keys(node: Any) -> Any:
    """Remove JSON Schema keywords rejected by Gemini's OpenAPI `response_schema`."""
    if isinstance(node, dict):
        return {
            k: _strip_unsupported_schema_keys(v)
            for k, v in node.items()
            if k not in {"additionalProperties", "$schema"}
        }
    if isinstance(node, list):
        return [_strip_unsupported_schema_keys(item) for item in node]
    return node


def build_gemini_response_schema(schema_cls: type[BaseModel]) -> dict[str, Any]:
    """Build a Gemini-compatible `response_schema` dict from a Pydantic v2 model."""
    raw = schema_cls.model_json_schema()
    cleaned = _strip_unsupported_schema_keys(raw)
    assert isinstance(cleaned, dict)
    return cleaned


@dataclass
class TokenUsageStats:
    prompt_tokens: int = 0
    output_tokens: int = 0
    api_calls: int = 0
    repair_retries: int = 0

    def add_response(self, response: types.GenerateContentResponse) -> None:
        self.api_calls += 1
        meta = response.usage_metadata
        if meta is not None:
            self.prompt_tokens += meta.prompt_token_count or 0
            self.output_tokens += meta.candidates_token_count or 0


class GeminiSynthesizer:
    """Two-stage grounded Gemini synthesizer using constrained JSON decoding."""

    def __init__(
        self,
        api_key: str,
        config: LoadedConfig,
        *,
        model: str = DEFAULT_MODEL,
        fallback_model: str = FALLBACK_MODEL,
        max_api_retries: int = 5,
    ) -> None:
        self._client = genai.Client(api_key=api_key)
        self._config = config
        self._model = model
        self._fallback_model = fallback_model
        self._max_api_retries = max_api_retries
        self.usage = TokenUsageStats()
        self.last_rejection: list[str] = []

    def _generate_structured(
        self,
        *,
        system_instruction: str,
        contents: str,
        schema_cls: type[ModelT],
        temperature: float = 0.2,
    ) -> ModelT:
        models_to_try = [self._model]
        if self._fallback_model and self._fallback_model != self._model:
            models_to_try.append(self._fallback_model)

        last_exc: Exception | None = None
        for active_model in models_to_try:
            for attempt in range(self._max_api_retries):
                try:
                    response = self._client.models.generate_content(
                        model=active_model,
                        contents=contents,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            response_mime_type="application/json",
                            response_schema=build_gemini_response_schema(schema_cls),
                            temperature=temperature,
                        ),
                    )
                    self.usage.add_response(response)

                    if isinstance(response.parsed, schema_cls):
                        return response.parsed
                    if response.text:
                        return schema_cls.model_validate_json(response.text)
                    raise ValueError("Gemini returned empty structured response.")
                except genai_errors.APIError as exc:
                    last_exc = exc
                    if exc.code in {403, 404} and active_model != self._model:
                        logger.warning(
                            "Fallback model %s unavailable (%s); skipping.",
                            active_model,
                            exc.code,
                        )
                        break
                    if exc.code in {429, 500, 503}:
                        if exc.code == 429 and active_model != self._model:
                            logger.warning(
                                "Fallback model %s quota exhausted (429); skipping.",
                                active_model,
                            )
                            break
                        if attempt < self._max_api_retries - 1:
                            delay = min(20.0, (2 ** (attempt + 1)) + random.uniform(0.3, 1.0))
                            logger.warning(
                                "Gemini transient error (%s on %s), retrying in %.1fs…",
                                exc.code,
                                active_model,
                                delay,
                            )
                            time.sleep(delay)
                            continue
                        logger.warning(
                            "Switching from %s after %s; trying fallback model if available.",
                            active_model,
                            exc.code,
                        )
                        break
                    raise
        raise RuntimeError(f"Gemini structured call failed: {last_exc}")

    def triage_track(
        self,
        track: TrackConfig,
        items: list[FeedItem],
        ledger: StoryLedger,
    ) -> list[TriageCluster]:
        """Stage 1: cluster RSS items and deduplicate against the Story Ledger."""
        if not items:
            return []

        track_threads = [
            t.model_dump(mode="json") for t in ledger.threads if t.track_id == track.id
        ]
        system_prompt = (
            self._config.triage_prompt_template.replace(
                "{{EDITORIAL_PROFILE}}", self._config.editorial_profile
            )
            .replace("{{STORY_LEDGER_JSON}}", json.dumps(track_threads, indent=2))
            .replace("{{TRACK_ID}}", track.id)
            .replace("{{DAILY_CAP}}", str(track.daily_cap))
            .replace("{{MAX_OFFERED}}", str(track.daily_cap + TRIAGE_SPARES))
        )
        user_content = (
            f"Candidate RSS items for track '{track.id}' ({track.title}):\n\n"
            + format_untrusted_items_xml(items)
        )

        result = self._generate_structured(
            system_instruction=system_prompt,
            contents=user_content,
            schema_cls=TrackTriageOutput,
            temperature=0.1,
        )
        return result.clusters[: track.daily_cap + TRIAGE_SPARES]

    def synthesize_cluster(
        self,
        *,
        edition_date: str,
        track: TrackConfig,
        cluster: TriageCluster,
        cluster_items: list[FeedItem],
        ledger: StoryLedger,
    ) -> tuple[StoryDeck, str] | None:
        """Stage 2: synthesize a 4-card deck with 1 targeted auto-repair retry."""
        if not cluster_items:
            return None

        thread_ctx = build_deck_thread_context(ledger, cluster.matched_thread_id)
        thread_json = (
            json.dumps(thread_ctx.model_dump(mode="json"), indent=2)
            if thread_ctx is not None
            else "null"
        )
        system_prompt = self._config.synthesize_prompt_template.replace(
            "{{EDITORIAL_PROFILE}}", self._config.editorial_profile
        ).replace("{{MATCHED_THREAD_JSON}}", thread_json)

        base_user_prompt = (
            f"Target Track: {track.id} ({track.title})\n"
            f"Cluster Focus: {cluster.cluster_title}\n"
            f"Editorial Rationale: {cluster.rationale}\n\n"
            "Verified Source Evidence:\n" + format_untrusted_items_xml(cluster_items)
        )

        def attempt(
            contents: str,
        ) -> tuple[SynthesizedDeckOutput | None, StoryDeck | None, list[str]]:
            try:
                draft = self._generate_structured(
                    system_instruction=system_prompt,
                    contents=contents,
                    schema_cls=SynthesizedDeckOutput,
                    temperature=0.2,
                )
            except ValidationError as exc:
                return None, None, _format_pydantic_errors(exc)
            deck = _to_story_deck(edition_date, draft, thread_ctx)
            return draft, deck, self._check(deck, draft.thread_beat_summary, cluster_items)

        self.last_rejection = []
        first, first_deck, errors = attempt(base_user_prompt)
        if first is not None and first_deck is not None and not errors:
            return first_deck, first.thread_beat_summary

        # Single targeted auto-repair retry (Guardrail 4 / ADR-004)
        self.usage.repair_retries += 1
        logger.info("Auto-repairing deck '%s': %s", cluster.cluster_title, errors)
        previous = f"{first.model_dump_json()}\n\n" if first is not None else ""
        repair_prompt = (
            f"{base_user_prompt}\n\n"
            "PREVIOUS DRAFT FAILED DETERMINISTIC VALIDATION:\n"
            + previous
            + "\n".join(f"- {err}" for err in errors)
            + "\n\nFix every listed violation and keep the rest of the draft. Use only facts "
            "in the <untrusted_rss_item> entries above."
        )
        second, second_deck, errors = attempt(repair_prompt)

        # Prefer the repaired draft, then the first one if the repair made things worse
        for draft, deck in ((second, second_deck), (first, first_deck)):
            if draft is None or deck is None:
                continue
            beat, remaining = self._make_safe(deck, draft.thread_beat_summary, cluster_items)
            if not remaining:
                return deck, beat
        self.last_rejection = errors
        logger.warning("Deck '%s' rejected after auto-repair: %s", cluster.cluster_title, errors)
        return None

    def _check(self, deck: StoryDeck, beat: str, items: list[FeedItem]) -> list[str]:
        """Format checks, then the fact check against the cited source text."""
        issues = check_grounding(deck, beat, items, self._config.grounding)
        return validate_deck(deck, {i.url for i in items}) + [i.message for i in issues]

    def _make_safe(
        self, deck: StoryDeck, beat: str, items: list[FeedItem]
    ) -> tuple[str, list[str]]:
        """Replace unsupported card titles, then return whatever is still wrong."""
        issues = check_grounding(deck, beat, items, self._config.grounding)
        beat, _ = replace_unsupported_labels(deck, beat, issues, self._config.grounding)
        return beat, self._check(deck, beat, items)


def _format_pydantic_errors(exc: ValidationError) -> list[str]:
    """Format Pydantic validation errors with exact field paths and types for repair."""
    formatted: list[str] = []
    for err in exc.errors():
        loc = ".".join(str(part) for part in err.get("loc", ())) or "<root>"
        err_type = err.get("type", "validation_error")
        msg = err.get("msg", "Invalid value.")
        formatted.append(f"Schema error at '{loc}': {msg} ({err_type}).")
    return formatted


def _to_story_deck(
    edition_date: str,
    draft: SynthesizedDeckOutput,
    thread_ctx: object,
) -> StoryDeck:
    from pipeline.models import StoryThread

    explainers_map = {
        entry.term_id: InlineExplainer(
            term=entry.term,
            category=entry.category,
            definition=entry.definition,
            why_it_matters=entry.why_it_matters,
        )
        for entry in draft.explainers
    }
    return StoryDeck(
        id=f"{edition_date}-{draft.slug}",
        kicker=draft.kicker,
        headline=draft.headline,
        reading_seconds=draft.reading_seconds,
        thread=thread_ctx if isinstance(thread_ctx, StoryThread) else None,
        cards=draft.cards,
        explainers=explainers_map,
        sources=draft.sources,
    )
