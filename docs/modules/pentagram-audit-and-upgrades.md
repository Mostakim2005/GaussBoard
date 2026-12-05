# Pentagram Integration Audit & Roadmap (`docs/modules/pentagram-audit-and-upgrades.md`)
> Source-verified record of the modules 11–14 audit, the CLI and automation work, the dual circuit solver, and the five-app Pentagram plus RAG Manager integration, with every phase marked complete.

## 1. Decisions Locked for This Repository
* **Master standard:** `ECOSYSTEM_INTEGRATION_CONTRACT.md` v2.0.0 (2026-11-23) in the `Index & Flowcharts` workspace.
* **Upstream-friendly separation:** Keep upstream-shared core lines in `main.js` minimal-diff so upstream commits keep cherry-picking cleanly; isolate every custom IPC handler, circuit engine and ecosystem integration inside `electron/*.cjs` and `src/js/core/*`.
* **Dual circuit simulation:** Retain the instant interactive solver in `src/js/core/circuit-sim.js :: IndustrialCircuitSim` for contactors, three-phase motors, the DMM and the acoustic synth, and add `ngspice-wasm` as a switchable engine mode plus netlist export and external EDA handoff.
* **Hybrid CAS:** Retain `electron/cas-sympy.cjs :: evalSympy` with automatic pure-JS fallback in `src/js/core/scientific-math.js`.
* **Zero-context discovery and auth:** Resolve ports and paths from the ecosystem registry, shared assets from `%LOCALAPPDATA%\SharedLibraries`, and bearer tokens from the ecosystem secrets file.

## 2. Module 11–14 Findings (Source-Verified)

| ID | Severity | Target Anchors | Finding & Upgrade |
| :--- | :--- | :--- | :--- |
| `M11-01` | High *(Phase 1 done)* | `electron/triarchy-bridge.cjs :: resolveObsidianVaultDir`, `parseGaussBoardDeepLink`, `deepLinkFromArgv`; `main.js :: registerDeepLinkSchemes`; `src/js/app.js :: focusObjectById`, `openBoardRef`; `package.json :: protocols` | **Broken registry path and dead deep links:** the vault resolver now reads the nested `data.apps.obsidian` entry, `gaussboard` and `gazboard` schemes are registered, and the deep-link channel is dispatched to the board-reference and focus handlers. |
| `M11-02` | High *(Phase 4 done)* | `preload.js :: onDeepLink`; `src/js/core/pentagram-sync.js :: syncBoardToEcosystem`; `src/js/insert.js :: prepareLocalVideoSource`, `insertVideoFromPath`; `src/js/ui/visualization-dialog.js :: VisualizationDialog` | **Orphaned bridges and listener gaps:** the visualization dialog gained full translation coverage and an unsubscribe on close, and the subtitle and remux bridges were wired into video import and playback. |
| `M11-03` | Medium *(Phase 1 done)* | `electron/global-resources.cjs :: resolveEcosystemSecrets`; `electron/triarchy-bridge.cjs :: resolveObsidianApiConfig`, `postObsidianAgentManagerNote`, `syncToObsidianVault`; `electron/media-bridge.cjs :: findFfmpegExecutable` | **Windows argument limit and missing FFmpeg lookup:** note sync moved from a CLI argument to loopback HTTP with bearer auth plus an atomic disk fallback, and FFmpeg now resolves through the registry toolchain entry. |
| `M12-01` | High *(Phase 2 done)* | `src/js/core/anki.js :: resolveAnkiConnectUrl`, `ensureCardXrefId`, `syncBoardToAnki`, `generatePracticeEngineBank`, `exportBoardToPracticeBank` | **Duplicate cards and a hardcoded URL:** the AnkiConnect URL resolves from ecosystem services, existing notes are matched by stored identifier or cross-reference tag before updating, and practice-engine banks export as Markdown. |
| `M12-02` | Medium *(Phase 2 done)* | `electron/cli-export.cjs :: hasCliFlags`, `readBoardArchive`, `inspectBoard`, `runCli`; `main.js :: isHeadlessCli` | **Headless JSON CLI surface:** inspect, Markdown export and Canvas export run before the single-instance lock, with documented exit codes and pure-Node archive reading. |
| `M13-01` | High *(Phase 3 done)* | `src/js/core/circuit-sim.js :: IndustrialCircuitSim`; `src/js/core/spice-engine.js :: SpiceEngine`, `generateSpiceNetlist`, `exportSpiceNetlistFile`, `SOLVER_MODES`; `electron/spice-bridge.cjs`; `src/js/ui/circuit-workbench.js :: CircuitWorkbenchModal` | **Dual circuit solver:** the interactive solver stayed untouched while a SPICE engine plus bridge added switchable transient and AC analysis, waveform and netlist panels, netlist export, and an external EDA launcher, all behind the SharedLibraries policy. |
| `M13-02` | Medium *(Phase 4 done)* | `src/js/core/markdown-sidecar.js :: collectBoardSidecarMetadata`, `generateMarkdownSidecar`; `src/js/core/anki.js :: generatePracticeEngineBank` | **Canonical frontmatter and practice-engine alignment:** sidecar frontmatter gained cross-reference, timestamp, source URI, Anki identifier and diagram path fields plus an audio and subtitle transcript section, keeping every existing key intact. |
| `M14-01` | High *(Phase 4 done)* | `electron/rag-bridge.cjs :: postRagIngestEvent`, `searchRagEcosystem`, `requestAudioTranscription`, `sendToDeepTutor`; `src/js/core/pentagram-sync.js :: syncBoardToEcosystem`, `sendBoardContextToDeepTutor` | **Full five-app loop:** board sync emits Markdown and Canvas output plus an ingest event with a PNG preview and transcripts, with an opt-in debounced auto-sync on save, an in-app ecosystem search modal, a Whisper transcription bridge, and a DeepTutor hand-off. |
| `M14-02` | Medium *(Phase 3 done)* | `electron/triarchy-bridge.cjs :: checkEcosystemHealth`; `src/js/ui/circuit-workbench.js :: CircuitWorkbenchModal`; `src/js/ui/panels.js :: createPanels` | **UI ripple:** the workbench gained a solver-mode selector with a collapsible plot and netlist drawer, Settings gained a lazily probed ecosystem health drawer, and all strings shipped with full locale parity. |

