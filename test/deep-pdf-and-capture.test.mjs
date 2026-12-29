import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  estimateImportBytes,
  formatBytes,
  createPdfMarkup,
  pageRectToWorld,
  worldRectToPage,
  drawPdfMarkup,
  searchPdfPages,
  resolvePdfLink,
  shouldAutoAppendPage
} from '../src/js/core/deep-pdf.js';
import { validRef, relocateLinkedPdf } from '../src/js/sharppdf.js';
import { RIBBON_PRESETS } from '../src/js/ui/sidebar-ribbon.js';
import { PEN_BUTTON_JOBS } from '../src/js/core/tools.js';
import {
  summarizeSelection,
  buildObsidianCaptureSnippet,
  buildAnkiCaptureCard,
  buildDeepTutorCapturePayload
} from '../src/js/core/pentagram-capture.js';

describe('Queue 1 & Queue 2 — Lean PDF & Deep PDF Engine', () => {
  it('estimateImportBytes compares linked, attached, and baked PDF storage accurately', () => {
    const rawPdf = 4 * 1024 * 1024; // 4 MB 100-page textbook
    const linked = estimateImportBytes(100, 2, 'linked', rawPdf);
    const attached = estimateImportBytes(100, 2, 'attached', rawPdf);
    const baked = estimateImportBytes(100, 3, 'baked', rawPdf);

    assert.ok(linked.bytes < 100_000, 'Linked mode adds near-zero archive overhead');
    assert.ok(attached.bytes >= rawPdf && attached.bytes < rawPdf + 100_000, 'Attached mode stores PDF once');
    assert.ok(baked.bytes > attached.bytes * 3, 'Baked high-res images cost far more than single PDF');
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(2048), '2.0 KB');
    assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
  });

  it('validRef accepts both content-addressed attached PDFs and linked external PDF refs', () => {
    const hash = 'a'.repeat(64) + '.pdf';
    assert.equal(validRef({ id: hash, page: 1, mode: 'attached', lazy: true }), true);
    assert.equal(validRef({ id: 'linked_123', page: 5, mode: 'linked', path: 'C:\\Books\\SedraSmith.pdf', lazy: true }), true);
    assert.equal(validRef({ id: 'bad', page: 1 }), false);
    assert.equal(validRef({ id: hash, page: 0 }), false);
  });

  it('creates normalized vector PDF markups, round-trips world coords, and draws cleanly', () => {
    const pageObj = { id: 'pg_1', x: 100, y: 200, w: 800, h: 1000 };
    const mk = createPdfMarkup({
      kind: 'highlight',
      pageObjId: pageObj.id,
      pdfId: 'a'.repeat(64) + '.pdf',
      page: 3,
      rects: [{ x: 0.1, y: 0.2, w: 0.5, h: 0.05 }],
      text: 'Kirchhoff Voltage Law'
    });
    assert.ok(mk && mk.type === 'pdf-markup');
    assert.equal(mk.kind, 'highlight');

    const wr = pageRectToWorld(pageObj, mk.rects[0]);
    assert.equal(wr.x, 180);
    assert.equal(wr.y, 400);
    assert.equal(wr.w, 400);
    assert.equal(wr.h, 50);

    const back = worldRectToPage(pageObj, wr);
    assert.ok(Math.abs(back.x - 0.1) < 1e-4);
    assert.ok(Math.abs(back.y - 0.2) < 1e-4);

    const calls = [];
    const ctx = {
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      fillRect: () => calls.push('fillRect'),
      beginPath: () => calls.push('beginPath'),
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => calls.push('stroke')
    };
    assert.equal(drawPdfMarkup(ctx, mk, pageObj), true);
    assert.ok(calls.includes('fillRect'));

    const ul = createPdfMarkup({ kind: 'underline', pageObjId: pageObj.id, rects: [{ x: 0.1, y: 0.3, w: 0.2, h: 0.03 }] });
    assert.equal(drawPdfMarkup(ctx, ul, pageObj), true);
    assert.ok(calls.includes('stroke'));
  });

  it('searchPdfPages finds multi-page case-insensitive matches with snippets and rects', () => {
    const pages = [
      { pageNo: 1, pageIndex: 0, objId: 'pg_1', text: 'Introduction to Op-Amp Circuits', items: [{ str: 'Introduction', rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.03 } }, { str: 'to', rect: { x: 0.32, y: 0.1, w: 0.05, h: 0.03 } }, { str: 'Op-Amp', rect: { x: 0.38, y: 0.1, w: 0.15, h: 0.03 } }] },
      { pageNo: 2, pageIndex: 1, objId: 'pg_2', text: 'Ideal op-amp gain and op-amp feedback', items: [] }
    ];
    const matches = searchPdfPages(pages, 'op-amp');
    assert.equal(matches.length, 3);
    assert.equal(matches[0].pageNo, 1);
    assert.equal(matches[0].rects.length, 1);
    assert.equal(matches[1].pageNo, 2);
    assert.equal(matches[2].pageNo, 2);
    assert.equal(searchPdfPages(pages, '').length, 0);
  });

  it('resolvePdfLink handles internal page jumps and blocks dangerous external schemes', async () => {
    const pageObjs = [{ id: 'pg_5', pdf: { id: 'a'.repeat(64) + '.pdf', page: 5 } }];
    const internal = await resolvePdfLink({ destPage: 5 }, { pageObjs });
    assert.equal(internal.ok, true);
    assert.equal(internal.kind, 'internal-page');
    assert.equal(internal.targetObjId, 'pg_5');

    const xss = await resolvePdfLink({ url: 'javascript:alert(1)' }, { pageObjs });
    assert.equal(xss.ok, false);
    assert.equal(xss.kind, 'blocked');

    let openedUrl = null;
    const ext = await resolvePdfLink(
      { url: 'https://example.org/datasheet.pdf' },
      {
        pageObjs,
        confirmExternal: () => true,
        openExternal: (u) => { openedUrl = u; }
      }
    );
    assert.equal(ext.ok, true);
    assert.equal(openedUrl, 'https://example.org/datasheet.pdf');
  });

  it('shouldAutoAppendPage triggers only when enabled and stroke nears final page bottom', () => {
    const rects = [{ x: 0, y: 0, w: 794, h: 1122 }];
    assert.equal(shouldAutoAppendPage(rects, { x: 100, y: 1080, w: 80, h: 20 }, { enabled: false }), false);
    assert.equal(shouldAutoAppendPage(rects, { x: 100, y: 400, w: 80, h: 20 }, { enabled: true }), false);
    assert.equal(shouldAutoAppendPage(rects, { x: 100, y: 1080, w: 80, h: 20 }, { enabled: true, thresholdPx: 64 }), true);
    assert.equal(shouldAutoAppendPage(rects, { x: 2000, y: 1080, w: 80, h: 20 }, { enabled: true }), false);
  });
});

