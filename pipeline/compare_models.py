"""Compare Gemini models on the same saved articles, without touching live data.

    python -m pipeline.compare_models --save
    python -m pipeline.compare_models gemini-3.5-flash-lite gemini-3.8-flash

Everything is written to tmp/compare/, which Git ignores. The samples hold
publishers' text, so they must never be committed to this public repository.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import sys
from datetime import UTC, datetime
from pathlib import Path

from pipeline.config_loader import REPO_ROOT, load_pipeline_config
from pipeline.ingest import fetch_track_items
from pipeline.models import FeedItem
from pipeline.run_daily import run_pipeline

OUTPUT_DIR = REPO_ROOT / "tmp" / "compare"


async def save_samples(path: Path) -> int:
    """Fetch every feed once and save the cleaned articles."""
    settings = load_pipeline_config().sources
    results = await asyncio.gather(
        *[
            fetch_track_items(track, settings.edition_settings.lookback_hours)
            for track in settings.tracks
        ]
    )
    samples = {
        track.id: [item.model_dump(mode="json") for item in items]
        for track, (items, _) in zip(settings.tracks, results, strict=True)
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(samples, ensure_ascii=False, indent=1), encoding="utf-8")
    total = sum(len(items) for items in samples.values())
    print(f"Saved {total} articles to {path}")
    return 0 if total else 1


def compare(models: list[str], samples_path: Path, edition_date: str) -> int:
    """Make the same edition with each model. Fallback is off, so results never mix."""
    raw = json.loads(samples_path.read_text(encoding="utf-8"))
    samples = {
        track: [FeedItem.model_validate(item) for item in items] for track, items in raw.items()
    }
    failures = 0
    for model in models:
        print(f"\n===== {model} =====")
        failures += asyncio.run(
            run_pipeline(
                edition_date=edition_date,
                dry_run=True,
                model=model,
                fallback_model="",
                samples=samples,
                staging_dir=OUTPUT_DIR / model,
            )
        )
    return 1 if failures else 0


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description="Compare Gemini models on saved articles.")
    parser.add_argument("models", nargs="*", help="Gemini model IDs.")
    parser.add_argument("--save", action="store_true", help="Fetch and save fresh articles.")
    parser.add_argument("--date", default=datetime.now(UTC).strftime("%Y-%m-%d"))
    args = parser.parse_args(argv)
    samples_path = OUTPUT_DIR / "samples.json"
    if args.save and asyncio.run(save_samples(samples_path)) != 0:
        return 1
    return compare(args.models, samples_path, args.date) if args.models else 0


if __name__ == "__main__":
    sys.exit(main())
