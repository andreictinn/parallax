"""Export and verify `schemas/edition.v1.json` from `pipeline/models.py`."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from pipeline.models import ParallaxDailyEdition

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "schemas" / "edition.v1.json"


def build_schema_dict() -> dict[str, Any]:
    """Generate the canonical Draft 2020-12 JSON Schema for ParallaxDailyEdition."""
    schema = ParallaxDailyEdition.model_json_schema()
    ordered: dict[str, Any] = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://parallax.local/schemas/edition.v1.json",
        "title": "ParallaxDailyEdition",
        "description": (
            "Versioned contract between the Parallax Python synthesis pipeline "
            "and the offline-first Android WebAPK client."
        ),
    }
    ordered.update(schema)
    return ordered


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Export or verify schemas/edition.v1.json against pipeline.models."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Exit non-zero if schemas/edition.v1.json differs from pipeline.models.",
    )
    args = parser.parse_args(argv)

    rendered = json.dumps(build_schema_dict(), indent=2) + "\n"

    if args.check:
        if not SCHEMA_PATH.exists():
            print(f"ERROR: Missing schema file at {SCHEMA_PATH}", file=sys.stderr)
            return 1
        current = SCHEMA_PATH.read_text(encoding="utf-8")
        if current != rendered:
            print(
                "ERROR: schemas/edition.v1.json is out of sync with pipeline/models.py. "
                "Run `uv run python -m pipeline.export_schema`.",
                file=sys.stderr,
            )
            return 1
        print("OK: schemas/edition.v1.json matches pipeline/models.py.")
        return 0

    SCHEMA_PATH.parent.mkdir(parents=True, exist_ok=True)
    SCHEMA_PATH.write_text(rendered, encoding="utf-8")
    print(f"Exported {SCHEMA_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
