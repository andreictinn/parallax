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

The scheduled run starts at 17:17 UK time and makes **tomorrow's** edition. A backup at 20:17 does nothing if that edition already exists. GitHub can start either run many hours late, so the edition date follows the UK clock: from noon it is tomorrow's, before noon it is today's.

To make or replace an edition by hand (the same date rule applies unless you enter a date):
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
This checks the config, feed cleaning and one reference story. It makes no AI calls.

To compare models on the same real articles, with your key in `.env`:
```powershell
uv run python -m pipeline.compare_models --save gemini-3.5-flash-lite gemini-3.8-flash
```
Results go to `tmp/compare/` (gitignored). Live data is not touched. Never commit the saved articles: they are publishers' text.

---

## 6. Observability & Incident Recovery

- **Daily Health Check:** Every `daily-briefing.yml` execution writes a **Markdown Job Summary** visible in the GitHub Actions tab showing feeds fetched vs. failed, candidate items triaged, decks published, token usage, and latency.
- **If a Run Fails:** Atomic staging guarantees the live GitHub Pages app continues serving the existing 7-day editions unbroken, while the workflow opens/updates a `pipeline-alert` issue for visibility.

---

## 7. Updating the Phone App Without Losing Learning Data

Learning data lives only on the phone. An **in-place update** keeps it. **Uninstalling the app or clearing its data deletes it**, so never do either to fix an update.

### The signing key
Android only updates an app in place if the new APK is signed with the same key as the installed one. Parallax uses the debug key on the owner's PC: `%USERPROFILE%\.android\debug.keystore` (certificate SHA-256 starts `788d83de`).
- Keep a private copy of that file somewhere other than this PC. If it is lost, no future APK can update the installed app in place.
- Never commit it.
- Do **not** install the `parallax-debug-apk` file from GitHub Actions. GitHub signs it with a different, temporary key.

### Update steps
1. In the app: **Settings → Learning Data → Save backup file**. Check the file exists before continuing.
2. In `web/android/app/build.gradle`, increase `versionCode` by at least 1.
3. Build, from the repository root:
   ```powershell
   npm.cmd --prefix web run build
   Push-Location web; npx.cmd cap sync android; Pop-Location
   web\android\gradlew.bat -p web\android assembleDebug
   ```
4. Install over the existing app. The `-r` keeps its data:
   ```powershell
   & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r web\android\app\build\outputs\apk\debug\app-debug.apk
   ```
5. Open Learn and check that the module and card counts match.

If step 4 fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (wrong key) or `INSTALL_FAILED_VERSION_DOWNGRADE` (older version), **stop**. The installed app and its data are untouched. Fix the APK, not the phone.

### If the app says learning data could not be read
The original is kept unchanged under **Settings → Learning Data → Saved copies**. Save that copy to a file before trying anything else.
