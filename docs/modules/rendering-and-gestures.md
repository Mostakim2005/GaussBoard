# Rendering & Gesture Internals (`docs/modules/rendering-and-gestures.md`)
> Deep specs for the progressive sliced renderer that keeps massive boards fluid, and the dual-timer hold arbitration that decides what a long press means.

## Progressive Rendering

### Sliced Progressive Composition
A pre-filtered, budget-aware progressive renderer that bakes heavy boards in background slices while live ink, replay, and circuit animation stay on a 60 FPS overlay.
* **Plain-English Walkthrough:** Above roughly 2,500 objects the surface stops trying to paint everything in one frame. It builds a render queue once, filters out what must never be baked, then paints the queue in small time-bounded chunks while showing the previous snapshot scaled to match. The live layer keeps drawing every frame on top, so handwriting and animations never wait for the background to finish sharpening.

**The five rules that make it safe:**
1. **Pre-filtered, atomically bundled paint order.** The queue is built from store paint order, dropping every object belonging to the active audio track and dropping every stroke wholly enclosed by a concealed opaque cover below it in z-order. Notes written above a cover survive and paint on top, so the z-order invariant holds while thousands of hidden strokes skip rasterisation entirely.
2. **Dynamic frame budget.** Idle pan and zoom get the full slice budget, active audio recording or replay drops it to roughly 3.5 ms, and a running circuit simulation drops it to roughly 3.0 ms so electrons and meters stay fluid.
3. **Fixed three-layer composition.** Background paper, then the progressive or completed ink layer, then a live overlay carrying wet strokes, replay, circuit particles, selection handles, and hover outlines.
4. **Zoom-aware level of detail.** Below the zoom-out threshold, long strokes are sampled with a stride instead of splining every point, and objects smaller than roughly 1.5 px on screen collapse to a single dot fill.
5. **Dirty flagging instead of restart loops.** If an async asset finishes loading mid-build, the current pass completes and then schedules exactly one follow-up refresh, so a sixty-page document board cannot enter a blank-screen reset loop.
* **Code Anchors:**
  * `src/js/core/surface.js :: _paintOrder`
  * `src/js/core/surface.js :: _paintRun`
  * `src/js/core/surface.js :: _paintHeavy`
  * `src/js/core/surface.js :: _paintPaper`
  * `src/js/core/surface.js :: _getSliceBudgetMs`
  * `src/js/core/surface.js :: _isHeavy`
  * `src/js/core/render.js :: drawStroke`

## Gesture Arbitration

### Dual Dwell Hold Arbitration
Two mutually exclusive dwell timers separate menu invocation from shape recognition, with domain targets outranking the canvas and multi-touch cancelling everything.
* **Plain-English Walkthrough:** Five behaviours compete for the same sub-second pause: component inspection, cover inspection, shape conversion, the radial ring, and plain handwriting. The resolution is to split the pause in two. A hold that never travelled is a *stationary* hold and can open a menu; a hold at the end of a drawn contour is a *post-stroke* hold and can snap a shape. Because a stationary hold implies the pointer barely moved, shape recognition is impossible there, and because a post-stroke hold implies real travel, menu invocation is impossible there. The contradiction disappears by construction.

**The arbitration order when the stationary timer expires:**
1. Discard the wet ink buffer first, so no one-point dot reaches the document or the undo stack.
2. Hit-test the nib position. A circuit component or study cover wins and opens its own action; the radial ring is bypassed.
3. On empty canvas, consult the hardware pointer type and the hold mode setting: a stylus in radial mode opens the radial ring, a stylus in classic mode or any mouse or touch opens the context menu, and hold gestures can be switched off entirely for exam-style writing.

**Timer preconditions:**

| Parameter | Stationary hold timer | Post-stroke dwell timer |
| :--- | :--- | :--- |
| Armed on | pointer down | pointer movement pause |
| Travel precondition | below the hold-travel threshold | at or above the shape-travel threshold |
| Typical dwell | longer for stylus, shorter for touch and mouse | short pause at the contour end |
| Abort trigger | travel or displacement past threshold | renewed movement away from the pause point |
| Resulting action | component modal, cover inspect, radial ring, context menu | geometric shape snap for rectangles, ellipses, lines and arrows |

* **Code Anchors:**
  * `src/js/core/hold-manager.js :: HoldGestureManager`
  * `src/js/core/hold-manager.js :: evaluateHold`
  * `src/js/core/hold-manager.js :: setMode`
  * `src/js/core/tools.js :: armHoldOnBoard`
  * `src/js/core/tools.js :: armHoldToMove`
  * `src/js/core/tools.js :: armShapeHold`
  * `src/js/core/tools.js :: cancelHold`
  * `src/js/core/tools.js :: cancelShapeHold`
  * `src/js/core/tools.js :: abortActiveStroke`
  * `src/js/core/recognize.js :: recognize`
  * `src/js/ui/radial.js :: RadialMenu`
