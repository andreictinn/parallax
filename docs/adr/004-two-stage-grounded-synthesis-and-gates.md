# ADR-004: Two-Stage Context Funnel & Deterministic Poka-Yoke Gates

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Passing 100–200 raw RSS entries into a single LLM synthesis call causes "lost in the middle" context dilution, repetitive coverage across days, broken inline explainer references, and occasional hallucinated source links.

## Decision
Implement a two-stage context funnel followed by deterministic code validators (`pipeline/validators.py`):
1. **Stage 1 (Triage):** Cluster same-event items and filter against `story_ledger.json` before synthesis.
2. **Stage 2 (Synthesis):** Synthesize each winning cluster in isolation using `response_schema`.
3. **Deterministic Gates:** Assert exact 4-card structure, mobile word-count caps, 100% `{{term_id|Text}}` explainer referential integrity, and **100% URL provenance** against fetched RSS inputs (with at most 1 targeted auto-repair retry before rejecting).

## Consequences
- **Positive:** Eliminates hallucinated URLs and dead `Tap-to-Explain` pills mathematically; keeps total daily inference around ~18 requests (well inside free-tier limits).
- **Negative / Trade-offs:** Adds ~20–30 seconds of sequential/bounded-concurrency execution time during the unattended 05:30 UK cron job.
