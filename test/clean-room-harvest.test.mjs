import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { scoreSearchBoard, SearchDialog } from '../src/js/ui/search-dialog.js';
import { classifyExternalUri, confirmAndOpenExternalUri } from '../src/js/core/boardrefs.js';
import { route, routeOrthogonal, useConnectorStore } from '../src/js/core/connectors.js';
import { setPresentLaser, togglePresentLaser, pushPresentLaserPoint, syncPresentBar } from '../src/js/ui/present.js';
import { GRID_COLUMN_OPTIONS } from '../src/js/ui/pagepicker.js';
import { svgBackgroundPattern, buildSvg } from '../src/js/export.js';
import { sanitizeSvgMarkup } from '../src/js/core/diagrams.js';
import { pageRects } from '../src/js/core/pages.js';
import { drawSketchyShapeCanvas } from '../src/js/core/sketchy.js';
import { Store } from '../src/js/core/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeFakeEl(tag = 'div', attrs = {}) {
  const attrsMap = new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)]));
  const listeners = new Map();
  let scrolled = 0;
  const el = {
    tagName: String(tag).toUpperCase(),
    dataset: {},
    style: {},
    children: [],
    className: attrs.class || '',
    setAttribute(k, v) { attrsMap.set(k, String(v)); },
    getAttribute(k) { return attrsMap.get(k); },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatch(ev, payload = {}) {
      for (const fn of listeners.get(ev) || []) fn(payload);
    },
    scrollIntoView() { scrolled++; },
    get scrolledCount() { return scrolled; }
  };
  return el;
}

test('SearchDialog relevance scoring ranks title, alias, tag, and cross-field matches', () => {
  const exact = { id: 'b1', name: 'Calculus' };
  const prefix = { id: 'b2', name: 'Calculus Notes' };
  const aliasMatch = { id: 'b3', name: 'Math Sheet', aliases: ['Calculus'] };
  const tagMatch = { id: 'b4', name: 'Lecture 4', tags: ['calculus'] };
  const miss = { id: 'b5', name: 'Chemistry', aliases: ['Organic'], tags: ['lab'] };
  const cross = { id: 'b6', name: 'Chapter 2', tags: ['physics'] };

  assert.ok(scoreSearchBoard(exact, 'calculus') > scoreSearchBoard(prefix, 'calculus'));
  assert.ok(scoreSearchBoard(prefix, 'calculus') > scoreSearchBoard(aliasMatch, 'calculus'));
  assert.ok(scoreSearchBoard(aliasMatch, 'calculus') > scoreSearchBoard(tagMatch, 'calculus'));
  assert.equal(scoreSearchBoard(miss, 'calculus'), 0);
  assert.ok(scoreSearchBoard(cross, 'physics chapter') > 0);
  assert.equal(scoreSearchBoard(exact, ''), 1);
});

test('SearchDialog keyboard navigation wraps ArrowDown/ArrowUp and activates on Enter', () => {
  const dlg = new SearchDialog({});
  const activated = [];
  const rowA = makeFakeEl('div');
  const rowB = makeFakeEl('div');
  const rowC = makeFakeEl('div');
  dlg._boardItems = [
    { el: rowA, baseBg: 'rgba(0,120,212,0.08)', activate: () => activated.push('A') },
    { el: rowB, baseBg: 'transparent', activate: () => activated.push('B') }
  ];
  dlg._toolItems = [
    { el: rowC, baseBg: 'transparent', activate: () => activated.push('C') }
  ];
  dlg._settingItems = [];
  dlg.activeIndex = 0;
  dlg.syncActiveHighlight({ scroll: false });

  assert.equal(rowA.dataset.active, 'true');
  assert.equal(rowA.getAttribute('aria-selected'), 'true');
  assert.equal(rowB.dataset.active, 'false');

  assert.equal(dlg.moveActive(1), 1);
  assert.equal(rowB.dataset.active, 'true');
  assert.equal(rowB.scrolledCount, 1);
  assert.equal(rowA.style.background, 'rgba(0,120,212,0.08)');

  assert.equal(dlg.moveActive(-2), 2);
  assert.equal(rowC.dataset.active, 'true');
  assert.equal(rowC.scrolledCount, 1);

  assert.equal(dlg.activateCurrent(), true);
  assert.deepEqual(activated, ['C']);
});

