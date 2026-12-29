# Upstream Sync Ledger (`UPSTREAM_SYNC.md`)

Tracks all audited commits from the original upstream repository so future `upstream-merge` runs only inspect genuinely new commits after the watermark.

- **Upstream Remote:** `https://github.com/fahim9778/GazBoard.git` (`upstream/main`)
- **Merge Base:** `84c26437`
- **Last Audited Commit:** `498919a` (`v8.0.1`, audited and selectively integrated 2026-12-29 on `main`)
- **Next Audit Command:** `git log --oneline --no-merges 498919a..upstream/main`

## Audited Commits (`29c5c76..498919a`)

### Modify & Port (Selectively Integrated into `main`)

| Hash | Upstream Subject | Verdict | Rationale |
| :--- | :--- | :--- | :--- |
| `02e4752` | Release 7.1.4: shapes recognised as drawn, no resize handles after straightening | `modify-and-port` | Applied upgraded `src/js/core/recognize.js` (closed-loop gap/overshoot trim, rotation-aware `fitError`) and wired `r.fit`/`r.rotation` into `tools.js` while keeping GaussBoard's custom ink/drafting pipeline and skipping upstream version bumps. |
| `16accce` | Release 7.1.5: parallelograms and slanted diamonds straighten properly, trapeziums stay as ink | `modify-and-port` | Ported `parallelogramCorners` + `skew` across `recognize.js`, `render.js`, `hit.js`, `export.js`, `palettes.js`, `tools.js`, and all 7 locales. |
| `aff72e0` | Release 7.2.0: hold to straighten, your own templates, pen side button jobs | `modify-and-port` | Preserved GaussBoard's superior `HoldGestureManager` (`hold-manager.js` + `armShapeHold`) instead of upstream hold-to-straighten; fed upgraded `recognize.js` (`fit`/`rotation`/`skew`) into existing hooks; deferred upstream `mytemplates.js` / side-button UI refactor for separate low-risk follow-up. |
| `cab0e9b` | Release 8.0.0: duoWrite, a calculator, and a smoother start | `modify-and-port` | Ported the self-contained pen eraser-end mid-stroke / rapid-re-touch fix (`TAIL_GAP`/`TAIL_AGAIN`/`tailInMidStroke`/`endPenStroke`) and `surface.handAt` into `tools.js`. Skipped upstream `calculator.js` (GaussBoard owns `scientific-math.js`/SymPy), upstream `duoWrite` (GaussBoard owns `sync/` + deferred Queue 5), and `news.js`. |
| `83fc732` | Release 8.0.1: only one window ever, a quicker start, and a pen on the starting screen | `modify-and-port` | Ported `makingWindow` and `starting` re-entrancy guards in `main.js` (`createWindow`, `onSecondInstance`) while preserving GaussBoard's headless CLI, Triarchy deep links, and `fh.sync()` IPC. |

### Skipped (`29c5c76..498919a`)

| Hash | Upstream Subject | Verdict | Rationale |
| :--- | :--- | :--- | :--- |
| `3172e46` | README: duoWrite with its logo, and the calculator | `skip` | GazBoard-specific branding/marketing assets; GaussBoard maintains its own docs. |
| `498919a` | Document pending SignPath application and Windows code signing policy | `skip` | Upstream GazBoard-specific SignPath application notice in `README.md`. |

## Audited Commits (`f6e4c31..29c5c76`)

### Ported / Modified (Selectively Integrated into `gaussboard-auditor`)

