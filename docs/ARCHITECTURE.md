# System Architecture & Visual Flows (`ARCHITECTURE.md`)
> Single living visual map of how GaussBoard works, why each tool was chosen, the canonical implementation code anchors, and safe extension recipes. *(Build and test commands live in root `AGENTS.md`.)*

## 1. High-Level Visual System Map
* **Plain-English Overview:** Pointer, audio, and file input all funnel into one engine core. The store records every change as a sequenced operation, the surface renders that state to a Canvas 2D stack, and the Electron main process or the browser adapter persists boards to disk. Sync, export, and ecosystem bridges all read the same store, so no feature needs its own data path.

```mermaid
flowchart TB
    classDef entryNode fill:#1d4ed8,stroke:#1e3a8a,color:#ffffff
    classDef coreNode fill:#0f766e,stroke:#115e59,color:#ffffff
    classDef storeNode fill:#15803d,stroke:#14532d,color:#ffffff
    classDef guardNode fill:#b91c1c,stroke:#7f1d1d,color:#ffffff

    Input([Pointer, audio, imported files]):::entryNode -->|"pointer events + p.t"| Tools[Tools and Interaction state machine]:::coreNode
    Input -->|"recorded audio track"| Recorder[AudioRecorder]:::coreNode
    Tools -->|"App applyOp"| Store[(Store: objects, pages, tracks, op log)]:::storeNode
    Recorder -->|"track metadata"| Store
    Store -->|"ordered objects"| Surface[Surface: 3-layer Canvas 2D composition]:::coreNode
    Surface -->|"baked ink + live overlay"| Screen([Rendered board]):::storeNode
    Store -->|"checkpoint / applyRemote"| Bridges[LAN sync, export, ecosystem bridges]:::coreNode
    Bridges -.->|"on failure"| Fallback[Local-only fallback]:::guardNode

    subgraph Legend["Legend (Color Guide)"]
        L1([Blue = user or external input]):::entryNode
        L2[Teal = engine and bridge logic]:::coreNode
        L3[(Green = persisted or rendered state)]:::storeNode
        L4[Red = failure guard]:::guardNode
    end
```

## 2. Tech Stack & Why We Chose It

| Layer | Tool / Library | Plain-English Reason Why |
| :--- | :--- | :--- |
| Desktop host | Electron ^43.4.1, electron-builder, electron-updater | One JavaScript codebase for Windows, macOS and Linux with in-app updates. |
| UI rendering | Vanilla ES modules + HTML5 Canvas 2D | Zero framework overhead keeps the pen loop at frame rate; no virtual DOM latency on ink. |
| Inking math | Pure-JS cubic Bezier with pluggable ink engines | Pressure support and velocity-weighted smoothing with no native build step. |
| Document model | Store plus operation log (`checkpoint` / `applyRemote`) | Undo, replay and sync share one seam, so no editor rewrite is needed per feature. |
| PDF import | `pdfjs-dist` 4.10.38 vendored, `pdf-lib` on demand | Browser and desktop render the same PDF offline without a server round-trip. |
| Office import | LibreOffice when present, `mammoth` plus OOXML fallback | Real layout when available, a readable fallback when not, and no cloud dependency. |
| Math | KaTeX, nerdamer, math.js, function-plot (SharedLibraries) | Offline TeX typesetting, CAS and graphing without a runtime CDN. |
| Media | `mp4-muxer` with WebCodecs/WebM | WebM keeps audio by default; MP4 is video-only and always warns. |
| Sync crypto | Node built-in `crypto` X25519 + AES-256-GCM | No extra supply-chain surface for classroom-scale handoff, offline by design. |
| Android | Kotlin + Jetpack Compose under `android/` | Native shell that reuses the same board and export contracts. |
| Web | PWA service worker with precache manifest | Installable browser board that works offline after first load. |

## 3. Core Subsystems

### Dual Runtime Platform
One shared application core runs as an Electron desktop app and as a browser PWA through a single `window.board` platform contract.
* **Plain-English Walkthrough:** The renderer never talks to the OS directly. In Electron, the preload script exposes a narrow `window.board` API through `contextBridge` with context isolation on. In the browser, the web storage, PDF, clipboard and file adapters implement the same contract, so the editor code above it never branches. LibreOffice-based conversion exists only on desktop.
* **Code Anchors:**
  * `main.js :: createWindow`
  * `main.js :: registerProtocol`
  * `preload.js :: clipboardWrite`
  * `src/js/platform/platform.js :: initPlatform`
  * `src/js/platform/web-storage.js :: saveBoard`
  * `src/js/platform/web-adapter.js :: createWebAdapter`
  * `src/js/platform/web-pdf.js :: generatePdfFromHtml`

