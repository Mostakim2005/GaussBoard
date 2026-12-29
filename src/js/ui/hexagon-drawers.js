/**
 * GaussBoard — Learning Hexagon Live Proxy Drawers
 *
 * Thin, zero-sync-drift live views into canonical sibling apps so you can view/edit
 * Obsidian (`Zettelkasten` via :27125) and run interactive `EE STEM Lab` (:8795)
 * simulations right beside your whiteboard canvas without alt-tabbing.
 */

import { h } from './popover.js';
import { t } from '../i18n.js';

export class HexagonLiveDrawer {
  constructor(app) {
    this.app = app;
    this.el = null;
    this.mode = null; // 'obsidian' | 'ee-stem-lab'
  }

  close() {
    this.mode = null;
    if (this.el) {
      this.el.remove();
      this.el = null;
    }
  }

  async openObsidianDrawer() {
    this.close();
    this.mode = 'obsidian';

    const statusEl = h('div', { style: 'font-size:12px;color:var(--text-2);' }, t('Checking…'));
    const pathEl = h('div', { style: 'font-size:12px;font-weight:600;color:var(--accent);word-break:break-all;' }, '');
    const previewEl = h('pre', {
      style: 'flex:1;overflow:auto;margin:0;padding:10px;border-radius:8px;background:var(--surface-2);border:1px solid var(--stroke);font-size:12px;line-height:1.5;white-space:pre-wrap;font-family:var(--font-mono,monospace);'
    }, '');
    const appendInput = h('textarea', {
      rows: 3,
      placeholder: t('Append a quick note or task directly to active Obsidian note…'),
      style: 'width:100%;box-sizing:border-box;padding:8px;border-radius:8px;border:1px solid var(--stroke);background:var(--surface-2);color:var(--text);font-size:12.5px;resize:vertical;'
    });

    let activePath = null;
    const refresh = async () => {
      statusEl.textContent = t('Checking…');
      try {
        const res = await window.board?.getObsidianContext?.();
        if (!res || !res.ok) {
          activePath = null;
          pathEl.textContent = '';
          previewEl.textContent = '';
          statusEl.textContent = t('Obsidian Agent Manager (:27125) is offline. Start Obsidian to view or edit live.');
          return;
        }
        activePath = res.path || res.activeFile || null;
        pathEl.textContent = activePath || t('No active note open in Obsidian');
        previewEl.textContent = String(res.content || res.excerpt || '').slice(0, 12000) || t('(Empty note)');
        statusEl.textContent = t('Connected live to Obsidian (:27125)');
      } catch {
        statusEl.textContent = t('Obsidian Agent Manager (:27125) is offline. Start Obsidian to view or edit live.');
      }
    };

    const btnAppend = h('button', {
      type: 'button',
      class: 'btn primary',
      style: 'padding:6px 10px;font-size:12px;',
      onclick: async () => {
        const text = appendInput.value.trim();
        if (!text) return;
        btnAppend.disabled = true;
        try {
          const res = await window.board?.appendObsidianNote?.({ path: activePath, content: text });
          if (res?.ok) {
            appendInput.value = '';
            this.app.toast?.(t('Appended live to Obsidian'));
            await refresh();
          } else {
            this.app.toast?.(res?.error || t('Could not append to Obsidian'));
          }
        } finally {
          btnAppend.disabled = false;
        }
      }
    }, t('Append Live'));

    const header = h('div', {
      style: 'padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid var(--stroke);'
    },
      h('div', { style: 'font-weight:700;font-size:13.5px;display:flex;align-items:center;gap:6px;' }, '🗒️ ', t('Live Obsidian (Zettelkasten)')),
      h('div', { style: 'display:flex;gap:4px;' },
        h('button', { type: 'button', class: 'btn btn-ghost', style: 'padding:3px 7px;font-size:12px;', title: t('Refresh'), onclick: refresh }, '↻'),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost',
          style: 'padding:3px 7px;font-size:12px;',
          title: t('Open Obsidian Zettelkasten vault'),
          onclick: () => window.board?.openExternal?.('obsidian://open?vault=Zettelkasten')
        }, '↗'),
        h('button', { type: 'button', class: 'btn btn-ghost', style: 'padding:3px 7px;font-size:12px;', title: t('Close'), onclick: () => this.close() }, '✕')
      )
    );

    const body = h('div', {
      style: 'flex:1;overflow:hidden;padding:12px;display:flex;flex-direction:column;gap:8px;'
    }, statusEl, pathEl, previewEl, appendInput, h('div', { style: 'display:flex;justify-content:flex-end;' }, btnAppend));

    this.el = h('div', {
      class: 'hexagon-live-drawer modal-glass',
      style: 'position:fixed;top:48px;right:0;bottom:0;width:400px;max-width:92vw;z-index:44;display:flex;flex-direction:column;background:var(--surface);color:var(--text);border-left:1px solid var(--stroke);box-shadow:var(--shadow-3);'
    }, header, body);

    document.body.appendChild(this.el);
    await refresh();
  }

  openEeStemLabDrawer(url = 'http://127.0.0.1:8795') {
    this.close();
    this.mode = 'ee-stem-lab';
    const safeUrl = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(String(url)) ? String(url) : 'http://127.0.0.1:8795';

    const iframe = h('iframe', {
      src: safeUrl,
      title: t('EE STEM Lab'),
      sandbox: 'allow-scripts allow-same-origin allow-forms',
      style: 'flex:1;width:100%;border:none;background:#0b1020;'
    });

    const header = h('div', {
      style: 'padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid var(--stroke);'
    },
      h('div', { style: 'font-weight:700;font-size:13.5px;display:flex;align-items:center;gap:6px;' }, '⚡ ', t('Live EE STEM Lab (:8795)')),
      h('div', { style: 'display:flex;gap:4px;' },
        h('button', {
          type: 'button',
          class: 'btn btn-ghost',
          style: 'padding:3px 7px;font-size:12px;',
          title: t('Refresh'),
          onclick: () => { iframe.src = safeUrl; }
        }, '↻'),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost',
          style: 'padding:3px 7px;font-size:12px;',
          title: t('Open EE STEM Lab (:8795)'),
          onclick: () => window.board?.openExternal?.(safeUrl)
        }, '↗'),
        h('button', { type: 'button', class: 'btn btn-ghost', style: 'padding:3px 7px;font-size:12px;', title: t('Close'), onclick: () => this.close() }, '✕')
      )
    );

    const hint = h('div', {
      style: 'padding:6px 12px;font-size:11.5px;color:var(--text-2);border-bottom:1px solid var(--stroke);'
    }, t('Interactive simulations & 3D cutaways served live from EE STEM Lab (:8795).'));

    this.el = h('div', {
      class: 'hexagon-live-drawer modal-glass',
      style: 'position:fixed;top:48px;right:0;bottom:0;width:540px;max-width:95vw;z-index:44;display:flex;flex-direction:column;background:var(--surface);color:var(--text);border-left:1px solid var(--stroke);box-shadow:var(--shadow-3);'
    }, header, hint, iframe);

    document.body.appendChild(this.el);
  }
}
