"""Daily batch orchestrator for Parallax (runs the evening before, UK time)."""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field

from pipeline.config_loader import REPO_ROOT, LoadedConfig, load_pipeline_config
from pipeline.ingest import FeedHealth, fetch_track_items, select_triage_candidates
from pipeline.ledger import (
    forget_edition,
    load_story_ledger,
    new_facts_since_covered,
    prune_ledger,
    record_beat_in_ledger,
    record_covered_sources,
    seed_covered_sources,
    split_repeated_items,
)
from pipeline.models import (
    EditionIndex,
    EditionIndexEntry,
    FeedItem,
    ParallaxDailyEdition,
    StoryDeck,
    StoryLedger,
    Track,
)
from pipeline.source_bar import core_objection, label_deck_sources, measure_sources
from pipeline.synthesizer import DEFAULT_MODEL, FALLBACK_MODEL, GeminiSynthesizer

logger = logging.getLogger(__name__)

DATA_DIR = REPO_ROOT / "data"
EDITIONS_DIR = DATA_DIR / "editions"
TMP_DIR = REPO_ROOT / "tmp"


class EditionSummaryOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edition_summary: str = Field(min_length=1, max_length=240)


def _load_dotenv_if_present(env_path: Path) -> None:
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


def resolve_edition_date(uk_now: datetime) -> str:
    """The edition being made: tomorrow's from noon onwards, otherwise today's.

    An evening run that GitHub delays past midnight therefore keeps the right date.
    """
    day = uk_now + timedelta(days=1) if uk_now.hour >= 12 else uk_now
    return day.strftime("%Y-%m-%d")


def _build_fallback_summary(tracks: list[Track]) -> str:
    headlines = [deck.headline for track in tracks for deck in track.decks[:1]]
    if not headlines:
        return "Quiet intelligence day across monitored feeds."
    joined = "; ".join(headlines[:3])
    return joined[:237].rstrip() + "…" if len(joined) > 240 else joined


def update_edition_index(
    editions_dir: Path,
    new_edition: ParallaxDailyEdition,
    archive_window_days: int,
) -> EditionIndex:
    """Update `data/editions/index.json` and prune stale edition files."""
    index_path = editions_dir / "index.json"
    if index_path.exists():
        index = EditionIndex.model_validate_json(index_path.read_text(encoding="utf-8"))
    else:
        index = EditionIndex(
            updated_at=new_edition.generated_at,
            editions=[],
        )

    deck_count = sum(len(t.decks) for t in new_edition.tracks)
    core_count = sum(len(t.decks) for t in new_edition.tracks if t.id == "core-geopolitics")
    entry = EditionIndexEntry(
        date=new_edition.edition_date,
        summary=new_edition.edition_summary,
        deck_count=deck_count,
        core_count=core_count,
    )

    filtered = [e for e in index.editions if e.date != new_edition.edition_date]
    filtered.append(entry)
    filtered.sort(key=lambda e: e.date, reverse=True)
    kept = filtered[:archive_window_days]
    kept_dates = {e.date for e in kept}

    # Prune old YYYY-MM-DD.json files outside the rolling window
    for file_path in editions_dir.glob("????-??-??.json"):
        if file_path.stem not in kept_dates:
            file_path.unlink(missing_ok=True)

    updated = EditionIndex(
        updated_at=new_edition.generated_at,
        latest_date=kept[0].date if kept else None,
        editions=kept,
    )
    index_path.write_text(
        json.dumps(updated.model_dump(mode="json"), indent=2) + "\n",
        encoding="utf-8",
    )
    return updated


def seed_ledger_from_editions(ledger: StoryLedger, editions_dir: Path, target_date: str) -> None:
    """Remember links from saved earlier editions that the ledger does not know about."""
    for path in sorted(editions_dir.glob("????-??-??.json")):
        if path.stem >= target_date:
            continue
        edition = ParallaxDailyEdition.model_validate_json(path.read_text(encoding="utf-8"))
        urls = [s.url for t in edition.tracks for d in t.decks for s in d.sources]
        seed_covered_sources(ledger, edition.edition_date, urls)


@dataclass
class TrackDiagnostics:
    track_id: str
    title: str
    daily_cap: int
    ingested: int = 0
    healthy_feeds: int = 0
    total_feeds: int = 0
    triaged: int = 0
    published: int = 0
    dropped_unmatched_refs: int = 0
    dropped_validation: int = 0
    dropped_errors: int = 0
    dropped_sourcing: int = 0
    notes: list[str] = field(default_factory=list)


