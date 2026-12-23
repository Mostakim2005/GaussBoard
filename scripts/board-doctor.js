#!/usr/bin/env node
'use strict';
/*
 * Board doctor: checks every board in a GaussBoard (or legacy GazBoard) boards
 * folder and, when asked, saves what can still be read from the damaged ones.
 *
 *   node scripts/board-doctor.js "G:\My Drive\GazBoard"
 *   node scripts/board-doctor.js "G:\My Drive\GazBoard" --rescue "%USERPROFILE%\Desktop\GaussBoard rescued"
 *
 * It never changes, moves or deletes anything in the boards folder: it only
 * reads. Everything it writes (the report, the board-to-files list, rescued
 * boards) goes into the --rescue folder, or the current folder when there is
 * none.
 *
 * How a board is kept on disk:
 *   - one file per board, <board id>.json, in the boards folder;
 *   - pictures, PDF pages and other media in assets/ (inside the boards folder
 *     for custom locations, or sibling to boards/ in default userData), each
 *     file named after the SHA-256 of its own contents, and a board points at
 *     them as "asset:<that name>";
 *   - the names and thumbnails My boards shows come from a cache on this
 *     computer (board-index.json in GaussBoard's or legacy GazBoard's app-data
 *     folder), which is why a board can still be listed after its file was
 *     damaged.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const APP_DATA_NAMES = ['GaussBoard', 'GazBoard'];

function isInsideOrEqual(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

function isBoard(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const objs = raw.objects ?? (raw.v === 2 ? raw.elements : undefined);
  return !!objs && typeof objs === 'object';
}

const countObjects = (o) => (Array.isArray(o) ? o.length : o && typeof o === 'object' ? Object.keys(o).length : 0);
const safeName = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80).trim() || 'board';
const assetRefs = (text) => [...new Set(String(text || '').match(/[0-9a-f]{64}\.[a-z0-9]{1,8}/gi) || [])];

/**
 * Discover GaussBoard userData directories plus legacy GazBoard fallback dirs.
 * GaussBoard paths appear first so newer cache entries take precedence.
 */
function findAppDataDirs(env = process.env) {
  const bases = [
    env.APPDATA,
    env.HOME && path.join(env.HOME, '.config'),
    env.HOME && path.join(env.HOME, 'Library', 'Application Support')
  ].filter(Boolean);
  const seen = new Set();
  const found = [];
  for (const name of APP_DATA_NAMES) {
    for (const base of bases) {
      const candidate = path.resolve(path.join(base, name));
      const key = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
      if (seen.has(key)) continue;
      try {
        if (fs.existsSync(candidate)) {
          seen.add(key);
          found.push(candidate);
        }
      } catch { /* unreadable base path */ }
    }
  }
  return found;
}

function loadKnownNames(appDataDirs) {
  const knownNames = {};
  for (const ad of appDataDirs) {
    try {
      const idx = JSON.parse(fs.readFileSync(path.join(ad, 'board-index.json'), 'utf8'));
      for (const files of Object.values(idx.dirs || {})) {
        for (const [f, v] of Object.entries(files || {})) {
          if (!knownNames[f] && v && v.meta && v.meta.name) knownNames[f] = v.meta.name;
        }
      }
    } catch { /* no cache here */ }
  }
  return knownNames;
}

/** Verify one SHA-256 content-addressed file in `assetsDir`. */
function checkAssetFile(assetsDir, name, cache = new Map()) {
  if (cache.has(name)) return cache.get(name);
  let st;
  try {
    const buf = fs.readFileSync(path.join(assetsDir, name));
    if (!buf.length) st = 'empty';
    else st = crypto.createHash('sha256').update(buf).digest('hex') === name.split('.')[0].toLowerCase() ? 'ok' : 'damaged';
  } catch (e) {
    st = e && e.code === 'ENOENT' ? 'missing' : 'unreadable (' + ((e && e.code) || 'ERR') + ')';
  }
  cache.set(name, st);
  return st;
}

/** Locate the matching `assets/` directory for either custom or default userData/boards layouts. */
function resolveAssetsDir(dir) {
  const resolved = path.resolve(dir);
  const inside = path.join(resolved, 'assets');
  if (fs.existsSync(inside)) return inside;
  if (path.basename(resolved).toLowerCase() === 'boards') {
    const sibling = path.join(path.dirname(resolved), 'assets');
    if (fs.existsSync(sibling)) return sibling;
  }
  return inside;
}

/*
 * Cut a damaged board back to the last point where everything before it was
 * whole, then close whatever was still open. A comma (outside a string) is such
 * a point: the value before it was finished. So is a closing } or ].
 * Stops at the first NUL byte - a file whose tail never arrived is often
 * padded with zeros.
 */
