// Arrows that hold on to things.
//
// A connector is an arrow (or a plain line) whose two ends are either a free
// point on the board or attached to something: a shape, a note, a text box, a
// maths box, a picture, a stroke of handwriting, or a whole group. An attached
// end does not remember a spot on the object - it remembers the OBJECT, and
// where the end meets it is worked out every time the arrow is drawn, from
// where the two things are now. That is what makes an end slide round to
// whichever side faces the other object as things are moved, and it is also
// why moving, resizing, rotating, undoing and redoing never have to know that
// arrows exist: there is nothing on the arrow to keep up to date.
//
//   { type: 'connector', route: 'straight' | 'elbow' | 'curved', bend,
//     a: { id? | group?, x, y },  b: { id? | group?, x, y },
//     heads: 'end' | 'both' | 'none', stroke, lineWidth, dash, x, y, w, h }
//
// Each end keeps the last place it was drawn (x, y) as well. An end whose
// object has gone - deleted, or in a board opened somewhere that object never
// existed - simply stays where it last was, and if the object comes back with
// an undo it picks it up again. x/y/w/h are the arrow's last bounding box, so
// anything that reads a file without working the route out still gets a box.

import { worldBounds } from './store.js';
import { distToSegment, bboxOfPoints, clamp } from './util.js';

export const ROUTES = ['straight', 'elbow', 'curved', 'orthogonal'];
export const HEAD_STYLES = ['filled', 'open', 'stealth', 'diamond'];
const GAP = 6;            // world units between an object's edge and the arrow's end
const STUB = 24;          // how far an elbow leaves an edge before it turns
const CURVE_STEPS = 24;   // segments a curve is measured with for hits and bounds

let store = null;
/** The board the arrows look their objects up in. Set once by the app. */
export function useConnectorStore(s) { store = s; }

const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const gone = (o) => !o || o.hidden || (o.type === 'curtain' && o.revealed);

/**
 * Cardinal magnetic snap ports on bounding box (North, South, East, West)
 * @param {object} box
 * @returns {Array<{x:number, y:number, side:string}> & { n: object, s: object, e: object, w: object }}
 */
export function snapPortPoints(box) {
  if (!box) return [];
  const c = center(box);
  const ports = [
    { x: c.x, y: box.y - GAP, side: 'n' },
    { x: c.x, y: box.y + box.h + GAP, side: 's' },
    { x: box.x + box.w + GAP, y: c.y, side: 'e' },
    { x: box.x - GAP, y: c.y, side: 'w' }
  ];
  ports.n = ports[0];
  ports.s = ports[1];
  ports.e = ports[2];
  ports.w = ports[3];
  return ports;
}

export const liveBox = { of: null };
export const boxNow = (o) => (liveBox.of && liveBox.of(o)) || worldBounds(o);

/** The box an end is attached to right now, or null for a free end. */
export function endBox(end) {
  if (!end || !store) return null;
  const objs = store.doc.objects;
  if (end.group) {
    let box = null;
    for (const id of store.doc.order) {
      const o = objs[id];
      if (!o || o.groupId !== end.group || o.type === 'connector' || gone(o)) continue;
      const b = boxNow(o);
      box = box ? {
        x: Math.min(box.x, b.x), y: Math.min(box.y, b.y),
        w: Math.max(box.x + box.w, b.x + b.w) - Math.min(box.x, b.x),
        h: Math.max(box.y + box.h, b.y + b.h) - Math.min(box.y, b.y)
      } : { ...b };
    }
    return box;
  }
  if (end.id) {
    const o = objs[end.id];
    if (gone(o) || o.type === 'connector') return null;
    return boxNow(o);
  }
  return null;
}

/** Is this end holding on to something that is on the board right now? */
export const isAttached = (end) => !!endBox(end);

/**
 * Where a line from the middle of `box` towards `aim` leaves the box, pushed
 * GAP further out. Falls back to the middle of the nearest side when `aim` is
 * inside the box (two overlapping objects).
 */
