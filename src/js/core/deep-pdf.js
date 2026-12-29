/**
 * GaussBoard — Deep PDF Interaction Engine (Queue 1 & Queue 2)
 *
 * Pure, testable core logic for:
 *  - Lean Single-PDF storage mode metadata (`attached` / `linked` / `baked`) & size estimates
 *  - Page-normalized [0..1] vector markups (highlight, underline, strikeout) that scale cleanly
 *  - Safe PDF link resolution (internal page jumps + external URI gate via boardrefs.js)
 *  - Full-document PDF text search (Alt+F Document Find Bar)
 *  - Xournal++-style automatic trailing page insertion guard
 */

import { confirmAndOpenExternalUri } from './boardrefs.js';
import { uid } from './util.js';

export const PDF_STORAGE_MODES = Object.freeze(['attached', 'linked', 'baked']);
export const PDF_MARKUP_KINDS = Object.freeze(['highlight', 'underline', 'strikeout']);

export const DEFAULT_MARKUP_COLORS = Object.freeze({
  highlight: 'rgba(255, 224, 102, 0.42)',
  underline: '#2563eb',
  strikeout: '#dc2626'
});

/**
 * Estimate archive storage cost in bytes for a PDF import choice.
 * Used by PagePicker to preview archive impact before committing.
 *
 * @param {number} pageCount
 * @param {number} qualityScale  0.75 | 1.0 | 2 | 3 | 4.2
 * @param {'attached'|'linked'|'baked'} storageMode
 * @param {number} rawPdfBytes   Original PDF byte length (0 if unknown)
 * @returns {{ bytes: number, label: string, mode: string }}
 */
export function estimateImportBytes(pageCount, qualityScale = 2, storageMode = 'attached', rawPdfBytes = 0) {
  const n = Math.max(0, Math.floor(Number(pageCount) || 0));
  const raw = Math.max(0, Number(rawPdfBytes) || 0);
  const mode = PDF_STORAGE_MODES.includes(storageMode) ? storageMode : 'attached';

  let bytes = 0;
  if (mode === 'linked') {
    // Only lightweight page slot metadata + SHA-256 reference inside board JSON
    bytes = n * 420;
  } else if (mode === 'attached') {
    // One copy of the raw PDF binary + lightweight page slot metadata (no baked JPEGs)
    bytes = (raw > 0 ? raw : n * 45 * 1024) + n * 420;
  } else {
    // Legacy baked JPEG bitmaps: scales roughly quadratically with render scale
    const q = Math.max(0.5, Number(qualityScale) || 2);
    const perPage = Math.round(95 * 1024 * Math.pow(q / 1.5, 1.55));
    bytes = n * perPage;
  }

  return { bytes, label: formatBytes(bytes), mode };
}

export function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${Math.round(b)} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10 * 1024 ? 1 : 0)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Clamp a rectangle in page-normalized [0..1] coordinates.
 */
export function normalizePageRect(r) {
  const x = Math.max(0, Math.min(1, Number(r?.x) || 0));
  const y = Math.max(0, Math.min(1, Number(r?.y) || 0));
  const w = Math.max(0, Math.min(1 - x, Number(r?.w) || 0));
  const h = Math.max(0, Math.min(1 - y, Number(r?.h) || 0));
  return {
    x: Number(x.toFixed(5)),
    y: Number(y.toFixed(5)),
    w: Number(w.toFixed(5)),
    h: Number(h.toFixed(5))
  };
}

/**
 * Create a persistent vector PDF markup object anchored in page-normalized coordinates.
 * Never baked into pixels; tracks parent PDF page object via `pageObjId`.
 */
