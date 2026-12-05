# Operations Runbook & CLI Guide (`RUNBOOK.md`)
Milestone operations guide for `GaussBoard` (`v6.12.0+`) covering desktop/web startup, headless CLI export, targeted test verification, and recovery. *(Pending/paused features live in [implementation-plan.md](modules/implementation-plan.md).)*

## 1. Quickstart Commands
* **Start Desktop App:** `npm start`
* **Start Web PWA Server:** `npm run serve:web`
* **Health Check (Human):** `.\doctor.bat`
* **Health Check (JSON):** `.\doctor.bat --json`
* **Smoke Test:** `.\doctor.bat --smoke`
* **Save Diagnostic Report:** `.\doctor.bat --report`
* **Full Feature Smoke:** `npm run smoke:new`

## 2. CLI & Script Navigation Guide

| Command | Purpose | Key Flags | Example |
| :--- | :--- | :--- | :--- |
| `electron . --cli-inspect` | Inspect a `.gaussboard` archive headlessly | `--json` | `npx electron . --cli-inspect board.gaussboard --json` |
| `npm run smoke:new` | Run 24-capability active feature smoke suite | — | `npm run smoke:new` |
| `node scripts/i18n-check.js` | Verify 100% translation parity (7 locales) | — | `node scripts/i18n-check.js` |
| `npm run build:web` | Build standalone offline PWA bundle | — | `npm run build:web` |
| `npm run dist:win` | Package Windows portable + NSIS installer | — | `npm run dist:win` |

## 3. Targeted Test & Smoke Matrix

| Feature / Area | Targeted Unit or Integration Test | 1-Line Smoke Check |
| :--- | :--- | :--- |
| Core features & i18n parity | `npm run smoke:new` | `node scripts/i18n-check.js` |
| Rendering, gestures & replay | `node --test test/sliced-rendering.test.mjs test/hold-manager.test.mjs test/replay-reading.test.mjs` | `.\doctor.bat --smoke` |
| Pentagram, Obsidian & RAG bridges | `node --test test/ecosystem-bridges.test.mjs test/phase5-obsidian-and-graph.test.mjs test/p1-hardening.test.mjs` | `python scripts/validate-repo.py` |
| Multi-pane, tabs & SharedLibraries | `node --test test/multi-window.test.mjs test/tabs-and-libraries.test.mjs` | `.\doctor.bat --json` |
| Android native bridge & LAN sync | `npm run test:android` | `npm run test:sync` |

## 4. Diagnostics & State Locations
* **Diagnostic Report:** `.\doctor.bat --report` writes `%USERPROFILE%\Downloads\GaussBoard - Diagnostic Report.md`.
* **Shared Optional Engines:** `%LOCALAPPDATA%\SharedLibraries` (manifest `src/vendor/libraries.json`).
* **Registry & Secrets (Outside Git):** `%USERPROFILE%\.local\share\ecosystem-registry.json`, `%USERPROFILE%\.local\share\ecosystem-secrets.json`.

## 5. Common Failures & Exact Fixes

| Symptom / Error | Likely Cause | Exact Fix |
| :--- | :--- | :--- |
| `i18n-check.js` fails after UI edit | Missing translation key in 1+ of 7 locales | Wrap string in `t('...')` and add matching key to all 7 locale files in `src/locales/` |
| Optional math/SPICE/rough engine missing | SharedLibrary not downloaded locally | Open Library Inspector in GaussBoard or check `%LOCALAPPDATA%\SharedLibraries\libraries.json` |
| Obsidian sync fails on large boards | Vault lookup or 32K CLI limit | Ensure `Obsidian Agent Manager` (`:27125`) is running or check `data.apps.obsidian.vaultPath` in `ecosystem-registry.json` |
| Duplicate Anki cards created | Missing `xrefId` / `ankiNoteId` sync | Inspect `src/js/core/anki.js` and ensure card `xref_id` metadata persisted before re-sync |
