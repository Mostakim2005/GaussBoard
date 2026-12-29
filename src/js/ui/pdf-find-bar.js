/**
 * GaussBoard — Document Find Bar (Alt+F)
 * Distinct from board object search (Ctrl+F). Searches extracted PDF text across
 * all PDF pages on the active board and jumps the camera to each match.
 */

import { h } from './popover.js';
import { t } from '../i18n.js';
import { searchPdfPages } from '../core/deep-pdf.js';
import { getPdfTextForBoard } from '../sharppdf.js';

export class PdfFindBar {
  constructor(app) {
    this.app = app;
    this.el = null;
    this.isOpen = false;
    this.query = '';
    this.matches = [];
    this.activeIdx = -1;
    this._pagesText = null;
    this._loading = false;
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  async open() {
    if (this.isOpen && this.el) {
      const inp = this.el.querySelector('input');
      inp?.focus();
      inp?.select();
      return;
    }
    this.isOpen = true;
    this.render();
    const inp = this.el?.querySelector('input');
    inp?.focus();
    inp?.select();
    await this._ensureIndex();
    if (this.query) this.runSearch(this.query);
  }

  close() {
    this.isOpen = false;
    this.matches = [];
    this.activeIdx = -1;
    if (this.el) {
      this.el.remove();
      this.el = null;
    }
  }

  invalidateIndex() {
    this._pagesText = null;
  }

  async _ensureIndex() {
    if (this._pagesText || this._loading) return;
    this._loading = true;
    this._updateStatus(t('Indexing PDF text…'));
    try {
      this._pagesText = await getPdfTextForBoard(this.app.store?.doc);
    } catch {
      this._pagesText = [];
    } finally {
      this._loading = false;
      if (!this.query) this._updateStatus('');
    }
  }

  runSearch(q) {
    this.query = String(q || '');
    if (!this.query.trim()) {
      this.matches = [];
      this.activeIdx = -1;
      this._updateStatus('');
      return;
    }
    this.matches = searchPdfPages(this._pagesText || [], this.query);
    this.activeIdx = this.matches.length ? 0 : -1;
    if (this.matches.length) {
      this._focusMatch(0);
    } else {
      this._updateStatus(t('No PDF text matches'));
    }
  }

  step(delta) {
    if (!this.matches.length) return;
    const n = this.matches.length;
    this.activeIdx = ((this.activeIdx < 0 ? 0 : this.activeIdx) + delta + n) % n;
    this._focusMatch(this.activeIdx);
  }

  _focusMatch(idx) {
    const m = this.matches[idx];
    if (!m) return;
    this._updateStatus(`${idx + 1} / ${this.matches.length} (${t('Page')} ${m.pageNo})`);
    if (m.objId && typeof this.app.focusObjectById === 'function') {
      this.app.focusObjectById(m.objId);
    } else if (typeof this.app.jumpToPage === 'function') {
      this.app.jumpToPage(m.pageIndex);
    }
  }

  _updateStatus(text) {
    const st = this.el?.querySelector('.pdf-find-status');
    if (st) st.textContent = text;
  }

  render() {
    if (this.el) this.el.remove();
    const input = h('input', {
      type: 'text',
      class: 'pdf-find-input',
      value: this.query,
      placeholder: t('Find in PDF text (Alt+F)…'),
      'aria-label': t('Find in PDF text (Alt+F)…'),
      style: 'width:220px;padding:5px 9px;border-radius:6px;border:1px solid var(--stroke);background:var(--surface-2);color:var(--text);font-size:13px;'
    });
    input.addEventListener('input', async () => {
      if (!this._pagesText) await this._ensureIndex();
      this.runSearch(input.value);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'Enter') { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); }
    });

    const status = h('span', {
      class: 'pdf-find-status',
      style: 'font-size:12px;color:var(--text-2);min-width:84px;text-align:center;'
    }, '');

    const prevBtn = h('button', {
      class: 'btn btn-ghost',
      title: t('Previous match'),
      onclick: () => this.step(-1),
      style: 'padding:4px 7px;font-size:12px;'
    }, '▲');
    const nextBtn = h('button', {
      class: 'btn btn-ghost',
      title: t('Next match'),
      onclick: () => this.step(1),
      style: 'padding:4px 7px;font-size:12px;'
    }, '▼');
    const closeBtn = h('button', {
      class: 'btn btn-ghost',
      title: t('Close'),
      onclick: () => this.close(),
      style: 'padding:4px 7px;font-size:12px;'
    }, '✕');

    this.el = h('div', {
      class: 'pdf-find-bar modal-glass',
      role: 'search',
      style: 'position:fixed;top:58px;right:18px;z-index:48;display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:10px;background:var(--surface);border:1px solid var(--stroke);box-shadow:var(--shadow-3);'
    }, input, status, prevBtn, nextBtn, closeBtn);

    document.body.appendChild(this.el);
  }
}
