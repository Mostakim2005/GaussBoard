# Phased Implementation Plan & Roadmap (`docs/modules/implementation-plan.md`)
> Authoritative record of GaussBoard's completed Modules 11–14 Pentagram integration phases and the remaining pending/paused feature roadmap, aligned with `@contract :: pentagram-interop` (`@pc-manager/contracts/pentagram-interop.md`, `@pc-manager/initiatives/pentagram-rag-completion.md`).

## 1. Decisions Locked for This Repository
* **Master standard:** `@contract :: pentagram-interop`, `@contract :: discovery-and-security`, `@contract :: topology-and-ports`.
* **Upstream-friendly separation:** Keep upstream-shared core lines in `main.js` minimal-diff so upstream commits keep cherry-picking cleanly; isolate every custom IPC handler, circuit engine and ecosystem integration inside `electron/*.cjs` and `src/js/core/*`.
* **Dual circuit simulation:** Retain the instant interactive solver in `src/js/core/circuit-sim.js :: IndustrialCircuitSim` for contactors, three-phase motors, the DMM and the acoustic synth, and keep `ngspice-wasm` (`src/js/core/spice-engine.js :: SpiceEngine`) as a switchable engine mode plus netlist export and external EDA handoff.
* **Hybrid CAS:** Retain `electron/cas-sympy.cjs :: evalSympy` with automatic pure-JS fallback in `src/js/core/scientific-math.js`.
* **Zero-context discovery and auth:** Resolve ports and paths from `%USERPROFILE%\.local\share\ecosystem-registry.json`, shared assets from `%LOCALAPPDATA%\SharedLibraries`, and bearer tokens from `%USERPROFILE%\.local\share\ecosystem-secrets.json`.

## 2. Completed Pentagram Integration Phases (Modules 11–14)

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

| ID | Severity | Target Anchors | Finding & Completed Upgrade |
| :--- | :--- | :--- | :--- |
| `M11-01` | High *(Phase 1 done)* | `electron/triarchy-bridge.cjs :: resolveObsidianVaultDir`, `:: parseGaussBoardDeepLink`, `:: deepLinkFromArgv`; `main.js :: registerDeepLinkSchemes`; `src/js/app.js :: focusObjectById`, `:: openBoardRef` | **Registry path and deep links:** vault resolver reads `data.apps.obsidian`; `gaussboard` and `gazboard` schemes are registered and dispatched to board/object focus handlers. |
| `M11-02` | High *(Phase 4 done)* | `preload.js :: onDeepLink`; `src/js/core/pentagram-sync.js :: syncBoardToEcosystem`; `src/js/insert.js :: prepareLocalVideoSource`, `:: insertVideoFromPath`; `src/js/ui/visualization-dialog.js :: VisualizationDialog` | **Orphaned bridges and listener gaps:** full translation coverage + unsubscribe on close; subtitle and remux bridges wired into video import/playback. |
| `M11-03` | Medium *(Phase 1 done)* | `electron/global-resources.cjs :: resolveEcosystemSecrets`; `electron/triarchy-bridge.cjs :: resolveObsidianApiConfig`, `:: postObsidianAgentManagerNote`, `:: syncToObsidianVault`; `electron/media-bridge.cjs :: findFfmpegExecutable` | **Windows 32K argv limit and FFmpeg lookup:** note sync uses loopback HTTP + Bearer auth with atomic UTF-8 fallback; FFmpeg resolves via toolchain registry. |
| `M12-01` | High *(Phase 2 done)* | `src/js/core/anki.js :: resolveAnkiConnectUrl`, `:: ensureCardXrefId`, `:: syncBoardToAnki`, `:: generatePracticeEngineBank`, `:: exportBoardToPracticeBank` | **Duplicate cards and hardcoded URL:** AnkiConnect URL resolves from ecosystem services; existing notes match by ID/`xref_id` before updating; Practice Engine banks export as Markdown. |
| `M12-02` | Medium *(Phase 2 done)* | `electron/cli-export.cjs :: hasCliFlags`, `:: readBoardArchive`, `:: inspectBoard`, `:: runCli`; `main.js :: isHeadlessCli` | **Headless JSON CLI surface:** inspect, Markdown export, and Canvas export run before the single-instance lock with documented exit codes. |
| `M13-01` | High *(Phase 3 done)* | `src/js/core/circuit-sim.js :: IndustrialCircuitSim`; `src/js/core/spice-engine.js :: SpiceEngine`, `:: generateSpiceNetlist`, `:: exportSpiceNetlistFile`, `:: SOLVER_MODES`; `electron/spice-bridge.cjs`; `src/js/ui/circuit-workbench.js :: CircuitWorkbenchModal` | **Dual circuit solver:** interactive solver preserved alongside switchable `ngspice-wasm` transient/AC analysis, waveform/netlist panels, netlist export, and external EDA launcher. |
| `M13-02` | Medium *(Phase 4 done)* | `src/js/core/markdown-sidecar.js :: collectBoardSidecarMetadata`, `:: generateMarkdownSidecar`; `src/js/core/anki.js :: generatePracticeEngineBank` | **Canonical frontmatter and Practice Engine alignment:** sidecar frontmatter includes `xref_id`, `source_uri`, `anki_note_ids`, `diagram_path`, and audio/subtitle transcript section. |
| `M14-01` | High *(Phase 4 done)* | `electron/rag-bridge.cjs :: postRagIngestEvent`, `:: searchRagEcosystem`, `:: requestAudioTranscription`, `:: sendToDeepTutor`; `src/js/core/pentagram-sync.js :: syncBoardToEcosystem`, `:: sendBoardContextToDeepTutor` | **Full five-app loop:** emits Markdown + Canvas + ingest event (PNG preview, transcripts, `cluster`/`domain` search forwarding), in-app search modal, Whisper bridge, and DeepTutor handoff. |
| `M14-02` | Medium *(Phase 3 done)* | `electron/triarchy-bridge.cjs :: checkEcosystemHealth`; `src/js/ui/circuit-workbench.js :: CircuitWorkbenchModal`; `src/js/ui/panels.js :: createPanels` | **UI ripple:** solver-mode selector + collapsible plot/netlist drawer; lazily probed Settings ecosystem health drawer; full 7-locale parity. |

