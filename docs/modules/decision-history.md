# Decision & Integration History (`docs/modules/decision-history.md`)
> The chronological record of branch lineage, upstream triage, audit passes, packaging changes, and integration decisions that shaped the current codebase but no longer need to sit in the main decision file.

## Branch Lineage & Audit Passes

### Opencode 692 LATEST Over Antigravity 489
Treat the newest local snapshot as the active lineage and older trees as history, never overwriting newer local work with an older copy.
* **Decision Maker:** Agent - Approved By Human
* **Options Considered:**
  * **Rejected:** Merging two divergent snapshots or copying the older tree. The older copy predates the STEM engines and the hardening work, so merging would have regressed features.
  * **Chosen:** The newest tree (version 6.9.2 at the time) became the source, and the new repository started with fresh history.
* **Code Anchors:**
  * `package.json :: version`

### Hardening Audit Live Code Over Dossiers
Audited the release against live source rather than trusting dossier status claims, fixing the P0 and P1 findings and logging the remainder.
* **Decision Maker:** Agent - Approved By Human
* **Options Considered:**
  * **Rejected:** Dossier self-attestation, because the status text had drifted from the code.
  * **Chosen:** A two-tier audit with an interruption-safe log plus focused regression suites, so every claim maps to a test.
* **Code Anchors:**
  * `src/js/core/store.js :: checkpoint`
  * `src/js/core/ink.js :: inkPath`

### Upstream Commit Classification And Triage
Sorted every upstream commit into strict safety tiers — merge the safe ones, quarantine the risky ones on a side branch, and explicitly prohibit the two that collide with replay and timestamps. Ongoing commit-by-commit audits and watermarks are tracked in `docs/UPSTREAM_SYNC.md`.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** A blind upstream merge. It conflicted across package metadata, the app entry, and the tool engine, and would have wiped the EE tools, circuit simulation and audio replay.
  * **Chosen:** Per-commit classification with an evaluation branch for anything touching the ink or render loops.

| Tier | Content | Outcome |
| :--- | :--- | :--- |
| Approved safe | Music staff and guitar-tab paper, view mode, page strip, bounded table repair, view-mode smoke coverage, travel-distance guard for the hold menu, margin-inking stability, ruler close button and toolbar ergonomics | Merged into main |
| Hardened and integrated | Set squares and protractor, typed angle entry | Merged after enforcing timestamp preservation, stylus-only edge snapping, connector bypass, and full locale parity |
| Quarantined | Press-and-hold radial ring, sliced rendering for heavy boards | Later rebuilt as the present gesture manager and smart slicing, with the replay and cover guards added first |
| Prohibited | Shift-hold straight lines, naive stroke replay and upstream graphing | Rejected: the first strips timestamps, the second destroys millisecond audio sync |

* **Code Anchors:**
  * `src/js/ui/pagestrip.js :: PageStrip`
  * `src/js/core/store.js :: repairTable`
  * `src/js/core/tools.js :: HOLD_TRAVEL`
  * `src/js/core/tools.js :: EDGE_PANNABLE`

### Base Smoke Suite Restoration And Text Autosizing
Restored the full base smoke suite by fixing a missing table helper import, restoring organic text-box auto-sizing, and cleaning a dynamic translation call.
* **Decision Maker:** Agent - Approved By Human
* **Options Considered:**
  * **Rejected:** Forcing every text object into a fixed markdown card and relying only on the fast feature smoke. Whiteboard users expect ordinary text boxes to shrink to the typed words.
  * **Chosen:** Fix the import, restrict fixed card sizing to explicit window-style cards and objects that opt out of auto-sizing, fix the dynamic translation call, and modernise the smoke assertions for the current brand and extension.
* **Code Anchors:**
  * `src/js/core/store.js :: tableDim`
  * `src/js/ui/textedit.js :: fitBox`
  * `src/js/core/technical-linter.js :: CITATION_RULES`

