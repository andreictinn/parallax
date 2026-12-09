"""Offline Golden Evaluation Suite for Parallax (`uv run python -m pipeline.eval`)."""

from __future__ import annotations

import argparse
import json
import os
import sys

from pipeline.config_loader import REPO_ROOT, load_pipeline_config
from pipeline.ingest import format_untrusted_items_xml, normalize_https_url, sanitize_untrusted_text
from pipeline.ledger import load_story_ledger
from pipeline.models import FeedItem, StoryDeck, TrackTriageOutput, TriageCluster
from pipeline.synthesizer import DEFAULT_MODEL, GeminiSynthesizer
from pipeline.validators import validate_deck

EVALS_DIR = REPO_ROOT / "evals"
GOLDEN_SNAPSHOT_PATH = EVALS_DIR / "fixtures" / "golden_rss.json"


def run_offline_eval() -> int:
    """Validate config loading, OWASP sanitization, prompt rendering, and fixture decks."""
    config = load_pipeline_config()
    raw_fixture = json.loads(GOLDEN_SNAPSHOT_PATH.read_text(encoding="utf-8"))

    feed_items: list[FeedItem] = []
    for raw_item in raw_fixture["rss_items"]:
        cleaned_title = sanitize_untrusted_text(raw_item["title"], max_chars=200)
        cleaned_summary = sanitize_untrusted_text(raw_item["summary"], max_chars=1200)
        safe_url = normalize_https_url(raw_item["url"])
        assert safe_url is not None, f"Invalid fixture URL: {raw_item['url']}"
        assert "<script>" not in cleaned_summary.lower(), "OWASP LLM01 script leak!"
        assert "</untrusted_rss_item>" not in cleaned_summary, "OWASP LLM01 tag breakout!"
        feed_items.append(
            FeedItem(
                item_id=raw_item["item_id"],
                track_id=raw_item["track_id"],
                outlet=raw_item["outlet"],
                title=cleaned_title,
                summary=cleaned_summary,
                url=safe_url,
                published_at=raw_item.get("published_at"),
            )
        )

    xml_payload = format_untrusted_items_xml(feed_items)
    assert "<untrusted_rss_item" in xml_payload
    assert len(config.sources.tracks) == 6

    # Verify golden reference deck clears all Poka-Yoke validators
    golden_deck = StoryDeck.model_validate(raw_fixture["golden_deck"])
    allowed_urls = {item.url for item in feed_items}
    errors = validate_deck(golden_deck, allowed_urls)
    if errors:
        print(f"FAIL: Golden reference deck failed validators: {errors}", file=sys.stderr)
        return 1

    print(
        f"OFFLINE EVAL PASS: {len(feed_items)} untrusted RSS items sanitized, "
        f"6 tracks configured, golden deck '{golden_deck.id}' cleared all Poka-Yoke gates."
    )
    return 0


def run_live_eval(model: str) -> int:
    """Optional live Gemini evaluation against the frozen RSS fixture."""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        print("SKIP LIVE EVAL: GEMINI_API_KEY not set.", file=sys.stderr)
        return 1

    config = load_pipeline_config()
    raw_fixture = json.loads(GOLDEN_SNAPSHOT_PATH.read_text(encoding="utf-8"))
    items = [FeedItem.model_validate(i) for i in raw_fixture["clean_items"]]
    ledger = load_story_ledger()

    track_cfg = next(t for t in config.sources.tracks if t.id == "core-geopolitics")
    synth = GeminiSynthesizer(api_key=api_key, config=config, model=model)
    clusters: list[TriageCluster] = synth.triage_track(track_cfg, items, ledger)
    if not clusters:
        print("FAIL LIVE EVAL: Stage 1 triage returned 0 clusters.", file=sys.stderr)
        return 1

    first = clusters[0]
    cluster_items = [i for i in items if i.item_id in first.item_ids] or items
    result = synth.synthesize_cluster(
        edition_date="2026-12-09",
        track=track_cfg,
        cluster=first,
        cluster_items=cluster_items,
        ledger=ledger,
    )
    if result is None:
        print("FAIL LIVE EVAL: Stage 2 failed deterministic gates.", file=sys.stderr)
        return 1

    deck, _ = result
    assert isinstance(TrackTriageOutput(clusters=clusters), TrackTriageOutput)
    print(
        f"LIVE EVAL PASS ({model}): Synthesized '{deck.headline}' "
        f"({synth.usage.api_calls} calls, {synth.usage.repair_retries} repairs)."
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run Parallax evaluation suite.")
    parser.add_argument(
        "--live",
        action="store_true",
        help="Also execute live Gemini synthesis against frozen RSS fixtures.",
    )
    parser.add_argument("--model", default=DEFAULT_MODEL, help="Gemini model ID for --live.")
    args = parser.parse_args(argv)

    offline_rc = run_offline_eval()
    if offline_rc != 0:
        return offline_rc
    if args.live:
        return run_live_eval(args.model)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