describe('Ribbon Presets & Pentagram Capture Lasso', () => {
  it('defines clean Ribbon Presets filtering feature-creep categories', () => {
    assert.ok(RIBBON_PRESETS.minimal.includes('circuits'));
    assert.ok(RIBBON_PRESETS.minimal.includes('esl'));
    assert.ok(RIBBON_PRESETS.study.includes('esl'));
    assert.ok(!RIBBON_PRESETS.stem.includes('circuits'));
    assert.equal(RIBBON_PRESETS.all.length, 0);
  });

  it('builds Obsidian, Anki, and DeepTutor capture payloads from a lassoed selection', () => {
    const mockApp = {
      store: {
        doc: { id: 'b_ee101', name: 'MOSFET Biasing' },
        objects: [
          { id: 't1', type: 'text', text: 'Saturation region condition' },
          { id: 'm1', type: 'math', tex: 'I_D = \\frac{1}{2} k_n (V_{GS} - V_{th})^2' },
          { id: 's1', type: 'stroke', pts: [{ x: 0, y: 0, t: 1 }] },
          { id: 'c1', type: 'curtain', subtype: 'tape', label: 'Current equation' }
        ]
      }
    };
    const ids = ['t1', 'm1', 's1', 'c1'];
    const summary = summarizeSelection(mockApp.store, ids);
    assert.equal(summary.count, 4);
    assert.equal(summary.strokeCount, 1);
    assert.equal(summary.covers.length, 1);

    const obs = buildObsidianCaptureSnippet(mockApp, ids);
    assert.match(obs.markdown, /gaussboard:\/\/open\?board=b_ee101&obj=t1/);
    assert.match(obs.markdown, /Saturation region condition/);
    assert.match(obs.markdown, /I_D = /);

    const anki = buildAnkiCaptureCard(mockApp, ids);
    assert.equal(anki.front, 'Saturation region condition');
    assert.ok(anki.tags.includes('occlusion'));
    assert.match(anki.back, /Open in GaussBoard/);

    const dt = buildDeepTutorCapturePayload(mockApp, ids);
    assert.equal(dt.boardId, 'b_ee101');
    assert.match(dt.prompt, /MOSFET Biasing/);
  });

  it('relocateLinkedPdf updates all matching linked PDF page objects and exposes PEN_BUTTON_JOBS', () => {
    const doc = {
      objects: [
        { id: 'pg1', type: 'image', pdf: { id: 'linked_1', page: 1, mode: 'linked', path: 'C:\\Old\\Book.pdf' } },
        { id: 'pg2', type: 'image', pdf: { id: 'linked_1', page: 2, mode: 'linked', path: 'C:\\Old\\Book.pdf' } },
        { id: 'pg3', type: 'image', pdf: { id: 'a'.repeat(64) + '.pdf', page: 1, mode: 'attached' } }
      ]
    };
    const count = relocateLinkedPdf(doc, 'linked_1', 'E:\\Books\\Book.pdf');
    assert.equal(count, 2);
    assert.equal(doc.objects[0].pdf.path, 'E:\\Books\\Book.pdf');
    assert.equal(doc.objects[1].pdf.path, 'E:\\Books\\Book.pdf');
    assert.ok(PEN_BUTTON_JOBS.includes('erase') && PEN_BUTTON_JOBS.includes('lasso') && PEN_BUTTON_JOBS.includes('lastPen'));
  });
});
