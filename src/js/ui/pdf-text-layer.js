/**
 * GaussBoard — Interactive PDF Text-Selection & Link Overlay (Queue 2 UI Polish)
 *
 * Lazily projects extracted PDF text spans and clickable link annotations onto
 * a lightweight transparent DOM overlay aligned to a PDF page object's live screen rect.
 * Selecting text surfaces one-click Highlight / Underline / Strikeout / Copy actions
 * that commit persistent page-normalized `pdf-markup` vector objects.
 */

import { h } from './popover.js';
import { t } from '../i18n.js';
import { createPdfMarkup, resolvePdfLink } from '../core/deep-pdf.js';

export class PdfTextLayerOverlay {
  constructor(app) {
    this.app = app;
    this.el = null;
    this.bar = null;
    this.activePageObjId = null;
    this._items = [];
    this._links = [];
  }

  close() {
    this.activePageObjId = null;
    this._items = [];
    this._links = [];
    if (this.bar) { this.bar.remove(); this.bar = null; }
    if (this.el) { this.el.remove(); this.el = null; }
  }

  /**
   * Mount or refresh the transparent text/link overlay over a specific PDF page object.
   * @param {object} pageObj   Board image object with `o.pdf`
   * @param {{ items?: Array<{str:string,rect:object}>, links?: Array<{rect:object,url?:string,destPage?:number}> }} data
   */
  mount(pageObj, { items = [], links = [] } = {}) {
    this.close();
    if (!pageObj || !this.app?.surface?.cam || !this.app?.surface?.canvas) return;
    this.activePageObjId = pageObj.id;
    this._items = Array.isArray(items) ? items : [];
    this._links = Array.isArray(links) ? links : [];

    const sf = this.app.surface;
    const canvasRect = sf.canvas.getBoundingClientRect();
    const topLeft = sf.cam.toScreen(pageObj.x, pageObj.y);
    const botRight = sf.cam.toScreen(pageObj.x + pageObj.w, pageObj.y + pageObj.h);
    const left = canvasRect.left + topLeft.x;
    const top = canvasRect.top + topLeft.y;
    const width = Math.max(1, botRight.x - topLeft.x);
    const height = Math.max(1, botRight.y - topLeft.y);

    this.el = h('div', {
      class: 'pdf-text-overlay',
      style: `position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;z-index:22;pointer-events:none;overflow:hidden;`
    });

    // Selectable text spans
    for (const it of this._items) {
      if (!it?.str || !it?.rect) continue;
      const r = it.rect;
      const span = h('span', {
        'data-norm-x': String(r.x),
        'data-norm-y': String(r.y),
        'data-norm-w': String(r.w),
        'data-norm-h': String(r.h),
        style: `position:absolute;left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%;color:transparent;font-size:${Math.max(6, r.h * height)}px;line-height:1;white-space:pre;user-select:text;pointer-events:auto;cursor:text;`
      }, it.str);
      this.el.appendChild(span);
    }

    // Clickable PDF link annotations
    for (const lnk of this._links) {
      if (!lnk?.rect) continue;
      const r = lnk.rect;
      const a = h('button', {
        type: 'button',
        class: 'pdf-link-hit',
        title: lnk.url ? lnk.url : (lnk.destPage ? `${t('Page')} ${lnk.destPage}` : ''),
        style: `position:absolute;left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%;background:transparent;border:none;padding:0;cursor:pointer;pointer-events:auto;`
      });
      a.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pageObjs = (this.app.store?.objects || []).filter((o) => o && o.type === 'image' && o.pdf);
        const res = await resolvePdfLink(lnk, { pageObjs });
        if (res.ok && res.kind === 'internal-page' && res.targetObjId) {
          this.app.focusObjectById?.(res.targetObjId);
        }
      });
      this.el.appendChild(a);
    }

    this.el.addEventListener('mouseup', () => this._onSelectionEnd(pageObj));
    document.body.appendChild(this.el);
  }

  _onSelectionEnd(pageObj) {
    if (this.bar) { this.bar.remove(); this.bar = null; }
    const sel = typeof window !== 'undefined' ? window.getSelection?.() : null;
    if (!sel || sel.isCollapsed || !this.el) return;
    const text = String(sel.toString() || '').trim();
    if (!text) return;

    const range = sel.getRangeAt(0);
    const layerRect = this.el.getBoundingClientRect();
    const clientRects = [...range.getClientRects()].filter((cr) => cr.width > 1 && cr.height > 1);
    if (!clientRects.length || !(layerRect.width > 0 && layerRect.height > 0)) return;

    const normRects = clientRects.map((cr) => ({
      x: (cr.left - layerRect.left) / layerRect.width,
      y: (cr.top - layerRect.top) / layerRect.height,
      w: cr.width / layerRect.width,
      h: cr.height / layerRect.height
    }));

    const commitMarkup = (kind) => {
      const mk = createPdfMarkup({
        kind,
        pageObjId: pageObj.id,
        pdfId: pageObj.pdf?.id || null,
        page: pageObj.pdf?.page || pageObj.docPage || 1,
        rects: normRects,
        text
      });
      if (mk) {
        this.app.store?.add?.(mk, `pdf ${kind}`);
        this.app.surface?.invalidate?.();
      }
      sel.removeAllRanges();
      if (this.bar) { this.bar.remove(); this.bar = null; }
    };

    const anchor = clientRects[0];
    this.bar = h('div', {
      class: 'pdf-markup-bar modal-glass',
      style: `position:fixed;left:${Math.max(12, anchor.left)}px;top:${Math.max(12, anchor.top - 42)}px;z-index:50;display:flex;gap:4px;padding:4px 6px;border-radius:8px;background:var(--surface);border:1px solid var(--stroke);box-shadow:var(--shadow-3);`
    },
      h('button', { class: 'btn btn-ghost', style: 'padding:3px 7px;font-size:12px;', onclick: () => commitMarkup('highlight') }, t('Highlight')),
      h('button', { class: 'btn btn-ghost', style: 'padding:3px 7px;font-size:12px;', onclick: () => commitMarkup('underline') }, t('Underline')),
      h('button', { class: 'btn btn-ghost', style: 'padding:3px 7px;font-size:12px;', onclick: () => commitMarkup('strikeout') }, t('Strikeout')),
      h('button', {
        class: 'btn btn-ghost',
        style: 'padding:3px 7px;font-size:12px;',
        onclick: () => {
          navigator.clipboard?.writeText?.(text).catch(() => {});
          this.app.toast?.(t('Copied'));
          sel.removeAllRanges();
          if (this.bar) { this.bar.remove(); this.bar = null; }
        }
      }, t('Copy'))
    );
    document.body.appendChild(this.bar);
  }
}
