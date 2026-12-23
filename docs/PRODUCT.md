# Product Intent & Feature Map (`PRODUCT.md`)
> Permanent source of truth for what GaussBoard must do and feel like, linking every active feature to its architecture flow, trap guards, and verification command. *(Implementation code anchors live in `docs/ARCHITECTURE.md`.)*

## 1. Core Vision & User Experience Intent
* **What This App Does (Plain English):** GaussBoard (v6.13.0) is an offline-first digital whiteboard and STEM engineering workstation for electrical engineering students, inspired by StarNote, Flexcil, LiquidText, and Microsoft OneNote.
* **How It Must Feel to Use:** Pen writes like real ink with pressure and no visible smoothing lag, canvas pans and zooms instantly between 5% and 800%, everything works offline with no account and no cloud, and boards stay on the device while exporting cleanly to PNG, SVG, and PDF.
* **Lineage:** Original heritage from GazBoard by MD. Fakhruddin Gazzali (theBoringCodes), v4.8.1 baseline. This GaussBoard line (maintained by Kazi S. Mostakim) extends it through v6.9.x to v6.13.0 (adding sharp zoomed PDF tile overlays, offline Windows WinRT / Android ML Kit handwriting-to-text, non-blocking gentle autosave, ruler stretch handles, and fractional-DPI 1:1 canvas blitting; Lean single-PDF storage and the Deep PDF text layer remain queued below). Native file format is `.gaussboard`, with backward-compatible reads for `.gazboard` and `.openboard`. Primary target is Windows portable binaries.

## 2. Core Workspace Features (Do Not Break)

### Infinite Canvas Pen Inking
Infinite pan/zoom canvas where the stylus inks and the mouse points, with pressure-sensitive pen and highlighter that stay exactly as drawn.
* **User Intention (Non-Negotiable):** Teachers and students must draw on an infinite canvas without losing work, with sticky pen colours, edge auto-pan, connection to figures, and eight paper colours plus grid, dots, lines, columns, and graph patterns.
* **Visual / UI Behavior:** Ribbon tools V L P H E N T S; a mouse with the pen selected selects and pans once a stylus is known; dragging bare canvas pans; the wheel zooms; edge auto-pan accelerates near the window edge; backgrounds scale sensibly with zoom.
* **Verified By:** `node scripts/smoke.js --new-features`

### Audio Ink Replay
Record voice while writing, then replay the drawing in time with the audio using the waveform scrubber and named bookmarks.
* **User Intention (Non-Negotiable):** Lecture notes must play back stroke-by-stroke in timestamp order, with live reveal, spotlight, static mode, seeking, and optional camera follow without cutting or re-timing strokes.
* **Visual / UI Behavior:** AudioBar waveform with 5s/10s/15s/30s skips, a bookmark editor, recording rename, and canvas audio cards; Reading mode is read-only pan while Writing mode allows new timestamped ink.
* **Verified By:** `node --test test/replay-reading.test.mjs test/audio-bar.test.mjs`

### Study Tape Answer Covers
Persistent tape and rectangular covers that hide work during recall and reveal it on tap while staying hittable as faint outlines.
* **User Intention (Non-Negotiable):** Students must mask answers and check themselves, with freehand tape and cards persisting on the board and attached ink following the cover state.
* **Visual / UI Behavior:** Study Tape tool in the ribbon and Add menus; tap toggles concealed/revealed; concealed covers redraw above replay so secrets stay hidden; the study runner modal supports review and review-state refresh.
* **Verified By:** `node scripts/smoke.js --new-features`

### Scratch Out Eraser
StarNote-style scribble eraser that removes only the ink it crosses and splits strokes instead of deleting whole objects.
* **User Intention (Non-Negotiable):** Fast natural erasing with zero false positives on handwriting, plus whole-object and erase-everything modes, with eraser growth while scrubbing.
* **Visual / UI Behavior:** Four eraser sizes; dominant reversal axis with a spatial overlap guard; concealed covers spare the ink beneath; selection is pruned after deletion.
* **Verified By:** `node --test test/wishlist-features.test.mjs`

### Split Workspace
Two independent side-by-side boards with separate cameras, stores, undo stacks, and text editors for textbook-plus-notes work.
* **User Intention (Non-Negotiable):** Students must read a textbook on one side and write notes on the other, with left-pane saves chained before switching, focus-lease driven undo, and no silent loss when changing boards.
* **Visual / UI Behavior:** Enable/disable split from the workspace; the left pane owns its own text editor and camera offset; opening the same board twice is guarded; the multi-window lease manager switches Active Editor versus Read-Only.
* **Verified By:** `node --test test/multi-window.test.mjs`

### Workspace Tabs Storage
Chrome-style tab strip with a fast session cache, a board library in a chosen folder, and atomic temp-file-plus-rename saves.
* **User Intention (Non-Negotiable):** Students must switch boards instantly, keep tabs across restarts, and trust that an unclean shutdown still restores the last open board instead of a blank greeting.
* **Visual / UI Behavior:** Ctrl+T/W/Tab and 1..9 shortcuts, per-tab undo cache, duplicate and session dialogs; the Boards panel shows the active folder; Settings → Storage can change the folder with a move-to-trash option.
* **Verified By:** `node --test test/tabs-and-libraries.test.mjs`