### Document Model Op Log
Nothing mutates the document directly; every change is a sequenced operation that is applied, pushed to undo, and broadcast so sync needs no editor changes.
* **Plain-English Walkthrough:** The store owns objects keyed by ID, page geometry with margins, audio tracks, tags and aliases. Operations are add, delete, set, reorder and document-level changes. `checkpoint()` snapshots full state and resets the log; `applyRemote()` replays peer operations with no undo entry and no echo back to the sender.
* **Code Anchors:**
  * `src/js/core/store.js :: Store`
  * `src/js/core/store.js :: _apply`
  * `src/js/core/store.js :: checkpoint`
  * `src/js/core/store.js :: applyRemote`
  * `src/js/core/store.js :: onOp`
  * `src/js/core/pages.js :: pagesFrom`
  * `src/js/core/util.js :: unionBox`

### Inking Rendering
Full-speed Canvas 2D with three-layer composition, midpoint curves that never loop, and single-stroke rasterisation with zoom-aware level of detail.
* **Plain-English Walkthrough:** A stroke is one path stroked down its centreline, curved through sample midpoints and kept inside its control triangle, so width stays even like a felt pen while pressure sets the weight. Ink is stored exactly as captured and never thinned. Hover and rub feedback lives on a dedicated compositor element, so moving the eraser ring never repaints the board underneath.
* **Code Anchors:**
  * `src/js/core/ink.js :: inkPath`
  * `src/js/core/ink.js :: inkRuns`
  * `src/js/core/ink.js :: getInkEngine`
  * `src/js/core/render.js :: drawStroke`
  * `src/js/core/render.js :: drawNeon`
  * `src/js/core/render.js :: inkStyle`
  * `src/js/core/render.js :: boardPaint`
  * `src/js/core/render.js :: setPaintBand`
  * `src/js/core/surface.js :: Surface`
  * `src/js/core/surface.js :: _paintOrder`
  * `src/js/core/surface.js :: _paintHeavy`
  * `src/js/core/surface.js :: _getSliceBudgetMs`
  * `src/js/core/surface.js :: warmFreeze`

### Importers Conversion
Desktop conversion uses LibreOffice when installed and a hidden-window built-in fallback, while the browser renders PDFs offline with vendored PDF.js.
* **Plain-English Walkthrough:** Insert Document or a drag-drop hands the file to the converter. A headless LibreOffice conversion gives true layout; without LibreOffice, `mammoth` and a small OOXML reader run inside a hidden window and print to PDF. Every importer then hands off to the same page-picker contract, which returns chosen pages and a layout mode.
* **Code Anchors:**
  * `src/js/insert.js :: insertDocument`
  * `src/js/insert.js :: layoutPages`
  * `src/js/importers/pdf.js :: openPdf`
  * `src/js/importers/pdf.js :: pdfToPages`
  * `src/js/importers/pptx.js :: pptxToSlides`
  * `src/js/importers/slidemedia.js :: fixSlideMedia`
  * `src/js/ui/pagepicker.js :: choosePages`
  * `main.js :: convertWithSoffice`
  * `main.js :: convertWithHiddenWindow`
  * `msoffice.js :: convertWithMsOffice`

### Lan Sync Transport
Offline LAN handoff with no extra npm dependencies, using Node built-in crypto and explicit user acceptance before any board is saved.
* **Plain-English Walkthrough:** Discovery advertises on UDP 53319 and transfers use TCP 53318. Pairing codes expire after five minutes and five attempts. A received board shows sender, name, size and preview before the user chooses Keep both or Replace; declining drops the transfer without touching the boards folder. Firewall inspection and repair is Windows-specific and detect-only on macOS and Linux.
* **Code Anchors:**
  * `sync/protocol.js :: PROTOCOL`
  * `sync/protocol.js :: createPairingKeys`
  * `sync/protocol.js :: seal`
  * `sync/protocol.js :: open`
  * `sync/node.js :: createSyncNode`
  * `sync/node.js :: beginPairing`
  * `sync/firewall.js :: winInspect`
  * `sync/firewall.js :: repair`
  * `sync/desktop.js :: createSyncService`