function salvage(text, errAt) {
  if (typeof text !== 'string') return null;
  if (Number.isFinite(errAt)) text = text.slice(0, errAt);
  const nul = text.indexOf('\u0000');
  if (nul >= 0) text = text.slice(0, nul);
  const stack = [];
  let inStr = false, esc = false, strStart = 0;
  const cuts = [];
  let expectKey = false, lastKey = null, inObjects = false, objectsDone = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') {
        inStr = false;
        if (stack.length === 1 && expectKey) lastKey = text.slice(strStart + 1, i);
      }
      continue;
    }
    if (ch === '"') { inStr = true; strStart = i; }
    else if (ch === ':' && stack.length === 1) expectKey = false;
    else if (ch === '{' || ch === '[') {
      if (stack.length === 1 && lastKey === 'objects' && ch === '[') inObjects = true;
      stack.push(ch);
      if (stack.length === 1) expectKey = true;
    } else if (ch === '}' || ch === ']') {
      stack.pop();
      if (stack.length === 1 && inObjects) { inObjects = false; objectsDone = true; }
      if (stack.length) cuts.push({ at: i + 1, stack: stack.slice(), objectsDone });
      else return null; /* whole after all */
    } else if (ch === ',' && stack.length) {
      cuts.push({ at: i, stack: stack.slice(), objectsDone });
      if (stack.length === 1) expectKey = true;
    }
  }
  for (let k = cuts.length - 1, tries = 0; k >= 0 && tries < 3000; k--, tries++) {
    const c = cuts[k];
    // Only between whole objects: a stroke cut off half-way is omitted rather than kept half-drawn.
    if (c.stack.length > 2) continue;
    const closers = c.stack.slice().reverse().map((x) => (x === '{' ? '}' : ']')).join('');
    try {
      const board = JSON.parse(text.slice(0, c.at) + closers);
      if (isBoard(board)) return { board, objectsDone: c.objectsDone };
    } catch { /* try an earlier cut */ }
  }
  return null;
}

