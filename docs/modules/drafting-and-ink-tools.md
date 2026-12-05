# Drafting & Ink Tools (`docs/modules/drafting-and-ink-tools.md`)
> Deep specs for the precision drafting instruments, the opt-in ink enhancements, and the stylus-friendly curve tools layered on top of the core inking engine.

## Precision Drafting Instruments

### Set Squares And Protractor Drafting
Geometric set squares (30/60/90 and 45/45/90) plus a protractor with edge snapping, dial and typed-angle aiming, and stylus-isolated drafting.
* **User Intention (Non-Negotiable):** Engineering students and technical drafters need precise triangles and protractors to construct accurate diagrams, measure angles, and draw edge-guided lines while strictly preserving point timestamps and the stylus-versus-mouse role split.
* **Visual / UI Behavior:** The ruler menu offers Ruler, Triangle 45°, Triangle 30/60°, and Protractor. The protractor shows dual 0–180° scales with an adjustable needle arm; triangles show millimetre ticks and live angle readouts. Drafting edge snapping engages only for stylus input and never traps the mouse pointer, and circuit connector wiring bypasses ruler latching entirely.
* **Verified By:** `node --test test/set-squares-protractor.test.mjs`
* **Code Anchors:**
  * `src/js/core/tools.js :: triProject`
  * `src/js/core/tools.js :: triEdgesAt`
  * `src/js/core/tools.js :: protProject`
  * `src/js/core/tools.js :: protEdgesAt`
  * `src/js/core/tools.js :: aimProtArm`

### Compass Drafting Tool
Interactive wheel compass in the ruler menu for exact circles, arcs, and radial drafting with stylus-isolated projection and preserved timestamps.
* **User Intention (Non-Negotiable):** Engineering and geometry learners need clean circles and phasor or polar arcs using a movable centre pivot and a rotatable radius arm, alongside set squares and the protractor.
* **Visual / UI Behavior:** The ruler popover includes Compass with a keyboard shortcut and menu entry. The centre handle repositions the pivot, the rim knob resizes the radius with a centimetre and pixel readout, and stylus strokes snap along the circumference ring while point timestamps stay intact.
* **Verified By:** `node --test test/set-squares-protractor.test.mjs`
* **Code Anchors:**
  * `src/js/core/tools.js :: compGeom`
  * `src/js/core/tools.js :: compEdgesAt`
  * `src/js/core/tools.js :: compProject`
  * `src/js/core/tools.js :: aimCompArm`

## Layout & Ink Authoring

### Vertical Space Tool And Snapping
A horizontal vertical-space divider for insertion and contraction, plus toggleable grid snap and always-on 15° rotation snap with a live degree badge.
* **User Intention (Non-Negotiable):** Students must open vertical breathing room mid-note without lassoing everything below the cursor, and align moved, resized, or rotated items accurately onto grid spacing or 15° increments.
* **Visual / UI Behavior:** The tool draws a horizontal guide ribbon and shifts every object below the divider vertically in a single undo batch, expanding or shrinking blank and notebook pages automatically while leaving locked document pages untouched. Settings and the canvas toolbar provide Grid Snap and Rotation Snap toggles, with an inline angle pill on rotation handles and a temporary override key.
* **Verified By:** `node scripts/smoke.js --new-features`
* **Code Anchors:**
  * `src/js/core/tools.js :: startVerticalSpace`
  * `src/js/app.js :: DEFAULT_SETTINGS`
  * `src/js/app.js :: snapToGrid`
  * `src/js/app.js :: snapRotationAlways`

