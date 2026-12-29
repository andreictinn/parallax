# Changelog

All notable changes to **Parallax** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Learn tab: five starter modules, on-device FSRS recall and an activity log (ADR-006).
- Restore preview with confirmation, automatic safety copies, and real backup files on Android (`BackupFilePlugin`).
- Versioned migration path for learning data, and a safe phone-update guide in `docs/operations.md`.

### Changed
- After a live trial: names the AI writes in lower case get their capitals back before the fact check, and the AI instructions now keep separate articles apart and describe first-person and how-to pieces as such.
- Gemini models are named directly (`gemini-3.5-flash-lite`, fallback `gemini-3.8-flash`) instead of through retired 2.5 names, and the retired temperature setting is gone. `pipeline.compare_models` compares models on the same saved articles.
- Editions are made the evening before (17:17 UK time, backup at 20:17) with an explicit edition date. The app shows when each edition was made, keeps today's open until midnight and saves tomorrow's early.
- Figures, dates and names in headlines and cards must now appear in the cited source text, or the story is repaired once and then dropped. Spare stories replace rejected ones. The prompts no longer ask for dates or names the sources do not give, and Tap-to-Explain text is labelled as unchecked AI background.
- Stories that rely on one publisher are labelled "Single source" in the app. Core needs two separate publishers, with at most one tier-1 exception a day. Feeds from the same publisher count as one, and outlet names now come from the feed list, not the AI.
- Lowered the story limits: 10 per edition (was 23), Core 3 (was 5), other tracks 2 (was 3–4). They are ceilings, not targets, and a busy day keeps a place for every track with articles.

### Fixed
- Stories whose sources were all covered in the last 21 days are removed before triage, unless the article gained a new figure, date or name.
- Learning data is no longer saved before native storage has loaded, and unreadable data is copied unchanged before anything is written over it.
- Failed loads, saves and exports are now reported instead of ignored.

## [1.2.1] - 2026-12-24

### Changed
- **Expanded Daily Briefing Volume & Feed Coverage (`config/sources.yaml`, `pipeline/config_loader.py`):**
  - Widened `lookback_hours` from `36` to `72` and raised `max_total_decks` from `13` to `23` (`core-geopolitics: 5`, `enterprise-ai: 4`, `uk-northwest-money: 4`, `macro-energy-climate: 4`, `frontier-science: 3`, `pc-film-sff: 3`), raising the `max_total_decks` config ceiling from `20` to `30`.
  - Added 9 live-verified RSS feeds across `enterprise-ai` (AWS Machine Learning Blog, Google Cloud Blog, OpenAI News), `uk-northwest-money` (The Guardian UK Business, FT UK, City A.M.), and `macro-energy-climate` (BBC Science & Environment, CleanTechnica, The Economist Finance).
- **Sharper Editorial Prompts (`config/prompts/`):**
  - Pinned exact card labels (`01 · Signal`, `02 · Context`, `03 · Ripples`, `04 · Watch Next`), raised the `Tap-to-Explain` bar to mechanisms/treaties/architectures (banning trivial terms), and added an outlet-diversity rule to Stage 1 triage.

### Fixed
- **Pipeline Reliability & Observability (`pipeline/`):**
  - Caught Pydantic `ValidationError` (e.g., `string_too_long`) in `synthesize_cluster()` so initial schema failures trigger the single targeted auto-repair retry with exact field paths/types before dropping cleanly (`pipeline/synthesizer.py`).
  - Added deterministic `select_triage_candidates()` (tier-1 priority, newest-first per outlet, round-robin, `max_total=40`, `max_per_outlet=10`) to bound Stage 1 context size and `503` exposure while preserving full URL provenance (`pipeline/ingest.py`, `pipeline/run_daily.py`).
  - Added `TrackDiagnostics` and `### Track Skip Reasons` to GitHub Actions Job Summaries and 4 new unit tests (`pipeline/tests/`). Verified via live dry run (`20 / 23` decks, `43 / 43` feeds healthy, `0` drops, `1` auto-repair retry).