function runDoctor(dir, { rescueDir = null, outDir = null, appDataDirs = findAppDataDirs() } = {}) {
  const boardsDir = path.resolve(dir);
  const reportDir = path.resolve(rescueDir || outDir || '.');
  if (isInsideOrEqual(boardsDir, reportDir)) {
    throw new Error('Please choose a --rescue folder OUTSIDE the boards folder (for example on the Desktop).');
  }
  fs.mkdirSync(reportDir, { recursive: true });

  const knownNames = loadKnownNames(appDataDirs);
  const assetsDir = resolveAssetsDir(boardsDir);
  const assetState = new Map();
  const checkAsset = (name) => checkAssetFile(assetsDir, name, assetState);

  const lines = [];
  const map = [['board name', 'board file', 'state', 'objects', 'asset file', 'asset state']];
  const tally = { ok: 0, damaged: 0, rescued: 0, complete: 0, other: 0 };
  const files = fs.readdirSync(boardsDir).filter((f) => f.toLowerCase().endsWith('.json')).sort();

  for (const f of files) {
    const full = path.join(boardsDir, f);
    let buf;
    try {
      buf = fs.readFileSync(full);
    } catch (e) {
      lines.push(`UNREADABLE  ${f}  (${e.code}: ${e.message}) — Google Drive may not have it on this computer yet`);
      tally.damaged++;
      continue;
    }
    let zeros = 0;
    for (const b of buf) if (b === 0) zeros++;
    const text = buf.toString('utf8');
    let raw = null, err = null;
    try { raw = JSON.parse(text); } catch (e) { err = e.message; }
    if (raw && !isBoard(raw)) { tally.other++; continue; }

    const nameInText = /"name"\s*:\s*"((?:[^"\\]|\\.){1,200})"/.exec(text.slice(0, 4000));
    let name = (raw && (raw.name || raw.title)) || knownNames[f];
    if (!name && nameInText) {
      try { name = JSON.parse('"' + nameInText[1] + '"'); } catch { /* left unknown */ }
    }
    name = name || '(name unknown)';

    const refs = assetRefs(text);
    const bad = refs.filter((a) => checkAsset(a) !== 'ok');
    const objs = raw ? (raw.objects ?? raw.elements) : null;
    for (const a of refs) map.push([name, f, raw ? 'ok' : 'damaged', raw ? countObjects(objs) : '', 'assets/' + a, checkAsset(a)]);
    if (!refs.length) map.push([name, f, raw ? 'ok' : 'damaged', raw ? countObjects(objs) : '', '', '']);

    if (raw) {
      tally.ok++;
      lines.push(`OK          ${f}  "${name}"  ${countObjects(objs)} objects, ${refs.length} assets${bad.length ? `, ${bad.length} PICTURE(S) DAMAGED/MISSING` : ''}`);
      continue;
    }

    tally.damaged++;
    const what = !buf.length ? 'the file is EMPTY (0 bytes)'
      : zeros === buf.length ? `the whole file is zero bytes (${buf.length} bytes of nothing) — its contents never came back`
      : zeros ? `${zeros} of ${buf.length} bytes are zeros, starting at byte ${buf.indexOf(0)} — the end of the file is missing`
      : `it stops or breaks part-way (${err})`;
    lines.push(`DAMAGED     ${f}  "${name}"  ${(buf.length / 1048576).toFixed(2)} MB — ${what}`);

    for (const ad of appDataDirs) {
      const sc = path.join(ad, 'safety-copies', f);
      if (fs.existsSync(sc)) {
        lines.push(`            -> GaussBoard found a safety copy: ${sc} (${new Date(fs.statSync(sc).mtimeMs).toLocaleString()}) — clicking the board in My boards offers it`);
      }
    }

    if (rescueDir) {
      const m = /at position (\d+)/.exec(err || '');
      const res = salvage(text, m ? +m[1] : NaN);
      const got = res && res.board;
      if (got && isBoard(got)) {
        got.id = (got.id || path.basename(f, '.json')) + 'rescued';
        got.name = (got.name || got.title || (name !== '(name unknown)' ? name : 'Board')) + ' (rescued)';
        const out = path.join(reportDir, safeName(got.name) + ' ' + path.basename(f, '.json') + '.gaussboard');
        fs.writeFileSync(out, JSON.stringify(got));
        tally.rescued++;
        const gotObjs = got.objects ?? got.elements;
        lines.push(`            -> rescued ${countObjects(gotObjs)} objects into "${path.basename(out)}"`
          + (res.objectsDone ? ' — ALL of its objects were whole; only the small My boards picture after them was lost'
            : ' — the damage is among its objects, so the ones after it are missing: try Google Drive\'s Manage versions for this file'));
        if (res.objectsDone) tally.complete++;
      } else {
        lines.push('            -> nothing whole could be read from it');
      }
    }
  }

  let assetFiles = [];
  try { assetFiles = fs.readdirSync(assetsDir); } catch { /* no assets folder */ }
  const brokenAssets = assetFiles.filter((a) => checkAsset(a) !== 'ok');

  const head = [
    `Board doctor — ${new Date().toLocaleString()}`,
    `Boards folder: ${boardsDir}`,
    `Assets folder: ${assetsDir}`,
    `${files.length} .json files: ${tally.ok} boards OK, ${tally.damaged} damaged${rescueDir ? `, ${tally.rescued} rescued (${tally.complete} of them complete)` : ''}, ${tally.other} not GaussBoard's`,
    `${assetFiles.length} asset files (pictures, PDFs, media): ${assetFiles.length - brokenAssets.length} OK, ${brokenAssets.length} damaged or empty`,
    ''
  ];
  const report = head
    .concat(lines, brokenAssets.length ? ['', 'Damaged asset files:'].concat(brokenAssets.map((a) => `  assets/${a}  ${checkAsset(a)}`)) : [])
    .join('\n');
  const reportPath = path.join(reportDir, 'board-check.txt');
  const csvPath = path.join(reportDir, 'board-files.csv');
  fs.writeFileSync(reportPath, report + '\n');
  const csv = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  fs.writeFileSync(csvPath, '\ufeff' + map.map((r) => r.map(csv).join(',')).join('\r\n') + '\r\n');
  return { report, reportPath, csvPath, tally, brokenAssets, assetsDir, appDataDirs };
}

function main() {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  const ri = args.indexOf('--rescue');
  const rescueDir = ri >= 0 ? args[ri + 1] : null;
  if (!dir || !fs.existsSync(dir)) {
    console.log('Usage: node scripts/board-doctor.js "<boards folder>" [--rescue "<folder for the report and rescued boards>"]');
    process.exit(1);
  }
  if (ri >= 0 && !rescueDir) {
    console.log('Please pass a folder path after --rescue.');
    process.exit(1);
  }
  try {
    const result = runDoctor(dir, { rescueDir });
    console.log(result.report);
    console.log(`\nReport: ${result.reportPath}\nWhich files belong to which board: ${result.csvPath}`);
  } catch (e) {
    console.log(e.message || String(e));
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = { isBoard, salvage, checkAssetFile, findAppDataDirs, resolveAssetsDir, assetRefs, runDoctor };