export function createPdfMarkup({
  kind = 'highlight',
  pageObjId,
  pdfId = null,
  page = 1,
  rects = [],
  color = null,
  text = ''
} = {}) {
  const safeKind = PDF_MARKUP_KINDS.includes(kind) ? kind : 'highlight';
  const normRects = (Array.isArray(rects) ? rects : [])
    .map(normalizePageRect)
    .filter((r) => r.w > 0 && r.h > 0);
  if (!pageObjId || !normRects.length) return null;

  return {
    id: uid('pmk'),
    type: 'pdf-markup',
    kind: safeKind,
    pageObjId: String(pageObjId),
    pdfId: pdfId ? String(pdfId) : null,
    page: Math.max(1, Math.floor(Number(page) || 1)),
    rects: normRects,
    color: color || DEFAULT_MARKUP_COLORS[safeKind],
    text: String(text || '').slice(0, 4000),
    createdAt: Date.now()
  };
}

/**
 * Project a page-normalized [0..1] rectangle into board world coordinates for a PDF page object.
 */
export function pageRectToWorld(pageObj, normRect) {
  if (!pageObj || !normRect) return null;
  const x = Number(pageObj.x) || 0;
  const y = Number(pageObj.y) || 0;
  const w = Number(pageObj.w) || 0;
  const h = Number(pageObj.h) || 0;
  if (!(w > 0 && h > 0)) return null;
  return {
    x: x + normRect.x * w,
    y: y + normRect.y * h,
    w: normRect.w * w,
    h: normRect.h * h
  };
}

/**
 * Convert a board world rectangle back into page-normalized [0..1] coordinates.
 */
export function worldRectToPage(pageObj, worldRect) {
  if (!pageObj || !worldRect) return null;
  const x = Number(pageObj.x) || 0;
  const y = Number(pageObj.y) || 0;
  const w = Number(pageObj.w) || 0;
  const h = Number(pageObj.h) || 0;
  if (!(w > 0 && h > 0)) return null;
  return normalizePageRect({
    x: (worldRect.x - x) / w,
    y: (worldRect.y - y) / h,
    w: worldRect.w / w,
    h: worldRect.h / h
  });
}

/**
 * Draw a vector PDF markup object onto a 2D canvas context in world coordinates.
 */
export function drawPdfMarkup(ctx, markup, pageObj) {
  if (!ctx || !markup || !pageObj || !Array.isArray(markup.rects) || !markup.rects.length) return false;
  ctx.save();
  for (const nr of markup.rects) {
    const wr = pageRectToWorld(pageObj, nr);
    if (!wr || wr.w <= 0 || wr.h <= 0) continue;
    if (markup.kind === 'highlight') {
      ctx.fillStyle = markup.color || DEFAULT_MARKUP_COLORS.highlight;
      ctx.fillRect(wr.x, wr.y, wr.w, wr.h);
    } else if (markup.kind === 'underline') {
      ctx.strokeStyle = markup.color || DEFAULT_MARKUP_COLORS.underline;
      ctx.lineWidth = Math.max(1.5, wr.h * 0.12);
      ctx.beginPath();
      ctx.moveTo(wr.x, wr.y + wr.h);
      ctx.lineTo(wr.x + wr.w, wr.y + wr.h);
      ctx.stroke();
    } else if (markup.kind === 'strikeout') {
      ctx.strokeStyle = markup.color || DEFAULT_MARKUP_COLORS.strikeout;
      ctx.lineWidth = Math.max(1.5, wr.h * 0.12);
      ctx.beginPath();
      ctx.moveTo(wr.x, wr.y + wr.h * 0.5);
      ctx.lineTo(wr.x + wr.w, wr.y + wr.h * 0.5);
      ctx.stroke();
    }
  }
  ctx.restore();
  return true;
}

/**
 * Search extracted PDF text pages (case-insensitive) for the Alt+F Document Find Bar.
 *
 * @param {Array<{ pageNo: number, pageIndex?: number, objId?: string, text: string, items?: Array<{ str: string, rect?: object }> }>} pagesText
 * @param {string} query
 * @param {{ maxMatches?: number }} opts
 * @returns {Array<{ pageNo: number, pageIndex: number, objId: string|null, start: number, length: number, snippet: string, rects: Array<object> }>}
 */
