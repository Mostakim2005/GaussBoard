// PDF -> page bitmaps, using the bundled pdf.js build.

import * as pdfjsLib from '../../vendor/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdf.worker.min.mjs', import.meta.url).href;

const BASE = new URL('../../vendor/', import.meta.url).href;

async function renderPageTo(page, scale) {
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(vp.width));
  canvas.height = Math.max(1, Math.ceil(vp.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { canvas, width: vp.width / scale, height: vp.height / scale };
}

/**
 * Open a PDF once and render pages on demand.
 *
 * pdf.js transfers the ArrayBuffer it is handed, so the document has to be
 * opened once and reused - the page picker renders thumbnails and then the
 * chosen pages at full size from this same handle.
 */
/** Security hardening flags passed to every pdf.js document open. */
export const PDF_DOCUMENT_SECURITY_OPTS = Object.freeze({
  enableScripting: false,
  isEvalSupported: false
});

export function loadPdfDocument(data) {
  return pdfjsLib.getDocument({
    data,
    cMapUrl: BASE + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: BASE + 'standard_fonts/',
    disableAutoFetch: false,
    ...PDF_DOCUMENT_SECURITY_OPTS
  }).promise;
}

const VECTOR_OPS = new Set(['showText', 'showSpacedText', 'nextLineShowText', 'nextLineSetSpacingShowText',
  'constructPath', 'stroke', 'fill', 'eoFill', 'fillStroke', 'eoFillStroke', 'closeStroke', 'closeFillStroke',
  'closeEOFillStroke', 'shadingFill'].map((k) => pdfjsLib.OPS[k]).filter((v) => v !== undefined));

export async function openPdf(data) {
  const pdf = await loadPdfDocument(data);

  return {
    numPages: pdf.numPages,

    /** @returns {Promise<{dataUrl,width,height,page,vector?:boolean}>} */
    async render(pageNo, scale = 2, type, quality, { vector = false } = {}) {
      const page = await pdf.getPage(pageNo);
      const { canvas, width, height } = await renderPageTo(page, scale);
      let hasVector;
      if (vector) { try { hasVector = (await page.getOperatorList()).fnArray.some((fn) => VECTOR_OPS.has(fn)); } catch { hasVector = false; } }
      page.cleanup();
      const format = type || 'image/jpeg';
      const q = format === 'image/png' ? undefined : (quality ?? (scale <= 1.25 ? 0.75 : 0.84));
      return { dataUrl: canvas.toDataURL(format, q), width, height, page: pageNo, vector: hasVector };
    },

    /** Small preview for the page picker. */
    async thumb(pageNo, maxEdge = 190) {
      const page = await pdf.getPage(pageNo);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(maxEdge / base.width, maxEdge / base.height, 1.2);
      const { canvas } = await renderPageTo(page, scale);
      page.cleanup();
      return canvas.toDataURL('image/jpeg', 0.72);
    },

    async hasVector(pageNo) {
      try {
        const page = await pdf.getPage(pageNo);
        const list = await page.getOperatorList();
        page.cleanup();
        return list.fnArray.some((fn) => VECTOR_OPS.has(fn));
      } catch { return false; }
    },

    /** Lightweight page dimensions in 72dpi PDF points without rendering a bitmap. */
    async pageSize(pageNo) {
      const page = await pdf.getPage(pageNo);
      const vp = page.getViewport({ scale: 1 });
      page.cleanup();
      return { width: vp.width, height: vp.height, page: pageNo };
    },

    /** Extract hierarchical PDF outline (TOC) with 1-based page numbers for PdfSidebarDrawer. */
    async getOutline() {
      try {
        const raw = await pdf.getOutline();
        if (!Array.isArray(raw) || !raw.length) return [];
        const resolveDestPage = async (dest) => {
          try {
            let explicit = dest;
            if (typeof dest === 'string') explicit = await pdf.getDestination(dest);
            if (Array.isArray(explicit) && explicit[0]) {
              const idx = await pdf.getPageIndex(explicit[0]);
              return idx + 1;
            }
          } catch { /* unresolved dest */ }
          return 1;
        };
        const walk = async (items, depth = 0) => {
          if (depth > 6 || !Array.isArray(items)) return [];
          const out = [];
          for (const it of items) {
            const pageNumber = it.dest ? await resolveDestPage(it.dest) : 1;
            const children = Array.isArray(it.items) && it.items.length ? await walk(it.items, depth + 1) : [];
            out.push({ title: String(it.title || '').trim() || `Page ${pageNumber}`, pageNumber, items: children });
          }
          return out;
        };
        return await walk(raw, 0);
      } catch { return []; }
    },

    /** Extract text content and normalized [0..1] item rects for a page. */
    async getTextContent(pageNo) {
      const page = await pdf.getPage(pageNo);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      page.cleanup();
      const items = [];
      const parts = [];
      for (const it of tc.items || []) {
        const str = typeof it.str === 'string' ? it.str : '';
        if (!str) continue;
        parts.push(str);
        const tx = it.transform || [1, 0, 0, 1, 0, 0];
        const x = (tx[4] || 0) / (vp.width || 1);
        const fontH = Math.hypot(tx[2] || 0, tx[3] || 0) || Math.abs(it.height || 10);
        const y = 1 - ((tx[5] || 0) + fontH) / (vp.height || 1);
        const w = (Number(it.width) || 0) / (vp.width || 1);
        const h = fontH / (vp.height || 1);
        items.push({ str, rect: { x: Math.max(0, x), y: Math.max(0, y), w: Math.max(0, w), h: Math.max(0, h) } });
      }
      return { pageNo, text: parts.join(' '), items };
    },

    /** Extract normalized [0..1] link annotations (internal page jumps + external URLs). */
    async getLinks(pageNo) {
      const page = await pdf.getPage(pageNo);
      const vp = page.getViewport({ scale: 1 });
      const annots = await page.getAnnotations({ intent: 'display' });
      page.cleanup();
      const links = [];
      for (const a of annots || []) {
        if (a?.subtype !== 'Link' || !Array.isArray(a.rect) || a.rect.length < 4) continue;
        const [x1, y1, x2, y2] = a.rect;
        const rect = {
          x: Math.max(0, Math.min(x1, x2) / (vp.width || 1)),
          y: Math.max(0, 1 - Math.max(y1, y2) / (vp.height || 1)),
          w: Math.max(0, Math.abs(x2 - x1) / (vp.width || 1)),
          h: Math.max(0, Math.abs(y2 - y1) / (vp.height || 1))
        };
        let destPage = null;
        if (a.dest) {
          try {
            const explicit = typeof a.dest === 'string' ? await pdf.getDestination(a.dest) : a.dest;
            if (Array.isArray(explicit) && explicit[0]) destPage = (await pdf.getPageIndex(explicit[0])) + 1;
          } catch { /* ignore */ }
        }
        links.push({ rect, url: a.url || a.unsafeUrl || null, destPage });
      }
      return links;
    },

    destroy() { return pdf.destroy(); }
  };
}

/**
 * Convenience wrapper: render some or all pages in one go.
 * @param {ArrayBuffer} data
 * @param {{scale?:number, pages?:number[], onProgress?:(i,n)=>void}} opts
 */
export async function pdfToPages(data, opts = {}) {
  const doc = await openPdf(data);
  const list = opts.pages?.length ? opts.pages : Array.from({ length: doc.numPages }, (_, i) => i + 1);
  const out = [];
  try {
    for (let i = 0; i < list.length; i++) {
      opts.onProgress?.(i + 1, list.length);
      out.push(await doc.render(list[i], opts.scale ?? 2));
    }
  } finally {
    await doc.destroy();
  }
  return out;
}
