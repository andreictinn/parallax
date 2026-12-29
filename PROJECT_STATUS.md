# Project Status — Parallax (Microlearning & Intelligence Hub)

> Concise status summary (keep ≤20 lines; update at end of coding sessions).

- **Stage:** `2.0.0-m2` on `main` and on the owner's phone (updated in place, learning data unchanged)
- **Operating Cost:** $0.00/month (daily GitHub Actions Python/`uv` pipeline + GitHub Pages JSON CDN)
- **Stack:** Python (`uv`, Pydantic v2, Gemini structured outputs) + TypeScript/Capacitor Android APK (`com.andreictinn.parallax`)
- **Last Shipped:** Phase 2: repeats blocked, lower story limits, single-source label, fact check, evening-before schedule, `gemini-3.5-flash-lite`. Phases 0 and 1: Learn tab and protected learning data.
- **Active Blocker:** None (`GEMINI_API_KEY` replaced and verified via GitHub Actions dry run on 2026-12-29; alert issue #3 closed).
- **Unverified:** No scheduled evening run has happened on GitHub yet (manual dry run passed; `2.0.0-m2` phone app confirmed loading cleanly).
- **Known Issues:** The fact check cannot judge wrong connections, vague analysis or facts whose article is not cited. Learn completion, due count and module sources (Phase 3).
- **Next Smallest Action:** Check five scheduled editions in a row are ready by 06:30 UK, then plan Phase 3.
- **Last Updated:** 2026-12-29
