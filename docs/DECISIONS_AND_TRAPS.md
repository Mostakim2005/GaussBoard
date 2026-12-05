# Architectural Decisions, Waivers & Landmines (`DECISIONS_AND_TRAPS.md`)
> Records the load-bearing architectural pivots, intentional waivers, who made each choice, and the engineering traps never to touch. *(Historical and integration-log decisions live in `docs/modules/decision-history.md`; implementation anchors live in `docs/ARCHITECTURE.md`.)*

## 1. Load-Bearing Architectural Decisions

### Pure JS First With Optional Desktop Native WASM
Default to portable JavaScript and core vendored WASM at a relaxed ~20 MB PWA target, permitting optional desktop bridges and heavy libraries resolved through `SharedLibraries` or on-demand download.
* **Decision Maker:** Human - Project Owner *(relaxed on 2026-11-25 from a strict sub-15 MB cap once optional engines moved out of tree)*
* **Options Considered:**
  * **Rejected:** A hard ban on native addons plus a rigid size ceiling. It blocked useful desktop capabilities and still left duplicate vendor payloads in the repository.
  * **Chosen:** Keep core canvas, ink, op-log, circuit solving and crypto in portable JS/WASM; offload heavy optional libraries to `%LOCALAPPDATA%\SharedLibraries` on desktop and `CacheStorage` in the browser.
* **Code Anchors:**
  * `src/js/core/ink.js :: inkPath`
  * `src/vendor/libraries.json :: sharedRelPath`
  * `electron/library-manager.cjs :: checkLibraryAvailability`
  * `electron/spice-bridge.cjs :: resolveNgspiceWasmPath`

### Op Log Checkpoint Seam
Kept the editor on an operation log with checkpoint and remote apply, so LAN sync and any future collaboration need no editor changes.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Direct store mutation with ad-hoc sync patches. Replay, undo and sync drift apart, and every peer edit needs special-casing.
  * **Chosen:** Every write is a sequenced operation broadcast on the op channel, with full-state snapshots for checkpoints and a peer replay path that creates no undo entry and no echo.
* **Code Anchors:**
  * `src/js/core/store.js :: checkpoint`
  * `src/js/core/store.js :: applyRemote`
  * `src/js/core/store.js :: onOp`

### Stylus Inks Mouse Points
Remember the first stylus and reserve inking for it while the mouse selects and pans, leaving mouse-only setups unaffected.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** One mode for every pointer. Mouse and pen then fight over select versus draw on every stroke.
  * **Chosen:** First stylus contact is remembered; pen and highlighter ignore mouse draws, while select, lasso, note, text, shape and eraser still accept the mouse.
* **Code Anchors:**
  * `src/js/core/tools.js :: Interaction`
  * `src/js/core/tools.js :: PALM_SIZE`
  * `src/js/ui/panels.js :: createPanels`

### Conscious Exclusion Shift Straight Line
Refused upstream shift-hold straight-line snapping because it strips point timestamps and breaks the hold-to-shape and connector architecture.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Replaying upstream's `drawStraight` helper. It blocks the real-time timestamps that audio replay depends on and competes with connectors.
  * **Chosen:** Use the post-stroke dwell conversion, the ruler tool, or the line and connector shapes instead.
* **Code Anchors:**
  * `src/js/core/connectors.js :: routeOrthogonal`
  * `src/js/core/tools.js :: convertHeldStrokeToShape`
  * `src/js/core/ink.js :: inkPath`

### Upstream Relegation And EE Positioning
Relegated upstream GazBoard to third-party notices and established GaussBoard as an independent Electrical Engineering and STEM workstation honouring Carl Friedrich Gauss.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Keep upstream links and generic whiteboard branding. It confused users, and the feature set had diverged far past upstream's minimalist intent.
  * **Chosen:** Point README, About and export stamps at this repository, move upstream credit to `THIRD_PARTY_NOTICES.md`, and recommend upstream to casual whiteboard users.