### Engine Registry And SharedLibraries
Pure-JS-first engines plus optional heavy libraries resolved from `%LOCALAPPDATA%\SharedLibraries` on desktop or `CacheStorage` in the browser, all driven by one manifest.
* **Plain-English Walkthrough:** Core zero-network dependencies stay bundled in `src/vendor/`. Anything heavy resolves at first use through `libraries.json`: on desktop the library manager looks in the shared folder and falls back to the `app://` protocol, and in the browser the web adapter checks and fills `CacheStorage` under a strict HTTPS allowlist. If something is missing, the library inspector opens an interactive download modal instead of failing silently.
* **Code Anchors:**
  * `src/vendor/libraries.json :: sharedRelPath`
  * `electron/library-manager.cjs :: loadMergedManifest`
  * `electron/library-manager.cjs :: checkLibraryAvailability`
  * `electron/library-manager.cjs :: resolveSharedLibraryFile`
  * `electron/library-manager.cjs :: downloadLibraries`
  * `electron/global-resources.cjs :: resolveCommonLibrariesDir`
  * `electron/global-resources.cjs :: resolveEcosystemRegistry`
  * `src/js/core/lib-loader.js :: loadScriptLibrary`
  * `src/js/ui/library-inspector.js :: checkLibrariesOnStartup`
  * `src/js/ui/library-inspector.js :: promptMissingLibraries`

### Gesture Arbitration And Radial Hud
Hardware-differentiated gesture arbitration with dual dwell timers, domain priority dispatching, and a zero-dot radial shortcut ring.
* **Plain-English Walkthrough:** The coordinator replaces scattered timers with two distinct phases. A stationary dwell under the travel threshold opens a domain modal or, on empty canvas, the radial ring for a stylus and a context menu for a mouse. A post-stroke dwell converts a freehand line into a geometric shape. On any stationary trigger the active ink buffer is discarded first, so no one-point dot reaches the document or the undo stack, and a second finger cancels everything to protect pinch zoom.

```mermaid
flowchart TD
    classDef entryNode fill:#1d4ed8,stroke:#1e3a8a,color:#ffffff
    classDef coreNode fill:#0f766e,stroke:#115e59,color:#ffffff
    classDef outNode fill:#15803d,stroke:#14532d,color:#ffffff
    classDef guardNode fill:#b91c1c,stroke:#7f1d1d,color:#ffffff

    Down([Pointer down]):::entryNode -->|"count pointers"| Multi{Two or more fingers?}
    Multi -->|"yes"| Cancel[Cancel pending hold, allow pinch]:::guardNode
    Multi -->|"no"| Stationary[Start stationary dwell timer]:::coreNode
    Stationary -->|"moved past travel threshold"| PostStroke[Start post-stroke dwell timer]:::coreNode
    PostStroke -->|"paused long enough"| Shape([Convert stroke to shape]):::outNode
    Stationary -->|"held in place"| Discard[Discard active ink buffer]:::guardNode
    Discard -->|"hit circuit part or cover"| Domain([Open domain action]):::outNode
    Discard -->|"empty canvas: stylus"| Ring([Open radial ring]):::outNode
    Discard -->|"empty canvas: mouse"| Menu([Open context menu]):::outNode

    subgraph Legend["Legend (Color Guide)"]
        L1([Blue = pointer entry]):::entryNode
        L2[Teal = dwell arbitration]:::coreNode
        L3([Green = user-visible outcome]):::outNode
        L4[Red = abort and cancel guards]:::guardNode
    end
```
* **Code Anchors:**
  * `src/js/core/hold-manager.js :: HoldGestureManager`
  * `src/js/core/hold-manager.js :: evaluateHold`
  * `src/js/core/hold-manager.js :: setMode`
  * `src/js/ui/radial.js :: RadialMenu`
  * `src/js/core/tools.js :: abortActiveStroke`
  * `src/js/core/tools.js :: HOLD_TRAVEL`

### Cross App Ecosystem Bridges
Modular Electron IPC companions for shared-library resolution, Mermaid Manager round-trip editing, desktop SymPy CAS, FFmpeg remuxing, and Obsidian/Anki/RAG synchronisation.
* **Plain-English Walkthrough:** Custom integration logic is deliberately kept out of the upstream monoliths. Each companion module owns one integration and `main.js` only adds a require plus a dispatch hook. The global-resources module resolves shared libraries, the ecosystem registry and sanitised service URLs; the Mermaid bridge writes temporary zero-BOM files and watches them for user saves; the CAS module runs exact symbolic maths through local Python with a pure-JS fallback; the media bridge finds FFmpeg, sibling subtitles and remuxes containers; the triarchy bridge syncs Markdown sidecars and parses `gaussboard://` deep links.
* **Code Anchors:**
  * `electron/global-resources.cjs :: getEcosystemServices`
  * `electron/mermaid-bridge.cjs :: openInMermaidManager`
  * `electron/cas-sympy.cjs :: evalSympy`
  * `electron/media-bridge.cjs :: remuxToMp4`
  * `electron/media-bridge.cjs :: findSiblingSubtitle`
  * `electron/triarchy-bridge.cjs :: syncToObsidianVault`
  * `electron/triarchy-bridge.cjs :: parseGaussBoardDeepLink`
  * `electron/cli-export.cjs :: runCli`
  * `electron/rag-bridge.cjs :: postRagIngestEvent`
  * `electron/rag-bridge.cjs :: searchRagEcosystem`
  * `electron/spice-bridge.cjs :: getSpiceRuntimeStatus`