## Platform & Packaging

### Android Platform Parity And Format Alignment
Aligned the Android bridge and storage modules to this project's branding and native board format, reaching a fully passing Android suite.
* **Decision Maker:** Agent - Approved By Human
* **Options Considered:**
  * **Rejected:** Leaving Android pointed at upstream endpoints. Font downloads and update checks then fail or point at the wrong repository, and the file picker refuses the current board extension.
  * **Chosen:** Update the font sources, release check base, document intent filters and app label, while keeping backward-compatible reads for the legacy extension and legacy folder names.
* **Code Anchors:**
  * `android/app/src/main/java/com/gazboard/app/MainActivity.kt :: FONT_SOURCES`
  * `android/app/src/main/java/com/gazboard/app/BridgeFiles.kt :: normalizeBoardDuplicateName`
  * `android/app/src/main/java/com/gazboard/app/BoardMirror.kt :: gazFolder`

### Multi Branch Deduplicated Electron Release Naming
The release workflow discovers every remote branch, groups them by commit, and names each binary with engine, version, branch slug, and short commit so a download is never ambiguous.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Building only the tagged branch with a generic name. It hides which runtime, branch and commit produced a binary and confuses it with the separate Rust port.
  * **Chosen:** A discovery job that scans remote branches, deduplicates identical commits, and emits self-identifying artifact names for the portable build and the installer.
* **Code Anchors:**
  * `.github/workflows/release.yml :: discover-branches`
  * `.github/workflows/release.yml :: GaussBoard-Electron-Chromium-v`
  * `package.json :: version`

### Cross Platform Audio Asset Export And Preload Disposers
Unified asset reading across desktop, web and Android so board archives never drop audio, standardised file export on a save-dialog plus write contract, and taught the preload bridge to unsubscribe.
* **Decision Maker:** Agent - Approved By Human
* **Options Considered:**
  * **Rejected:** Per-platform ad-hoc asset reads, which silently produced archives without audio, and listener registration with no disposer, which leaked handlers across window reloads.
  * **Chosen:** One asset-read channel implemented on each platform, one export contract, explicit unsubscribe functions on every bridged channel, and a service-worker precache list kept in step with the module set.
* **Code Anchors:**
  * `preload.js :: clipboardWrite`
  * `src/sw.js :: PRECACHE_ASSETS`
  * `src/js/export.js :: saveBoardFile`

## Integration Log

### Dead Vendor Repository Cleanup
Removed duplicate heavy vendor bundles from the repository, leaving only zero-network boot dependencies in tree and resolving everything else through SharedLibraries.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Keep duplicate copies of libraries that already exist in the shared folder, which inflated the repository and the service-worker shell for no benefit.
  * **Chosen:** Keep a minimal in-tree set (PDF worker, KaTeX, JSZip, Mammoth, the MP4 muxer, icons) and add a resolver plus downloader for everything optional. The current `src/vendor/` tree reflects this decision.
* **Code Anchors:**
  * `electron/library-manager.cjs :: resolveSharedLibraryFile`
  * `src/js/core/lib-loader.js :: loadScriptLibrary`
  * `src/sw.js :: PRECACHE_ASSETS`

### Hardened Upstream 51x Inking And Eraser Integration
Ported the upstream inking and eraser enhancements onto a side branch with cover, timestamp, level-of-detail, and split-pane guards applied before merge.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Taking the upstream patch verbatim, which let glowing ink collapse into plain shapes and let shape erasing delete covered answers.
  * **Chosen:** Port with explicit guards: neon and pencil treated as solid colours so zoom LOD cannot render gradients, neon excluded from shape recognition, shape erasing skipping concealed covers and labelled or locked shapes, the pen halo isolated inside split-pane parents, and draw-ahead rendering through a shallow copy so stored timestamps are never mutated.
