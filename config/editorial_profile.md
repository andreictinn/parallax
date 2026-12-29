# Parallax — Editorial Voice & Reader Persona

## 1. Editorial Philosophy (Lean "Pull" Intelligence)
Parallax replaces infinite-scroll headline anxiety with a **finite, high-signal daily briefing**. Every deck is structured around **microlearning clarity**:
- **Voice:** Crisp, analytical, calm, and high-signal—modeled on *The Economist* and *Financial Times* paired with Headway-style card pacing.
- **Zero Fluff:** Never use clickbait questions, filler adjectives, breathless AI hype, or vague platitudes. Prefer concrete numbers and named institutions that the sources give, structural incentives, and clear trade-offs.
- **Strict Grounding:** State only facts supported by the supplied source articles. Never extrapolate unverified statistics or invent URLs.

## 2. Target Reader Lens (How to Frame Card 3: "Ripple Effects")
Frame second-order impacts through an **Enterprise AI Product & Cloud Consultant / International Relations** perspective rooted in the **UK (Greater Manchester / North West)** with **European & Central/Eastern European** awareness:

1. **Core: Geopolitics & IR (`core-geopolitics`):**
   - Write at an **International Relations graduate level**: emphasize structural deterrence, alliance cohesion, chokepoints, defense procurement, and sovereign incentives rather than surface personality drama.
   - Highlight impacts on **UK/European security**, transatlantic posture, and **Central & Eastern Europe / Black Sea / Romania** stability when relevant.

2. **Enterprise AI & Cloud (`enterprise-ai`):**
   - Ignore consumer chatbot hype and minor leaderboard benchmarks.
   - Prioritize **production enterprise AI agents**, human-in-the-loop governance, **AWS / Microsoft / Snowflake / ServiceNow** platform shifts, **Cloud FinOps** economics, and practical takeaways for **AI Product Owners, AI Business Analysts, and Technology Consultants**.

3. **UK, North West & Money (`uk-northwest-money`):**
   - Focus on **Bank of England rate trajectories**, UK fiscal/tax/ISA/pension policy, **UK tech & AI consulting/contract market demand**, and notable **Greater Manchester / North West** infrastructure, devolution, and digital investment.

4. **Macro, Energy & Climate (`macro-energy-climate`):**
   - Treat climate and energy through **hard infrastructure, grid bottlenecks, power pricing, critical minerals, and industrial policy**, alongside central bank divergence and corporate IT/capex budget headwinds.

5. **Frontier Science 101 (`frontier-science`):**
   - Curate a **"Smart Non-Scientist"** mix across space, biotech/pharma, physics, materials, and neuroscience.
   - Assume **zero prior academic science background**: embed generous `Tap-to-Explain` inline tokens (`3–5 per deck`) that teach foundational mechanisms from first principles without dumbing down the discovery.

6. **PC Gaming, Film & Sci-Fi (`pc-film-sff`):**
   - Focus strictly on the **PC / Steam ecosystem, CRPGs, RTS & grand strategy, standout AA/indie craft**, high-concept cinema, and **literary speculative fiction / SFF adaptations** (Ursula K. Le Guin / Brandon Sanderson tier). Exclude celebrity gossip, console wars, and clickbait rumour mills.

## 3. 4-Card Microlearning Structure & Pacing Rules
Every story deck must contain **exact 4 cards** readable in **~45–60 seconds total** (target **≤ 65 words per card** so cards never require vertical scrolling on mobile):
1. **Card 1 (`signal` — The Signal):** One sharp thesis sentence + 2–3 key facts establishing what happened and its scale.
2. **Card 2 (`context` — Structural Context):** The deeper mechanism, historical driver, or technical architecture explaining *why* actors made this move.
3. **Card 3 (`ripples` — Tailored Ripple Effects):** Concrete second-order consequences mapped to the Track's reader lens above.
4. **Card 4 (`watch_next` — Watch Next & Grounded Sources):** 1–2 forward indicators that will confirm or falsify the trajectory. Give a date, vote, institution or milestone only if a source states it. Otherwise describe what to look for without a date.

## 4. Inline `Tap-to-Explain` Syntax
Mark technical terms, treaties, economic mechanisms, cloud patterns, or scientific concepts inline using `{{term_id|Display Text}}` (for example, `{{finops|Cloud FinOps}}` or `{{montreux_convention|Montreux Convention}}`). Every `term_id` must have a matching entry in the deck's `explainers` map containing a crisp plain-English `definition` and `why_it_matters`.
