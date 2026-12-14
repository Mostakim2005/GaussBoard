# Upstream Sync Ledger (`UPSTREAM_SYNC.md`)

Tracks all audited commits from the original upstream repository so future `upstream-merge` runs only inspect genuinely new commits after the watermark.

- **Upstream Remote:** `https://github.com/fahim9778/GazBoard.git` (`upstream/main`)
- **Merge Base:** `84c26437`
- **Last Audited Commit:** `f6e4c31` (`Release 6.3.2`, audited 2026-12-14)
- **Next Audit Command:** `git log --oneline --no-merges f6e4c31..upstream/main`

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
