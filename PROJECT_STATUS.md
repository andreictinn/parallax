# Project Status — Parallax (Microlearning & Intelligence Hub)

> Concise status summary (keep ≤20 lines; update at end of coding sessions).

- **Stage:** `2.0.0-m2` on `main` and on the owner's phone (updated in place, learning data unchanged)
- **Operating Cost:** $0.00/month (daily GitHub Actions Python/`uv` pipeline + GitHub Pages JSON CDN)
- **Stack:** Python (`uv`, Pydantic v2, Gemini structured outputs) + TypeScript/Capacitor Android APK (`com.andreictinn.parallax`)
- **Last Shipped:** Phase 2: repeats blocked, lower story limits, single-source label, fact check, evening-before schedule, `gemini-3.5-flash-lite`. Phases 0 and 1: Learn tab and protected learning data.
- **Active Blocker:** GitHub's `GEMINI_API_KEY` secret is rejected (401) since 2026-12-29 evening. The owner must replace it, or no scheduled edition can be made. The 30 December edition was made locally.
- **Unverified:** No evening run has happened on GitHub yet. The new phone app was installed but not opened during the check.
- **Known Issues:** The fact check cannot judge wrong connections, vague analysis or facts whose article is not cited. Learn completion, due count and module sources (Phase 3).
- **Next Smallest Action:** Replace the secret, then check five scheduled editions in a row are ready by 06:30 UK. Then plan Phase 3.
- **Last Updated:** 2026-12-29