```mermaid
flowchart LR
    classDef failedNode fill:#b91c1c,stroke:#7f1d1d,color:#ffffff
    classDef activeNode fill:#15803d,stroke:#14532d,color:#ffffff

    subgraph Superseded["Old Approach (Retired)"]
        A1[Generic whiteboard branding]:::failedNode -->|"caused"| A2[Upstream link confusion]:::failedNode
    end
    subgraph Active["Current Approach (Active)"]
        B1[Independent EE and STEM workstation]:::activeNode -->|"clean split"| B2[Upstream credit lives in notices]:::activeNode
    end

    subgraph Legend["Legend (Color Guide)"]
        L1[Red = retired branding path]:::failedNode
        L2[Green = active positioning]:::activeNode
    end
```
* **Code Anchors:**
  * `package.json :: homepage`
  * `src/js/export.js :: MADE_WITH`

### Centralized Hold Gesture Arbitration And Dual Dwell Timer
Centralised every long-press and dwell interaction into one manager with separate stationary and post-stroke timers, removing scattered timeouts.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Per-feature `setTimeout` calls. Drawing quickly across a component opened property dialogs, tiny dots converted into shapes, and stationary holds left stray ink dots.
  * **Chosen:** Two distinct phases — stationary dwell for modals and rings, post-stroke dwell for shape recognition — with an explicit ink-buffer abort on every stationary trigger and immediate cancellation on multi-touch. The full arbitration table lives in `docs/modules/rendering-and-gestures.md`.
* **Code Anchors:**
  * `src/js/core/hold-manager.js :: HoldGestureManager`
  * `src/js/core/hold-manager.js :: evaluateHold`
  * `src/js/core/tools.js :: abortActiveStroke`

### Smart Slicing Over Raw Index And Spatial Tiling
Implemented progressive rendering through smart slicing with atomic cover bundling, a dynamic frame budget and zoom level of detail, rejecting raw index slicing and spatial tile caching.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Upstream raw index slicing broke z-order, flashed secrets through answer covers and baked replay ink into static layers. A 512-pixel tile cache traded that for severe invalidation bugs during lasso moves and erasing.
  * **Chosen:** Slice in store paint order, pre-scan opaque covers to cull hidden strokes, exclude the active audio track, and scale the per-frame CPU budget by what is currently running.

### Tablet Aware Spline HUD And Multi Layer Pause
Shipped stylus-safe editable Bezier splines and a non-destructive whiteout eraser immediately, while explicitly pausing a multi-layer stack to protect slicing, replay and cover secrecy.
* **Decision Maker:** Human - Project Owner *(2026-11-25)*
* **Options Considered:**
  * **Paused:** A full per-object layer stack. Layer occlusion intersects the sliced paint order, the replay partition and backward file compatibility, so it needs dedicated invariant tests first.
  * **Chosen:** Splines and whiteout ride existing object schemas, with a pointer-aware finish mode so a stylus never commits a spline by accidental double-tap.
* **Code Anchors:**
  * `src/js/core/splines.js :: normalizeKnot`
  * `src/js/core/splines.js :: drawSpline`
  * `src/js/core/tools.js :: startSplinePress`
  * `src/js/core/tools.js :: finishSplineDraft`

### Upstream Minimal MainJS With Dual Circuit And Hybrid CAS
Keep upstream-shared lines in the Electron entry points minimal-diff for upstream cherry-picks while isolating custom features in companions and core modules, retaining both MNA and switchable SPICE.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Aggressively splitting upstream lines out of the entry points, which creates a merge conflict on every upstream pull, or deleting the Python CAS and JS circuit solver.
  * **Chosen:** Minimal hook points plus isolated companions, a switchable circuit engine, and the shared ecosystem contract for the sibling apps.
* **Code Anchors:**
  * `main.js :: handleIpc`
  * `src/js/core/circuit-sim.js :: IndustrialCircuitSim`
  * `electron/cas-sympy.cjs :: evalSympy`

---

## 2. Do-Not-Touch Engineering Landmines (Traps)

### Pt Timestamp Stripping
Never rebuild stroke points without preserving the timestamp field, or audio replay loses millisecond sync.
* **Strict Rule:** **NEVER** drop `p.t` in point generators, smoothing passes, curve fitters, drafting projections or partial-erase rebuilds.
* **Why This Trap Exists (Plain English):** Replay binary-searches ascending timestamps to decide how much ink to reveal. Without them an erased fragment replays at the wrong time or never, and smoothing silently breaks lecture playback.
* **Protected Code Anchors:**
  * `src/js/core/ink.js :: inkPath`
  * `src/js/core/erase.js :: splitStroke`
  * `src/js/core/tools.js :: compProject`

