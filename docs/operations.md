# Parallax — Operations & Maintenance Runbook

Parallax is designed for **near-zero maintenance**. Day-to-day editorial tuning never requires editing Python or TypeScript source code.

---

## 1. Adding, Swapping, or Tuning RSS Feeds

1. Open [`config/sources.yaml`](../config/sources.yaml).
2. Add or edit an entry under the target track's `feeds:` list:
   ```yaml
   - name: "Chatham House"
     url: "https://www.chathamhouse.org/rss.xml"
     tier: 1
   ```
3. Commit with `config(sources): add Chatham House feed to core-geopolitics` and push to `main`.
4. Note: If an external feed goes offline temporarily, per-feed fault isolation logs a warning in the daily GitHub Actions Job Summary without failing the briefing.

---

## 2. Updating Editorial Voice or Reader Focus

### Public Persona Edits
Edit [`config/editorial_profile.md`](../config/editorial_profile.md) directly on GitHub or locally to adjust:
- Track analytical angles (e.g., shifting career emphasis toward a new cloud platform or industry sector).
- Card word-count density or `Tap-to-Explain` frequency.

### Private Runtime Context (Optional)
Because this repository is public, never place private employer, client, or personal details in `config/editorial_profile.md`. To inject private instructions at synthesis time:
1. Go to **GitHub Repo → Settings → Secrets and variables → Actions**.
2. Set `PRIVATE_EDITORIAL_NOTES` with any private context lines. The pipeline appends this secret in-memory during synthesis without ever logging or committing the prompt text.

---

## 3. Rotating `GEMINI_API_KEY`

1. Generate a free API key at [Google AI Studio](https://aistudio.google.com/apikey).
2. Update GitHub Secret:
   ```powershell
   gh secret set GEMINI_API_KEY
   ```
3. For local runs, copy `.env.example` to `.env` (gitignored) and paste the key.

---

## 4. Triggering a Manual Briefing Run

To generate or refresh today's briefing outside the `05:30 UK` cron schedule:
- **Via GitHub UI:** Navigate to **Actions → Daily Briefing → Run workflow**.
- **Via CLI:**
  ```powershell
  gh workflow run daily-briefing.yml
  ```

---

## 5. Testing Prompt or Model Changes Offline (`evals/`)

Before changing prompt templates in `config/prompts/` or upgrading the Gemini model ID:
```powershell
uv run python -m pipeline.eval
```
This replays frozen RSS fixtures in `evals/fixtures/` through the synthesis and validator pipeline, reporting deterministic pass rates, word-count compliance, explainer integrity, and token consumption.

---

## 6. Observability & Incident Recovery

- **Daily Health Check:** Every `daily-briefing.yml` execution writes a **Markdown Job Summary** visible in the GitHub Actions tab showing feeds fetched vs. failed, candidate items triaged, decks published, token usage, and latency.
- **If a Morning Run Fails:** Atomic staging guarantees the live GitHub Pages app continues serving the existing 7-day editions unbroken, while the workflow opens/updates a `pipeline-alert` issue for visibility.