## 4. End-to-End Feature Flows

### Audio Ink Replay Loop
Capture voice and timestamped ink together, then replay the strokes in time with the audio without re-timing anything.
* **Plain-English Walkthrough:** While recording, each captured point carries its timestamp, so the track is a faithful log rather than an animation. On playback the replay engine walks that log against the audio clock, and the surface reveals strokes only in the live overlay pass so baked pixels never contain replay ink. A concealed answer cover is redrawn above the overlay, so playback can never leak a hidden answer.

```mermaid
flowchart LR
    classDef entryNode fill:#1d4ed8,stroke:#1e3a8a,color:#ffffff
    classDef coreNode fill:#0f766e,stroke:#115e59,color:#ffffff
    classDef outNode fill:#15803d,stroke:#14532d,color:#ffffff
    classDef guardNode fill:#b91c1c,stroke:#7f1d1d,color:#ffffff

    Mic([Microphone plus stylus]):::entryNode -->|"points carry p.t"| Rec[AudioRecorder and ink capture]:::coreNode
    Rec -->|"track metadata"| Track[(Board audio track)]:::outNode
    Track -->|"load on play"| Engine[ReplayEngine]:::coreNode
    Engine -->|"reveal up to time T"| Overlay[Surface overlay pass]:::coreNode
    Overlay -->|"secrets stay hidden"| Covers[Redraw concealed covers]:::guardNode
    Overlay -->|"strokes appear"| View([Board replays in sync]):::outNode

    subgraph Legend["Legend (Color Guide)"]
        L1([Blue = capture entry]):::entryNode
        L2[Teal = replay engine and surface]:::coreNode
        L3[(Green = stored track and final view)]:::outNode
        L4[Red = secrecy guard]:::guardNode
    end
```
* **Code Anchors:**
  * `src/js/core/audio-recorder.js :: AudioRecorder`
  * `src/js/core/replay.js :: ReplayEngine`
  * `src/js/core/replay.js :: loadTrack`
  * `src/js/core/replay.js :: mediaDuration`
  * `src/js/core/surface.js :: drawReplaySession`
  * `src/js/core/replay-clock.js :: replaySceneFilter`
  * `src/js/ui/audio-bar.js :: AudioBar`
  * `src/js/ui/audio-bar.js :: setWaveformBuffer`

### Document Import To Pages
Take any dropped document to a converted PDF, a page choice, and independently annotatable page objects on the board.
* **Plain-English Walkthrough:** The user drops or picks a file, conversion resolves to PDF, and the picker asks which pages and which layout. The chosen pages become locked page objects with a document identifier, so ink erases without ever damaging the page image, and the board grows or shrinks to fit the requested layout.
* **Code Anchors:**
  * `src/js/importers/pdf.js :: pdfToPages`
  * `src/js/importers/pdf.js :: renderPageTo`
  * `src/js/ui/pagepicker.js :: parseRange`
  * `src/js/insert.js :: layoutPages`

### Lan Board Handoff
Discover a peer, pair with a one-time code, transfer a sealed board, and require an explicit accept before it is stored.
* **Plain-English Walkthrough:** Both devices open a discovery socket; the sender picks a peer and a pairing code is shown on the receiver. Keys are X25519 and the board is sealed with AES-256-GCM. The receiver previews the transfer and must choose Keep both or Replace, after which the boards folder is written through the normal atomic save path.

## 5. Recipes & Productizable Interop Standard
* **Extension Recipes:** Step-by-step recipes for a new canvas tool, STEM engine/SharedLibrary, locale, or cross-app bridge live in `docs/modules/extension-recipes.md`.
* **Ecosystem Contracts:** `@contract :: pentagram-interop`, `@contract :: discovery-and-security`, `@contract :: topology-and-ports` (`@pc-manager/contracts/pentagram-interop.md`, `@pc-manager/initiatives/pentagram-rag-completion.md`).
