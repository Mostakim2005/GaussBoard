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