function borderPoint(box, aim, gap = GAP) {
  const c = center(box);
  const dx = aim.x - c.x, dy = aim.y - c.y;
  const hw = box.w / 2 + gap, hh = box.h / 2 + gap;
  if (!dx && !dy) return { x: c.x + hw, y: c.y };
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  if (t >= 1) {
    // the point aimed at is inside: leave by the side facing it
    return Math.abs(dx) / hw > Math.abs(dy) / hh
      ? { x: c.x + Math.sign(dx) * hw, y: c.y }
      : { x: c.x, y: c.y + Math.sign(dy) * hh };
  }
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Which side of `box` faces `aim`: 'e', 'w', 'n' or 's'. */
function sideFacing(box, aim) {
  const c = center(box);
  const dx = (aim.x - c.x) / (box.w / 2 + 1), dy = (aim.y - c.y) / (box.h / 2 + 1);
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'e' : 'w') : (dy >= 0 ? 's' : 'n');
}
const DIR = { e: { x: 1, y: 0 }, w: { x: -1, y: 0 }, s: { x: 0, y: 1 }, n: { x: 0, y: -1 } };
function sidePoint(box, side) {
  const c = center(box);
  if (side === 'e') return { x: box.x + box.w + GAP, y: c.y };
  if (side === 'w') return { x: box.x - GAP, y: c.y };
  if (side === 's') return { x: c.x, y: box.y + box.h + GAP };
  return { x: c.x, y: box.y - GAP };
}

/**
 * Hardening Helper: Prunes duplicate consecutive points and collapses collinear segments
 * in orthogonal Manhattan paths, preventing zero-length stubs and inverted arrowheads.
 * @param {Array<{x: number, y: number}>} points
 * @returns {Array<{x: number, y: number}>}
 */
export function cleanOrthogonalPath(points) {
  if (!points || points.length < 2) return points ? [...points] : [];
  const cleaned = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = cleaned[cleaned.length - 1];
    const curr = points[i];
    // Remove duplicate consecutive coordinates
    if (Math.abs(prev.x - curr.x) < 0.001 && Math.abs(prev.y - curr.y) < 0.001) {
      continue;
    }
    cleaned.push(curr);
  }
  // Collinear simplification pass
  if (cleaned.length > 2) {
    const simplified = [cleaned[0]];
    for (let i = 1; i < cleaned.length - 1; i++) {
      const prev = simplified[simplified.length - 1];
      const curr = cleaned[i];
      const next = cleaned[i + 1];
      const isCollinearX = Math.abs(prev.x - curr.x) < 0.001 && Math.abs(curr.x - next.x) < 0.001;
      const isCollinearY = Math.abs(prev.y - curr.y) < 0.001 && Math.abs(curr.y - next.y) < 0.001;
      if (!isCollinearX && !isCollinearY) {
        simplified.push(curr);
      }
    }
    simplified.push(cleaned[cleaned.length - 1]);
    return simplified;
  }
  return cleaned;
}

function boxesMatch(a, b) {
  return !!a && !!b &&
    Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
}

function segmentHitsBox(a, b, box, pad = 2) {
  if (!box) return false;
  const x0 = box.x - pad, x1 = box.x + box.w + pad;
  const y0 = box.y - pad, y1 = box.y + box.h + pad;
  if (Math.abs(a.x - b.x) < 0.01) {
    const x = a.x, lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
    return x > x0 && x < x1 && hi > y0 && lo < y1;
  }
  if (Math.abs(a.y - b.y) < 0.01) {
    const y = a.y, lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
    return y > y0 && y < y1 && hi > x0 && lo < x1;
  }
  return false;
}

function pathHitsAnyBox(pts, boxA, boxB) {
  for (let i = 1; i < pts.length; i++) {
    if (segmentHitsBox(pts[i - 1], pts[i], boxA) || segmentHitsBox(pts[i - 1], pts[i], boxB)) return true;
  }
  return false;
}

function safeGutterCoord(axis, boxA, boxB, clearance, pA, pB) {
  const boxes = [boxA, boxB].filter(Boolean);
  if (!boxes.length) return axis === 'x' ? (pA.x + pB.x) / 2 : (pA.y + pB.y) / 2;
  const lo = Math.min(...boxes.map((b) => axis === 'x' ? b.x : b.y)) - clearance;
  const hi = Math.max(...boxes.map((b) => axis === 'x' ? b.x + b.w : b.y + b.h)) + clearance;
  const avg = axis === 'x' ? (pA.x + pB.x) / 2 : (pA.y + pB.y) / 2;
  return Math.abs(avg - lo) <= Math.abs(hi - avg) ? lo : hi;
}

