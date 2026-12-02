# ADR-001: Static Versioned JSON State Over Managed Database

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Parallax serves a single curated daily edition shared across up to 5 readers, requiring a 7-day rolling catch-up window and a 21-day story memory ledger to power `"Previously on..."` continuity and prevent duplicate daily stories. Provisioning a relational/vector database (e.g., PostgreSQL/Supabase) introduces connection secrets, cold-start latency, schema migrations, and potential free-tier inactivity pausing.

## Decision
Store all application state as versioned static JSON files inside the repository (`data/editions/YYYY-MM-DD.json`, `data/editions/index.json`, and `data/story_ledger.json`), served via GitHub Pages CDN and cached locally by a Service Worker, while storing per-device read completion and theme state in `localStorage`.

## Consequences
- **Positive:** `$0.00/month` permanent cost; zero database credentials or pausing risk; full Git audit history of every generated edition; instant CDN delivery and 100% offline capability.
- **Negative / Trade-offs:** Does not support cross-device read-state sync or per-user dynamic feeds—both explicitly out of scope by product design.
