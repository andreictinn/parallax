# Parallax.

> **Seeing structural depth beyond flat headlines.**  
> An offline-first standalone Android microlearning intelligence briefing (Capacitor APK) powered by a deterministic, zero-cost (`$0.00/month`) daily AI synthesis pipeline.

[![License: MIT](https://img.shields.io/badge/License-MIT-9E2A2B.svg)](LICENSE)
[![Schema: v1.0](https://img.shields.io/badge/Contract-JSON_Schema_v1.0-211D19.svg)](schemas/edition.v1.json)
[![Cost: $0/mo](https://img.shields.io/badge/Operating_Cost-%240.00%2Fmo-2D6A4F.svg)](docs/product-spec.md#5-unit-economics--zero-cost-architecture)

---

## Overview

Most news products fail in one of two ways: **infinite-scroll headline feeds** that induce noise without context, or **3,000-word essays** too dense for a morning commute. Basic RSS summarizers merely paraphrase single articles—causing readers to read the same announcement four times from four outlets without learning *why* it matters.

**Parallax** applies **Lean "just-in-time" pull principles** and **microlearning UX** to daily intelligence:
- **Finite Morning Ritual (~3 mins):** One **Push** track (*Core: Geopolitics & IR*) capped at 3 essential stories, paired with 5 optional **Pull** tabs (*Enterprise AI & Cloud*, *UK, North West & Money*, *Macro, Energy & Climate*, *Frontier Science 101*, and *PC Gaming, Film & Sci-Fi*).
- **4-Card Swipeable Decks:** Every story is distilled from the news feeds it cites into four structured cards: *The Signal* → *Structural Context* → *Tailored Ripple Effects* → *Watch Next & Grounded Sources*.
- **0ms Pre-Baked Microlearning:** Inline dotted terms open instant offline **Tap-to-Explain** bottom sheets, while ongoing sagas link to a rolling **`"Previously on..."` Story Ledger**—all pre-computed the evening before time with zero live server latency.
- **Warm Editorial Craft:** *Warm Paper & Burgundy Ink* (`#FAF6F0` / `#9E2A2B`) by day; *Espresso OLED* (`#12100E`) by night, packaged as a standalone Android APK via Capacitor.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Config["Declarative Config"]
        C1["config/sources.yaml"]
        C2["config/editorial_profile.md"]
        C3["config/prompts/*.md"]
    end

    subgraph Pipeline["17:17 UK, evening before: GitHub Actions (Python + uv)"]
        P1["RSS Fetch & HTML Sanitizer"]
        P2["Stage 1: Triage & Story Ledger Dedupe"]
        P3["Stage 2: Constrained Gemini Synthesis"]
        P4["Poka-Yoke Quality & URL Provenance Gates"]
    end

    subgraph Storage["Static Repo State"]
        S1["schemas/edition.v1.json"]
        S2["data/editions/YYYY-MM-DD.json"]
        S3["data/story_ledger.json"]
    end

    subgraph Client["Standalone Android APK (Capacitor)"]
        W1["Offline Cache + Bundled Assets"]
        W2["4-Card Editorial Reader"]
    end

    Config --> P1 --> P2 --> P3 --> P4
    S3 <--> P2
    S1 -. "Pydantic Contract" .-> P3
    P4 -- "Atomic Publish" --> S2 & S3
    S2 --> W1 --> W2
```

---

## Key AI & Software Engineering Highlights

1. **Contract-First Architecture:** [`schemas/edition.v1.json`](schemas/edition.v1.json) acts as the strict versioned contract between Pydantic v2 (`pipeline/`) and TypeScript (`web/`), ensuring offline cached editions remain backwards-compatible across UI deployments.
2. **Prompts as Declarative Data:** Zero editorial prompts or source URLs are hardcoded in Python. Tuning tone, track caps, or RSS sources requires only declarative edits in [`config/`](config/).
3. **Two-Stage Context Engineering:** Rather than stuffing 150 raw RSS items into a single prompt ("lost in the middle" degradation), Stage 1 deduplicates candidates against a 21-day `story_ledger.json`, and Stage 2 writes each story from its own source items. Core stories need two separate publishers, with at most one labelled single-source exception a day.
4. **Deterministic Checks Before Publishing:** Code, not AI, checks every story's card count, word limit (≤65 words per card), `{{term_id|Text}}` explainers, that each cited URL came from that run's feeds, and that figures, dates and names in the headline and cards appear in the text of the cited feed items. A story gets one repair attempt, then it is dropped. **What this does not prove:** it compares wording, not meaning, so a wrong conclusion built from real names and figures can pass. Numbers spelled out as words and some names that start a sentence are not checked. The source text is the feed summary, not the full article. *Tap-to-Explain* text is AI-written background and is not checked; the app says so.
5. **OWASP LLM01 & LLM05 Hardening:** Untrusted RSS feeds are stripped of HTML/scripts and isolated inside `<untrusted_rss_item>` delimiters; the frontend renders inline tokens via deterministic AST/token parsing (`zero dangerouslySetInnerHTML`) and enforces `https://` link allowlists.

---

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [**Product Specification & Case Study**](docs/product-spec.md) | Problem framing, Lean push/pull information architecture, user flows, AI trade-offs, and `$0.00/mo` unit economics. |
| [**System & Security Architecture**](docs/architecture.md) | Pipeline internals, schema contract, deterministic gates, OWASP threat model, and offline Android caching strategy. |
| [**Operations Runbook**](docs/operations.md) | Day-2 guide for tuning RSS feeds, updating the editorial persona, running offline golden evals, and rotating secrets. |
| [**Architecture Decision Records (`docs/adr/`)**](docs/adr/) | Immutable rationale behind static JSON state ([ADR-001](docs/adr/001-static-json-over-database.md)), direct SDK over LangChain ([ADR-002](docs/adr/002-direct-genai-sdk-over-frameworks.md)), two-stage synthesis ([ADR-004](docs/adr/004-two-stage-grounded-synthesis-and-gates.md)), and standalone Android APK ([ADR-005](docs/adr/005-capacitor-native-android-apk.md)). |
| [**`AGENTS.md`**](AGENTS.md) | Machine-readable repository boundaries, CLI commands, and architectural invariants for AI-assisted engineering. |

---

## Local Quickstart (Android App & Dev Preview)

```powershell
# Install frontend dependencies
npm --prefix web ci

# Run strict TypeScript + ESLint + Vitest contract & UI tests
npm --prefix web run check
npm --prefix web test

# Start local dev server or build & sync Android APK
npm --prefix web run dev
```

---

## Delivery Roadmap

- [x] **Milestone 0 — Foundation, Contracts & Portfolio Governance:** JSON Schema v1, declarative `config/`, ADRs, security boundaries, and full product/engineering documentation.
- [x] **Milestone 1 — Offline-First Android Frontend (`web/`):** Warm Paper / Espresso OLED themes, 6-track funnel, 4-card swipe deck, instant `Tap-to-Explain` bottom sheets, `"Previously on..."` drawer, and 7-day edition switcher.
- [x] **Milestone 2 — Resilient Ingestion & Grounded AI Pipeline (`pipeline/` & `evals/`):** Async RSS fetcher/sanitizer, Story Ledger deduplication, Gemini constrained structured outputs, Poka-Yoke validators, and offline golden eval runner.
- [x] **Milestone 3 — CI/CD, 05:30 UK Cron & Standalone Android APK (`web/android/`):** Automated lint/type/test/Gradle CI, scheduled morning edition workflow with GitHub Pages JSON CDN (`andreictinn.github.io/parallax`), and standalone Capacitor Android APK (`com.andreictinn.parallax`).

---

## License

Released under the [MIT License](LICENSE). Copyright © 2026 Andrei Constantin.
