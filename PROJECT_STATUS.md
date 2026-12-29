# Project Status — Parallax (Microlearning & Intelligence Hub)

> Concise status summary (keep ≤20 lines; update at end of coding sessions).

- **Stage:** Briefing live at `v1.2.1`; Learn (`2.0.0-m1`) installed on the owner's phone, unpushed on local branch `feat/v2-learn`
- **Operating Cost:** $0.00/month (daily GitHub Actions Python/`uv` pipeline + GitHub Pages JSON CDN)
- **Stack:** Python (`uv`, Pydantic v2, Gemini structured outputs) + TypeScript/Capacitor Android APK (`com.andreictinn.parallax`)
- **Last Shipped (local):**
  - Phase 0: v2 Learn committed, with the 25–29 Dec editions merged in.
  - Phase 1: learning data protected against corrupt, newer-version and slow storage; confirmed restores; real backup files. The owner confirmed backup, restore and in-place update on the phone on 2026-12-29.
- **Known Issues:** Repeated and single-source stories, and late scheduled runs (Phase 2). Learn completion, due count and module sources (Phase 3).
- **Active Blockers:** None for local work. Live model checks need a Gemini key in `.env`. Do not push without asking.
- **Next Smallest Action:** Phase 2 repeats, limits, Core bar and fact check are done locally. Next: evening run with generation time, then models. The fact check needs a live trial (Gemini key in `.env`) before any push, because its real rejection rate is unknown.
- **Last Updated:** 2026-12-29