function selfLoopPath(pA, dirA, pB, dirB, box, stubDist) {
  const sA = { x: pA.x + dirA.x * stubDist, y: pA.y + dirA.y * stubDist };
  const sB = { x: pB.x + dirB.x * stubDist, y: pB.y + dirB.y * stubDist };
  if (dirA.x !== 0 && dirB.y !== 0) return [pA, sA, { x: sA.x, y: sB.y }, sB, pB];
  if (dirA.y !== 0 && dirB.x !== 0) return [pA, sA, { x: sB.x, y: sA.y }, sB, pB];
  if (dirA.x !== 0) {
    const gutterY = box.y - stubDist;
    const xOut = dirA.x > 0 ? Math.max(sA.x, sB.x, box.x + box.w + stubDist) : Math.min(sA.x, sB.x, box.x - stubDist);
    return [pA, { x: xOut, y: pA.y }, { x: xOut, y: gutterY }, { x: sB.x, y: gutterY }, sB, pB];
  }
  const gutterX = box.x + box.w + stubDist;
  const yOut = dirA.y > 0 ? Math.max(sA.y, sB.y, box.y + box.h + stubDist) : Math.min(sA.y, sB.y, box.y - stubDist);
  return [pA, { x: pA.x, y: yOut }, { x: gutterX, y: yOut }, { x: gutterX, y: sB.y }, sB, pB];
}

/** The right-angled path from pA (leaving along dA) to pB (arriving against dB). */
function elbowPath(pA, dA, pB, dB, boxA = null, boxB = null) {
  const sA = { x: pA.x + dA.x * STUB, y: pA.y + dA.y * STUB };
  const sB = { x: pB.x + dB.x * STUB, y: pB.y + dB.y * STUB };
  const horizA = dA.x !== 0, horizB = dB.x !== 0;
  let pts;
  if (boxA && boxB && boxesMatch(boxA, boxB)) {
    pts = selfLoopPath(pA, dA, pB, dB, boxA, STUB);
  } else if (horizA && horizB) {
    const ahead = dA.x > 0 ? sB.x >= sA.x : sB.x <= sA.x;
    if (ahead && dA.x === -dB.x) {
      const mx = (pA.x + pB.x) / 2;
      pts = [pA, { x: mx, y: pA.y }, { x: mx, y: pB.y }, pB];
    } else {
      const my = (dA.x === -dB.x && (boxA || boxB))
        ? safeGutterCoord('y', boxA, boxB, STUB, pA, pB)
        : (pA.y + pB.y) / 2;
      const x1 = dA.x === dB.x ? (dA.x > 0 ? Math.max(sA.x, sB.x) : Math.min(sA.x, sB.x)) : null;
      pts = x1 != null
        ? [pA, { x: x1, y: pA.y }, { x: x1, y: pB.y }, pB]
        : [pA, sA, { x: sA.x, y: my }, { x: sB.x, y: my }, sB, pB];
    }
  } else if (!horizA && !horizB) {
    const ahead = dA.y > 0 ? sB.y >= sA.y : sB.y <= sA.y;
    if (ahead && dA.y === -dB.y) {
      const my = (pA.y + pB.y) / 2;
      pts = [pA, { x: pA.x, y: my }, { x: pB.x, y: my }, pB];
    } else {
      const mx = (dA.y === -dB.y && (boxA || boxB))
        ? safeGutterCoord('x', boxA, boxB, STUB, pA, pB)
        : (pA.x + pB.x) / 2;
      const y1 = dA.y === dB.y ? (dA.y > 0 ? Math.max(sA.y, sB.y) : Math.min(sA.y, sB.y)) : null;
      pts = y1 != null
        ? [pA, { x: pA.x, y: y1 }, { x: pB.x, y: y1 }, pB]
        : [pA, sA, { x: mx, y: sA.y }, { x: mx, y: sB.y }, sB, pB];
    }
  } else if (horizA) {
    // leave sideways, arrive from above or below: one corner, if it is ahead of both
    const corner = { x: pB.x, y: pA.y };
    if ((corner.x - pA.x) * dA.x > 0 && (corner.y - pB.y) * dB.y > 0) pts = [pA, corner, pB];
    else pts = [pA, sA, { x: sA.x, y: sB.y }, sB, pB];
  } else {
    const corner = { x: pA.x, y: pB.y };
    if ((corner.y - pA.y) * dA.y > 0 && (corner.x - pB.x) * dB.x > 0) pts = [pA, corner, pB];
    else pts = [pA, sA, { x: sB.x, y: sA.y }, sB, pB];
  }
  // drop repeated and straight-through points
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q.x - p.x) < 0.01 && Math.abs(q.y - p.y) < 0.01) continue;
    if (out.length >= 2) {
      const r = out[out.length - 2];
      const collinear = (Math.abs(r.x - q.x) < 0.01 && Math.abs(q.x - p.x) < 0.01) || (Math.abs(r.y - q.y) < 0.01 && Math.abs(q.y - p.y) < 0.01);
      if (collinear) out.pop();
    }
    out.push(p);
  }
  return cleanOrthogonalPath(out);
}