### Editable Bezier Splines With Tablet HUD
Interactive anchor-knot cubic Bezier splines with adjustable tangent handles and a stylus-aware floating finish pill offering auto, both, and pill-only modes.
* **User Intention (Non-Negotiable):** Graphics-tablet users need smooth vector waveforms and curves with pullable handles, without an accidental double-tap closing or committing a spline prematurely.
* **Visual / UI Behavior:** The shapes popover adds a spline tool. Tapping adds a corner knot, dragging pulls smooth mirrored tangent handles, and a live pill offers Undo Knot, Close Loop, and Finish with keyboard equivalents. Auto mode shows the pill for pens and requires a deliberate double-click for mice. After commit, individual knots and handles stay draggable on canvas and export as exact cubic SVG paths.
* **Verified By:** `node --test test/wishlist-features.test.mjs`
* **Code Anchors:**
  * `src/js/core/splines.js :: normalizeKnot`
  * `src/js/core/splines.js :: drawSpline`
  * `src/js/core/splines.js :: hitSpline`
  * `src/js/core/splines.js :: splineHandleScreenMap`
  * `src/js/core/tools.js :: startSplinePress`
  * `src/js/core/tools.js :: dragSplineKnot`
  * `src/js/core/tools.js :: dragSplineHandle`
  * `src/js/core/tools.js :: finishSplineDraft`
  * `src/js/core/tools.js :: syncSplineHud`

### Sketchy Shapes And Whiteout Mask
Deterministic Rough.js hand-drawn shapes with a stable seed and zoom level of detail, paired with a non-destructive opaque whiteout masking eraser.
* **User Intention (Non-Negotiable):** Diagrams must switch between clean CAD strokes and a hand-sketched aesthetic without frame-to-frame shimmer, while whiteout lets users mask background document ink non-destructively and stays erasable itself.
* **Visual / UI Behavior:** The shapes menu exposes a Sketchy toggle and roughness slider, backed by Rough.js from SharedLibraries with a deterministic pure-JS fallback, hidden cleanly below the zoom-out threshold and exported in SVG. The eraser popover exposes Whiteout, which paints against the current board paint, omits itself in transparent PNG exports, skips hold-to-shape snapping, and splits cleanly under partial erase.
* **Verified By:** `node --test test/wishlist-features.test.mjs`
* **Code Anchors:**
  * `src/js/core/sketchy.js :: drawSketchyShapeCanvas`
  * `src/js/core/sketchy.js :: shapeRoughSvg`
  * `src/js/core/sketchy.js :: ensureRoughLoaded`
  * `src/js/core/render.js :: boardPaint`
  * `src/js/core/render.js :: drawStroke`
  * `src/js/core/erase.js :: splitStroke`

### Upstream 51x Inking And Eraser Suite
Glowing neon pen, opt-in shape-outline erasing, a screen-recording pen halo, optional draw-ahead prediction, sticky settings search, and a compositor eraser ring with PDF shadow skipping.
* **User Intention (Non-Negotiable):** Teachers and STEM students need high-visibility neon ink on dark and light boards, safe opt-in shape erasing that never deletes labelled diagrams or covered answers, a visible pen location in screen recordings, optional latency masking that never mutates saved timestamps, instant settings filtering, and lag-free erasing over imported document pages.
* **Visual / UI Behavior:** The pen popover offers a Neon effect with eight swatches and auto-switches plain dark ink to neon purple. The eraser popover adds an off-by-default shape switch. Settings gain a sticky word-start search with highlighted matches, section-header matching, query persistence across rerenders, and Escape-to-clear, plus toggles for the recording pen halo and draw-ahead. Eraser hover uses a compositor-moved ring layer, defers idle background freezes while a gesture is active, and skips interior document-page drop shadows on banded repaints.
* **Verified By:** `node --test test/upstream-51x-features.test.mjs`
* **Code Anchors:**
  * `src/js/core/render.js :: drawNeon`
  * `src/js/core/render.js :: setPaintBand`
  * `src/js/core/render.js :: drawImage`
  * `src/js/core/hit.js :: outlineAlong`
  * `src/js/core/tools.js :: followGlow`
  * `src/js/core/tools.js :: predictTail`
  * `src/js/core/tools.js :: eraseSweep`
  * `src/js/core/tools.js :: ringEl`
  * `src/js/core/tools.js :: placeRing`
  * `src/js/core/tools.js :: hideRing`
  * `src/js/core/surface.js :: warmFreeze`
  * `src/js/ui/panels.js :: buildSettingsSearch`