### Replay Overlay Partitioning
The base canvas must exclude the active audio strokes; replay strokes live only in the dynamic overlay pass.
* **Strict Rule:** **NEVER** bake strokes belonging to the active audio track into the frozen bitmap, and never let replay ink overpaint a concealed cover without a redraw.
* **Why This Trap Exists (Plain English):** Baking replay ink freezes the animation, overpainting covers leaks answers mid-playback, and allocating fresh ghosts every frame stalls long recordings.
* **Protected Code Anchors:**
  * `src/js/core/surface.js :: drawReplaySession`
  * `src/js/core/surface.js :: _freezeScene`
  * `src/js/core/render.js :: drawCurtain`

### Study Cover Secret Partitioning
Concealed covers must stay above replay ink, attach their contents to the cover state, and remain hittable as faint outlines once revealed.
* **Strict Rule:** **NEVER** render replay ink or freshly drawn strokes above a concealed cover, and never make a revealed cover unhittable.
* **Why This Trap Exists (Plain English):** Tape covers and rectangular covers are two subtypes of one object. Content attached to a cover follows its state, so a cover that is drawn in the wrong pass either hides the wrong things or cannot be tapped to re-conceal itself.
* **Protected Code Anchors:**
  * `src/js/core/render.js :: drawCurtain`
  * `src/js/core/surface.js :: _paintOrder`
  * `src/js/core/hit.js :: hitObject`

### Dual Pane Cross Contamination
Split panes must use separate stores, cameras, editors and undo paths, or reference-pane edits silently land on the main board.
* **Strict Rule:** **NEVER** route reference-pane text through the primary editor or the primary store, never read a captured left-board identifier after an await, and never let hover alone drive undo.
* **Why This Trap Exists (Plain English):** A shared editor places the caret with the wrong camera and commits to the wrong store, autosave races overwrite the newly selected board, and undo fires on the wrong pane.
* **Protected Code Anchors:**
  * `src/js/ui/split-workspace.js :: openBoardInSplit`
  * `src/js/ui/split-workspace.js :: flushLeftBoard`
  * `src/js/ui/textedit.js :: TextEditor`

### Untrusted Url And Path
Only http and https web URLs and allow-listed release paths may reach the OS; board text and picker queries are never HTML or filesystem paths.
* **Strict Rule:** **NEVER** pass board text to the shell without the safe-URL helper, never accept dot-dot traversal outside the resolved boards folder, and never build picker labels with `innerHTML` from typed queries.
* **Why This Trap Exists (Plain English):** File and script URLs plus dot-dot paths escape the sandbox, and markup injection through the board picker turns self-typed text into DOM execution.
* **Protected Code Anchors:**
  * `src/js/platform/security.cjs :: safeExternalUrl`
  * `src/js/platform/security.cjs :: isReleaseUrl`
  * `src/js/platform/path-security.cjs :: isPathWithin`

### WebM Default MP4 No Sound
WebM with audio is the default export; MP4 muxes video only and must always show its translated no-sound notice.
* **Strict Rule:** **NEVER** default the picker to MP4, and never let a missing asset or a throwing progress callback hang the frame pump without a named failure.
* **Why This Trap Exists (Plain English):** Users expect sound, but the MP4 path is video-only. A silent default produces half-hour silent lectures and a hung dialog.
* **Protected Code Anchors:**
  * `src/js/export-video.js :: VideoExporter`
  * `src/js/export-video.js :: exportReplayVideo`
  * `src/js/export-video.js :: exportStitchedReplayVideo`