/** The free direction an unattached end arrives from: along the main axis towards it. */
function freeDir(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  return Math.abs(dx) >= Math.abs(dy) ? { x: dx >= 0 ? -1 : 1, y: 0 } : { x: 0, y: dy >= 0 ? -1 : 1 };
}

/**
 * Manhattan orthogonal obstacle-aware path connecting pA (leaving dA) and pB (arriving dB).
 */
export function routeOrthogonal(pA, dA, pB, dB, boxA = null, boxB = null) {
  const resolveDir = (d, fallback) => {
    if (!d) return fallback;
    if (typeof d === 'string') return DIR[d] || fallback;
    if (typeof d.x === 'number' && typeof d.y === 'number') return d;
    return fallback;
  };
  const dirA = resolveDir(dA, freeDir(pB, pA));
  const dirB = resolveDir(dB, freeDir(pA, pB));
  const stubDist = STUB * 1.5;
  const sA = { x: pA.x + dirA.x * stubDist, y: pA.y + dirA.y * stubDist };
  const sB = { x: pB.x + dirB.x * stubDist, y: pB.y + dirB.y * stubDist };
  const horizA = dirA.x !== 0, horizB = dirB.x !== 0;
  let pts;

  if (boxA && boxB && boxesMatch(boxA, boxB)) {
    pts = selfLoopPath(pA, dirA, pB, dirB, boxA, stubDist);
  } else if (horizA && horizB) {
    const ahead = dirA.x === -dirB.x && (dirA.x > 0 ? sB.x >= sA.x : sB.x <= sA.x);
    if (dirA.x === dirB.x) {
      const xOut = dirA.x > 0 ? Math.max(sA.x, sB.x) : Math.min(sA.x, sB.x);
      pts = [pA, { x: xOut, y: sA.y }, { x: xOut, y: sB.y }, pB];
    } else if (ahead) {
      const midX = (sA.x + sB.x) / 2;
      pts = [pA, sA, { x: midX, y: sA.y }, { x: midX, y: sB.y }, sB, pB];
    } else {
      const gutterY = safeGutterCoord('y', boxA, boxB, stubDist, sA, sB);
      pts = [pA, sA, { x: sA.x, y: gutterY }, { x: sB.x, y: gutterY }, sB, pB];
    }
  } else if (!horizA && !horizB) {
    const ahead = dirA.y === -dirB.y && (dirA.y > 0 ? sB.y >= sA.y : sB.y <= sA.y);
    if (dirA.y === dirB.y) {
      const yOut = dirA.y > 0 ? Math.max(sA.y, sB.y) : Math.min(sA.y, sB.y);
      pts = [pA, { x: sA.x, y: yOut }, { x: sB.x, y: yOut }, pB];
    } else if (ahead) {
      const midY = (sA.y + sB.y) / 2;
      pts = [pA, sA, { x: sA.x, y: midY }, { x: sB.x, y: midY }, sB, pB];
    } else {
      const gutterX = safeGutterCoord('x', boxA, boxB, stubDist, sA, sB);
      pts = [pA, sA, { x: gutterX, y: sA.y }, { x: gutterX, y: sB.y }, sB, pB];
    }
  } else if (horizA) {
    const primary = [pA, sA, { x: sB.x, y: sA.y }, sB, pB];
    if ((boxA || boxB) && pathHitsAnyBox(primary, boxA, boxB)) {
      const gutterY = safeGutterCoord('y', boxA, boxB, stubDist, sA, sB);
      pts = [pA, sA, { x: sA.x, y: gutterY }, { x: sB.x, y: gutterY }, sB, pB];
    } else {
      pts = primary;
    }
  } else {
    const primary = [pA, sA, { x: sA.x, y: sB.y }, sB, pB];
    if ((boxA || boxB) && pathHitsAnyBox(primary, boxA, boxB)) {
      const gutterX = safeGutterCoord('x', boxA, boxB, stubDist, sA, sB);
      pts = [pA, sA, { x: gutterX, y: sA.y }, { x: gutterX, y: sB.y }, sB, pB];
    } else {
      pts = primary;
    }
  }

  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q.x - p.x) < 0.01 && Math.abs(q.y - p.y) < 0.01) continue;
    if (out.length >= 2) {
      const r = out[out.length - 2];
      const collinear = (Math.abs(r.x - q.x) < 0.01 && Math.abs(q.x - p.x) < 0.01) ||
                        (Math.abs(r.y - q.y) < 0.01 && Math.abs(q.y - p.y) < 0.01);
      if (collinear) out.pop();
    }
    out.push(p);
  }
  return cleanOrthogonalPath(out);
}