def format_job_summary(
    *,
    edition: ParallaxDailyEdition,
    health_reports: list[FeedHealth],
    synthesizer: GeminiSynthesizer,
    duration_seconds: float,
    track_stats: list[TrackDiagnostics] | None = None,
) -> str:
    """Generate a Markdown Job Summary for GitHub Actions observability."""
    ok_feeds = sum(1 for h in health_reports if h.ok)
    degraded = [h for h in health_reports if not h.ok]
    total_decks = sum(len(t.decks) for t in edition.tracks)

    lines = [
        f"## Parallax Daily Briefing — `{edition.edition_date}`",
        "",
        f"- **Decks Published:** {total_decks}",
        f"- **Feeds Healthy:** {ok_feeds} / {len(health_reports)}",
        f"- **Gemini API Calls:** {synthesizer.usage.api_calls} "
        f"(repair retries: {synthesizer.usage.repair_retries})",
        f"- **Tokens:** {synthesizer.usage.prompt_tokens:,} in / "
        f"{synthesizer.usage.output_tokens:,} out",
        f"- **Duration:** {duration_seconds:.1f}s",
        "",
    ]
    if track_stats:
        lines.extend(
            [
                "| Track | Decks | Ingested | Triaged | Feeds | Drops |",
                "| :--- | :---: | :---: | :---: | :---: | :---: |",
            ]
        )
        for st in track_stats:
            drops = (
                st.dropped_unmatched_refs
                + st.dropped_validation
                + st.dropped_errors
                + st.dropped_sourcing
            )
            lines.append(
                f"| {st.title} | {st.published} / {st.daily_cap} | {st.ingested} | "
                f"{st.triaged} | {st.healthy_feeds}/{st.total_feeds} | {drops} |"
            )
        notes = [(st.track_id, note) for st in track_stats for note in st.notes]
        if notes:
            lines.extend(["", "### Track Skip Reasons"])
            for tid, note in notes:
                lines.append(f"- `{tid}`: {note}")
    else:
        lines.extend(
            [
                "| Track | Decks |",
                "| :--- | :---: |",
            ]
        )
        for track in edition.tracks:
            lines.append(f"| {track.title} | {len(track.decks)} / {track.daily_cap} |")

    if degraded:
        lines.extend(["", "### Degraded Feeds (Isolated & Skipped)"])
        for h in degraded:
            lines.append(f"- `{h.outlet}` ({h.url}): {h.error}")

    return "\n".join(lines) + "\n"


