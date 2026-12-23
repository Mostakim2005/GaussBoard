// Presenting: the board and nothing else.
//
// A lesson projected from a laptop spends a fifth of the screen on the top
// bar, the page bar, the zoom bar and the toolbar - none of which the class
// needs to see. Presenting takes all of it away, fills the screen where the
// machine allows it, and turns the page keys (and a clicker, which sends the
// same keys) into "next page".
//
// The tools are only tucked away, not taken away. Bring the pointer to the
// bottom edge and the toolbar slides back up; the small bar in the corner
// has a button that keeps it up, for a touchscreen with no pointer to hover.

import { h } from './popover.js';
import { icon } from './icons.js';
import { t } from '../i18n.js';

/** How close to the bottom edge the pointer has to come to call the tools up. */
export const TOOLS_EDGE = 90;
const PRESENT_LASER_COLOR = '#ff2d2d';
const PRESENT_LASER_MAX_PTS = 48;
const laserState = new WeakMap();

/** Enable or disable the read-only red laser pointer overlay during presentation. */
export function setPresentLaser(app, on) {
  if (!app) return false;
  const next = !!on;
  const st = laserState.get(app) || { prevTool: null, prevColor: null, active: false };
  if (next === st.active) {
    app.presentLaser = next;
    syncPresentBar(app);
    return next;
  }
  st.active = next;
  app.presentLaser = next;
  if (next) {
    st.prevTool = app.tool && app.tool !== 'laser' ? app.tool : st.prevTool;
    st.prevColor = app.surface ? app.surface.laserColor : null;
    if (app.surface) {
      app.surface.laserColor = PRESENT_LASER_COLOR;
      if (Array.isArray(app.surface.laser)) app.surface.laser.length = 0;
      app.surface.dirty = true;
    }
    if (typeof app.setTool === 'function' && app.tool !== 'laser') app.setTool('laser');
  } else {
    if (app.surface) {
      if (Array.isArray(app.surface.laser)) app.surface.laser.length = 0;
      app.surface.laserColor = st.prevColor || PRESENT_LASER_COLOR;
      app.surface.dirty = true;
    }
    if (st.prevTool && app.tool === 'laser' && typeof app.setTool === 'function') {
      app.setTool(st.prevTool);
    }
    st.prevTool = null;
    st.prevColor = null;
  }
  laserState.set(app, st);
  syncPresentBar(app);
  return next;
}

export function togglePresentLaser(app) {
  return setPresentLaser(app, !app?.presentLaser);
}

/** Append an ephemeral hover sample onto the read-only laser overlay without mutating store/undo. */
export function pushPresentLaserPoint(app, sp, now = performance.now()) {
  const sf = app?.surface;
  if (!app?.presenting || !app?.presentLaser || !sf?.cam || !Array.isArray(sf.laser) || !sp) return false;
  const wp = sf.cam.toWorld(sp.x, sp.y);
  const last = sf.laser[sf.laser.length - 1];
  if (last) {
    const ls = sf.cam.toScreen(last.x, last.y);
    if (Math.hypot(sp.x - ls.x, sp.y - ls.y) < 0.75) return false;
  }
  const tStamp = last && last.t > now ? last.t : now;
  sf.laser.push({ x: wp.x, y: wp.y, t: tStamp });
  if (sf.laser.length > PRESENT_LASER_MAX_PTS) sf.laser.splice(0, sf.laser.length - PRESENT_LASER_MAX_PTS);
  sf.laserColor = PRESENT_LASER_COLOR;
  sf.dirty = true;
  return true;
}

