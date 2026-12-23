from __future__ import annotations

import json
from pathlib import Path

from pipeline.config_loader import REPO_ROOT
from pipeline.ledger import build_deck_thread_context, prune_ledger, record_beat_in_ledger
from pipeline.models import (
    DeckCard,
    InlineExplainer,
    LedgerThread,
    ParallaxDailyEdition,
    SourceCitation,
    StoryDeck,
    StoryLedger,
    StoryThreadBeat,
)
from pipeline.validators import validate_deck


def _sample_deck(*, url: str = "https://www.rusi.org/briefing") -> StoryDeck:
    return StoryDeck(
        id="2026-12-08-test-deck",
        kicker="TEST · SIGNAL",
        headline="Test Headline",
        reading_seconds=45,
        cards=[
            DeckCard(
                slot="signal",
                label="01 · Signal",
                title="Signal Title",
                body="Explaining {{term_one|Term One}} cleanly.",
                bullets=["Key point one."],
            ),
            DeckCard(
                slot="context",
                label="02 · Context",
                title="Context Title",
                body="Structural context paragraph.",
                bullets=[],
            ),
            DeckCard(
                slot="ripples",
                label="03 · Ripples",
                title="Ripples Title",
                body="Second-order ripple effects.",
                bullets=[],
            ),
            DeckCard(
                slot="watch_next",
                label="04 · Watch Next",
                title="Watch Title",
                body="Concrete milestone ahead.",
                bullets=[],
            ),
        ],
        explainers={
            "term_one": InlineExplainer(
                term="Term One",
                category="Policy",
                definition="Clear definition.",
                why_it_matters="Concrete impact.",
            )
        },
        sources=[
            SourceCitation(
                outlet="RUSI",
                title="Briefing",
                url=url,
            )
        ],
    )


def test_validate_deck_passes_valid_deck() -> None:
    deck = _sample_deck()
    assert validate_deck(deck, {"https://www.rusi.org/briefing"}) == []


def test_validate_deck_rejects_hallucinated_url_and_missing_explainer() -> None:
    deck = _sample_deck(url="https://hallucinated.example.com/fake")
    deck.cards[0].body = "Using {{missing_term|Missing}} and {{term_one|Term One}}."
    errors = validate_deck(deck, {"https://www.rusi.org/briefing"})
    assert any("Missing explainer definitions" in e for e in errors)
    assert any("does not match any fetched RSS URL" in e for e in errors)


def test_validate_deck_enforces_word_budget() -> None:
    deck = _sample_deck()
    deck.cards[1].body = " ".join(["word"] * 70)
    errors = validate_deck(deck, {"https://www.rusi.org/briefing"})
    assert any("exceeding limit of 65 words" in e for e in errors)


def test_ledger_pruning_and_beat_recording() -> None:
    ledger = StoryLedger(
        updated_at="2026-12-08T05:30:00Z",
        threads=[
            LedgerThread(
                thread_id="thr-old",
                thread_title="Old Saga",
                track_id="core-geopolitics",
                last_updated="2026-11-01",
                beats=[StoryThreadBeat(date="2026-11-01", summary="Old beat")],
            ),
            LedgerThread(
                thread_id="thr-active",
                thread_title="Active Saga",
                track_id="core-geopolitics",
                last_updated="2026-12-05",
                beats=[StoryThreadBeat(date="2026-12-05", summary="Prior beat")],
            ),
        ],
    )
    pruned = prune_ledger(ledger, reference_date="2026-12-08", memory_days=21)
    assert [t.thread_id for t in pruned.threads] == ["thr-active"]

    ctx = build_deck_thread_context(pruned, "thr-active")
    assert ctx is not None
    assert len(ctx.prior_beats) == 1

    record_beat_in_ledger(
        pruned,
        edition_date="2026-12-08",
        track_id="core-geopolitics",
        beat_summary="Today's beat",
        matched_thread_id="thr-active",
        new_thread_title=None,
    )
    assert len(pruned.threads[0].beats) == 2
    assert pruned.threads[0].last_updated == "2026-12-08"

    # Re-running the same edition date replaces the beat idempotently.
    record_beat_in_ledger(
        pruned,
        edition_date="2026-12-08",
        track_id="core-geopolitics",
        beat_summary="Revised same-day beat",
        matched_thread_id="thr-active",
        new_thread_title=None,
    )
    assert len(pruned.threads[0].beats) == 2
    assert pruned.threads[0].beats[-1].summary == "Revised same-day beat"


def test_committed_editions_validate_against_pydantic_and_validators() -> None:
    editions_dir = Path(REPO_ROOT / "data" / "editions")
    for path in sorted(editions_dir.glob("????-??-??.json")):
        edition = ParallaxDailyEdition.model_validate_json(path.read_text(encoding="utf-8"))
        for track in edition.tracks:
            for deck in track.decks:
                allowed = {s.url for s in deck.sources}
                assert validate_deck(deck, allowed) == [], f"Failed on {path.name}: {deck.id}"

    ledger_path = REPO_ROOT / "data" / "story_ledger.json"
    raw_ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
    assert raw_ledger["schema_version"] == "1.0"
    for thread in raw_ledger["threads"]:
        dates = [beat["date"] for beat in thread["beats"]]
        assert len(dates) == len(set(dates)), f"Duplicate date beat in {thread['thread_id']}"