* **Code Anchors:**
  * `src/js/core/render.js :: drawNeon`
  * `src/js/core/hit.js :: outlineAlong`
  * `src/js/core/tools.js :: predictTail`
  * `src/js/core/surface.js :: warmFreeze`

### Settings Search And PDF Eraser Layer Integration
Ported settings search and the compositor eraser ring while preserving shape-erase bounds, smart slicing, split-pane isolation and the replay partition.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Dropping the existing row class names and custom config cards, which would have made those panels unfindable, and animating the eraser ring on the canvas itself, which forced a full repaint per pointer move.
  * **Chosen:** Keep both row class names and re-apply active filters when async metadata arrives, use a high-contrast highlight colour on dark themes, preserve erased shape bounds in the sweep, and move the ring to its own compositor layer with banded repaints, interior shadow skipping and deferred idle freezes.
* **Code Anchors:**
  * `src/js/ui/panels.js :: buildSettingsSearch`
  * `src/js/core/render.js :: setPaintBand`
  * `src/js/core/surface.js :: drawScene`
  * `src/js/core/tools.js :: ringEl`

### Defer Electron BrowserWindow Sandbox
Kept the renderer sandbox disabled because the preload script needs synchronous Node hashing for image paste, while context isolation and disabled node integration stay enforced.
* **Decision Maker:** Agent - Approved By Human
* **Options Considered:**
  * **Rejected:** Enabling the Chromium sandbox immediately. It removes `require('node:crypto')` from preload and would break synchronous clipboard image detection unless every caller were refactored to asynchronous IPC.
  * **Chosen:** Defer the sandbox, keep context isolation on and node integration off for every main window, and keep the splash window sandboxed. Revisit once clipboard hashing moves behind IPC.
* **Code Anchors:**
  * `preload.js :: clipboardWrite`
  * `main.js :: createWindow`

### Cross App Ecosystem And Triarchy Interoperability
Built zero-context shared-library resolution, Mermaid round-trip editing, a desktop SymPy worker, FFmpeg remuxing, and Obsidian and Anki synchronisation as isolated companion modules.
* **Decision Maker:** Human - Project Owner
* **Options Considered:**
  * **Rejected:** Growing the upstream-owned entry points directly, which would have made every upstream pull a conflict, and requiring a network round-trip for what can be resolved from local configuration.
  * **Chosen:** One companion per integration with a single hook line in the entry point, zero-BOM temporary files for external editors, a pure-JS fallback whenever local Python is missing or slow, and dead vendor bundles pruned from the service-worker precache.
* **Code Anchors:**
  * `electron/global-resources.cjs :: resolveEcosystemRegistry`
  * `electron/global-resources.cjs :: resolveEcosystemSecrets`
  * `electron/mermaid-bridge.cjs :: openInMermaidManager`
  * `electron/media-bridge.cjs :: findSiblingSubtitle`
  * `electron/triarchy-bridge.cjs :: checkEcosystemHealth`

## Retired Audit Backlog
The former `docs/AUDIT_HANDOFF_REPORT.md` was a disposable handoff document. Before retiring it to `%USERPROFILE%\Downloads\`, its still-open items were re-checked against live code:

| Former finding | Live status |
| :--- | :--- |
| Dead vendor bundles inflating the package | Resolved — `src/vendor/` now holds only boot dependencies; see the vendor cleanup decision above. |
| Microphone permission rejected by a URI prefix mismatch | Resolved — the permission handler no longer gates on the old prefix, and windows load from the board protocol. |
| Video dialog raised a double prompt for bookmarks | Resolved — the dialog no longer uses blocking browser prompts. |
| Companion-board suggestion when splitting a single-board folder | Still open as a product idea; carries no correctness risk. |
| Video bookmark labels should auto-fill from the current time | Still open as a product idea. |
| Document import should offer compact versus archival quality tiers | Partly shipped — the picker exposes quality tiers; an explicit file-size preview is still open. |

Open product ideas from that audit are tracked in `docs/PRODUCT.md` rather than here.