export function initPresentBar(app) {
  const stage = document.getElementById('stage');
  if (!stage || document.getElementById('presentbar')) return;
  const btn = (key, title, ic) => {
    const b = h('button', { title, 'aria-label': title, html: icon(ic, 18) });
    b.dataset.present = key;
    return b;
  };
  const prev = btn('prev', t('Previous page (Page Up)'), 'back');
  const next = btn('next', t('Next page (Page Down)'), 'chevronRight');
  const label = h('span', { id: 'presentLabel' });
  const laser = btn('laser', t('Laser pointer'), 'laser');
  laser.setAttribute('aria-pressed', 'false');
  const tools = btn('tools', t('Show the tools'), 'pen');
  const timer = btn('timer', t('Class timer'), 'timer');
  const exit = btn('exit', t('Stop presenting (Esc)'), 'close');
  const bar = h('div', { id: 'presentbar', hidden: true }, prev, label, next, laser, tools, timer, exit);
  stage.appendChild(bar);

  // Presses here are for the bar, never for the board under it.
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  prev.addEventListener('click', () => app.presentStep(-1));
  next.addEventListener('click', () => app.presentStep(1));
  laser.addEventListener('click', () => togglePresentLaser(app));
  tools.addEventListener('click', () => app.setPresentTools(!app.presentToolsPinned));
  timer.addEventListener('click', () => app.command('timer.open'));
  exit.addEventListener('click', () => app.stopPresenting());

  /*
   * The toolbar comes back when the pointer reaches the bottom edge, and goes
   * again when it leaves - unless it was pinned up from the corner bar.
   *
   * Only a HOVERING pointer counts. A pen writing along the bottom line of a
   * page is not asking for the toolbar, and having it slide up under the nib
   * would be exactly the clutter presenting is meant to remove.
   */
  document.addEventListener('pointermove', (e) => {
    if (!app.presenting) return;
    const onChrome = e.target instanceof Element && !!e.target.closest('#presentbar, #toolbar, .pop');
    if (app.presentLaser && !e.buttons && e.pointerType !== 'touch' && !onChrome && app.surface?.screenPoint) {
      pushPresentLaserPoint(app, app.surface.screenPoint(e));
    }
    if (app.presentToolsPinned || e.buttons) return;
    const vh = window.innerHeight || 0;
    const near = e.clientY >= vh - TOOLS_EDGE;
    const onBar = e.target instanceof Element && !!e.target.closest('#toolbar, .pop');
    if (near) document.body.classList.add('show-tools');
    else if (!onBar && e.clientY < vh - TOOLS_EDGE * 2) document.body.classList.remove('show-tools');
  }, { passive: true });
}

/** Page count, where we are, and which buttons make sense right now. */
export function syncPresentBar(app) {
  if (!app?.presenting && app?.presentLaser) {
    setPresentLaser(app, false);
    return;
  }
  const bar = typeof document !== 'undefined' ? document.getElementById('presentbar') : null;
  if (!bar) return;
  bar.hidden = !app.presenting;
  if (!app.presenting) return;
  const n = app.pageCount;
  const i = n ? app.currentPageIndex() : -1;
  const pages = n > 1;
  for (const k of ['prev', 'next']) bar.querySelector(`[data-present="${k}"]`).hidden = !pages;
  const label = document.getElementById('presentLabel');
  label.hidden = !pages;
  if (pages) {
    label.textContent = `${i + 1} / ${n}`;
    bar.querySelector('[data-present="prev"]').disabled = i <= 0;
    bar.querySelector('[data-present="next"]').disabled = i >= n - 1;
  }
  const laserBtn = bar.querySelector('[data-present="laser"]');
  if (laserBtn) {
    const on = !!app.presentLaser;
    laserBtn.classList.toggle('on', on);
    laserBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    laserBtn.style.color = on ? PRESENT_LASER_COLOR : '';
    const laserTitle = on ? t('Stop laser pointer') : t('Laser pointer');
    laserBtn.title = laserTitle;
    laserBtn.setAttribute('aria-label', laserTitle);
  }
  const tools = bar.querySelector('[data-present="tools"]');
  tools.classList.toggle('on', !!app.presentToolsPinned);
  tools.title = app.presentToolsPinned ? t('Tuck the tools away') : t('Show the tools');
}
