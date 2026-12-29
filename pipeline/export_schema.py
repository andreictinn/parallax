"""Export and verify `schemas/edition.v1.json` and `schemas/modules.v1.json`."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from pipeline.models import MicrolearningModule, ParallaxDailyEdition

SCHEMAS_DIR = Path(__file__).resolve().parent.parent / "schemas"
EDITION_SCHEMA_PATH = SCHEMAS_DIR / "edition.v1.json"
MODULES_SCHEMA_PATH = SCHEMAS_DIR / "modules.v1.json"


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


def build_module_schema_dict() -> dict[str, Any]:
    """Generate the canonical Draft 2020-12 JSON Schema for MicrolearningModule."""
    schema = MicrolearningModule.model_json_schema()
    ordered: dict[str, Any] = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://parallax.local/schemas/modules.v1.json",
        "title": "MicrolearningModule",
        "description": (
            "Versioned contract for evergreen microlearning decks and recall checks "
            "between the Parallax Python pipeline and client-side ts-fsrs scheduler."
        ),
    }
    ordered.update(schema)
    return ordered


def _verify_or_write(path: Path, payload: dict[str, Any], check_only: bool) -> bool:
    rendered = json.dumps(payload, indent=2) + "\n"
    if check_only:
        if not path.exists():
            print(f"ERROR: Missing schema file at {path}", file=sys.stderr)
            return False
        current = path.read_text(encoding="utf-8")
        if current != rendered:
            print(
                f"ERROR: {path.name} is out of sync with pipeline/models.py. "
                "Run `uv run python -m pipeline.export_schema`.",
                file=sys.stderr,
            )
            return False
        print(f"OK: {path.name} matches pipeline/models.py.")
        return True

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(rendered, encoding="utf-8")
    print(f"Exported {path}")
    return True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Export or verify JSON schemas against pipeline.models."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Exit non-zero if any schema in schemas/ differs from pipeline.models.",
    )
    args = parser.parse_args(argv)

    ok_edition = _verify_or_write(EDITION_SCHEMA_PATH, build_schema_dict(), args.check)
    ok_modules = _verify_or_write(MODULES_SCHEMA_PATH, build_module_schema_dict(), args.check)
    return 0 if (ok_edition and ok_modules) else 1


if __name__ == "__main__":
    raise SystemExit(main())