const quad = (p0, c, p1, t) => ({
  x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * c.x + t * t * p1.x,
  y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * c.y + t * t * p1.y
});

/** Where the curve's control point sits for a chord p0-p1 and a bend. */
function control(p0, p1, bend) {
  const mx = (p0.x + p1.x) / 2, my = (p0.y + p1.y) / 2;
  const dx = p1.x - p0.x, dy = p1.y - p0.y;
  return { x: mx - dy * bend, y: my + dx * bend };
}
export const DEFAULT_BEND = 0.25;

/**
 * The arrow as it should be drawn now.
 *
 * Returns the points it runs through (a polyline; a curve is sampled), the
 * control point of a curve, the two ends, the direction each arrowhead points,
 * and the bounding box with room for the heads. Also writes the ends' current
 * places back onto the arrow, so a saved board, an export, or the end of an
 * object that is later deleted all have them.
 */
export function route(o) {
  const boxA = endBox(o.a), boxB = endBox(o.b);
  const refA = boxA ? center(boxA) : { x: o.a?.x ?? 0, y: o.a?.y ?? 0 };
  const refB = boxB ? center(boxB) : { x: o.b?.x ?? 0, y: o.b?.y ?? 0 };
  const kind = ROUTES.includes(o.route) ? o.route : 'straight';
  let pts, ctrl = null, pA, pB;

  if (kind === 'orthogonal') {
    const isSelfLoop = !!boxA && !!boxB && boxesMatch(boxA, boxB);
    let dA, dB;
    if (boxA) {
      const s = o.a?.port || (isSelfLoop ? 'e' : sideFacing(boxA, refB));
      pA = sidePoint(boxA, s);
      dA = DIR[s];
    } else { pA = refA; }
    if (boxB) {
      const s = o.b?.port || (isSelfLoop ? 'n' : sideFacing(boxB, refA));
      pB = sidePoint(boxB, s);
      dB = DIR[s];
    } else { pB = refB; }
    if (!dA) dA = freeDir(pB, pA);
    if (!dB) dB = freeDir(pA, pB);
    pts = routeOrthogonal(pA, dA, pB, dB, boxA, boxB);
  } else if (kind === 'elbow') {
    const isSelfLoop = !!boxA && !!boxB && boxesMatch(boxA, boxB);
    let dA, dB;
    if (boxA) { const s = isSelfLoop ? 'e' : sideFacing(boxA, refB); pA = sidePoint(boxA, s); dA = DIR[s]; }
    else { pA = refA; }
    if (boxB) { const s = isSelfLoop ? 'n' : sideFacing(boxB, refA); pB = sidePoint(boxB, s); dB = DIR[s]; }
    else { pB = refB; }
    // a free end leaves (or arrives) along whichever axis the other end mostly lies on
    if (!dA) dA = freeDir(pB, pA);
    if (!dB) dB = freeDir(pA, pB);
    /*
     * Two things roughly in line with each other, facing: run the arrow
     * straight across instead of with a tiny step in it - through the middle
     * of the stretch the two boxes share.
     */
    if (boxA && boxB && !isSelfLoop && dA.x === -dB.x && dA.y === -dB.y) {
      if (dA.y) {
        const lo = Math.max(boxA.x, boxB.x), hi = Math.min(boxA.x + boxA.w, boxB.x + boxB.w);
        if (hi - lo >= 12 && Math.abs(pA.x - pB.x) > 0.5) { const x = (lo + hi) / 2; pA = { x, y: pA.y }; pB = { x, y: pB.y }; }
      } else {
        const lo = Math.max(boxA.y, boxB.y), hi = Math.min(boxA.y + boxA.h, boxB.y + boxB.h);
        if (hi - lo >= 12 && Math.abs(pA.y - pB.y) > 0.5) { const y = (lo + hi) / 2; pA = { x: pA.x, y }; pB = { x: pB.x, y }; }
      }
    }
    pts = elbowPath(pA, dA, pB, dB, boxA, boxB);
  } else if (kind === 'curved') {
    const bend = Number.isFinite(o.bend) ? o.bend : DEFAULT_BEND;
    // The bend is measured from the line between the two objects' middles, so
    // it stays put as the ends slide round; each end leaves its object
    // heading for the curve's control point, the way the curve bends.
    ctrl = control(refA, refB, bend);
    pA = boxA ? borderPoint(boxA, ctrl) : refA;
    pB = boxB ? borderPoint(boxB, ctrl) : refB;
    pts = [];
    for (let i = 0; i <= CURVE_STEPS; i++) pts.push(quad(pA, ctrl, pB, i / CURVE_STEPS));
  } else {
    pA = boxA ? borderPoint(boxA, refB) : refA;
    pB = boxB ? borderPoint(boxB, refA) : refB;
    pts = [pA, pB];
  }

  // the arrowheads point along the last stretch of line into each end
  const tailFrom = ctrl || pts[1] || pB;
  const headFrom = ctrl || pts[pts.length - 2] || pA;
  const lw = o.lineWidth || 3;
  const b = bboxOfPoints(pts, headSize(lw) + lw + 2);

  // remember where the ends are now
  if (o.a) { o.a.x = pA.x; o.a.y = pA.y; }
  if (o.b) { o.b.x = pB.x; o.b.y = pB.y; }
  o.x = b.x; o.y = b.y; o.w = b.w; o.h = b.h;

  return { kind, pts, ctrl, a: pA, b: pB, tailFrom, headFrom, bbox: b, attachedA: !!boxA, attachedB: !!boxB };
}