## [1.2.0] - 2026-12-11

### Changed
- **Standalone Android APK Focus (De-scoped WebAPK/PWA):**
  - Removed `vite-plugin-pwa`, Workbox Service Worker caching, and `PwaUpdateBanner.tsx`; superseded [ADR-003](docs/adr/003-offline-first-android-webapk.md) with [ADR-005](docs/adr/005-capacitor-native-android-apk.md).
  - Added `@capacitor/app`, `@capacitor/browser`, `@capacitor/status-bar`, and `@capacitor/haptics` for native Android back-button overlay dismissal, Chrome Custom Tabs for Card 4 sources, dynamic status-bar contrast (`paper` vs `oled`), and reader haptics.
  - Added `.safe-top` (`env(safe-area-inset-top)`) edge-to-edge inset handling, `2500ms` `AbortController` fetch timeouts with cache-first daily edition reads and 14-day native cache pruning, and foreground resume edition sync.
  - Built shared swipe-to-dismiss `BottomSheet` with scroll locking and focus restoration, axis-locked reader swipe drag-follow with scroll reset, and 44–48dp mobile touch targets.
  - Aligned `web/package.json` and `web/android/app/build.gradle` (`versionCode 2`, `versionName "1.2.0"`), polished Android 12+ `Theme.SplashScreen` attributes, and added `android-ci` (`cap sync android` + `./gradlew testDebugUnitTest assembleDebug`) to `.github/workflows/ci.yml`.

## [1.1.0] - 2026-12-11

### Added
- **Native Android APK (`com.andreictinn.parallax`):**
  - Packaged `web/dist` with Capacitor (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`) and custom Parallax launcher icons (`web/android/`).
  - Updated `web/src/lib/api.ts` so the native Android APK syncs fresh daily editions from GitHub Pages when online and falls back seamlessly to local cache / bundled offline editions.
  - Recorded [ADR-005](docs/adr/005-capacitor-native-android-apk.md).

## [1.0.0] - 2026-12-09

### Added
- **Milestone 3 — CI/CD, 05:30 UK Cron & GitHub Pages Go-Live (`.github/workflows/`):**
  - Added automated `ci.yml` gating every push/PR to `main` on Python (`ruff`, `mypy --strict`, `pytest`, `export_schema --check`, `pipeline.eval`) and TypeScript/PWA (`tsc`, `eslint`, `vitest`, `vite build`).
  - Added `daily-briefing.yml` (`05:30 UTC` daily cron + `workflow_dispatch`) with automated `data/` commits, Markdown Job Summaries, and `pipeline-alert` issue creation on failure.
  - Added `deploy-pages.yml` publishing the offline-first Android WebAPK directly to GitHub Pages (`https://andreictinn.github.io/parallax/`).

## [0.3.0] - 2026-12-09

### Added
- **Milestone 2 — Resilient Ingestion & Grounded AI Pipeline (`pipeline/` & `evals/`):**
  - Added Python 3.12+ `uv` project (`pyproject.toml`, `uv.lock`) with Pydantic v2 Contract-First models (`pipeline/models.py`) and automated `schemas/edition.v1.json` drift verification (`pipeline/export_schema.py --check`).
  - Built OWASP LLM01-hardened async RSS/Atom ingestion (`pipeline/ingest.py`) with HTML/script stripping, `<untrusted_rss_item>` isolation, per-feed fault isolation, and `https://` URL normalization.
  - Implemented rolling 21-day `story_ledger.json` memory (`pipeline/ledger.py`), two-stage `google-genai` constrained structured-output synthesis with exponential backoff & single auto-repair retry (`pipeline/synthesizer.py`), and deterministic Poka-Yoke quality & URL provenance gates (`pipeline/validators.py`).
  - Built daily atomic staging & publishing orchestrator (`pipeline/run_daily.py`) with GitHub Actions Markdown Job Summary observability, offline Golden Eval suite (`pipeline/eval.py`, `evals/fixtures/golden_rss.json`), and 10 `pytest` unit/security/contract tests.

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
