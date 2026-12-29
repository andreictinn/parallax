# ADR-006: Client-Side FSRS Microlearning & On-Device Activity Telemetry

- **Status:** Accepted
- **Date:** 2026-12-29

## Context
Parallax v2.0 expands beyond the rolling 7-day daily intelligence briefing into a personal microlearning hub (`Briefing | Learn`) featuring evergreen 3-to-5-minute topic decks (4–6 swipeable teaching cards + 1–2 active-recall checks across 5 personal pillars). To preserve the strict `$0.00/month` operating budget and zero-account privacy posture (ADR-001), spaced-repetition scheduling and usage telemetry for future curriculum tuning must run 100% on-device inside the standalone Capacitor Android APK (ADR-005). However, relying solely on `window.localStorage` (which v1.x auto-prunes after 14 days) risks losing multi-month spaced-repetition memory intervals across WebView cache evictions or APK reinstalls.

## Decision
1. **Evergreen Static Module Contract (`schemas/modules.v1.json`):** Add contract-first Pydantic v2 models (`MicrolearningModule`, `ModulesManifest`) in `pipeline/models.py` paired with `web/src/types/modules.ts` and served as static JSON under `data/modules/` via GitHub Pages and bundled APK assets.
2. **Client-Side Spaced Repetition (`ts-fsrs`):** Adopt [`open-spaced-repetition/ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs) inside `web/` to compute per-card FSRS memory states (`stability`, `difficulty`, `due`) and native `ReviewLog` entries 100% offline in TypeScript, enforcing a calm 5-card review session cap and a 1-tap `archived` escape hatch.
3. **Durable Native Storage & Portable JSON Telemetry (`@capacitor/preferences`):** Persist long-lived FSRS card records, module completion history, and a bounded append-only activity journal (last 2,000 events across `Briefing` and `Learn`) via `@capacitor/preferences` (backed by Android `SharedPreferences` on hardware, falling back to `localStorage` in browser/Vitest) paired with 1-tap **Export / Import JSON** in `SettingsSheet`.

## Consequences
- **Positive:** Preserves `$0.00/month` hosting with zero backend database, zero user accounts, and 100% offline review capability; separates evergreen learning memory from ephemeral 14-day news cache pruning; gives portable backup/restore across phone upgrades plus rich JSON telemetry logs for offline human/agent review.
- **Negative / Trade-offs:** Adds two lightweight runtime dependencies (`ts-fsrs` and `@capacitor/preferences`) to `web/package.json`; device state remains single-device unless manually exported/imported via JSON.