test('boardrefs external URI guard blocks dangerous schemes, keeps internal smooth, and gates shared/custom URIs', async () => {
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'cmd://calc.exe', 'data:text/html,<script>', 'vbscript:msgbox(1)', 'https://user:pass@example.com/a', 'not a url']) {
    const info = classifyExternalUri(bad);
    assert.equal(info.kind, 'blocked', `Expected blocked for ${bad}`);
    let confirmCalled = false;
    let opened = false;
    const res = await confirmAndOpenExternalUri(bad, {
      fromSharedBoard: true,
      confirmExternal: () => { confirmCalled = true; return true; },
      openExternal: () => { opened = true; }
    });
    assert.equal(res.allowed, false);
    assert.equal(res.opened, false);
    assert.equal(confirmCalled, false, `Must never prompt for blocked URI ${bad}`);
    assert.equal(opened, false);
  }

  for (const internal of ['gaussboard://open?board=abc', 'b:board_1#2', '#section-1']) {
    const res = await confirmAndOpenExternalUri(internal, { fromSharedBoard: true });
    assert.equal(res.allowed, true);
    assert.equal(res.kind, 'internal');
  }

  // Default fail-closed for shared HTTP & custom protocols
  const httpDenied = await confirmAndOpenExternalUri('https://example.com/docs', { fromSharedBoard: true });
  assert.equal(httpDenied.allowed, false);
  assert.equal(httpDenied.reason, 'confirmation-required');

  const protoDenied = await confirmAndOpenExternalUri('obsidian://open?vault=Study', { fromSharedBoard: true });
  assert.equal(protoDenied.allowed, false);
  assert.equal(protoDenied.kind, 'custom-protocol');

  // Explicit user confirmation allows opening
  let openedUrl = null;
  const httpAllowed = await confirmAndOpenExternalUri('https://example.com/docs', {
    fromSharedBoard: true,
    confirmExternal: () => true,
    openExternal: (u) => { openedUrl = u; }
  });
  assert.equal(httpAllowed.allowed, true);
  assert.equal(httpAllowed.opened, true);
  assert.equal(openedUrl, 'https://example.com/docs');

  const protoAllowed = await confirmAndOpenExternalUri('obsidian://open?vault=Study', {
    fromSharedBoard: false,
    confirmExternal: (info) => info.scheme === 'obsidian:',
    openExternal: (u) => { openedUrl = u; }
  });
  assert.equal(protoAllowed.allowed, true);
  assert.equal(protoAllowed.opened, true);
  assert.equal(openedUrl, 'obsidian://open?vault=Study');
});