| Hash | Upstream Subject | Verdict | Rationale |
| :--- | :--- | :--- | :--- |
| `1aa63f8` | Class timer shows when it ends, on a line under the digits | `ported` | Added `formatTimeOfDay()` and `endsText()` in `src/js/ui/timer.js :: ClassTimer`, `.ct-face`/`.ct-row`/`.ct-ends` CSS, and 7-locale translations while preserving monotonic countdown math. |
| `bd65b89` | Android tests: the file-opening test closes cleanly | `modified` | Ported `FileOpenTest.kt` launch-intent restore before `scenario.close()`; left `InsetsTest.kt` unchanged because GaussBoard's older version lacks the upstream `diagnose` helper. |
| `bffce7c` | Release 7.0.0: always-visible Bin, fresh My Boards thumb | `modified` | Passed `force = true` to `app.boardPictureFor?.(true)` in `src/js/ui/panels.js` and kept Bin always visible in the My Boards gallery sidebar. |
| `62119f3` | Stuck GazBoard recovery + lesson voice sync | `modified` | Ported and Windows-hardened `instance.js` (atomic temp + `fsyncSync` + retryable rename, self-PID guard) and `whenAnotherIsRunning`/`onSecondInstance` + 6s `will-quit` failsafe in `main.js` (preserving `isHeadlessCli` and `triarchyBridge.deepLinkFromArgv`). Skipped `src/js/lesson.js` silence padding (GaussBoard uses `audio-recorder.js` + `replay-clock.js`). |
| `014bb5a`, `c4c974e` | Safety copies, damaged-board recovery, board doctor, media auto-heal | `modified` | Ported `scripts/board-doctor.js` (checks `GaussBoard` and legacy `GazBoard` `userData` dirs) and adapted `safety:*`, `boards:check`, `boards:loadSafety`, and cached SHA-256 `assets:get` auto-heal into `main.js` using GaussBoard's `fh.sync()` + Windows retry + `handleIpc` + `withStorageWrite`. |
| `9108d0d`, `e9923ec` | 30-day Recycle Bin (`mergeBin` newer-deletion fix) + `Finder` UX | `modified` | Ported `src/js/core/bin.js` with `mergeBin` wired into `src/js/core/folders.js :: catalogueOf` / `:: mergeCatalogue`, `app.js` Bin lifecycle (`tabBar.onBoardDeleted`), `panels.js` Bin page, and `boards.list()` filtering across `SearchDialog`, `NoteOverviewDrawer`, `PropertiesDialog`, and `SplitWorkspace`. Kept GaussBoard's `SearchDialog` and harvested `ArrowUp`/`ArrowDown`/`Enter` nav + `scoreSearchBoard` ranking. |
| `e9923ec` | Pinned Voice Notes (`src/js/ui/voice.js`) | `modified` | Extracted shared `openMicrophone`/`listMicrophones` into `src/js/core/audio-input.js` (removing `lesson.js` dependency), added concealed-cover secrecy guards in `voice.js` and `src/js/core/hit.js :: voiceAt`, redrew concealed covers above `surface.underlays`, checked `audioRecorder?.recording`, and enforced finite duration + 180s cap. |
| `a11a8be` (`29c5c76`) | Bump `http-cache-semantics` from 4.2.0 to 4.3.0 (PR #56) | `already-ported` | Already resolved at `4.3.0` in `package-lock.json`. |

### Skipped (`f6e4c31..29c5c76`)

| Hash | Upstream Subject | Verdict | Rationale |
| :--- | :--- | :--- | :--- |
| `9108d0d` | `Did you know?` tips bulb, Rong-e-Bijoy removal, `src/js/contact.js` | `skipped` | Classroom discovery chrome referencing upstream-only features (`PhoneCard`, `LessonRecorder`); GazBoard campaign/contact cleanup not needed locally. |
| `e4d30f1`, `3b7b7c4`, `8d5a2af` | Upstream `Release 7.1.0` / `7.1.2` / `7.1.3` version bumps | `skipped` | Version-bump-only commits; GaussBoard tracks its own SemVer (`6.13.0+`). |

## Audited Commits (`84c26437..f6e4c31`)

### Ported / Modified (Selectively Integrated into GaussBoard)

| Hash | Upstream Subject | Verdict | Rationale |
| :--- | :--- | :--- | :--- |
| `dfcab91` | Sharp screen copy at fractional display scaling (from PR #52) | `ported` | Added `_blitFrozen(ctx)` 1:1 device-pixel blit in `src/js/core/surface.js :: _blitFrozen`, preserving `screenTransform()` for replay/ghost/wet overlays. |
| `4670067` | Ruler stretch handle and clearer ruler numbers (issue #50) | `ported` | Added ruler stretch handle, viewport tick culling, and `rulerLengthPx` persistence in `src/js/core/tools.js` and `src/js/app.js` without touching GaussBoard Compass/Set Squares/Protractor. |
| `6a6a149` | Smoother autosave on big boards; long lessons save in parts | `modified` | Ported ONLY `src/js/core/gentle.js`, idle `boardPictureGently` in `src/js/ui/thumb.js`, and chunked `boards:savePart`/`boards:saveParts` in `main.js` (preserving `fh.sync()` + `board:externalUpdate`). Explicitly skipped `lesson.js` video splitting. |
| `89bc81c` | Release 6.3.0: sharp PDF pages when zoomed in, print straight to the printer, Ctrl+B/I/U in text boxes on the web | `modified` | Ported `src/js/sharppdf.js`, `sharpCanvases` in `src/js/core/render.js` / `surface.js`, `loadPdfDocument`/`hasVector` in `src/js/importers/pdf.js` (preserving GaussBoard JPEG compression default), `printBoard` in `src/js/export.js`, `Ctrl+B/I/U` + `Ctrl+P` in `src/js/ui/textedit.js`, and all 7 locale files. |
| `f7809c0` | Release 5.2.0: handwriting to text on Windows and Android | `modified` | Ported offline Windows WinRT `InkRecognizerContainer` into `electron/handwriting-win.cjs` (keeping `main.js` minimal-diff), `src/js/handwriting.js`, Android ML Kit `HandwritingReader.kt`, UI menus/settings, and all 7 locale files. Existing ink-to-shape (`src/js/core/recognize.js`) untouched. |
| `72214b8` | Android: newer Fragment library so the release build passes with ML Kit | `ported` | Added `androidx.fragment:fragment-ktx:1.8.5` in `android/app/build.gradle.kts`. |
| `1c0c6fc` | Bump electron from 43.5.0 to 43.8.1 | `modified` | Updated `electron` in `package.json` to `^43.8.1` (resolved `43.8.3` in lockfile). |
| `57992f5`, `7884880`, `6d87851` | Dependabot bumps (`cross-spawn`, `undici`, `fast-uri`) | `modified` | Refreshed cleanly via `npm` in `package-lock.json` without raw lockfile cherry-pick. |

### Already Ported / Superseded by GaussBoard (`v4.8.2` → `v5.1.3`)

| Hash Range | Upstream Scope | Verdict | Rationale |
| :--- | :--- | :--- | :--- |
| `528c14f`..`7c5b2cc` (44 commits) | Dark-mode ink, Pencil + sound, Set Squares/Protractor, Shortcut Ring, Smart Slicing, Neon Pen, Erase Shapes toggle, Pen Glow, Draw-Ahead, Settings Search, Smooth PDF Eraser, Replay, Formula Graphs | `already-ported` | Previously audited and selectively ported/hardened in `feat/upstream-risk-eval` (`0cf6a04`, `b8da51e`, `fc50736`, `deb0ad7`, `0f11761`, `cb139f7`). GaussBoard's hardened implementations (`HoldGestureManager`, stylus isolation, `p.t` timestamp preservation, Audio-Synced Replay, Dual Pane) are strictly superior; do not overwrite. |

### Skipped (`v5.1.4` → `v6.3.2`)

| Hash | Upstream Subject | Verdict | Rationale |
| :--- | :--- | :--- | :--- |
| `ecc0b06`, `1874bdd`, `b31eeda` | Record a lesson (MP4) and Picture from phone (QR) | `skipped` | GaussBoard's `audio-recorder.js` + `replay.js` + `replay-clock.js` provides superior lightweight vector-synced audio replay; `sync/qrcode.js` + `phone.js` adds ~2.7k lines for a niche workflow. |
| `6e9b68e`, `0671cf7`, `61ed6ab`, `dfdd7ea`, `9453b62` | Colour under the lines & Rong-e-Bijoy Victory Day campaign | `skipped` | Children's colouring-page blend mode and GazBoard-specific campaign assets; not relevant to an EE/STEM workstation. |
| `e4cfac2` | Lighter lines on empty boards | `skipped` | Mostly 246 lines of Stoic quotes churn (`quotes.js`) plus a trivial grid alpha tweak. |
| `48d2d1b`, `bf20468` | Update checks on busy networks, web Update now, web self-rescue | `skipped` | Tailored to GazBoard's hosted web PWA deployment and Firefox service-worker caching. |
| `3f306fb`, `9dcdfa3`, `f8e5410`, `b2ba755`, `2507c63`, `5dc3fdd`, `e2ae29b` | Microsoft Store badges, README buttons, Google Play upload workflows, issue templates | `skipped` | GazBoard-specific store listings, branding, and distribution pipelines. |
| `ca8f2f0`, `ac7e31d`, `32e3c3f`, `7c49a45`, `17f2498`, `13beea0`, `cc3d7e4`, `de9643c`, `dd6d20f`, `0d9005f`, `c1d22f7`, `9ff7435`, `009c5cb`, `ce1ec45`, `35a18b1`, `45aea27`, `51b5c5d`, `f6e4c31` | Upstream `Release X.Y.Z` version-bump commits (and merge commits `547e7c5`, `03f26eb`, `a25f425`, `cbce1f0`, `502899a`) | `skipped` | Version-bump-only commits; GaussBoard tracks its own SemVer (`6.12.0+`). |
