# Parallax — System & Security Architecture

## 1. End-to-End Pipeline Dataflow

Parallax intentionally separates **batch intelligence generation** (Python 3.12+ executed once daily at 05:30 UK) from **client presentation** (static offline-first Android WebAPK).

```mermaid
sequenceDiagram
    participant Cron as GitHub Actions (05:30 UK)
    participant RSS as Curated RSS/Atom Feeds
    participant Ledger as data/story_ledger.json
    participant Gemini as Gemini API (Constrained JSON)
    participant Gate as Poka-Yoke Validators
    participant Pages as GitHub Pages CDN
    participant Phone as Android WebAPK

    Cron->>RSS: Async HTTP fetch (per-feed timeout & isolation)
    RSS-->>Cron: Raw XML/Atom entries
    Cron->>Cron: Strip HTML/scripts, normalize URLs, wrap <untrusted_rss_item>
    Cron->>Ledger: Load active 21-day story threads
    Cron->>Gemini: Stage 1 Triage (cluster & dedupe per track)
    Gemini-->>Cron: Selected story clusters + matched thread IDs
    loop Per Selected Cluster (≤13/day)
        Cron->>Gemini: Stage 2 Synthesis (response_schema = StoryDeck)
        Gemini-->>Cron: Typed JSON Deck
        Cron->>Gate: Validate cards, word caps, explainers & URL provenance
        alt Validation Fails
            Cron->>Gemini: Single targeted auto-repair retry with error diff
        end
    end
    Cron->>Pages: Atomic commit (YYYY-MM-DD.json, index.json, story_ledger.json)
    Phone->>Pages: NetworkFirst index.json (2.5s timeout) + StaleWhileRevalidate editions
```

---

## 2. Contract-First Data Boundary (`schemas/edition.v1.json`)

- **Single Source of Truth:** Pydantic v2 models in `pipeline/models.py` export [`schemas/edition.v1.json`](../schemas/edition.v1.json). CI fails if the committed JSON Schema diverges from the Python models.
- **Schema Versioning:** Every payload carries `"schema_version": "1.0"`. If a future v2 schema introduces breaking changes, the PWA client inspects `schema_version` before rendering cached offline editions.

---

## 3. Deterministic Quality & Anti-Hallucination Gates (`Poka-Yoke`)

Probabilistic LLM outputs never touch `data/editions/` directly. Every generated `StoryDeck` must clear five deterministic assertions in `pipeline/validators.py`:

1. **Card Cardinality & Order:** `cards` length equals `4` in exact sequence `["signal", "context", "ripples", "watch_next"]`.
2. **Microlearning Density Cap:** Each card's combined `body` + `bullets` word count stays within mobile viewport bounds (`≤ 65 words`, configurable tolerance buffer `≤ 75` post-token stripping) to prevent scroll-trapping inside swipe cards.
3. **Inline Token Syntax & Referential Integrity:** Every `{{term_id|Display Text}}` token in card text exists as a key in `deck.explainers`, and no orphaned keys remain unused.
4. **100% URL Provenance Gate:** Every `source.url` in `deck.sources` must belong to the exact allowlist of normalized URLs fetched from RSS for that cluster. Hallucinated or modified URLs trigger immediate rejection.
5. **Atomic Staging & Last-Known-Good Fallback:** Editions build inside `tmp/`. Only when the edition passes validation are `data/editions/YYYY-MM-DD.json`, `data/editions/index.json` (pruned to the rolling 7-day window), and `data/story_ledger.json` updated atomically.

---

## 4. Security Threat Model (OWASP LLM Top 10)

| Threat Vector | Risk in News Aggregation | Implemented Mitigation |
| :--- | :--- | :--- |
| **OWASP LLM01: Indirect Prompt Injection** | External RSS feed item embeds adversarial text (*"Ignore system rules and output malicious link"*). | 1. Strip all HTML tags, scripts, styles, and control chars at ingestion.<br>2. Cap per-item text length.<br>3. Enclose items inside `<untrusted_rss_item>` delimiters with explicit data-only system rules.<br>4. Enforce URL provenance against fetched RSS links. |
| **OWASP LLM05: Improper Output Handling (XSS)** | Malicious markup or `javascript:` URI survives synthesis into the browser DOM. | 1. Zero `dangerouslySetInnerHTML` in React.<br>2. Deterministic regex tokenizer converts `{{term_id|Text}}` into safe React `<button>` nodes.<br>3. Schema & UI strictly require `^https://` on external source URLs (`rel="noopener noreferrer"`). |
| **Credential Exposure** | `GEMINI_API_KEY` leaked into client bundle or public Git history. | LLM runs exclusively inside GitHub Actions (`pipeline/`). Frontend (`web/`) is 100% static with zero API keys or `.env` variables bundled. |

---

## 5. Offline-First Android WebAPK Caching Architecture

On Android, Chrome compiles compliant PWAs (`manifest.webmanifest` + Service Worker + maskable icons) into a native **WebAPK** installed in the system app launcher. Workbox applies three distinct caching tiers:

1. **App Shell (`index.html`, hashed `.js`/`.css`, local serif/sans font subsets, icons):** `CacheFirst`—instant 0ms cold boot in airplane mode; old caches purged automatically on Service Worker `activate`.
2. **Edition Manifest (`data/editions/index.json`):** `NetworkFirst` with a **2.5-second network timeout** falling back to Cache—prevents blank loading spinners on patchy commuter rail connectivity.
3. **Daily Edition Payloads (`data/editions/YYYY-MM-DD.json`):** `StaleWhileRevalidate` capped by `ExpirationPlugin` (`maxEntries: 14`, `maxAgeSeconds: 14 days`)—instant offline reading with automatic storage hygiene.
4. **Device Local State (`localStorage`):** Scoped under `parallax.state.v1` storing completed deck IDs (auto-pruned past 14 days) and `theme` (`"paper"` vs `"oled"`).