/** The arrow's bounding box, worked out from where its objects are now. */
export function connectorBounds(o) {
  try { return route(o).bbox; } catch { return { x: o.x || 0, y: o.y || 0, w: o.w || 0, h: o.h || 0 }; }
}

/** Is world point `p` on the arrow (within `tol`)? */
export function hitConnector(o, p, tol = 6) {
  const r = route(o);
  const reach = Math.max(tol, (o.lineWidth || 3) / 2 + 3);
  for (let i = 1; i < r.pts.length; i++) if (distToSegment(p, r.pts[i - 1], r.pts[i]) <= reach) return true;
  return false;
}

/** The point halfway along the arrow - where the bend handle sits. */
export function midPoint(o) {
  const r = route(o);
  if (r.ctrl) return quad(r.a, r.ctrl, r.b, 0.5);
  // halfway along the path's length
  let total = 0;
  for (let i = 1; i < r.pts.length; i++) total += Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].y - r.pts[i - 1].y);
  let left = total / 2;
  for (let i = 1; i < r.pts.length; i++) {
    const p = r.pts[i - 1], q = r.pts[i];
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l >= left && l > 0) return { x: p.x + (q.x - p.x) * (left / l), y: p.y + (q.y - p.y) * (left / l) };
    left -= l;
  }
  return { x: (r.a.x + r.b.x) / 2, y: (r.a.y + r.b.y) / 2 };
}

/**
 * The bend that puts the middle of the curve through `p`.
 *
 * A quadratic curve passes halfway to its control point, so the control point
 * goes twice as far out as the point being dragged.
 */
export function bendThrough(o, p) {
  const boxA = endBox(o.a), boxB = endBox(o.b);
  const refA = boxA ? center(boxA) : { x: o.a?.x ?? 0, y: o.a?.y ?? 0 };
  const refB = boxB ? center(boxB) : { x: o.b?.x ?? 0, y: o.b?.y ?? 0 };
  const dx = refB.x - refA.x, dy = refB.y - refA.y, len2 = dx * dx + dy * dy;
  if (len2 < 1) return 0;
  const m = { x: (refA.x + refB.x) / 2, y: (refA.y + refB.y) / 2 };
  // The middle of a quadratic curve is a quarter of each end plus half the
  // control point. The ends depend a little on where the control point is,
  // so settle it in a few rounds.
  let c = { x: 2 * p.x - m.x, y: 2 * p.y - m.y };
  for (let i = 0; i < 6; i++) {
    const pA = boxA ? borderPoint(boxA, c) : refA;
    const pB = boxB ? borderPoint(boxB, c) : refB;
    c = { x: 2 * p.x - (pA.x + pB.x) / 2, y: 2 * p.y - (pA.y + pB.y) / 2 };
  }
  // only the part across the line between the objects is a bend
  return clamp(((c.x - m.x) * -dy + (c.y - m.y) * dx) / len2, -2.5, 2.5);
}