## 3. Pending & Paused Implementation Queue

### Queue 1 — Lean Linked Or Attached Single PDF Lazy Render *(Pending)*
* **Goal:** Replace upfront multi-page bitmap pre-rendering (~25–80 MB bloat) with a single attached `.pdf` binary or SHA-256-verified external link plus lazy `pdf.js` viewport LRU rendering in `src/js/importers/pdf.js :: openPdf`, `:: pdfToPages`, `:: renderPageTo` and `src/js/insert.js :: insertDocument`.
* **Invariant:** Keep locked `doc.pages` slots and page geometry identical so existing ink/erasers stay aligned.

### Queue 2 — Deep PDF Text Select, Highlight, Search (`Alt+F`) & Links *(Pending)*
* **Goal:** Enable text selection/copy, persistent vector highlight/underline/strikeout markups anchored to document pages, safe external links (`src/js/platform/security.cjs :: safeExternalUrl`), and a document Find Bar on `Alt+F` (distinct from board `Ctrl+F`) using already-vendored `pdfjs-dist`.

### Queue 3 — LiquidText Active Reading And Pinch Workspace *(Pending)*
* **Goal:** Add a collapsible summary strip inside Split Workspace (`src/js/ui/split-workspace.js`), text-selection Pin-and-Tear excerpts, margin gutter expansion, and a multi-excerpt synthesis workspace using Split Workspace fold toggles (never overriding global two-finger pinch zoom).

### Queue 4 — Retired Audit Quality Of Life Followups *(Pending)*
* **Goal:** Auto-create a companion scratch board when splitting a single-board folder, auto-label video bookmarks with current timestamps, and display archive file-size previews in `src/js/ui/pagepicker.js :: choosePages`.

### Queue 5 — Live Collaboration Seam *(Deferred / Optional)*
* **Goal:** Optional live co-editing layered onto `src/js/core/store.js :: checkpoint` and `:: applyRemote` without altering the offline-first op-log model.

### Queue 6 — Multi Layer System And Page Depth *(Paused By Owner Directive — 2026-11-25)*
* **Constraint:** Explicitly paused because `doc.layers` + `obj.layerId` intersect Smart Slicing (`src/js/core/surface.js :: _paintOrder`), active-replay partitioning, concealed-cover secrecy, and legacy `.gaussboard`/`.gazboard` imports. Revisit only with dedicated invariant tests.

### Cross-Repo Dependency Note (Mermaid Manager `.mmd` Round-Trip)
* `electron/mermaid-bridge.cjs :: openInMermaidManager` writes temporary `.mmd` files and watches for saves; full seamless `Ctrl+S` save-back requires `Mermaid Manager`'s pending `.mmd` round-trip fix (`@mermaid-manager/docs/modules/implementation-plan.md`).

## 4. Verification Checklist
* `node scripts/smoke.js --new-features`
* `node scripts/i18n-check.js` (100% parity across 7 locales)
* `node --test test/ecosystem-bridges.test.mjs test/phase5-obsidian-and-graph.test.mjs test/p1-hardening.test.mjs`
* `node --test test/android-*.test.js`
* `python scripts/validate-repo.py`