### Media Export
Export whole boards or selections to PNG at 2x, editable SVG, paginated PDF, and stitched WebM with audio by default plus MP4 with an explicit no-sound notice.
* **User Intention (Non-Negotiable):** Students must share work anywhere, with correct page sizes and tiling, real vector text in SVG, and no silent loss of audio in video exports.
* **Visual / UI Behavior:** Export dialog with fixed/whole-board/follow framing and six video presets; MP4 shows a translated no-sound warning while WebM stays the default; the compression studio shows live before/after sizes.
* **Verified By:** `node --test test/video-framing.test.mjs`

### I18n Offline
100% i18n parity across 7 locales with core engines bundled locally, heavy optional libraries resolved from SharedLibraries or downloaded on demand, and zero unexpected CDN calls.
* **User Intention (Non-Negotiable):** Non-English users must see every UI string translated and work offline on desktop and PWA, with board text measured consistently everywhere.
* **Visual / UI Behavior:** The English sentence is the key via `t()`; a missing translation falls back to English; board fonts are bundled via `@font-face` rather than borrowed from the OS.
* **Verified By:** `node scripts/i18n-check.js`

### Presentation View Mode And Page Strip
Read-only presentation view mode with fading ghost highlighters, a thumbnail page strip, manuscript score templates, and automatic table-corruption healing.
* **User Intention (Non-Negotiable):** Teachers and students need to walk through boards without accidental edits (`Ctrl+Alt+V`), browse pages via quick sidebar thumbnails, write music on a standard 5-line staff or 6-line guitar tab, and open legacy or damaged tables without a UI lockup.
* **Visual / UI Behavior:** View mode shows a persistent top pill with a Done button; inking becomes a temporary fading overlay; the page strip opens from the left margin tab; the background palette offers music staff and guitar tab; the loader mends out-of-bounds tables up to 40x40.
* **Verified By:** `node scripts/smoke.js --new-features`

### Pane Aware Command Dispatcher
Routes Delete, Copy, Cut, Duplicate, Paste, Select All, Group/Ungroup, and Z-order commands to whichever split-workspace pane currently holds focus.
* **User Intention (Non-Negotiable):** Pressing Ctrl+C, Ctrl+V, Delete, or Ctrl+A inside the left reference pane must operate on that pane's board instead of leaking actions onto the primary right board.
* **Visual / UI Behavior:** Clicking or editing inside either split pane targets the active pane automatically for clipboard, selection, grouping, and layer-order shortcuts.
* **Verified By:** `node --test test/multi-window.test.mjs`

### Smart Progressive Slicing And Zoom LOD
High-capacity progressive canvas slicer with atomic cover bundling, dynamic CPU frame budgeting, and zoom-aware level-of-detail downsampling.
* **User Intention (Non-Negotiable):** Heavy boards holding thousands of objects must render smoothly across pan and zoom without freezing the UI, leaking concealed answer-cover secrets, or dropping frames during audio replay or circuit simulation.
* **Visual / UI Behavior:** Three-layer composition — background, a progressively baked ink layer built in background time slices, and a live 60 FPS overlay for wet strokes, replay, and circuit electrons; pre-filtering culls strokes hidden under opaque covers; zoom-out performs sub-pixel culling and stride-based point downsampling.
* **Verified By:** `node --test test/sliced-rendering.test.mjs`

### Centralized Hold Gesture Manager
Centralized hardware-differentiated hold-gesture coordinator with dual dwell timers, domain component priority, pinch abort, and zero-dot radial ring invocation.
* **User Intention (Non-Negotiable):** Users holding a stylus or mouse on the board need intuitive modal inspection and shortcut rings without false triggers during quick sketching, tiny dot writes, or multi-touch zooms, and without leaving phantom one-point ink dots or orphan undo entries.
* **Visual / UI Behavior:** A stationary hold on empty board opens the radial menu for a stylus or a context menu for a mouse; a post-stroke dwell converts freehand lines into geometric shapes; holding on a circuit component or answer cover opens its native action with strict priority; a second finger cancels pending holds immediately.
* **Verified By:** `node --test test/hold-manager.test.mjs`