export function searchPdfPages(pagesText, query, { maxMatches = 500 } = {}) {
  const q = String(query || '').trim();
  if (!q || !Array.isArray(pagesText) || !pagesText.length) return [];
  const needle = q.toLowerCase();
  const matches = [];

  for (let i = 0; i < pagesText.length; i++) {
    const entry = pagesText[i];
    if (!entry) continue;
    const text = String(entry.text || '');
    if (!text) continue;
    const hay = text.toLowerCase();
    let from = 0;
    while (matches.length < maxMatches) {
      const idx = hay.indexOf(needle, from);
      if (idx < 0) break;
      const snipStart = Math.max(0, idx - 32);
      const snipEnd = Math.min(text.length, idx + needle.length + 48);
      const snippet = (snipStart > 0 ? '…' : '')
        + text.slice(snipStart, snipEnd).replace(/\s+/g, ' ').trim()
        + (snipEnd < text.length ? '…' : '');

      // Collect matching item rects if available
      const rects = [];
      if (Array.isArray(entry.items)) {
        let cursor = 0;
        for (const item of entry.items) {
          const seg = String(item?.str || '');
          const segStart = cursor;
          const segEnd = cursor + seg.length;
          cursor = segEnd + 1; // space separator used when joining text items
          if (segEnd > idx && segStart < idx + needle.length && item?.rect) {
            rects.push(item.rect);
          }
        }
      }

      matches.push({
        pageNo: Number(entry.pageNo) || (i + 1),
        pageIndex: Number.isInteger(entry.pageIndex) ? entry.pageIndex : i,
        objId: entry.objId || null,
        start: idx,
        length: needle.length,
        snippet,
        rects
      });
      from = idx + Math.max(1, needle.length);
    }
    if (matches.length >= maxMatches) break;
  }

  return matches;
}

/**
 * Resolve a clicked PDF link annotation safely.
 * - Internal destination (`destPage`): returns target page object / page index for camera jump.
 * - External URL (`url`): routes strictly through `confirmAndOpenExternalUri` (blocks javascript:/file:/data:).
 */
export async function resolvePdfLink(link, { pageObjs = [], confirmExternal, openExternal, autoOpen = true } = {}) {
  if (!link || typeof link !== 'object') return { ok: false, kind: 'invalid' };

  if (Number.isInteger(link.destPage) && link.destPage >= 1) {
    const targetObj = pageObjs.find((o) => o && (o.pdf?.page === link.destPage || o.docPage === link.destPage)) || null;
    return {
      ok: true,
      kind: 'internal-page',
      destPage: link.destPage,
      targetObjId: targetObj ? targetObj.id : null
    };
  }

  if (typeof link.url === 'string' && link.url.trim()) {
    const res = await confirmAndOpenExternalUri(link.url, {
      fromSharedBoard: true,
      confirmExternal,
      openExternal,
      autoOpen
    });
    return {
      ok: res.allowed,
      kind: res.kind,
      opened: res.opened,
      href: res.href,
      reason: res.reason
    };
  }

  return { ok: false, kind: 'unknown' };
}

/**
 * Xournal++-style automatic trailing page insertion guard.
 * Returns true when auto-page insertion is enabled and the ink stroke reaches
 * within `thresholdPx` of (or past) the bottom edge of the final page.
 */
export function shouldAutoAppendPage(pageRectList, strokeBounds, { enabled = false, thresholdPx = 64 } = {}) {
  if (!enabled || !Array.isArray(pageRectList) || !pageRectList.length || !strokeBounds) return false;
  const last = pageRectList[pageRectList.length - 1];
  if (!last || !Number.isFinite(last.y) || !Number.isFinite(last.h)) return false;
  const strokeBottom = (Number(strokeBounds.y) || 0) + (Number(strokeBounds.h) || 0);
  const strokeLeft = Number(strokeBounds.x) || 0;
  const strokeRight = strokeLeft + (Number(strokeBounds.w) || 0);
  const withinHorizontal = strokeRight >= last.x - 40 && strokeLeft <= last.x + last.w + 40;
  return withinHorizontal && strokeBottom >= (last.y + last.h - Math.max(0, Number(thresholdPx) || 0));
}
