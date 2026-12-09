"""Deterministic Poka-Yoke quality and URL provenance gates (Guardrail 4)."""

from __future__ import annotations

import re

from pipeline.ingest import normalize_https_url
from pipeline.models import CardSlot, StoryDeck

EXPECTED_CARD_SLOTS: tuple[CardSlot, ...] = ("signal", "context", "ripples", "watch_next")
MAX_WORDS_PER_CARD = 65
INLINE_TOKEN_RE = re.compile(r"\{\{([a-z0-9_]+)\|([^{}|]+)\}\}")


def extract_inline_term_ids(text: str) -> list[str]:
    """Return all `term_id` values referenced via `{{term_id|Display Text}}`."""
    return [match.group(1) for match in INLINE_TOKEN_RE.finditer(text)]


def strip_inline_tokens(text: str) -> str:
    """Replace `{{term_id|Display Text}}` with `Display Text` for word-count checks."""
    return INLINE_TOKEN_RE.sub(lambda m: m.group(2).strip(), text)


def count_plain_words(text: str) -> int:
    plain = strip_inline_tokens(text).strip()
    if not plain:
        return 0
    return len(plain.split())


def validate_deck(
    deck: StoryDeck,
    allowed_source_urls: set[str],
    *,
    max_words_per_card: int = MAX_WORDS_PER_CARD,
) -> list[str]:
    """Return a list of deterministic validation errors (empty list == pass)."""
    errors: list[str] = []

    # 1. Card count and exact slot ordering
    actual_slots = tuple(card.slot for card in deck.cards)
    if actual_slots != EXPECTED_CARD_SLOTS:
        errors.append(
            f"Cards must follow exact slot sequence {EXPECTED_CARD_SLOTS}, got {actual_slots}."
        )

    # 2. Mobile microlearning word-count budget + inline token discovery
    referenced_terms: set[str] = set()
    for card in deck.cards:
        all_texts = [card.body, *card.bullets]
        for text in all_texts:
            referenced_terms.update(extract_inline_term_ids(text))

        combined_words = count_plain_words(" ".join(all_texts))
        if combined_words > max_words_per_card:
            errors.append(
                f"Card '{card.slot}' has {combined_words} words, exceeding limit of "
                f"{max_words_per_card} words."
            )

    # 3. 100% 1-to-1 referential integrity between inline tokens and explainers map
    defined_terms = set(deck.explainers.keys())
    missing_explainers = sorted(referenced_terms - defined_terms)
    unused_explainers = sorted(defined_terms - referenced_terms)
    if missing_explainers:
        errors.append(f"Missing explainer definitions for inline tokens: {missing_explainers}.")
    if unused_explainers:
        errors.append(f"Unused explainer definitions not referenced in cards: {unused_explainers}.")

    # 4. 100% URL provenance gate against fetched RSS items
    normalized_allowed = {
        norm for u in allowed_source_urls if (norm := normalize_https_url(u)) is not None
    }
    if not deck.sources:
        errors.append("Deck must cite at least one grounded source.")
    for source in deck.sources:
        norm_url = normalize_https_url(source.url)
        if norm_url is None:
            errors.append(f"Source URL '{source.url}' is not a valid https:// URL.")
        elif norm_url not in normalized_allowed:
            errors.append(
                f"Source URL '{source.url}' does not match any fetched RSS URL for this cluster."
            )

    return errors