### Sharp Zoomed PDFs And Offline Handwriting To Text
On-demand vector PDF tile overlays at live screen sharpness when zoomed past the imported JPEG preview, paired with offline device-local handwriting-to-text (Windows WinRT and Android ML Kit), chunked gentle autosave, ruler stretch handles, and fractional-DPI 1:1 frozen-canvas blitting (v6.13.0).
* **User Intention (Non-Negotiable):** Zoomed textbooks must stay sharp without abandoning GaussBoard's JPEG default or slowing ink strokes; handwriting conversion runs strictly on-device when requested and reverses in one Undo step; big-board autosaves must yield to active stylus input.
* **Visual / UI Behavior:** Sharp PDF tiles ease in after zooming settles and pause immediately while any pointer is down; lassoed ink converts line-by-line into editable text boxes; autosave yields in short slices (`SLICE_MS`) and thumbnails render at idle; rulers expose drag-to-stretch handles with viewport tick culling; direct printing (`Ctrl+P`) and web `Ctrl+B`/`I`/`U` formatting work out of the box. *(Note: Lean single-PDF storage replacing upfront JPEG baking and Deep PDF text selection/highlight/links/`Alt+F` search remain queued in Section 4.)*
* **Verified By:** `node scripts/smoke.js --new-features`

## 3. Domain Feature Modules
*(Deep feature specs live in `docs/modules/` so this file stays a scannable map. Each module declares its own `[FEATURE]` entries.)*
* `docs/modules/drafting-and-ink-tools.md` — set squares, protractor, compass, vertical space and snapping, editable Bezier splines, sketchy shapes and whiteout, and the upstream inking/eraser suite.
* `docs/modules/ee-and-stem-engines.md` — the EE workbench, dual SPICE circuit engine, math studio, chemistry lab, visualization studio, STEM simulations and writing tools, and the SharedLibraries downloader.
* `docs/modules/documents-and-knowledge.md` — document import and page picking, knowledge interop and graph view, LAN handoff sync, and Pentagram/RAG Manager interoperability.

## 4. Planned Features & App-Merge Wishlist
*(Detailed implementation queue, paused-feature constraints, and verification gates live in [implementation-plan.md](modules/implementation-plan.md).)*

### Live Collaboration Seam
Future live co-editing built on the existing operation log without changing the editor model.
* **User Intention:** Presence and shared editing if ever requested, while keeping offline-first LAN handoff as the default.

### Lean Linked Or Attached Single PDF Lazy Render
Replace upfront 100-page bitmap pre-rendering (~25–80 MB bloat) with an attached single-PDF asset or a linked external PDF plus lazy on-demand `pdf.js` viewport rendering into locked page slots.
* **User Intention:** A 100-page textbook should not inflate a board archive to tens of megabytes while still blurring past 200% zoom. Store one vector `.pdf` binary once (attached mode, ~2–8 MB) or a verified path plus SHA-256 (linked mode, 0 MB), keep pages in locked `doc.pages` slots, and render visible pages plus one or two buffer neighbours at live camera zoom into a bounded LRU cache.

### Deep PDF Text Select Highlight Search Links
Xournal++-style deep PDF text interaction: selection and copy, highlight/underline/strikeout markups, clickable PDF links, and a full-document Find Bar.
* **User Intention:** Turn imported textbooks from flat background pictures into searchable, selectable, link-navigable study documents without switching apps. Text and annotations come from the already-vendored `pdf.js`; markups persist as vector objects anchored to document-page coordinates; external links route strictly through the safe-URL helper; the document Find Bar uses `Alt+F` so it never collides with board search on `Ctrl+F`.

### Multi Layer System And Page Depth
**[PAUSED BY OWNER DIRECTIVE]** Per-page/board multi-layer stack with hide/lock/merge/reorder — paused because layer occlusion crosscuts Smart Slicing, replay partitioning, and cover secrecy.
* **User Intention:** Deliberately paused on 2026-11-25. Introducing `doc.layers` plus `obj.layerId` would intersect the sliced paint order, the active-replay partition guard, and the concealed-cover guarantee, and would need backward compatibility for older `.gaussboard` and `.gazboard` imports. Revisit only with dedicated layer-partition tests covering every invariant.

### LiquidText Active Reading And Pinch Workspace
Full LiquidText-inspired active-reading proposal: a collapsible summary strip inside Split Workspace, text-selection Pin-and-Tear excerpts, margin gutter expansion, and a multi-excerpt synthesis workspace.
* **User Intention:** GaussBoard already ships image-snip excerpts, excerpt source coordinates, elastic tether lines, and glide-to-source camera jumps. Because multi-touch pinch is bound globally to canvas zoom, any future collapse workflow should trigger from Split Workspace fold toggles rather than competing with two-finger zoom.

### Retired Audit Quality Of Life Followups
Three low-risk conveniences carried over from a retired audit handoff: a companion board when splitting a single-board folder, auto-labelled video bookmarks, and a file-size preview on document import.
* **User Intention:** Splitting an isolated board currently fails because a second board is required, so offering to create a companion scratch board keeps the workflow unblocked. Bookmark creation should capture the current timestamp and label itself instead of asking for free text. The import picker already offers quality tiers and should show the resulting archive cost before committing.

## 5. Canonical References
* **Documentation Suite:** `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS_AND_TRAPS.md`, plus the domain modules under `docs/modules/`.
* **Verification Entry Point:** root `AGENTS.md` §2 lists every command CI runs.
* **Board Data Model:** `doc.objects`, `doc.pages`, `doc.audioTracks`, `doc.tags`, `doc.aliases`.
