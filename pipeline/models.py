"""Contract-First Pydantic v2 models for Parallax.

This module is the Python Single Source of Truth for `schemas/edition.v1.json`,
matching `web/src/types/edition.ts`, as well as internal pipeline and Gemini
structured-output schemas.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

TrackId = Literal[
    "core-geopolitics",
    "enterprise-ai",
    "uk-northwest-money",
    "macro-energy-climate",
    "frontier-science",
    "pc-film-sff",
]
TrackLayer = Literal["push", "pull"]
CardSlot = Literal["signal", "context", "ripples", "watch_next"]

ISO_DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"
HTTPS_URL_PATTERN = r"^https://"


class SourceCitation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outlet: str = Field(min_length=1)
    title: str = Field(min_length=1)
    url: str = Field(pattern=HTTPS_URL_PATTERN)
    published_at: str | None = None


class StoryThreadBeat(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str = Field(pattern=ISO_DATE_PATTERN)
    summary: str = Field(min_length=1)


class StoryThread(BaseModel):
    model_config = ConfigDict(extra="forbid")

    thread_id: str = Field(min_length=1)
    thread_title: str = Field(min_length=1)
    prior_beats: list[StoryThreadBeat] = Field(min_length=1)


class InlineExplainer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    term: str = Field(min_length=1)
    category: str = Field(min_length=1)
    definition: str = Field(min_length=1)
    why_it_matters: str = Field(min_length=1)


class DeckCard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slot: CardSlot
    label: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=100)
    body: str = Field(
        min_length=1,
        description=(
            "Concise narrative paragraph supporting {{term_id|Display Text}} inline tokens."
        ),
    )
    bullets: list[str] = Field(
        default_factory=list,
        max_length=4,
        description=(
            "Optional crisp bullet points supporting {{term_id|Display Text}} inline tokens."
        ),
    )


class StoryDeck(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    kicker: str = Field(
        min_length=1,
        max_length=48,
        description="Short geographic or sub-domain tag (e.g. 'BLACK SEA · DETERRENCE').",
    )
    headline: str = Field(min_length=1, max_length=120)
    reading_seconds: int = Field(ge=20, le=120)
    thread: StoryThread | None = None
    cards: list[DeckCard] = Field(
        min_length=4,
        max_length=4,
        description=(
            "Strictly 4 swipeable microlearning cards: signal, context, ripples, watch_next."
        ),
    )
    explainers: dict[str, InlineExplainer] = Field(
        default_factory=dict,
        description=(
            "Lookup map keyed by term_id for every {{term_id|Display Text}} token used in cards."
        ),
    )
    sources: list[SourceCitation] = Field(min_length=1)
    single_source: bool | None = Field(
        default=None,
        description=(
            "True if every cited source belongs to one publisher. "
            "None in editions made before this was measured."
        ),
    )


class Track(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: TrackId
    title: str = Field(min_length=1)
    layer: TrackLayer
    daily_cap: int = Field(ge=1, le=5)
    decks: list[StoryDeck] = Field(default_factory=list)


class ParallaxDailyEdition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"] = Field(
        default="1.0",
        description="Contract version for backwards-compatible offline cache parsing.",
    )
    edition_date: str = Field(
        pattern=ISO_DATE_PATTERN,
        description="ISO calendar date (YYYY-MM-DD) in Europe/London time.",
    )
    generated_at: str = Field(min_length=1)
    edition_summary: str = Field(
        min_length=1,
        max_length=240,
        description="One-sentence editorial orientation line for today's briefing.",
    )
    tracks: list[Track] = Field(min_length=1, max_length=8)


# --- Index & Story Ledger Models ---


class EditionIndexEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str = Field(pattern=ISO_DATE_PATTERN)
    summary: str = Field(min_length=1)
    deck_count: int = Field(ge=0)
    core_count: int = Field(ge=0)


class EditionIndex(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"] = "1.0"
    updated_at: str = Field(min_length=1)
    latest_date: str | None = None
    editions: list[EditionIndexEntry] = Field(default_factory=list)


class LedgerThread(BaseModel):
    model_config = ConfigDict(extra="forbid")

    thread_id: str = Field(min_length=1)
    thread_title: str = Field(min_length=1)
    track_id: TrackId
    last_updated: str = Field(pattern=ISO_DATE_PATTERN)
    beats: list[StoryThreadBeat] = Field(default_factory=list)


class CoveredSource(BaseModel):
    """A source link used by a published story, so the story is not repeated."""

    model_config = ConfigDict(extra="forbid")

    url: str = Field(pattern=HTTPS_URL_PATTERN)
    date: str = Field(pattern=ISO_DATE_PATTERN)
    facts: list[str] | None = Field(
        default=None,
        description="Figures, dates and names seen in the source text; None if unknown.",
    )


class StoryLedger(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"] = "1.0"
    updated_at: str = Field(min_length=1)
    threads: list[LedgerThread] = Field(default_factory=list)
    covered_sources: list[CoveredSource] = Field(default_factory=list)


# --- Internal Ingestion & Gemini Structured Output Models ---


class FeedItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_id: str
    track_id: TrackId
    outlet: str
    title: str
    summary: str
    url: str
    published_at: str | None = None


class TriageCluster(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cluster_title: str = Field(min_length=1, max_length=140)
    item_ids: list[str] = Field(min_length=1)
    matched_thread_id: str | None = None
    new_thread_title: str | None = None
    rationale: str = Field(min_length=1)


class TrackTriageOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    clusters: list[TriageCluster] = Field(default_factory=list)


class ExplainerEntryOutput(BaseModel):
    """List-friendly explainer representation for Gemini constrained decoding."""

    model_config = ConfigDict(extra="forbid")

    term_id: str = Field(pattern=r"^[a-z0-9_]+$")
    term: str = Field(min_length=1)
    category: str = Field(min_length=1)
    definition: str = Field(min_length=1)
    why_it_matters: str = Field(min_length=1)


class SynthesizedDeckOutput(BaseModel):
    """Gemini Stage-2 structured output schema."""

    model_config = ConfigDict(extra="forbid")

    slug: str = Field(pattern=r"^[a-z0-9-]+$", max_length=60)
    kicker: str = Field(min_length=1, max_length=48)
    headline: str = Field(min_length=1, max_length=120)
    reading_seconds: int = Field(ge=20, le=120)
    cards: list[DeckCard] = Field(min_length=4, max_length=4)
    explainers: list[ExplainerEntryOutput] = Field(default_factory=list)
    sources: list[SourceCitation] = Field(min_length=1)
    thread_beat_summary: str = Field(
        min_length=1,
        max_length=240,
        description="One-sentence factual beat summary for story_ledger.json.",
    )


# --- v2.0 Evergreen Microlearning Module Contract (`schemas/modules.v1.json`) ---

PillarId = Literal[
    "history-power",
    "human-nature-eq",
    "mental-models",
    "plain-english-tech",
    "science-craft-wonder",
]
ModuleDepth = Literal["101", "practitioner"]
ModuleStatus = Literal["available", "queued"]


class ModuleCard(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = Field(min_length=1, max_length=40)
    title: str = Field(min_length=1, max_length=100)
    body: str = Field(
        min_length=1,
        description=(
            "Warm, concise narrative paragraph (~60 words) supporting "
            "{{term_id|Display Text}} inline tokens."
        ),
    )
    bullets: list[str] = Field(
        default_factory=list,
        max_length=4,
        description=(
            "Optional crisp bullet takeaways supporting {{term_id|Display Text}} inline tokens."
        ),
    )


class RecallQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[a-z0-9-]+$", max_length=80)
    question: str = Field(min_length=1, max_length=220)
    answer: str = Field(min_length=1, max_length=360)


class MicrolearningModule(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"] = Field(
        default="1.0",
        description="Contract version for offline microlearning module parsing.",
    )
    id: str = Field(pattern=r"^[a-z0-9-]+$", max_length=80)
    pillar_id: PillarId
    pillar_title: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=120)
    learning_goal: str = Field(min_length=1, max_length=240)
    depth: ModuleDepth
    estimated_minutes: int = Field(ge=2, le=8)
    generated_at: str = Field(min_length=1)
    cards: list[ModuleCard] = Field(
        min_length=4,
        max_length=6,
        description="4 to 6 swipeable teaching cards (~60 words per card).",
    )
    explainers: dict[str, InlineExplainer] = Field(
        default_factory=dict,
        description=(
            "Lookup map keyed by term_id for every {{term_id|Display Text}} token used in cards."
        ),
    )
    recall_questions: list[RecallQuestion] = Field(
        min_length=1,
        max_length=2,
        description="1 to 2 active-recall checks scheduled locally via ts-fsrs.",
    )


class ModuleManifestEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[a-z0-9-]+$", max_length=80)
    pillar_id: PillarId
    pillar_title: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=120)
    learning_goal: str = Field(min_length=1, max_length=240)
    depth: ModuleDepth
    estimated_minutes: int = Field(ge=2, le=8)
    status: ModuleStatus
    card_count: int = Field(ge=0, le=6)
    recall_count: int = Field(ge=0, le=2)


class ModulesManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"] = "1.0"
    updated_at: str = Field(min_length=1)
    modules: list[ModuleManifestEntry] = Field(default_factory=list)
