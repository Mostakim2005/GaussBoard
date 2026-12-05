# Project Operating Instructions (`AGENTS.md`)
> Inherits universal operating rules, tool routing, security boundaries, and delivery workflow from global `AGENTS.md`. Do not duplicate those rules here.

## 1. Run & Recover
- **Active feature smoke:** `npm run smoke:new` (24/24 capabilities)
- **I18n parity check:** `node scripts/i18n-check.js` (7 locales, 2,480 keys)
- **Unit & security tests:** `node --test test/*.test.mjs test/path-security.test.cjs test/storage-location.test.js test/android-*.test.js`
- **Structure & Doc Parity:** `python scripts/validate-repo.py`.

## 2. Repository Identity & Stack
- **Project Name:** GaussBoard
- **Verification Mode:** `GitHub-First (Remote Configured)`
- **Runtime / Stack:** Node.js v20+ (CI pins Node 22), vanilla ES6 modules, Electron ^43.4.1, HTML5 Canvas 2D with zero frontend frameworks (`window.board` contract across Electron + PWA).
- **Target OS / Output:** Windows x64 portable `.exe` + NSIS installer (`dist/`), macOS dmg/zip, Linux AppImage/deb, Android APK (`android/`).
- **Shared Libraries & Local Ports:** Optional heavy engines resolve from `%LOCALAPPDATA%\SharedLibraries` via `src/vendor/libraries.json`; ecosystem peers from `%USERPROFILE%\.local\share\ecosystem-registry.json` (`Obsidian Agent Manager :27125`, `RAG Manager :27130`, `DeepTutor :8001`, `AnkiConnect :8765`); LAN handoff uses UDP `53319` discovery & TCP `53318` transfer.

## 3. Verification & Build Commands
*(Mirrored in `.github/workflows/ci.yml` and `smoke.yml`.)*
- **I18n & Smoke Gate:** `node scripts/i18n-check.js` and `npm run smoke:new`
- **Unit, Security & Android Tests:** `node --test test/*.test.mjs test/path-security.test.cjs test/storage-location.test.js test/android-*.test.js`
- **Sync / Web / Tablet / Android / Full Suites:** `npm run test:sync`, `npm run test:web`, `npm run test:tablet`, `npm run test:android`, `npm run test:all`
- **Build & Package:** `npm run dist:win`, `npm run dist:mac`, `npm run dist:linux`, `npm run build:web`
- **Structure & Doc Parity:** `python scripts/validate-repo.py`.

## 4. Repository Layout
- `.github/workflows/` — `ci.yml`, `smoke.yml`, `android.yml`, `android-release.yml`, `release.yml`, `release-channel-guard.yml`.
- Root Electron main-process files (`main.js`, `preload.js`, `storage-location.js`, `soffice.js`, `msoffice.js`, `updater.js`, `zsync.js`) kept minimal-diff for `upstream/main`.
- `electron/` — CommonJS IPC companions (`global-resources`, `library-manager`, `mermaid-bridge`, `cas-sympy`, `media-bridge`, `triarchy-bridge`, `cli-export`, `spice-bridge`, `rag-bridge`).
- `src/js/core/` — engine modules; `src/js/ui/` — dialogs/panels/HUD; `src/js/platform/` — desktop/web/android adapters; `src/js/importers/` — PDF/PPTX readers; `src/vendor/`, `src/locales/`.
- `sync/` — offline LAN handoff (`protocol`, `node`, `firewall`, `desktop`).
- `scripts/` — smoke runner, i18n parity/extraction, web build, `validate-repo.py`, `report-ci-failure.py`.
- `docs/` — Plain Markdown suite (`PRODUCT.md`, `ARCHITECTURE.md`, `DECISIONS_AND_TRAPS.md`, `modules/`).
- `preview/` — on-demand HTML visual previews (never inside `docs/`).
- `android/` — Kotlin + Jetpack Compose shell.

## 5. Critical Trap Warnings
*(Full rationale and code anchors live in `docs/DECISIONS_AND_TRAPS.md`.)*
- **Replay Overlay Partitioning:** Base canvas passes must exclude the active audio track; replay ink lives only in dynamic overlay pass.
- **Pt Timestamp Stripping:** Never rebuild stroke points without `p.t`.
- **Finite Audio Duration Safeguard:** Never trust `audio.duration` without `isFinite()`; keep recorded wall-clock duration as truth.
- **I18n Parity Gate:** Every user-facing string needs `t('...')` in all 7 locale dictionaries.
- **Study Cover Secret Partitioning:** Concealed covers redraw above replay ink and stay hittable as faint outlines when revealed.
- **Registry Schema Apps Path & 32K CLI Limit:** Read `reg.data.apps.obsidian.vaultPath`; never pass full note bodies on Windows CLI argv.
- **Dual Pane Cross Contamination:** Split panes never share a store, camera, text editor, or undo path.
- **Gesture Menu Phantom Ink:** A hold opening a menu/HUD must discard active ink buffer first.