async def run_pipeline(
    *,
    edition_date: str | None = None,
    dry_run: bool = False,
    model: str = DEFAULT_MODEL,
    skip_if_exists: bool = False,
    fallback_model: str = FALLBACK_MODEL,
    samples: dict[str, list[FeedItem]] | None = None,
    staging_dir: Path | None = None,
) -> int:
    """Make one edition. `samples` replaces the live feeds when comparing models."""
    started = time.monotonic()
    _load_dotenv_if_present(REPO_ROOT / ".env")
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        logger.error("GEMINI_API_KEY is not set.")
        return 1

    config: LoadedConfig = load_pipeline_config()
    target_date = edition_date or resolve_edition_date(
        datetime.now(ZoneInfo(config.sources.edition_settings.timezone))
    )
    if skip_if_exists and (EDITIONS_DIR / f"{target_date}.json").exists():
        logger.info("Edition %s already exists; nothing to do.", target_date)
        return 0
    logger.info("Making the edition for %s.", target_date)

    ledger_path = DATA_DIR / "story_ledger.json"
    ledger = prune_ledger(
        load_story_ledger(ledger_path),
        reference_date=target_date,
        memory_days=config.sources.edition_settings.ledger_memory_days,
    )
    forget_edition(ledger, target_date)
    seed_ledger_from_editions(ledger, EDITIONS_DIR, target_date)
    covered_today: list[FeedItem] = []

    synthesizer = GeminiSynthesizer(
        api_key=api_key, config=config, model=model, fallback_model=fallback_model
    )

    # 1. Concurrent RSS ingestion per track
    ingest_results: list[tuple[list[FeedItem], list[FeedHealth]]]
    if samples is not None:
        ingest_results = [(list(samples.get(t.id, [])), []) for t in config.sources.tracks]
    else:
        ingest_results = await asyncio.gather(
            *[
                fetch_track_items(
                    track,
                    lookback_hours=config.sources.edition_settings.lookback_hours,
                )
                for track in config.sources.tracks
            ]
        )

    all_health: list[FeedHealth] = []
    published_tracks: list[Track] = []
    track_stats: list[TrackDiagnostics] = []
    remaining_budget = config.sources.edition_settings.max_total_decks
    core_exceptions_left = config.sources.edition_settings.core_single_source_limit

    for position, (track_cfg, (items, health)) in enumerate(
        zip(config.sources.tracks, ingest_results, strict=True)
    ):
        # Keep one place for each later track that has articles, so early tracks
        # cannot use up the whole edition on a busy day
        reserved = sum(1 for later_items, _ in ingest_results[position + 1 :] if later_items)
        track_limit = min(track_cfg.daily_cap, max(0, remaining_budget - reserved))
        all_health.extend(health)
        healthy_feeds = sum(1 for h in health if h.ok)
        stats = TrackDiagnostics(
            track_id=track_cfg.id,
            title=track_cfg.title,
            daily_cap=track_cfg.daily_cap,
            ingested=len(items),
            healthy_feeds=healthy_feeds,
            total_feeds=len(health),
        )
        logger.info(
            "Track '%s': %d candidate items ingested (%d/%d feeds healthy).",
            track_cfg.id,
            len(items),
            healthy_feeds,
            len(health),
        )
        # Repeats are removed here in code, so neither AI stage can choose them
        items, repeated = split_repeated_items(items, ledger, target_date)
        if repeated:
            stats.notes.append(f"{len(repeated)} already-covered article(s) removed.")
        for item in items:
            if new_facts := new_facts_since_covered(item, ledger, target_date):
                stats.notes.append(f"Updated article allowed again: {item.url} ({new_facts[:5]}).")

        item_by_id: dict[str, FeedItem] = {item.item_id: item for item in items}
        item_by_url: dict[str, FeedItem] = {item.url: item for item in items}

        triage_items = select_triage_candidates(items, track_cfg)
        if len(triage_items) < len(items):
            logger.info(
                "Track '%s': capped Stage 1 candidates from %d to %d for context efficiency.",
                track_cfg.id,
                len(items),
                len(triage_items),
            )
            stats.notes.append(
                f"Stage 1 candidates capped from {len(items)} to {len(triage_items)} "
                "(tier-1 & outlet diversity)."
            )

        try:
            clusters = synthesizer.triage_track(track_cfg, triage_items, ledger)
            if items and not clusters:
                stats.notes.append(f"Stage 1 triage returned 0 clusters from {len(items)} items.")
        except Exception as exc:
            logger.warning(
                "Skipping track '%s' after Stage 1 triage failure: %s",
                track_cfg.id,
                exc,
            )
            stats.notes.append(f"Stage 1 triage failed: {exc}")
            clusters = []

        stats.triaged = len(clusters)

        logger.info(
            "Track '%s': Stage 1 selected %d cluster(s).",
            track_cfg.id,
            len(clusters),
        )
        decks: list[StoryDeck] = []

        for tried, cluster in enumerate(clusters):
            if len(decks) >= track_limit:
                stats.notes.append(
                    f"{len(clusters) - tried} selected story(ies) over the story limit."
                )
                break
            cluster_items: list[FeedItem] = []
            seen_cluster_ids: set[str] = set()
            for raw_ref in cluster.item_ids:
                matched = item_by_id.get(raw_ref) or item_by_url.get(raw_ref)
                if matched is not None and matched.item_id not in seen_cluster_ids:
                    seen_cluster_ids.add(matched.item_id)
                    cluster_items.append(matched)

            if not cluster_items:
                stats.dropped_unmatched_refs += 1
                stats.notes.append(
                    f"Cluster '{cluster.cluster_title}' dropped: unmatched item refs "
                    f"{cluster.item_ids}."
                )
                logger.warning(
                    "Skipping cluster '%s' in track '%s': 0 matched items for refs %s.",
                    cluster.cluster_title,
                    track_cfg.id,
                    cluster.item_ids,
                )
                continue

            # Check before writing the story, to avoid a wasted AI call
            is_core = track_cfg.layer == "push"
            strength = measure_sources(cluster_items, track_cfg)
            if is_core and (reason := core_objection(strength, core_exceptions_left)):
                stats.dropped_sourcing += 1
                stats.notes.append(f"'{cluster.cluster_title}' left out of Core: {reason}.")
                continue
            try:
                synthesized = synthesizer.synthesize_cluster(
                    edition_date=target_date,
                    track=track_cfg,
                    cluster=cluster,
                    cluster_items=cluster_items,
                    ledger=ledger,
                )
            except Exception as exc:
                stats.dropped_errors += 1
                stats.notes.append(f"Cluster '{cluster.cluster_title}' synthesis error: {exc}")
                logger.warning(
                    "Skipping cluster '%s' after synthesis failure: %s",
                    cluster.cluster_title,
                    exc,
                )
                continue
            if synthesized is None:
                stats.dropped_validation += 1
                stats.notes.append(
                    f"Cluster '{cluster.cluster_title}' rejected by validation after auto-repair: "
                    f"{' '.join(synthesizer.last_rejection)[:400]}"
                )
                continue
            deck, beat_summary = synthesized

            # Check again, because the story may cite fewer sources than it was given
            strength = label_deck_sources(deck, cluster_items, track_cfg)
            if is_core and (reason := core_objection(strength, core_exceptions_left)):
                stats.dropped_sourcing += 1
                stats.notes.append(f"'{cluster.cluster_title}' left out of Core: {reason}.")
                continue
            if is_core and strength.is_single:
                core_exceptions_left -= 1
            decks.append(deck)
            covered_today.extend(cluster_items)
            remaining_budget -= 1

            record_beat_in_ledger(
                ledger,
                edition_date=target_date,
                track_id=track_cfg.id,
                beat_summary=beat_summary,
                matched_thread_id=cluster.matched_thread_id,
                new_thread_title=cluster.new_thread_title,
                fallback_title=cluster.cluster_title,
            )

        stats.published = len(decks)
        track_stats.append(stats)
        published_tracks.append(
            Track(
                id=track_cfg.id,
                title=track_cfg.title,
                layer=track_cfg.layer,
                daily_cap=track_cfg.daily_cap,
                decks=decks,
            )
        )

    total_decks = sum(len(t.decks) for t in published_tracks)
    if total_decks == 0:
        logger.error("Zero valid decks synthesized; aborting publish to protect live edition.")
        for st in track_stats:
            for note in st.notes:
                logger.error("%s: %s", st.track_id, note)
        return 1

    record_covered_sources(ledger, target_date, covered_today)

    edition = ParallaxDailyEdition(
        schema_version="1.0",
        edition_date=target_date,
        generated_at=datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        edition_summary=_build_fallback_summary(published_tracks),
        tracks=published_tracks,
    )

    # Atomic staging in tmp/ before touching data/editions/
    staging = staging_dir or TMP_DIR
    staging.mkdir(parents=True, exist_ok=True)
    staged_path = staging / f"{target_date}.json"
    staged_json = json.dumps(edition.model_dump(mode="json"), indent=2) + "\n"
    staged_path.write_text(staged_json, encoding="utf-8")
    ParallaxDailyEdition.model_validate_json(staged_path.read_text(encoding="utf-8"))

    if not dry_run:
        EDITIONS_DIR.mkdir(parents=True, exist_ok=True)
        final_path = EDITIONS_DIR / f"{target_date}.json"
        final_path.write_text(staged_json, encoding="utf-8")
        update_edition_index(
            EDITIONS_DIR,
            edition,
            archive_window_days=config.sources.edition_settings.archive_window_days,
        )
        ledger_path.write_text(
            json.dumps(ledger.model_dump(mode="json"), indent=2) + "\n",
            encoding="utf-8",
        )

    summary_md = format_job_summary(
        edition=edition,
        health_reports=all_health,
        synthesizer=synthesizer,
        duration_seconds=time.monotonic() - started,
        track_stats=track_stats,
    )
    print(summary_md)
    if staging_dir is not None:
        (staging_dir / "summary.md").write_text(summary_md, encoding="utf-8")

    step_summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if step_summary_path:
        with Path(step_summary_path).open("a", encoding="utf-8") as fh:
            fh.write(summary_md)

    return 0


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description="Run Parallax daily briefing pipeline.")
    parser.add_argument("--date", help="Override edition date (YYYY-MM-DD).", default=None)
    parser.add_argument("--model", help="Gemini model ID.", default=DEFAULT_MODEL)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Stage output in tmp/ without modifying data/.",
    )
    parser.add_argument(
        "--skip-if-exists",
        action="store_true",
        help="Do nothing if this edition was already made (used by the backup run).",
    )
    args = parser.parse_args(argv)
    return asyncio.run(
        run_pipeline(
            edition_date=args.date,
            dry_run=args.dry_run,
            model=args.model,
            skip_if_exists=args.skip_if_exists,
        )
    )


if __name__ == "__main__":
    sys.exit(main())
