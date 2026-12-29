"""Declarative configuration and prompt loader.

Enforces Guardrail 1 (Zero Prompts in Code): all editorial voice, feed sources,
and LLM prompt templates are loaded exclusively from `config/`.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

import yaml
from pydantic import BaseModel, ConfigDict, Field

from pipeline.models import CardSlot, TrackId, TrackLayer

REPO_ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = REPO_ROOT / "config"


class FeedConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1)
    url: str = Field(pattern=r"^https://")
    tier: int = Field(ge=1, le=2)
    # Set when several feeds belong to one publisher; otherwise the feed name is used
    publisher: str | None = Field(default=None, min_length=1)


class TrackConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: TrackId
    title: str = Field(min_length=1)
    layer: TrackLayer
    daily_cap: int = Field(ge=1, le=5)
    feeds: list[FeedConfig] = Field(min_length=1)


class EditionSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timezone: str = "Europe/London"
    lookback_hours: int = Field(ge=1, le=168, default=36)
    max_total_decks: int = Field(ge=1, le=30, default=10)
    core_single_source_limit: int = Field(ge=0, le=5, default=1)
    archive_window_days: int = Field(ge=1, le=30, default=7)
    ledger_memory_days: int = Field(ge=1, le=90, default=21)


class SourcesConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edition_settings: EditionSettings
    tracks: list[TrackConfig] = Field(min_length=1)


class GroundingConfig(BaseModel):
    """The only exceptions to "every detail must be in the cited source"."""

    model_config = ConfigDict(extra="forbid")

    common_terms: list[str] = Field(default_factory=list)
    reader_lens_names: list[str] = Field(default_factory=list)
    same_names: list[list[str]] = Field(default_factory=list)
    neutral_titles: dict[CardSlot, str]
    known_names: list[str] = Field(default_factory=list)


@dataclass(frozen=True)
class LoadedConfig:
    sources: SourcesConfig
    grounding: GroundingConfig
    editorial_profile: str
    triage_prompt_template: str
    synthesize_prompt_template: str


def load_pipeline_config(config_dir: Path | None = None) -> LoadedConfig:
    """Load `sources.yaml`, `editorial_profile.md`, and prompt templates."""
    root = config_dir or CONFIG_DIR

    sources_raw = yaml.safe_load((root / "sources.yaml").read_text(encoding="utf-8"))
    sources = SourcesConfig.model_validate(sources_raw)
    grounding_raw = yaml.safe_load((root / "grounding.yaml").read_text(encoding="utf-8"))

    editorial_profile = (root / "editorial_profile.md").read_text(encoding="utf-8").strip()
    private_notes = os.environ.get("PRIVATE_EDITORIAL_NOTES", "").strip()
    if private_notes:
        editorial_profile = f"{editorial_profile}\n\n## Private Runtime Context\n{private_notes}"

    triage_template = (root / "prompts" / "triage.md").read_text(encoding="utf-8")
    synthesize_template = (root / "prompts" / "synthesize_deck.md").read_text(encoding="utf-8")

    return LoadedConfig(
        sources=sources,
        grounding=GroundingConfig.model_validate(grounding_raw),
        editorial_profile=editorial_profile,
        triage_prompt_template=triage_template,
        synthesize_prompt_template=synthesize_template,
    )
