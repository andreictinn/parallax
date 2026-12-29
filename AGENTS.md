# AGENTS.md — Operational Contract for Parallax

**Parallax** is an offline-first standalone Android microlearning news briefing app (Capacitor APK) paired with a zero-cost (`$0.00/mo`) daily batch AI synthesis pipeline running on GitHub Actions and serving static JSON editions via GitHub Pages.

## 1. Repository Boundaries
- `schemas/edition.v1.json` — **Single Source of Truth** data contract between `pipeline/` and `web/`.
- `config/` — Human-edited declarative configuration (`sources.yaml`, `editorial_profile.md`, `prompts/*.md`).
- `pipeline/` — Python 3.12+ batch ingestion, deduplication, Gemini structured synthesis, and deterministic validators.
- `evals/` — Frozen RSS fixtures and offline evaluation runner for testing prompt/model changes.
- `web/` — Vite + React 19 + Strict TypeScript + Tailwind CSS + Capacitor Android (`web/android/`) frontend.
- `data/` — Rolling 7-day static edition payloads (`editions/YYYY-MM-DD.json`, `editions/index.json`) and `story_ledger.json`.
- `docs/` — Product specification, system architecture, operations runbook, and Architecture Decision Records (`docs/adr/`).

## 2. Standard Commands
### Python Pipeline (`uv`)
- Install / sync: `uv sync --all-extras`
- Lint & format check: `uv run ruff check pipeline evals && uv run ruff format --check pipeline evals`
- Type check: `uv run mypy --strict pipeline`
- Unit & contract tests: `uv run pytest`
- Export / verify JSON Schema: `uv run python -m pipeline.export_schema --check`
- Offline eval suite: `uv run python -m pipeline.eval`

### Android WebAPK Frontend (`web/`)
- Install: `npm --prefix web ci`
- Lint & type check: `npm --prefix web run check`
- Unit tests: `npm --prefix web test`
- Production build: `npm --prefix web run build`

## 3. Non-Negotiable Architectural Invariants (Guardrails)
1. **Zero Prompts in Code:** Never hardcode editorial voice, topic lenses, or LLM prompts inside `.py` files. Load them exclusively from `config/`.
2. **Contract-First Only:** Any structural change to daily edition JSON must update the Pydantic models in `pipeline/models.py`, re-export `schemas/edition.v1.json`, and update matching TypeScript types in `web/src/types/` within the same commit.
3. **Inference-Level Structured Outputs:** Always pass Pydantic schemas via `response_schema` in the official `google-genai` SDK. Never parse freeform Markdown or regex-scrape JSON from LLM text.
4. **Deterministic Quality & Provenance Gates:** No edition may publish unless `pipeline/validators.py` verifies:
   - Exactly 4 cards per story deck within word-count bounds.
   - 100% referential integrity between inline `{{term_id}}` markers and the deck's `explainers` dictionary.
   - 100% URL provenance: every cited source URL on Card 4 must match a fetched URL from that run's RSS inputs (zero hallucinated URLs).
5. **OWASP LLM01 & LLM05 Security:**
   - Strip all HTML, scripts, and control characters from RSS feeds at ingestion and isolate external content inside `<untrusted_rss_item>` tags.
   - Never use `dangerouslySetInnerHTML` in `web/`. Render inline explainers via safe token parsing and allowlist `https://` on external links.
6. **Dependency Minimalism:** Do not introduce heavy orchestration frameworks (`LangChain`, `LlamaIndex`), backend databases, or unapproved runtime packages without recording an ADR in `docs/adr/`.
7. **Public Portfolio Privacy:** Never commit personal PII, internal employer/client data, or API keys. Secrets belong strictly in `.env` (gitignored) or GitHub Repository Secrets.

## 4. Git & Change Management
- **Workflow:** Solo + Agent Trunk-Based Development on `main` with atomic **Conventional Commits** (`feat:`, `fix:`, `docs:`, `config:`, `test:`, `ci:`, `chore:`).
- **Definition of Done:** All relevant linters, strict type checks, unit tests, and schema drift checks pass before committing, and `CHANGELOG.md` is updated at milestone boundaries.

## 5. Session Close-Out Protocol
When the owner says **"close out the session"** (or similar wrap-up cue):
1. Update `PROJECT_STATUS.md` (keep ≤20 lines: current stage/version, last shipped, active blockers, next smallest action, and `Last Updated` date)—this serves as the live status summary.
2. Verify quality gates pass, then stage and commit (Conventional Commit). Ask the owner before pushing to GitHub.
3. Output a short, scannable **Session Summary** (what shipped, commit hash/push status, and next smallest action).