test('connectors routeOrthogonal handles same-direction exits, backtracking gutters, and self-loops', () => {
  const boxA = { x: 100, y: 100, w: 120, h: 80 };
  const boxB = { x: 140, y: 260, w: 120, h: 80 };

  // Same-direction east exits must route at or beyond the rightmost stub
  const sameDir = routeOrthogonal({ x: 226, y: 140 }, 'e', { x: 266, y: 300 }, 'e', boxA, boxB);
  const maxX = Math.max(...sameDir.map((p) => p.x));
  assert.ok(maxX >= 266 + 36, `Expected outer east clearance >= 302, got ${maxX}`);
  for (let i = 1; i < sameDir.length; i++) {
    assert.ok(Math.hypot(sameDir[i].x - sameDir[i - 1].x, sameDir[i].y - sameDir[i - 1].y) > 0.01);
  }

  // Self-loop on same box must create a non-degenerate exterior loop
  const selfPts = routeOrthogonal({ x: 226, y: 140 }, 'e', { x: 160, y: 94 }, 'n', boxA, boxA);
  assert.ok(selfPts.length >= 4, `Self-loop needs exterior bend, got ${selfPts.length} pts`);
  assert.ok(selfPts.some((p) => p.x > boxA.x + boxA.w && p.y < boxA.y));

  // route() with self-attached connector assigns distinct e -> n ports
  const store = new Store();
  store.add({ id: 'n1', type: 'shape', kind: 'rect', x: 100, y: 100, w: 120, h: 80 }, 'add');
  useConnectorStore(store);
  try {
    const res = route({ type: 'connector', route: 'orthogonal', a: { id: 'n1' }, b: { id: 'n1' } });
    assert.ok(res.pts.length >= 4);
    assert.ok(Math.hypot(res.b.x - res.a.x, res.b.y - res.a.y) > 10);
  } finally {
    useConnectorStore(null);
  }
});

test('present.js laser pointer toggles cleanly, records ephemeral points only, and resets on exit', () => {
  const store = new Store();
  const tools = [];
  const app = {
    presenting: true,
    presentLaser: false,
    tool: 'pen',
    store,
    setTool(name) { tools.push(name); this.tool = name; },
    surface: {
      laser: [],
      laserColor: '#ff2d2d',
      dirty: false,
      cam: {
        toWorld: (x, y) => ({ x: x * 2, y: y * 2 }),
        toScreen: (x, y) => ({ x: x / 2, y: y / 2 })
      }
    }
  };

  assert.equal(togglePresentLaser(app), true);
  assert.equal(app.presentLaser, true);
  assert.equal(app.tool, 'laser');
  assert.equal(app.surface.laserColor, '#ff2d2d');

  for (let i = 0; i < 60; i++) {
    pushPresentLaserPoint(app, { x: i * 4, y: i * 2 }, 1000 + i * 10);
  }
  assert.equal(app.surface.laser.length, 48, 'Laser trail is capped to avoid unbounded growth');
  assert.equal(store.objects.length, 0, 'Laser never mutates store.objects');
  assert.equal(store.undoStack?.length || 0, 0, 'Laser never pollutes undo history');
  for (let i = 1; i < app.surface.laser.length; i++) {
    assert.ok(app.surface.laser[i].t >= app.surface.laser[i - 1].t, 'Laser timestamps stay monotonic');
  }

  // Exiting presentation automatically clears laser and restores previous tool
  app.presenting = false;
  syncPresentBar(app);
  assert.equal(app.presentLaser, false);
  assert.equal(app.surface.laser.length, 0);
  assert.equal(app.tool, 'pen');
  assert.deepEqual(tools, ['laser', 'pen']);

  assert.equal(setPresentLaser(app, true), true);
  assert.equal(setPresentLaser(app, false), false);
});

test('pdf.js enforces enableScripting: false and isEvalSupported: false', () => {
  const pdfSrc = readRel('src/js/importers/pdf.js');
  assert.match(pdfSrc, /enableScripting:\s*false/);
  assert.match(pdfSrc, /isEvalSupported:\s*false/);
  assert.match(pdfSrc, /\.\.\.PDF_DOCUMENT_SECURITY_OPTS/);
});

test('pagepicker exposes N-wide grid column options and backward-compatible payload', () => {
  assert.deepEqual([...GRID_COLUMN_OPTIONS], [null, 2, 3, 4, 5, 6]);
  const src = readRel('src/js/ui/pagepicker.js');
  assert.match(src, /if \(layout === 'grid' && Number\.isInteger\(columns\) && columns >= 1\) result\.columns = columns;/);
});

