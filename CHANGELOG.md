# Changelog

All notable changes to **Parallax** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-08

### Added
- **Milestone 1 — Offline-First Android WebAPK (`web/`):**
  - Built Vite + React 19 + Strict TypeScript + Tailwind CSS + Workbox (`vite-plugin-pwa`) static frontend with WebAPK `manifest.webmanifest`, `192`/`512`/maskable PNG icons, and tiered offline caching (`CacheFirst` shell, `NetworkFirst` 3s index, `StaleWhileRevalidate` 14-day editions).
  - Implemented **Warm Editorial Paper & Ink** (`#FAF6F0` / `#9E2A2B`) and **Espresso OLED** (`#12100E`) themes, 6-track push/pull funnel, Core briefing progress tracking, **Flow A** 4-card touch-swipe reader with Android back-gesture history handling, instant `Tap-to-Explain` bottom sheets, `"Previously on..."` story timeline drawer, and 7-day edition switcher.
  - Enforced OWASP LLM05 frontend security via deterministic `{{term_id|Display Text}}` token parsing (zero `dangerouslySetInnerHTML`) and strict `https://` external URL allowlisting.
  - Seeded schema-compliant sample editions (`2026-12-08.json`, `2026-12-07.json`) and added 13 Vitest unit, JSON Schema Draft 2020-12 contract, security, and UI integration tests.

## [0.1.0] - 2026-12-02

### Added
- **Milestone 0 — Foundation, Contracts & Portfolio Governance:**
  - Established root `AGENTS.md` operational contract and engineering guardrails.
  - Defined Contract-First JSON Schema (`schemas/edition.v1.json`) for daily 6-track editions, 4-card microlearning decks, inline `Tap-to-Explain` glossaries, and `"Previously on..."` story thread timelines.
  - Configured declarative source feeds (`config/sources.yaml`), portfolio-safe editorial profile (`config/editorial_profile.md`), and two-stage prompt templates (`config/prompts/`).
  - Authored portfolio documentation suite: `README.md`, `docs/product-spec.md`, `docs/architecture.md`, `docs/operations.md`, and foundational ADRs (`001`–`004`).
  - Added GitHub Issue templates and `.env.example` template.