### Bench Topology
Circuit drivers mutate nodes in place and armature state latches from completed potentials, or downstream LEDs freeze at their first value.
* **Strict Rule:** **NEVER** replace a driver node object after wires have copied it, never recompute contactor state mid-propagation, and never cap every series diode with a creeping exponential model.
* **Why This Trap Exists (Plain English):** Object replacement strands downstream nodes, half-propagated latching drops the contactor coil, and aggressive diode caps turn a 23 V bridge into millivolts while the HUD churns.
* **Protected Code Anchors:**
  * `src/js/core/circuit-sim.js :: step`
  * `src/js/core/circuit-sim.js :: addComponent`
  * `src/js/core/circuit-sim.js :: updateDMMReadout`

### Raw Index Slicing Cover Leak
Never slice board objects by arbitrary array indices without pre-culling strokes enclosed under opaque covers or excluding the active audio track.
* **Strict Rule:** **NEVER** render sliced objects in arbitrary batch sizes straight to a background layer without paint-order pre-filtering that culls strokes beneath concealed covers and excludes the active track.
* **Why This Trap Exists (Plain English):** On a board with thousands of objects, a cover at a high index and a hidden equation at a low index means a naive slicer draws the secret in the first batch and hides it in the third — an obvious secret flash. Slicing into background layers also bakes replay ink, violating the replay partition.
* **Protected Code Anchors:**
  * `src/js/core/surface.js :: _paintOrder`
  * `src/js/core/surface.js :: _paintHeavy`

### Gesture Menu Phantom Ink
Opening a modal or gesture HUD on pointer hold must explicitly discard the active inking buffer and its undo record.
* **Strict Rule:** **NEVER** open a stationary hold menu while a pointer is down without first aborting the active stroke.
* **Why This Trap Exists (Plain English):** On pointer down the ink engine already holds a one-point buffer. Holding still and lifting would commit that point, leaving stray dots across the canvas and phantom undo entries.
* **Protected Code Anchors:**
  * `src/js/core/tools.js :: abortActiveStroke`
  * `src/js/core/hold-manager.js :: evaluateHold`

### Finite Audio Duration Safeguard
Never trust a media element's duration without a finiteness check; keep the recorded wall-clock duration as the source of truth.
* **Strict Rule:** **NEVER** drive replay length from an unvalidated `audio.duration`. For in-app recordings use the recorded elapsed milliseconds; for imported audio use finite metadata when present and leave duration unknown when absent.
* **Why This Trap Exists (Plain English):** WebM and streamed sources report `Infinity` or `NaN` until metadata settles. A replay clock built on that value either never advances or ends instantly, and the waveform scrubber becomes unusable.
* **Protected Code Anchors:**
  * `src/js/core/audio-recorder.js :: finalDurationMs`
  * `src/js/core/replay.js :: mediaDuration`
  * `src/js/core/replay-clock.js :: replayStrokesForTrack`

### I18n Parity Gate
Every user-facing string must be wrapped and present in all seven locale dictionaries before a change counts as done.
* **Strict Rule:** **NEVER** ship a literal user-facing string, and never add a string to only one dictionary. English is the key, and a missing translation silently falls back to English, which hides the gap.
* **Why This Trap Exists (Plain English):** The parity checker compares key sets, not usage. A string added in code but absent from the dictionaries passes review and fails CI, or worse ships untranslated when the checker is skipped.
* **Protected Code Anchors:**
  * `src/js/i18n.js :: t`
  * `src/js/i18n.js :: LANGUAGES`
  * `scripts/i18n-check.js :: checkLanguage`

### Registry Schema Apps Path And 32K CLI Limit
Never read the Obsidian vault path from the wrong registry level, and never pass full Markdown bodies on a Windows CLI argument.
* **Strict Rule:** **ALWAYS** read the vault path from the registry's `data.apps.obsidian` entry, send large Obsidian notes over loopback HTTP or an atomic temp-rename fallback, and persist the Anki note identifier before adding notes again.
* **Why This Trap Exists (Plain English):** The registry nests application records under an `apps` map, so a flatter read returns nothing and silently disables sync. Windows caps a process command line at roughly 32 KB, so passing a full note either throws or truncates. Re-adding without a stored identifier duplicates every card.
* **Protected Code Anchors:**
  * `electron/triarchy-bridge.cjs :: resolveObsidianVaultDir`
  * `electron/triarchy-bridge.cjs :: syncToObsidianVault`
  * `src/js/core/anki.js :: syncBoardToAnki`