test('export.js emits world-aligned SVG grid patterns with zero drift and supports paged anchors', () => {
  const empty = svgBackgroundPattern({ pattern: 'none' }, { x: 0, y: 0, w: 500, h: 400 });
  assert.equal(empty, '');

  // Infinite board with non-zero viewBox origin stays anchored at (0, 0)
  const infGrid = svgBackgroundPattern({ pattern: 'grid', spacing: 40, patternColor: '#888' }, { x: -123, y: 47, w: 500, h: 400 });
  assert.match(infGrid, /patternUnits="userSpaceOnUse" x="0" y="0" width="40" height="40"/);
  assert.match(infGrid, /M0 0 H40 M0 0 V40/);
  assert.match(infGrid, /rect x="-123" y="47" width="500" height="400"/);

  // Graph pattern includes minor + major lines
  const graph = svgBackgroundPattern({ pattern: 'graph', spacing: 40 }, { x: 0, y: 0, w: 200, h: 200 });
  assert.match(graph, /stroke-opacity="0\.3"/);
  assert.match(graph, /stroke-opacity="0\.7"/);

  // Paged board anchors pattern to each intersecting sheet's origin
  const pages = [{ w: 794, h: 1122 }, { w: 794, h: 1122 }];
  const r0 = pageRects(pages)[0];
  const paged = svgBackgroundPattern({ pattern: 'grid', spacing: 40 }, r0, pages);
  assert.match(paged, new RegExp(`patternUnits="userSpaceOnUse" x="${r0.x}" y="${r0.y}" width="40" height="40"`));
  assert.equal((paged.match(/<pattern /g) || []).length, 1, 'Only intersecting sheet emits a pattern');

  // Full buildSvg includes pattern when set
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: () => ({ getContext: () => ({ font: '', measureText: () => ({ width: 50 }) }) })
  };
  try {
    const store = new Store();
    store.doc.background = { color: '#ffffff', pattern: 'dots', spacing: 28, patternColor: '#aaa' };
    const svg = buildSvg({ store }, { x: -50, y: -20, w: 300, h: 200 });
    assert.match(svg, /<pattern id="gbpat\d+" patternUnits="userSpaceOnUse" x="0" y="0" width="28" height="28">/);
    assert.match(svg, /<circle cx="0" cy="0"/);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('diagrams.js pins mermaid@11.17.2, chart.js@4.6.3, and sanitizes SVG payloads', () => {
  const src = readRel('src/js/core/diagrams.js');
  assert.match(src, /https:\/\/cdn\.jsdelivr\.net\/npm\/mermaid@11\.17\.2\/dist\/mermaid\.min\.js/);
  assert.match(src, /https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js@4\.6\.3\/dist\/chart\.umd\.min\.js/);
  assert.match(src, /securityLevel:\s*'strict'/);
  assert.ok(!src.includes('mermaid@10.9.1'));
  assert.ok(!src.includes('chart.js@4.4.7'));

  const dirty = '<svg><script>alert(1)</script><a href="javascript:alert(2)" onclick="evil()">x</a><g onload="bad()"></g></svg>';
  const clean = sanitizeSvgMarkup(dirty);
  assert.ok(!clean.includes('<script'), 'script tag stripped');
  assert.ok(!/javascript:/i.test(clean), 'javascript: URI neutralized');
  assert.ok(!/\sonclick=/i.test(clean), 'onclick handler stripped');
  assert.ok(!/\sonload=/i.test(clean), 'onload handler stripped');
});

test('sketchy.js falls back cleanly when window.rough is absent', () => {
  const ops = [];
  const ctx = {
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    beginPath() { ops.push('begin'); },
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() { ops.push('fill'); },
    stroke() { ops.push('stroke'); }
  };
  const ok = drawSketchyShapeCanvas(ctx, { kind: 'rect', x: 10, y: 20, w: 100, h: 60, stroke: '#111', fill: '#ff0', roughSeed: 7 }, '#111', null);
  assert.equal(ok, true);
  assert.ok(ops.includes('fill') && ops.includes('stroke'));
});