/* ---------- drawing ---------- */
/** Arrowheads a little bolder than the plain arrow shape's, so a thin arrow still reads. */
export const headSize = (lw, scale = 1.0) => (lw * 3.6 + 5) * scale;

export function drawArrowhead(ctx, from, to, size, style = 'filled', lengthMul = 1.4) {
  const a = Math.atan2(to.y - from.y, to.x - from.x);
  const len = size * lengthMul;
  const wing = (sign) => ({
    x: to.x - Math.cos(a + sign * 0.38) * len,
    y: to.y - Math.sin(a + sign * 0.38) * len
  });
  const left = wing(-1), right = wing(1);
  const back = (factor) => ({ x: to.x - Math.cos(a) * size * factor, y: to.y - Math.sin(a) * size * factor });
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(left.x, left.y);
  if (style === 'open') {
    ctx.lineTo(to.x, to.y);
    ctx.lineTo(right.x, right.y);
    ctx.stroke();
    return;
  }
  if (style === 'diamond') {
    const tail = back(lengthMul * 1.65), l = { x: tail.x + Math.cos(a + Math.PI / 2) * size * 0.58, y: tail.y + Math.sin(a + Math.PI / 2) * size * 0.58 };
    const r = { x: tail.x - Math.cos(a + Math.PI / 2) * size * 0.58, y: tail.y - Math.sin(a + Math.PI / 2) * size * 0.58 };
    ctx.lineTo(l.x, l.y); ctx.lineTo(tail.x, tail.y); ctx.lineTo(r.x, r.y);
  } else {
    const notch = back(style === 'stealth' ? 1.25 : 0.45);
    ctx.lineTo(notch.x, notch.y);
    ctx.lineTo(right.x, right.y);
  }
  ctx.closePath();
  ctx.fill();
}

/** Draw the arrow in world space. `paint` turns its stored colour into the colour to draw. */
export function drawConnector(ctx, o, paint = (c) => c) {
  const r = route(o);
  const colour = paint(o.stroke || '#201f1e');
  const lw = o.lineWidth || 3;
  const scale = o.arrowScale || 1.0;
  const size = headSize(lw, scale);
  const heads = o.heads || 'end';
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (o.dash) ctx.setLineDash(o.dash === 'dot' ? [1, lw * 2.2] : [lw * 3, lw * 2.2]);
  // stop the line short of each arrowhead so a thick line does not poke through its point
  const pts = r.pts.map((p) => ({ ...p }));
  const trim = (end, from) => {
    const d = Math.hypot(end.x - from.x, end.y - from.y);
    if (d < 1) return;
    const k = Math.min(size * 0.7, d * 0.9) / d;
    end.x -= (end.x - from.x) * k; end.y -= (end.y - from.y) * k;
  };
  if ((heads === 'end' || heads === 'both') && pts.length > 1) trim(pts[pts.length - 1], r.headFrom);
  if (heads === 'both' && pts.length > 1) trim(pts[0], r.tailFrom);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (r.ctrl) ctx.quadraticCurveTo(r.ctrl.x, r.ctrl.y, pts[pts.length - 1].x, pts[pts.length - 1].y);
  else for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
  ctx.setLineDash([]);
  const style = HEAD_STYLES.includes(o.headStyle) ? o.headStyle : 'filled';
  // A fully degenerate path (both ends on the same spot, e.g. an arrow drawn
  // from a box back onto itself) has no direction; drawing a head from a point
  // to itself made it point arbitrarily right. No usable segment, no head.
  const hasHead = (from, to) => Math.hypot(to.x - from.x, to.y - from.y) > 0.5;
  if ((heads === 'end' || heads === 'both') && pts.length > 1 && hasHead(r.headFrom, r.b)) {
    drawArrowhead(ctx, r.headFrom, r.b, size, style);
  }
  if (heads === 'both' && pts.length > 1 && hasHead(r.tailFrom, r.a)) {
    drawArrowhead(ctx, r.tailFrom, r.a, size, style);
  }
  ctx.restore();
}

