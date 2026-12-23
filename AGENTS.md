# Project Operating Instructions (`AGENTS.md`)
> Inherits universal operating rules, tool routing, security boundaries, and delivery workflow from global `AGENTS.md`. Do not duplicate those rules here.

## 1. Run & Recover
- **Health & Diagnostics:** `.\doctor.bat` (or `.\doctor.bat --json`, `.\doctor.bat --smoke`)
- **Full Runbook & CLI Guide:** `docs/RUNBOOK.md`
- **Active feature smoke:** `npm run smoke:new` (24/24 capabilities)
- **I18n parity check:** `node scripts/i18n-check.js` (7 locales, 2,568+ keys; live count enforced by script)
- **Unit & security tests:** `node --test test/*.test.mjs test/path-security.test.cjs test/storage-location.test.js test/android-*.test.js`
- **Structure & Doc Parity:** `python scripts/validate-repo.py`.
- **Doc Impact Check:** `python "%USERPROFILE%\.agent-framework\skills\repo-sync\scripts\doc_graph.py" impact --git-diff .`

## 2. Repository Identity & Stack
- **Project Name:** GaussBoard
- **Verification Mode:** `GitHub-First (Remote Configured)`
- **Runtime / Stack:** Node.js v20+ (CI pins Node 22), vanilla ES6 modules, Electron ^43.8.1 (`43.8.3` in lockfile), HTML5 Canvas 2D with zero frontend frameworks (`window.board` contract across Electron + PWA).
- **Target OS / Output:** Windows x64 portable `.exe` + NSIS installer (`dist/`), macOS dmg/zip, Linux AppImage/deb, Android APK (`android/`).
- **Shared Libraries & Local Ports:** Optional heavy engines resolve from `%LOCALAPPDATA%\SharedLibraries` via `src/vendor/libraries.json`; ecosystem peers from `%USERPROFILE%\.local\share\ecosystem-registry.json` (`Obsidian Agent Manager :27125`, `RAG Manager :27130`, `DeepTutor :8001`, `AnkiConnect :8765`); LAN handoff uses UDP `53319` discovery & TCP `53318` transfer.
- **Integrates With:** `RAG Manager` (`:27130`), `Obsidian Agent Manager` (`:27125`), `Mermaid Manager`, `DeepTutor` (`:8001`), `AnkiConnect` (`:8765`), `Anki Pentagram Bridge` (`:8766`), `@contract :: pentagram-interop` (`@pc-manager/contracts/pentagram-interop.md`, `@pc-manager/initiatives/pentagram-rag-completion.md`)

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
- `scripts/` — smoke runner, i18n parity/extraction, web build, `doctor.py`, `validate-repo.py`, `report-ci-failure.py`.
- `docs/` — Plain Markdown suite (`PRODUCT.md`, `ARCHITECTURE.md`, `DECISIONS_AND_TRAPS.md`, `RUNBOOK.md`, `modules/implementation-plan.md`, `modules/ee-and-stem-engines.md`, `modules/drafting-and-ink-tools.md`, `modules/documents-and-knowledge.md`, `modules/rendering-and-gestures.md`, `modules/extension-recipes.md`, `modules/decision-history.md`, `releases/ANDROID_READINESS.md`).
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

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **GaussBoard** (13135 symbols, 46674 relationships, 964 execution flows).

> Index stale? Run `node .gitnexus/run.cjs analyze --index-only` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? Bootstrap with `npx`, `bunx`, or `pnpm dlx` — e.g. `bunx gitnexus@latest analyze` (npm 11 npx crash; #1939).

## Always Do

- **MUST run impact before editing.** Use `impact({target: "symbolName", direction: "upstream"})` or `node .gitnexus/run.cjs impact "symbolName" --direction upstream --repo .`; report callers, processes, and risk. Never substitute grep for graph analysis.
- **MUST analyze graph changes before committing.** Use `detect_changes({scope: "all"})` (MCP) or `node .gitnexus/run.cjs detect-changes --scope all --repo .` (CLI fallback). `partial: true` or `truncated: true` is not a clean check — a zero means unseen, not unaffected; re-run it. For regression review: `detect_changes({scope: "compare", base_ref: "main"})` or `node .gitnexus/run.cjs detect-changes --scope compare --base-ref "main" --repo .`.
- MUST warn on HIGH/CRITICAL `risk` pre-edit; never use `riskSharedAxes` to waive a HIGH/CRITICAL `risk` warning. Compare File/symbol: MCP File omits axes; Graph-RAG expands File.
- **MUST treat `risk: UNKNOWN` as unresolved, not as low.** An empty caller set is not evidence the symbol is unused — it can also mean the callers are not resolvable by the index (plain-object property access, dynamic dispatch, cross-language calls). `impact` pairs `UNKNOWN` with a `riskNote` saying so. Confirm with a text search before treating the symbol as safe to change or delete; do not proceed on the strength of a zero.
- **MUST use `query({search_query: "concept"})` for concepts/flows, `context({name: "symbolName"})` for a named symbol, or `impact` for blast radius, on read-only callers, dependencies, imports, or execution flow.** Graph first; text search only for empty/`UNKNOWN`/literals.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method before MCP/CLI impact analysis.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis, and never read `UNKNOWN` as an all-clear — it means the walk could not answer, which is the one verdict that requires confirming by other means.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit before MCP/CLI graph change analysis.

## Resources

| Resource | Use for |
| --- | --- |
| `gitnexus://repo/GaussBoard/context` | Codebase overview, check index freshness |
| `gitnexus://repo/GaussBoard/clusters` | All functional areas |
| `gitnexus://repo/GaussBoard/processes` | All execution flows |
| `gitnexus://repo/GaussBoard/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
| --- | --- |
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