## 3. Dependency-Ordered Execution Phases

```mermaid
flowchart LR
    classDef p1 fill:#b91c1c,stroke:#7f1d1d,color:#ffffff
    classDef p2 fill:#0f766e,stroke:#115e59,color:#ffffff
    classDef p3 fill:#1d4ed8,stroke:#1e3a8a,color:#ffffff
    classDef p4 fill:#7c3aed,stroke:#4c1d95,color:#ffffff

    P1["Phase 1: bridge fixes and deep links"]:::p1 -->|"unblocks"| P2["Phase 2: headless CLI and Anki idempotency"]:::p2
    P2 -->|"enables"| P3["Phase 3: dual circuit solver and UI polish"]:::p3
    P3 -->|"feeds"| P4["Phase 4: RAG Manager and Pentagram sync"]:::p4

    subgraph Legend["Legend (Color Guide)"]
        L1["Red = bug and protocol fixes"]:::p1
        L2["Teal = CLI and Anki deduplication"]:::p2
        L3["Blue = dual SPICE and UI ripple"]:::p3
        L4["Purple = RAG Manager and Pentagram"]:::p4
    end
```

1. **Phase 1 — Bridge bugs and deep links *(completed)***
   * Fixed the nested registry vault path in `electron/triarchy-bridge.cjs :: resolveObsidianVaultDir` and resolved FFmpeg through the registry toolchain entry in `electron/media-bridge.cjs :: findFfmpegExecutable`.
   * Added `resolveEcosystemSecrets`, then replaced the large CLI content argument in `syncToObsidianVault` with loopback HTTP plus an atomic UTF-8 disk fallback, so large boards never hit the Windows argument limit.
   * Registered both protocols in package metadata and `main.js`, then dispatched the deep-link channel through the preload bridge to the board-reference and focus handlers so a link can jump to a board, object and page.
   * Wrapped the external-editor action in the translation function across all locales, fixed the code textarea lookup, and guaranteed bridge teardown on dialog close.
2. **Phase 2 — Anki deduplication, headless CLI, media bridges *(completed)***
   * Tracked the Anki note identifier and cross-reference on card objects in `src/js/core/anki.js :: syncBoardToAnki`, verified existing notes before updating, resolved the AnkiConnect URL from ecosystem services, fixed the occlusion crop coordinate lookup, and added practice-engine bank export with a ribbon entry.
   * Wired the subtitle finder and container remux into video import and playback in `src/js/insert.js`.
   * Added the headless CLI module invoked early in `main.js` before the single-instance lock, emitting JSON with documented exit codes.
3. **Phase 3 — Dual circuit solver and UI ripple *(completed)***
   * Kept the interactive solver as the default mode, added the SPICE engine and bridge with a mode switch, a collapsible transient and AC panel, netlist drawer, netlist export and external EDA launcher, all respecting the SharedLibraries policy.
   * Kept the entry points upstream-minimal, added a loopback ecosystem health prober and a lazy Settings drawer, with full locale parity.
4. **Phase 4 — RAG Manager and Pentagram synchronisation *(completed)***
   * Extended sidecar frontmatter with the contract fields and an audio and subtitle transcript section.
   * Added the RAG bridge and the pentagram sync module, wiring board sync with opt-in debounced auto-sync, an ingest event carrying a PNG preview and transcripts, an in-app ecosystem search modal, and a DeepTutor hand-off, with full locale parity.

## 4. Verification Checklist
* `node scripts/smoke.js --new-features` — active feature smoke suite.
* `node scripts/i18n-check.js` — 100% parity across all 7 locales at 2,480 keys.
* `node --test test/ecosystem-bridges.test.mjs test/phase5-obsidian-and-graph.test.mjs test/p1-hardening.test.mjs`
* `node --test test/android-*.test.js`
* Behavioural checks: a `gaussboard://open?board=<id>&obj=<objId>&page=2` link focuses the target object; a repeated Anki sync updates the existing note with zero duplicates; switching the circuit solver between the interactive and SPICE modes preserves relay and motor behaviour.