/** The arrow as an SVG path (plus heads), for vector export. */
export function connectorSvg(o) {
  const r = route(o);
  const lw = o.lineWidth || 3;
  const colour = o.stroke || '#201f1e';
  const f = (n) => n.toFixed(1);
  const d = r.ctrl
    ? `M${f(r.a.x)} ${f(r.a.y)} Q${f(r.ctrl.x)} ${f(r.ctrl.y)} ${f(r.b.x)} ${f(r.b.y)}`
    : r.pts.map((p, i) => `${i ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join(' ');
  const dash = o.dash ? ` stroke-dasharray="${o.dash === 'dot' ? `1 ${lw * 2.2}` : `${lw * 3} ${lw * 2.2}`}"` : '';
  const head = (from, to) => {
    const a = Math.atan2(to.y - from.y, to.x - from.x), s = headSize(lw, o.arrowScale || 1.0);
    const len = s * 1.4;
    const p1 = { x: to.x - Math.cos(a - 0.38) * len, y: to.y - Math.sin(a - 0.38) * len };
    const p2 = { x: to.x - Math.cos(a + 0.38) * len, y: to.y - Math.sin(a + 0.38) * len };
    const point = (p) => `${f(p.x)} ${f(p.y)}`;
    if (o.headStyle === 'open') return `<path d="M${point(p1)} L${point(to)} L${point(p2)}" fill="none" stroke="${colour}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"/>`;
    if (o.headStyle === 'diamond') {
      const tail = { x: to.x - Math.cos(a) * len * 1.65, y: to.y - Math.sin(a) * len * 1.65 };
      return `<polygon points="${point(to)} ${point(p1)} ${point(tail)} ${point(p2)}" fill="${colour}"/>`;
    }
    const notch = { x: to.x - Math.cos(a) * s * (o.headStyle === 'stealth' ? 1.25 : 0.45), y: to.y - Math.sin(a) * s * (o.headStyle === 'stealth' ? 1.25 : 0.45) };
    return `<polygon points="${point(to)} ${point(p1)} ${point(notch)} ${point(p2)}" fill="${colour}"/>`;
  };
  const heads = o.heads || 'end';
  const headOk = (from, to) => Math.hypot(to.x - from.x, to.y - from.y) > 0.5;
  return `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"${dash}/>` +
    (heads === 'end' || heads === 'both' ? headOk(r.headFrom, r.b) ? head(r.headFrom, r.b) : '' : '') +
    (heads === 'both' && headOk(r.tailFrom, r.a) ? head(r.tailFrom, r.a) : '');
}

/* ---------- what an end can grab ---------- */
/**
 * The thing an arrow end dropped at `p` would hold on to, as an end spec
 * ({ id } or { group }), or null. The topmost thing whose box the point is in
 * (with a little slack), never another arrow, a lifted cover or loose ink. A
 * member of a group gives the whole group, unless that group is open for
 * editing, which is the one time its members are separate things.
 */
export function targetAt(s, p, slack = 8, { except = null, openGroup = null } = {}) {
  const order = s.doc.order;
  for (let i = order.length - 1; i >= 0; i--) {
    const o = s.doc.objects[order[i]];
    if (!o || o.type === 'connector' || gone(o) || o.id === except) continue;
    // Handwriting is not a thing to point at: an arrow drawn past some ink
    // must not grab it. Ink grouped with other things is part of that group.
    if (o.type === 'stroke' && !(o.groupId && o.groupId !== openGroup)) continue;
    const b = worldBounds(o);
    if (p.x < b.x - slack || p.x > b.x + b.w + slack || p.y < b.y - slack || p.y > b.y + b.h + slack) continue;
    if (o.groupId && o.groupId !== openGroup) return { group: o.groupId };
    return { id: o.id };
  }
  return null;
}

export const sameTarget = (u, v) => !!u && !!v && ((u.id && u.id === v.id) || (u.group && u.group === v.group));

/** The four dots a new arrow can be dragged out of, round an object's box. */
export function dotsFor(box, offsetWorld) {
  const c = center(box);
  return {
    n: { x: c.x, y: box.y - offsetWorld },
    e: { x: box.x + box.w + offsetWorld, y: c.y },
    s: { x: c.x, y: box.y + box.h + offsetWorld },
    w: { x: box.x - offsetWorld, y: c.y }
  };
}

/** Does this arrow hold on to `id` (or a group `id` belongs to)? */
export function holds(o, objOrId, groupId) {
  const id = typeof objOrId === 'string' ? objOrId : objOrId?.id;
  const gid = typeof objOrId === 'string' ? groupId : objOrId?.groupId;
  return [o.a, o.b].some((e) => e && ((e.id && e.id === id) || (e.group && gid && e.group === gid)));
}
