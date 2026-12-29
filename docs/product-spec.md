# Parallax — Product Specification & AI Case Study

## 1. Problem Statement

Information workers face a structural failure in modern news consumption:
1. **High-Noise Push Feeds:** Breaking-news apps optimize for session duration via infinite scrolling, burying structural shifts beneath reactive commentary.
2. **Redundant Single-Article Summarizers:** First-generation AI RSS readers summarize individual articles in isolation—producing five repetitive summaries of the same central bank decision while missing second-order cross-sector impacts.
3. **Missing Foundational Context:** Specialist reporting assumes domain fluency (e.g., *Montreux Convention*, *Cloud FinOps*, *epigenetic methylation*), forcing readers either to abandon the article for search tabs or skim without comprehension.

## 2. Product Vision & Lean Design Principles

**Parallax** transforms daily news into a **finite, high-retention microlearning ritual** built around three Lean principles:

- **Bounded Push, Intentional Pull:** Instead of dumping 30 stories into one feed, Parallax separates **Layer 1: Core Push** (3 essential Geopolitics & IR decks taking ~2.5 minutes) from **Layer 2: Niche Pull Tabs** (pulled *just in time* only when relevant).
- **Event Synthesis Over Article Paraphrasing:** Multiple wire, think-tank, and trade sources covering the same development are clustered first and synthesized once.
- **Zero-Latency Contextual Learning:** Every unfamiliar mechanism is highlighted inline (`Tap-to-Explain`) and pre-generated during the batch run the evening before—delivering 0ms popups offline on trains or flights.

---

## 3. Information Architecture (The 6-Track Baseline)

| Layer | Track | Daily Cap | Analytical Focus ("Ripple Effects") |
| :--- | :--- | :---: | :--- |
| **Push** | **1. Core: Geopolitics & IR** | 3 | Alliance posture, deterrence, defense & trade shifts across UK, EU, and Central/Eastern Europe & Black Sea. |
| **Pull** | **2. Enterprise AI & Cloud** | 2 | Production AI agent patterns, HITL governance, AWS/Microsoft/Snowflake/ServiceNow moves, Cloud FinOps, AI PO/Consultant edge. |
| **Pull** | **3. UK, North West & Money** | 2 | Bank of England rates, UK fiscal/ISA/tax policy, UK AI/tech consulting market, Greater Manchester & North West investment. |
| **Pull** | **4. Macro, Energy & Climate** | 2 | Central bank divergence, corporate IT budget headwinds, grid infrastructure & clean-energy economics. |
| **Pull** | **5. Frontier Science 101** | 2 | "Smart Non-Scientist" mix (space, biotech, physics, neuroscience) with dense foundational `Tap-to-Explain` building blocks. |
| **Pull** | **6. PC Gaming, Film & Sci-Fi** | 2 | PC/Steam ecosystem, CRPGs, RTS/strategy, high-concept cinema, and speculative fiction / SFF adaptations. |

---

## 4. User Experience & Microlearning Mechanics

### 4.1 Reading Flow (`Flow A`: Headline Scan → Distraction-Free 4-Card Deck)
1. **Track View:** Readers land on today's edition (`7-Day Edition Switcher` in header) showing concise story rows with kicker tags, reading time (`~45s`), `"Previously on..."` badges, and local read checkmarks.
2. **Focused 4-Card Swipe Reader:** Tapping a story opens a full-screen card deck:
   - **Card 1 — The Signal:** Crisp thesis + 2–3 key facts from the cited sources.
   - **Card 2 — Structural Context:** Historical, economic, or technical drivers behind the event.
   - **Card 3 — Ripple Effects:** Second-order consequences mapped to the track's analytical lens.
   - **Card 4 — Watch Next & Sources:** What to look for next (dated only if a source gives a date) + clickable source citations.
3. **Completion Feedback:** Finishing Core stories surfaces a calm *"Core Briefing Complete"* state—eliminating endless scrolling.

### 4.2 Pre-Baked Interactive Layers
- **Inline `Tap-to-Explain` Pills:** Dotted-underline phrases open a native-feeling bottom sheet displaying *Category*, *Plain-English Definition*, and *Why It Matters Here*.
- **`"Previously on..."` Story Threads:** Ongoing sagas display a timeline drawer summarizing prior beats from `story_ledger.json` so readers never lose narrative continuity after a busy week.

---

## 5. Key AI Product Trade-Offs & Unit Economics

| Product Decision | Chosen Approach | Rejected Alternative | Rationale |
| :--- | :--- | :--- | :--- |
| **Interaction Model** | **100% Pre-Baked Inline Explainers** | Live per-story LLM chat box | Eliminates runtime server infrastructure, API key exposure, spinner latency, and offline failures while covering 90% of reader curiosity. |
| **Mobile Delivery** | **Standalone Android APK (Capacitor)** | Native Kotlin / Play Store build | Compiles `web/dist` into a true Android `.apk` (`com.andreictinn.parallax`) with native Back/status-bar/haptics and daily JSON updates from GitHub Pages at `$0` cost. |
| **Personalization Scope** | **Shared Curated Feed (≤5 Readers)** | Per-user accounts & custom feeds | Removes auth, user databases, and N× LLM synthesis multiplication—keeping daily compute deterministic and free. |

### `$0.00/Month` Unit Economics Breakdown
- **Compute & Cron (`GitHub Actions`):** ~3 mins/day × 30 days = ~90 mins/month (`$0` on public repositories).
- **LLM Inference (`Google AI Studio Free Tier`):** 6 Stage-1 triage calls + at most 10 Stage-2 stories (one repair retry each) = **~16 requests/day**, 26 at most before API retries (`$0` on the free tier). `gemini-3.5-flash-lite` makes the edition; a live trial used 18 requests. The fallback, `gemini-3.8-flash`, allows only 20 free requests a day, so it can rescue a few stories but not a whole edition.
- **Hosting & CDN (`GitHub Pages`):** ~120 KB static JSON per day + <50 KB gzipped app shell (`$0`).
