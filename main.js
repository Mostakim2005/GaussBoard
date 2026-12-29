'use strict';
const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, Menu, screen, session, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const StorageLocation = require('./storage-location.js');
const Instance = require('./instance.js');
const { isPathWithin } = require('./src/js/platform/path-security.cjs');
const { resolveCommonLibrariesDir, getEcosystemServices } = require('./electron/global-resources.cjs');
const mermaidBridge = require('./electron/mermaid-bridge.cjs');
const casSympy = require('./electron/cas-sympy.cjs');
const mediaBridge = require('./electron/media-bridge.cjs');
const triarchyBridge = require('./electron/triarchy-bridge.cjs');
const cliExport = require('./electron/cli-export.cjs');
const spiceBridge = require('./electron/spice-bridge.cjs');
const ragBridge = require('./electron/rag-bridge.cjs');
const libraryManager = require('./electron/library-manager.cjs');
const { safeExternalUrl, isReleaseUrl } = require('./src/js/platform/security.cjs');

const SRC = path.join(__dirname, 'src');
const isDev = process.argv.includes('--dev');

/*
 * Keep drawing at full speed while a screen recorder is running.
 *
 * Windows tells Chromium when a window is covered up, so it can stop drawing
 * one nobody is looking at and save the battery. Sound in principle; wrong in
 * practice the moment Zoom, Teams or OBS puts a floating sharing bar on screen.
 * Those bars are see-through windows that sit above everything, and they are
 * routinely mistaken for something covering the board. The board is right in
 * front of the person teaching, and the app has quietly throttled itself: ink
 * lags the pen, and the drawn nib stutters where the system cursor does not.
 *
 * These two switches turn that guess off. The cost is a window genuinely buried
 * behind others still drawing at full rate - a little more battery in a case
 * that barely happens to a whiteboard, which is open because it is being used.
 *
 * Both must be set before the app is ready; Chromium reads them once at startup.
 */
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// The one place the app knows about the internet, and it only looks.
const RELEASES_URL = 'https://github.com/Mostakim2005/GaussBoard/releases';
// Overridable so the suite can serve a known reply from localhost and test the
// whole chain - fetch, parse, compare, decide - without depending on the
// network or on what happens to be released today.
const UPDATE_API = process.env.GAZBOARD_UPDATE_API
  || 'https://api.github.com/repos/Mostakim2005/GaussBoard/releases?per_page=30';

/*
 * Read a desktop version out of a release tag, or answer null.
 *
 * One repository publishes two kinds of release: v2.6.6 for the desktop and
 * android-2.6.6-v1 for the phone. GitHub's "latest release" is simply whichever
 * was published most recently, so an Android build put out after a desktop one
 * wears the Latest badge - and an updater that trusted it was handed the tag
 * "android-2.6.6-v1", failed to read a version out of it, and told everyone
 * they were current on a version that was two releases old.
 *
 * So the tags this build cares about are named here, and everything else is
 * ignored rather than guessed at.
 */
function desktopRelease(tag) {
  if (typeof tag !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(tag.trim());
  if (!m) return null;
  return { nums: [+m[1], +m[2], +m[3]], pre: m[4] || null };
}

/** Positive when a is the later version. Mirrors src/js/core/version.js. */
function compareReleases(a, b) {
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] - b.nums[i];
  if (a.pre && !b.pre) return -1;          // a release beats its own prerelease
  if (!a.pre && b.pre) return 1;
  return 0;
}

/*
 * Pick the newest desktop release out of whatever GitHub sent.
 *
 * A list is walked and the highest version wins - not the most recently
 * published, which is the mistake that started all this. A single release
 * object is still accepted, because that is what the older endpoint returns
 * and what the test suite serves.
 */
function newestRelease(payload) {
  const list = Array.isArray(payload) ? payload : [payload];
  let best = null, bestV = null;
  for (const r of list) {
    if (!r || r.draft) continue;
    const v = desktopRelease(r.tag_name);
    if (!v) continue;
    if (!bestV || compareReleases(v, bestV) > 0) { best = r; bestV = v; }
  }
  return best;
}
module.exports.newestRelease = newestRelease;
const { INK_SCRIPT, readHandwriting } = require('./electron/handwriting-win.cjs');
module.exports.INK_SCRIPT = INK_SCRIPT;
module.exports.readHandwriting = readHandwriting;

// Smoke runs use a throwaway profile so tests never see (or clobber) real boards.
// GAZBOARD_USER_DATA points the whole profile somewhere else and is kept between
// runs - the restart tests need two launches to share one profile, and it doubles
// as an explicit override for anyone who wants one.
/**
 * Where a portable build keeps its boards: a folder beside the .exe.
 *
 * electron-builder's portable target unpacks itself into a temp directory and
 * runs from there, so left alone it would write to the same per-user AppData
 * folder the installer uses - the stick would carry the program and leave the
 * work behind, and a portable copy would quietly share (and an uninstall could
 * delete) an installed copy's boards. PORTABLE_EXECUTABLE_DIR is the one thing
 * that survives the unpack: it is where the .exe the user double-clicked
 * actually lives.
 *
 * The folder is not merely checked for permission but written to, because a
 * write-protected stick, a CD, or a network share can all claim to be writable
 * and then refuse. If it cannot be written, this returns null and the app falls
 * back to the normal per-user folder rather than refusing to start.
 *
 * Exported for the test suite; there is no other reason for it to be public.
 */
function portableUserData(env = process.env) {
  const exeDir = env.PORTABLE_EXECUTABLE_DIR;
  if (!exeDir) return null;
  const beside = path.join(exeDir, 'GazBoard-Data');
  try {
    fs.mkdirSync(beside, { recursive: true });
    const probe = path.join(beside, '.write-test');
    fs.writeFileSync(probe, '');
    fs.rmSync(probe, { force: true });
    return beside;
  } catch {
    return null;                 // read-only stick, or unpacked into Program Files
  }
}
module.exports.portableUserData = portableUserData;

if (process.argv.includes('--smoke') && nativeTheme) {
  nativeTheme.themeSource = 'light';
}
if (process.env.GAZBOARD_USER_DATA) {
  fs.mkdirSync(process.env.GAZBOARD_USER_DATA, { recursive: true });
  app.setPath('userData', process.env.GAZBOARD_USER_DATA);
} else if (portableUserData()) {
  // ahead of --smoke on purpose: it is the only way the suite can watch a real
  // launch pick the folder beside the .exe, and a smoke run is never portable
  // unless a test deliberately makes it one
  app.setPath('userData', portableUserData());
} else if (process.argv.includes('--smoke')) {
  // Never delete a shared smoke profile: another Electron test process may
  // still have Chromium databases inside it open on Windows.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gazboard-smoke-'));
  app.setPath('userData', tmp);
}

/* ------------------------------------------------------------------ *
 *  app:// protocol  (lets the renderer use real ES modules + workers)
 * ------------------------------------------------------------------ */
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: false } }
]);

const ASSET_MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf'
};

async function serveAssetWithRange(filePath, request) {
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    return new Response('Not Found', { status: 404 });
  }
  if (!stat.isFile()) return new Response('Not Found', { status: 404 });
  const size = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = ASSET_MIME_TYPES[ext] || 'application/octet-stream';
  const rangeHeader = request.headers.get('range');

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match || (!match[1] && !match[2])) {
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}` }
      });
    }
    let start = match[1] ? Number.parseInt(match[1], 10) : 0;
    let end = match[2] ? Number.parseInt(match[2], 10) : size - 1;
    if (!match[1] && match[2]) {
      const suffix = Number.parseInt(match[2], 10);
      start = Math.max(0, size - suffix);
      end = size - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}` }
      });
    }
    end = Math.min(end, size - 1);
    const stream = fs.createReadStream(filePath, { start, end });
    return new Response(Readable.toWeb(stream), {
      status: 206,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes'
      }
    });
  }

  const stream = fs.createReadStream(filePath);
  return new Response(Readable.toWeb(stream), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(size),
      'Accept-Ranges': 'bytes'
    }
  });
}

function registerProtocol() {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'board') return new Response('Forbidden', { status: 403 });
    let rel;
    try { rel = decodeURIComponent(url.pathname); }
    catch { return new Response('Bad Request', { status: 400 }); }
    // Asset streaming endpoint: supports HTTP 206 range requests for audio/video seeking
    if (rel.startsWith('/asset/')) {
      const id = rel.slice(7);
      if (!ASSET_NAME.test(id)) return new Response('Bad Request', { status: 400 });
      const filePath = path.join(assetsDir(), id);
      return serveAssetWithRange(filePath, request);
    }
    if (rel.startsWith('/shared-lib/')) {
      const sharedTarget = libraryManager.resolveSharedLibraryFile(rel.slice('/shared-lib/'.length));
      if (!sharedTarget) return new Response('Not Found', { status: 404 });
      return net.fetch(pathToFileURL(sharedTarget).toString());
    }
    if (rel === '/' || rel === '') rel = '/index.html';
    let target = path.resolve(SRC, `.${rel}`);
    if (!isPathWithin(SRC, target)) return new Response('Forbidden', { status: 403 });
    try {
      const st = await fsp.stat(target);
      if (!st.isFile()) return new Response('Not Found', { status: 404 });
    } catch {
      if (rel.startsWith('/vendor/')) {
        const sharedVendor = libraryManager.resolveSharedLibraryFile(rel.slice('/vendor/'.length));
        if (sharedVendor) return net.fetch(pathToFileURL(sharedVendor).toString());
      }
      return new Response('Not Found', { status: 404 });
    }
    return net.fetch(pathToFileURL(target).toString());
  });
}

/* ------------------------------------------------------------------ *
 *  Board storage (local only - no accounts, no cloud)
 * ------------------------------------------------------------------ */
const defaultDataDir = () => StorageLocation.defaultBoardsDir(app.getPath('userData'));
let storedStorageLocation = StorageLocation.readConfig(app.getPath('userData'));
let activeDataDir = storedStorageLocation?.boardsDir || null;
let storageFallback = false;
let storageSwitching = false;
let storageWriteGate = null;
let storageWriteCount = 0;
let storageWriteIdle = [];
const storageFlushes = new Map();
const deletableStorageCopies = new Map();
const dataDir = () => activeDataDir || defaultDataDir();
async function ensureDataDir() { await fsp.mkdir(dataDir(), { recursive: true }); }

/*
 * The board index (see boards:list): kept on this computer in the app's own folder, never in the
 * boards folder, so a shared or synced boards folder gets no extra file and two computers never
 * fight over it. One index per boards folder. Losing it costs nothing but one slower listing.
 */
const boardIndexes = new Map();
const boardIndexFile = () => path.join(app.getPath('userData'), 'board-index.json');
let boardIndexDisk = null;
async function boardIndex(dir) {
  if (boardIndexes.has(dir)) return boardIndexes.get(dir);
  if (boardIndexDisk === null) {
    try { boardIndexDisk = JSON.parse(await fsp.readFile(boardIndexFile(), 'utf8')); } catch { boardIndexDisk = {}; }
    if (!boardIndexDisk || typeof boardIndexDisk !== 'object' || boardIndexDisk.version !== 1) boardIndexDisk = { version: 1, dirs: {} };
  }
  const idx = (boardIndexDisk.dirs[dir] && typeof boardIndexDisk.dirs[dir] === 'object') ? boardIndexDisk.dirs[dir] : {};
  boardIndexes.set(dir, idx);
  return idx;
}
let boardIndexTimer = null;
function saveBoardIndex(dir, idx) {
  boardIndexDisk.dirs[dir] = idx;
  const keep = Object.keys(boardIndexDisk.dirs);
  if (keep.length > 6) for (const d of keep.slice(0, keep.length - 6)) { if (d !== dir) delete boardIndexDisk.dirs[d]; }
  clearTimeout(boardIndexTimer);
  boardIndexTimer = setTimeout(() => {
    writeAtomic(boardIndexFile(), JSON.stringify(boardIndexDisk)).catch(() => { /* next time */ });
  }, 1500);
}

async function withStorageWrite(write) {
  while (storageWriteGate) await storageWriteGate;
  storageWriteCount++;
  try { return await write(); }
  finally {
    if (--storageWriteCount === 0) {
      for (const resolve of storageWriteIdle) resolve();
      storageWriteIdle = [];
    }
  }
}

async function pauseStorageWrites() {
  let resume;
  storageWriteGate = new Promise((resolve) => { resume = resolve; });
  if (storageWriteCount) await new Promise((resolve) => storageWriteIdle.push(resolve));
  return () => { storageWriteGate = null; resume(); };
}

// Which board was open last. This used to live in the renderer's localStorage,
// which Chromium flushes to disk lazily - so a machine that was restarted rather
// than shut down cleanly lost the pointer, the app opened a blank canvas, and
// every launch left another empty "Untitled board" behind. It looked exactly
// like the boards had been deleted. It is a plain file written by the main
// process now, so it is on disk the moment it is set.
const lastBoardFile = () => path.join(app.getPath('userData'), 'last-board.json');

/**
 * Write via a temp file and rename. Rename is atomic on Windows and POSIX, so a
 * power cut can leave the old file or the new one - never a half-written one.
 */
/* =================================================================== *
 *  The asset store
 *
 *  Pictures and imported pages used to be written inside the board file, as
 *  base64 text. A board carrying a few slides came to tens of megabytes, and
 *  every save rewrote all of it to record one new stroke - which is time spent
 *  on the thread that watches the pen.
 *
 *  They live in their own files now, named for a SHA-256 of their contents, and
 *  the board keeps only "asset:<name>". Identical pictures are stored once
 *  however many boards or pages use them, and a picture is only ever written
 *  the first time it is seen.
 *
 *  Nothing is ever deleted here. An orphaned file costs disk; a file deleted
 *  while a board still wanted it costs someone their work.
 * =================================================================== */
const assetsDir = () => activeDataDir ? path.join(dataDir(), 'assets') : path.join(app.getPath('userData'), 'assets');
const ASSET_NAME = /^[0-9a-f]{64}\.[a-z0-9]{1,8}$/;   // nothing else is opened
const ASSET_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif',
  'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg'
};
const ASSET_MIME = {
  png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml'
};

/** Split a data: URL into its media type and its bytes. Null if it is not one. */
function decodeDataUrl(url) {
  const m = /^data:([^;,]*)(;base64)?,/.exec(String(url || ''));
  if (!m) return null;
  const body = String(url).slice(m[0].length);
  try {
    return {
      mime: m[1] || 'application/octet-stream',
      buf: m[2] ? Buffer.from(body, 'base64') : Buffer.from(decodeURIComponent(body), 'utf8')
    };
  } catch { return null; }
}

let writeSequence = 0;
async function writeAtomicParts(file, parts) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${++writeSequence}.tmp`;
  const fh = await fsp.open(tmp, 'w');
  try {
    for (const p of parts) await fh.writeFile(p, 'utf8');
    await fh.sync();
  } finally {
    await fh.close().catch(() => {});
  }
  const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (e) {
      if (!RETRY_CODES.has(e?.code) || attempt === 4) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw e;
      }
      await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
    }
  }
}

async function copyFileAtomic(src, dest) {
  const tmp = `${dest}.${process.pid}.${Date.now()}.${++writeSequence}.tmp`;
  await fsp.copyFile(src, tmp);
  const fh = await fsp.open(tmp, 'r+');
  try { await fh.sync(); } finally { await fh.close().catch(() => {}); }
  const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await fsp.rename(tmp, dest);
      return;
    } catch (e) {
      if (!RETRY_CODES.has(e?.code) || attempt === 4) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw e;
      }
      await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
    }
  }
}

/*
 * Safety copies: one spare of every board (and its content-addressed media) kept
 * outside the boards folder, protecting against cloud-drive truncation or zero-fill.
 */
const defaultSafetyDir = () => path.join(app.getPath('userData'), 'safety-copies');
const safetyConfigFile = () => path.join(app.getPath('userData'), 'safety-location.json');
let safetyCfg;
function readSafetyCfg() {
  if (safetyCfg === undefined) {
    safetyCfg = {};
    try {
      const cfg = JSON.parse(fs.readFileSync(safetyConfigFile(), 'utf8'));
      if (cfg && typeof cfg === 'object') {
        if (typeof cfg.dir === 'string' && path.isAbsolute(cfg.dir)) safetyCfg.dir = path.resolve(cfg.dir);
        if (cfg.off === true) safetyCfg.off = true;
      }
    } catch { /* default: on in userData/safety-copies */ }
  }
  return safetyCfg;
}
async function writeSafetyCfg(next) {
  safetyCfg = { ...(next.dir ? { dir: next.dir } : {}), ...(next.off ? { off: true } : {}) };
  if (!safetyCfg.dir && !safetyCfg.off) await fsp.rm(safetyConfigFile(), { force: true });
  else await writeAtomic(safetyConfigFile(), JSON.stringify({ version: 1, ...safetyCfg }, null, 2));
}
const chosenSafetyDir = () => readSafetyCfg().dir || null;
const safetyOff = () => readSafetyCfg().off === true;
let safetyDirSeen = { dir: null, at: 0, ok: false };
function safetyDir() {
  const chosen = chosenSafetyDir();
  if (!chosen) return defaultSafetyDir();
  if (safetyDirSeen.dir === chosen && Date.now() - safetyDirSeen.at < 30000) return safetyDirSeen.ok ? chosen : defaultSafetyDir();
  let ok = false;
  try { ok = fs.statSync(chosen).isDirectory(); } catch { ok = false; }
  safetyDirSeen = { dir: chosen, at: Date.now(), ok };
  return ok ? chosen : defaultSafetyDir();
}
const SAFETY_FOLDER_NAME = 'GaussBoard safety copies';
const LEGACY_SAFETY_FOLDER_NAME = 'GazBoard safety copies';
const safetyFolderFor = (picked) => {
  const base = path.basename(path.resolve(picked)).toLowerCase();
  if (base === SAFETY_FOLDER_NAME.toLowerCase() || base === LEGACY_SAFETY_FOLDER_NAME.toLowerCase()) return path.resolve(picked);
  return path.join(path.resolve(picked), SAFETY_FOLDER_NAME);
};
async function safetyInfo() {
  const dir = safetyDir();
  const sizeOf = async (folder, keep) => {
    let n = 0, b = 0;
    try {
      for (const f of await fsp.readdir(folder)) {
        if (!keep(f)) continue;
        try { b += (await fsp.stat(path.join(folder, f))).size; n++; } catch {}
      }
    } catch {}
    return { n, b };
  };
  const boardSpares = await sizeOf(dir, (f) => f.endsWith('.json'));
  const spareAssets = await sizeOf(path.join(dir, 'assets'), (f) => ASSET_NAME.test(f));
  const boardFiles = await sizeOf(dataDir(), (f) => f.endsWith('.json') && f !== 'folders.json');
  const media = await sizeOf(assetsDir(), (f) => ASSET_NAME.test(f));
  const chosen = chosenSafetyDir();
  return {
    dir, custom: !!chosen, missing: !!chosen && path.resolve(dir) !== chosen, off: safetyOff(),
    count: boardSpares.n, bytes: boardSpares.b + spareAssets.b, media: spareAssets.n,
    boards: boardFiles.n, boardsBytes: boardFiles.b + media.b, boardMedia: media.n
  };
}
async function moveSafetyCopies(target, reset = false) {
  const to = reset ? defaultSafetyDir() : safetyFolderFor(target);
  if (!reset) {
    if (typeof target !== 'string' || !path.isAbsolute(target)) return { ok: false, error: 'Choose a folder.' };
    if (isPathWithin(path.resolve(dataDir()), to) || isPathWithin(to, path.resolve(dataDir()))) {
      return { ok: false, error: 'Choose a folder outside the boards folder: the safety copies are there for when the boards folder breaks.' };
    }
    if (isPathWithin(path.resolve(app.getAppPath()), to)) return { ok: false, error: 'Choose a folder outside the GaussBoard application.' };
  }
  const from = safetyDir();
  try {
    await fsp.mkdir(to, { recursive: true });
    const probe = path.join(to, '.gaussboard-write-test');
    await fsp.writeFile(probe, '');
    await fsp.rm(probe, { force: true });
  } catch (e) { return { ok: false, error: 'That folder cannot be written to (' + (e.code || e.message) + ').' }; }
  let moved = 0;
  if (path.resolve(from) !== path.resolve(to)) {
    let files = [];
    try { files = (await fsp.readdir(from)).filter((f) => f.endsWith('.json')); } catch {}
    try {
      for (const f of files) { await copyFileAtomic(path.join(from, f), path.join(to, f)); moved++; }
      const fromMedia = path.join(from, 'assets'), toMedia = path.join(to, 'assets');
      let media = [];
      try { media = (await fsp.readdir(fromMedia)).filter((f) => ASSET_NAME.test(f)); } catch {}
      if (media.length) await fsp.mkdir(toMedia, { recursive: true });
      for (const f of media) await copyFileAtomic(path.join(fromMedia, f), path.join(toMedia, f));
    } catch (e) { return { ok: false, error: 'Could not copy the safety copies there (' + (e.code || e.message) + '). Nothing was changed.' }; }
    for (const f of files) await fsp.rm(path.join(from, f), { force: true }).catch(() => {});
    await fsp.rm(path.join(from, 'assets'), { recursive: true, force: true }).catch(() => {});
  }
  await writeSafetyCfg({ ...readSafetyCfg(), dir: reset ? null : to });
  safetyDirSeen = { dir: reset ? null : to, at: Date.now(), ok: true };
  return { ok: true, dir: to, moved };
}
const SAFETY_TAKEN_MAX = 2000;
const MEDIA_SPARED_MAX = 5000;
const ASSET_HASH_CACHE_MAX = 2000;
const safetyTaken = new Set();
const mediaSpared = new Set();
const assetHashCache = new Map(); // filePath -> { mtimeMs, size, ok }
function addBoundedSet(set, value, max) {
  if (set.size >= max && !set.has(value)) {
    const first = set.values().next().value;
    if (first !== undefined) set.delete(first);
  }
  set.add(value);
}
function setBoundedMap(map, key, value, max) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= max) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, value);
}
const spareMediaDir = () => path.join(safetyDir(), 'assets');
async function fileMatchesName(file, name) {
  const want = name.split('.')[0].toLowerCase();
  return new Promise((resolve) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(file, { highWaterMark: 256 * 1024 });
    rs.on('data', (chunk) => h.update(chunk));
    rs.on('error', () => resolve(false));
    rs.on('end', () => resolve(h.digest('hex') === want));
  });
}
async function bytesMatchName(buf, name) {
  const h = crypto.createHash('sha256'), step = 1024 * 1024;
  for (let i = 0; i < buf.length; i += step) {
    h.update(buf.subarray(i, i + step));
    if (i + step < buf.length) await new Promise((r) => setImmediate(r));
  }
  return h.digest('hex') === name.split('.')[0].toLowerCase();
}
async function spareMedia(name) {
  if (safetyOff() || !ASSET_NAME.test(name) || mediaSpared.has(name)) return false;
  const dest = path.join(spareMediaDir(), name);
  try { await fsp.access(dest); addBoundedSet(mediaSpared, name, MEDIA_SPARED_MAX); return false; } catch {}
  const src = path.join(assetsDir(), name);
  if (!(await fileMatchesName(src, name))) return false;
  try {
    await fsp.mkdir(spareMediaDir(), { recursive: true });
    await copyFileAtomic(src, dest);
    addBoundedSet(mediaSpared, name, MEDIA_SPARED_MAX);
    return true;
  } catch { return false; }
}
async function mediaFromSpare(name) {
  const spare = path.join(spareMediaDir(), name);
  if (!(await fileMatchesName(spare, name))) return null;
  const buf = await fsp.readFile(spare).catch(() => null);
  if (!buf) return null;
  const dest = path.join(assetsDir(), name);
  fsp.mkdir(assetsDir(), { recursive: true })
    .then(() => copyFileAtomic(spare, dest))
    .then(() => fsp.stat(dest).then((st) => setBoundedMap(assetHashCache, dest, { mtimeMs: st.mtimeMs, size: st.size, ok: true }, ASSET_HASH_CACHE_MAX)))
    .catch(() => {});
  return buf;
}
async function setSafetyOff(off) {
  await writeSafetyCfg({ ...readSafetyCfg(), off: !!off });
  if (off) {
    const dir = safetyDir();
    try { for (const f of await fsp.readdir(dir)) if (f.endsWith('.json')) await fsp.rm(path.join(dir, f), { force: true }).catch(() => {}); } catch {}
    await fsp.rm(path.join(dir, 'assets'), { recursive: true, force: true }).catch(() => {});
    safetyTaken.clear(); mediaSpared.clear(); assetHashCache.clear();
  }
  return { ok: true, off: !!off };
}
const SAFETY_PAUSE_MS = process.argv.includes('--smoke') ? 5 : 250;
let safetyBackfilling = false;
async function backfillSafetyCopies() {
  if (safetyBackfilling || safetyOff()) return;
  safetyBackfilling = true;
  try {
    const dir = dataDir();
    let files = [];
    try { files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json') && f !== 'folders.json'); } catch { return; }
    for (const f of files) {
      if (safetyOff() || dir !== dataDir()) return;
      while (storageSwitching) await new Promise((r) => setTimeout(r, 1000));
      try {
        const file = path.join(dir, f), dest = path.join(safetyDir(), f);
        const st = await fsp.stat(file);
        const have = await fsp.stat(dest).catch(() => null);
        if (have && have.mtimeMs >= st.mtimeMs) continue;
        if (!(await looksWhole(file))) continue;
        await fsp.mkdir(safetyDir(), { recursive: true });
        await copyFileAtomic(file, dest);
        addBoundedSet(safetyTaken, dir + '|' + path.basename(f, '.json'), SAFETY_TAKEN_MAX);
      } catch {}
      await new Promise((r) => setTimeout(r, SAFETY_PAUSE_MS));
    }
    let media = [];
    try { media = (await fsp.readdir(assetsDir())).filter((f) => ASSET_NAME.test(f)); } catch {}
    for (const f of media) {
      if (safetyOff() || dir !== dataDir()) return;
      while (storageSwitching) await new Promise((r) => setTimeout(r, 1000));
      if (await spareMedia(f)) await new Promise((r) => setTimeout(r, SAFETY_PAUSE_MS));
    }
  } finally { safetyBackfilling = false; }
}
function scheduleSafetyCatchUp() {
  if (process.argv.includes('--smoke')) return;
  setTimeout(() => { if (!safetyOff() && fs.existsSync(safetyDir())) backfillSafetyCopies().catch(() => {}); }, 60000);
}
function keepOpenedBoard(dir, id) {
  const key = dir + '|' + id;
  if (safetyOff() || safetyTaken.has(key)) return;
  setTimeout(() => { takeSafetyCopy(dir, id).catch(() => {}); }, process.argv.includes('--smoke') ? 200 : 8000);
}
async function looksWhole(file) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const { size } = await fh.stat();
    if (size < 2) return false;
    const n = Math.min(256, size);
    const head = Buffer.alloc(n), tail = Buffer.alloc(n);
    await fh.read(head, 0, n, 0);
    await fh.read(tail, 0, n, size - n);
    if (tail.includes(0)) return false;
    return head.toString('utf8').trimStart().startsWith('{') && tail.toString('utf8').trimEnd().endsWith('}');
  } catch { return false; } finally { await fh?.close().catch(() => {}); }
}
async function takeSafetyCopy(dir, id) {
  const key = dir + '|' + id;
  if (safetyOff() || safetyTaken.has(key)) return;
  try {
    const file = path.join(dir, id + '.json');
    if (!(await looksWhole(file))) return;
    await fsp.mkdir(safetyDir(), { recursive: true });
    await copyFileAtomic(file, path.join(safetyDir(), id + '.json'));
    addBoundedSet(safetyTaken, key, SAFETY_TAKEN_MAX);
  } catch (e) { console.warn('[safety] no copy of', id, e?.message || e); }
}

async function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${++writeSequence}.tmp`;
  const fh = await fsp.open(tmp, 'w');
  try {
    await fh.writeFile(text, 'utf8');
    await fh.sync();
  } finally {
    await fh.close().catch(() => {});
  }
  const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (e) {
      if (!RETRY_CODES.has(e?.code) || attempt === 4) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw e;
      }
      await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
    }
  }
}

/*
 * Where the boards are, for Settings and the page. `count` (how many boards the
 * usual folder already holds, for the reset question) reads every board file,
 * so only the Storage controls ask for it, and it is read without holding up
 * anything else; app:info, asked for on every My boards, never counts.
 */
/*
 * Where a folder picker should open for a boards folder: the folder the person
 * picked (the one holding GazBoard), or the nearest folder above it that still
 * exists when a drive was unplugged. Undefined leaves the system's own start.
 */
function pickerStart(boardsDir) {
  if (!boardsDir) return undefined;
  let dir = path.resolve(boardsDir);
  if (path.basename(dir).toLowerCase() === StorageLocation.FOLDER_NAME.toLowerCase()) dir = path.dirname(dir);
  for (;;) {
    try { if (fs.statSync(dir).isDirectory()) return dir; } catch { /* not there: try the folder above */ }
    const up = path.dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}
module.exports.pickerStart = pickerStart;

async function storageInfo({ count = false } = {}) {
  let defaultExistingBoards = 0;
  if (count) {
    try {
      for (const name of await fsp.readdir(defaultDataDir())) {
        if (!name.toLowerCase().endsWith('.json')) continue;
        try { if (StorageLocation.isBoardFile(JSON.parse(await fsp.readFile(path.join(defaultDataDir(), name), 'utf8')))) defaultExistingBoards++; } catch {}
      }
    } catch {}
  }
  return {
    current: dataDir(), default: defaultDataDir(), isCustom: !!storedStorageLocation,
    status: storageFallback ? 'fallback' : 'ok',
    defaultExistingBoards, defaultIsEmpty: defaultExistingBoards === 0
  };
}

function remapImportedBoard(doc, ids) {
  const rewrite = (s) => typeof s === 'string' && s.includes('](b:')
    ? s.replace(/@\[([^\]\n]{1,200})\]\(b:([A-Za-z0-9_-]{1,128})(#(?:h:[^)\s]{1,200}|\d{1,4}))?\)/g,
      (all, name, id, anchor) => ids.has(id) ? `@[${name}](b:${ids.get(id)}${anchor || ''})` : all)
    : s;
  const visit = (value) => {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return rewrite(value);
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = visit(item);
    if (out.type === 'boardlink' && out.board && ids.has(out.board.id)) out.board.id = ids.get(out.board.id);
    if (out.type === 'image' && out.excerptSource && ids.has(out.excerptSource.boardId)) out.excerptSource.boardId = ids.get(out.excerptSource.boardId);
    if (out.runs && Array.isArray(out.runs)) {
      const joined = out.runs.map((r) => r.t || '').join('');
      if (joined !== out.text) delete out.runs;
    }
    return out;
  };
  return visit(doc);
}

async function copyStorageContents(fromBoards, toBoards, { merge = false } = {}) {
  const sourceFiles = (await fsp.readdir(fromBoards, { withFileTypes: true }))
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.json'));
  const occupied = new Set((await fsp.readdir(toBoards).catch(() => [])));
  const remap = new Map();
  const sources = [];
  for (const entry of sourceFiles) {
    const raw = await fsp.readFile(path.join(fromBoards, entry.name));
    let original = null;
    try {
      const parsed = JSON.parse(raw.toString('utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) original = parsed;
    } catch {}
    const fileId = path.basename(entry.name, path.extname(entry.name));
    // somebody else's .json that found its way in: not ours to carry
    if (original && !StorageLocation.isBoardFile(original)) continue;
    const oldId = typeof original?.id === 'string' ? original.id : fileId;
    const safeId = /^[A-Za-z0-9_-]{1,128}$/.test(oldId) ? oldId
      : (/^[A-Za-z0-9_-]{1,128}$/.test(fileId) ? fileId : crypto.randomUUID());
    sources.push({ entry, raw, original, oldId, safeId });
    if (original && occupied.has(safeId + '.json') && merge) remap.set(oldId, crypto.randomUUID());
  }
  let copied = 0, skipped = 0;
  const verify = [];
  const sourceBoards = [];
  const createdFiles = [];
  try {
  for (const { entry, raw, original, oldId, safeId } of sources) {
    sourceBoards.push({ name: entry.name, size: raw.length, hash: crypto.createHash('sha256').update(raw).digest('hex') });
    let id = original ? (remap.get(oldId) || safeId) : path.basename(entry.name, path.extname(entry.name));
    let dest = path.join(toBoards, id + '.json');
    if (occupied.has(path.basename(dest))) {
      if (!merge) throw new Error('This folder now contains a board with the same name. Choose “also copy, keeping both” to continue.');
      id = crypto.randomUUID();
      dest = path.join(toBoards, id + '.json');
    }
    const content = original ? (remap.size || id !== oldId
      ? remapImportedBoard({ ...original, id }, remap) : original) : null;
    if (content) content.id = id;
    const bytes = original && id === oldId && !remap.size ? raw
      : (content ? Buffer.from(JSON.stringify(content)) : raw);
    await fsp.writeFile(dest, bytes, { flag: 'wx' });
    createdFiles.push(dest);
    occupied.add(path.basename(dest));
    verify.push({ file: dest, size: bytes.length });
    copied++;
  }
  const sourceAssets = activeDataDir ? assetsDir() : path.join(app.getPath('userData'), 'assets');
  const destAssets = path.resolve(toBoards) === path.resolve(defaultDataDir())
    ? path.join(app.getPath('userData'), 'assets') : path.join(toBoards, 'assets');
  let assetsCopied = 0;
  let assetsSeen = 0;
  const verifyAssets = [];
  const sourceAssetFiles = [];
  try {
    for (const entry of await fsp.readdir(sourceAssets, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      assetsSeen++;
      await fsp.mkdir(destAssets, { recursive: true });
      const src = path.join(sourceAssets, entry.name), dest = path.join(destAssets, entry.name);
      const sourceBytes = await fsp.readFile(src);
      sourceAssetFiles.push({ name: entry.name, size: sourceBytes.length, hash: crypto.createHash('sha256').update(sourceBytes).digest('hex') });
      try {
        await fsp.copyFile(src, dest, fs.constants.COPYFILE_EXCL);
        createdFiles.push(dest);
        verifyAssets.push({ file: dest, size: sourceBytes.length });
        assetsCopied++;
      }
      catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const existing = await fsp.readFile(dest);
        if (!sourceBytes.equals(existing)) throw new Error(`An asset named ${entry.name} already exists with different contents.`);
        verifyAssets.push({ file: dest, size: sourceBytes.length });
      }
    }
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const item of verify) {
    const st = await fsp.stat(item.file);
    if (st.size !== item.size) throw new Error(`Could not verify copied board ${path.basename(item.file)}.`);
  }
  if (verify.length !== sources.length) throw new Error('Could not verify every copied board.');
  if (verifyAssets.length !== assetsSeen) throw new Error('Could not verify every copied asset.');
  for (const item of verifyAssets) {
    const st = await fsp.stat(item.file);
    if (st.size !== item.size) throw new Error(`Could not verify copied asset ${path.basename(item.file)}.`);
  }
  return { copied, skipped, assetsCopied, sourceBoards, sourceAssetFiles, sourceAssets };
  } catch (e) {
    await Promise.all(createdFiles.map((file) => fsp.unlink(file).catch(() => {})));
    throw e;
  }
}

async function trashOldStorageCopies(token) {
  const old = deletableStorageCopies.get(token);
  if (!old) return { ok: false, error: 'These old copies are no longer available to remove.' };
  if (path.resolve(old.boardsDir) === path.resolve(dataDir()))
    return { ok: false, error: 'The old folder is now active. Its boards were kept.' };
  const choice = await dialog.showMessageBox(mainWindow, {
    type: 'warning', title: 'Remove the old board copies?',
    message: 'The new folder has been verified. Move the old board copies and assets to the Trash?',
    detail: old.boardsDir,
    buttons: ['Keep old copies', 'Move old copies to Trash'], defaultId: 0, cancelId: 0, noLink: true
  });
  if (choice.response !== 1) return { ok: false, canceled: true };
  const files = [
    ...old.sourceBoards.map((f) => ({ ...f, path: path.join(old.boardsDir, f.name) })),
    ...old.sourceAssetFiles.map((f) => ({ ...f, path: path.join(old.sourceAssets, f.name) }))
  ];
  const existing = [];
  for (const file of files) {
    let bytes;
    try { bytes = await fsp.readFile(file.path); }
    catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    if (bytes.length !== file.size || crypto.createHash('sha256').update(bytes).digest('hex') !== file.hash)
      return { ok: false, error: 'An old board or asset changed after the copy. Nothing was moved to the Trash.' };
    existing.push(file.path);
  }
  for (const file of existing) await shell.trashItem(file);
  deletableStorageCopies.delete(token);
  return { ok: true, deleted: existing.length };
}

/**
 * What picking this folder would mean, without touching it yet: the GazBoard
 * folder inside it, and whether that already has boards (a second computer
 * pointing at the same synced folder) or will start empty. Nothing is created
 * until the person has said what to do - backing out of the question leaves
 * no stray folder behind.
 */
function checkPickedFolder(selected) {
  const target = StorageLocation.boardsFolderFor(selected);
  if (path.resolve(target) === path.resolve(dataDir()))
    return { ok: true, path: dataDir(), isEmpty: false, existingBoards: 0, unchanged: true };
  const rules = { currentDir: dataDir(), protectedDir: defaultDataDir(), appPath: app.getAppPath(), create: false };
  if (fs.existsSync(target)) return StorageLocation.validateBoardsDir(target, rules);
  // only the folder it goes in exists so far: that one must be a writable folder outside the app
  const parent = StorageLocation.validateBoardsDir(path.dirname(target), { appPath: app.getAppPath(), create: false });
  if (!parent.ok) return parent;
  return { ok: true, path: target, isEmpty: true, existingBoards: 0 };
}

async function applyStorageLocation(target, mode, reset = false) {
  if (storageSwitching) return { ok: false, error: 'A storage change is already in progress.' };
  if (!reset && typeof target === 'string' && path.resolve(target) === path.resolve(dataDir()))
    return { ok: true, unchanged: true };
  const checked = StorageLocation.validateBoardsDir(target, {
    currentDir: reset ? null : dataDir(), protectedDir: defaultDataDir(), appPath: app.getAppPath()
  });
  if (!checked.ok) return { ok: false, error: checked.reason };
  if (!reset && path.resolve(checked.path) === path.resolve(dataDir())) return { ok: true, unchanged: true };
  if (!['copy', 'use-as-is', 'copy-merge', 'empty'].includes(mode)) return { ok: false, error: 'Choose how to use the folder.' };
  storageSwitching = true;
  let switched = false;
  let resumeWrites = null;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const ticket = `storage-flush:${Date.now()}:${Math.random()}`;
      const flushed = new Promise((resolve) => {
        const timer = setTimeout(() => { storageFlushes.delete(ticket); resolve(false); }, 10000);
        storageFlushes.set(ticket, (ok) => { clearTimeout(timer); resolve(ok); });
        mainWindow.webContents.send('storage:flush', ticket);
      });
      if (!await flushed) throw new Error('GazBoard could not finish saving the open board. Try again.');
    }
    resumeWrites = await pauseStorageWrites();
    let result = { copied: 0, skipped: 0, assetsCopied: 0 };
    const originalDir = dataDir();
    if ((mode === 'copy' || mode === 'copy-merge') && path.resolve(dataDir()) !== path.resolve(checked.path)) {
      await fsp.mkdir(checked.path, { recursive: true });
      result = await copyStorageContents(dataDir(), checked.path, { merge: mode === 'copy-merge' });
    }
    if (reset) {
      try { fs.unlinkSync(StorageLocation.configFile(app.getPath('userData'))); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
      storedStorageLocation = null;
      activeDataDir = null;
    } else {
      StorageLocation.writeConfig(app.getPath('userData'), checked.path);
      storedStorageLocation = { version: 1, boardsDir: checked.path };
      activeDataDir = checked.path;
    }
    storageFallback = false;
    switched = true;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('storage:changed');
    let deleteToken;
    if (result.sourceBoards?.length || result.sourceAssetFiles?.length) {
      deleteToken = crypto.randomUUID();
      deletableStorageCopies.set(deleteToken, {
        boardsDir: originalDir, sourceBoards: result.sourceBoards,
        sourceAssets: result.sourceAssets, sourceAssetFiles: result.sourceAssetFiles
      });
    }
    const { sourceBoards, sourceAssetFiles, sourceAssets, ...summary } = result;
    return { ok: true, ...summary, deleteToken };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  } finally {
    resumeWrites?.();
    storageSwitching = false;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('storage:resume', { ok: switched });
  }
}

/*
 * The board to reopen. It is remembered for each boards folder as well
 * (byFolder), so switching to another folder and back reopens the board that
 * was left open here - not whatever was opened over there. `id` is still the
 * last one overall, the way it always was, for a file written by an older
 * GazBoard and for the first look at a folder.
 */
async function readLastBoard() {
  try { const raw = JSON.parse(await fsp.readFile(lastBoardFile(), 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; }
}
let lastBoardQueue = Promise.resolve();
function setLastBoard(id, dir = dataDir()) {
  const run = lastBoardQueue.then(async () => {
  try {
    const was = await readLastBoard();
    const byFolder = was.byFolder && typeof was.byFolder === 'object' ? { ...was.byFolder } : {};
    if (id) byFolder[dir] = id; else delete byFolder[dir];
    // a handful of folders is plenty; the oldest entries go first
    const keys = Object.keys(byFolder); for (const k of keys.slice(0, Math.max(0, keys.length - 20))) delete byFolder[k];
    await writeAtomic(lastBoardFile(), JSON.stringify({ id, at: Date.now(), byFolder }));
  } catch {}
  });
  lastBoardQueue = run;
  return run;
}
let startupRead = null;
function readLastBoardEarly() {
  const dir = dataDir();
  startupRead = { dir, done: (async () => {
    try {
      const id = await getLastBoard();
      if (!id || /[\\/:*?"<>|\u0000-\u001f]/.test(id) || id.startsWith('.')) return null;
      const text = await fsp.readFile(path.join(dir, id + '.json'), 'utf8');
      startupMark(`last board read ahead (${Math.round(text.length / 1024)} KB)`);
      return { id, text };
    } catch { return null; }
  })() };
}
async function takeEarlyRead(dir, id) {
  const s = startupRead;
  startupRead = null;
  if (!s || s.dir !== dir) return null;
  const got = await s.done;
  return got && got.id === id ? got.text : null;
}

async function getLastBoard() {
  const raw = await readLastBoard();
  const here = raw.byFolder && typeof raw.byFolder === 'object' ? raw.byFolder[dataDir()] : undefined;
  if (typeof here === 'string' && here) return here;
  return typeof raw.id === 'string' && raw.id ? raw.id : null;
}

// The app was called OpenBoard up to 1.12. Electron derives userData from the
// package name, so the rename would have stranded every board saved before it.
// On first run under the new name we copy the old folder across; the original is
// left untouched, so an older build still opens its own boards.
// Folders this app has used before, lower-cased. Electron derives the folder
// from productName, so every rename strands the previous one; this is the list
// of names to look for beside the current folder.
const LEGACY_PROFILE_NAMES = ['openboard'];

/**
 * Bring boards across from an earlier name of this app.
 *
 * Matching is done by listing the parent folder and comparing lower-cased, not
 * by guessing the exact spelling: the old folder was "OpenBoard" with capitals,
 * and a literal path only happened to match because Windows filesystems ignore
 * case. On Linux and macOS it would have missed silently, and the user's boards
 * would still be sitting there.
 *
 * Nothing is ever overwritten and the originals are left alone, so this is safe
 * to run on every launch - which it does, in case someone reinstalls the old
 * version, makes more boards, and comes back.
 */
async function migrateLegacyData() {
  try {
    const here = app.getPath('userData');
    const parent = path.dirname(here);
    const mine = path.basename(here).toLowerCase();

    let siblings = [];
    try { siblings = await fsp.readdir(parent, { withFileTypes: true }); } catch { return; }

    let moved = 0, from = [];
    for (const entry of siblings) {
      if (!entry.isDirectory()) continue;
      const name = entry.name.toLowerCase();
      if (name === mine || !LEGACY_PROFILE_NAMES.includes(name)) continue;

      const src = path.join(parent, entry.name, 'boards');
      if (!fs.existsSync(src)) continue;
      const to = dataDir();
      await fsp.mkdir(to, { recursive: true });
      for (const f of await fsp.readdir(src)) {
        if (!f.endsWith('.json')) continue;
        const dest = path.join(to, f);
        if (fs.existsSync(dest)) continue;              // never overwrite newer work
        await fsp.copyFile(path.join(src, f), dest);
        moved++;
      }
      if (moved) from.push(entry.name);
    }
    if (moved) console.log(`carried ${moved} board(s) over from ${from.join(', ')}`);
    return { moved, from };
  } catch (e) {
    console.warn('legacy board migration skipped:', e.message);
    return { moved: 0, from: [] };
  }
}

/* ------------------------------------------------------------------ *
 *  Windows
 * ------------------------------------------------------------------ */
let mainWindow = null;
const whiteboardWindows = new Set();
let activeEditorWin = null;
let revealMainWindow = null;      // shows the main window and closes the starting-up one (createWindow sets it)

function broadcast(channel, payload) {
  for (const win of whiteboardWindows) {
    if (!win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function broadcastLeaseState() {
  const windowCount = whiteboardWindows.size;
  if (windowCount <= 1) {
    for (const win of whiteboardWindows) {
      if (!win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
        win.webContents.send('lease:state', { isEditor: true, windowCount: 1 });
      }
    }
    return;
  }
  for (const win of whiteboardWindows) {
    if (!win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      const isEditor = (win === activeEditorWin);
      win.webContents.send('lease:state', { isEditor, windowCount });
    }
  }
}

function setEditorLease(targetWin) {
  if (!targetWin || targetWin.isDestroyed()) return;
  activeEditorWin = targetWin;
  broadcastLeaseState();
}
const trustedConversionFiles = new WeakMap();
let pendingOpen = null;
let pendingDeepLink = null;
/*
 * Sticky, unlike pendingOpen, which is cleared the moment the file is handed to
 * the window. The renderer asks whether a file was double-clicked so it knows
 * not to reopen its own last board on top - and it may ask before or after the
 * hand-off. A flag that goes false halfway through would just move the race
 * rather than settle it.
 */
let openedFromFile = false;
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    const area = screen.getDisplayMatching(s).workArea;      // ignore a monitor that is gone
    const visible = s.x + s.width > area.x && s.x < area.x + area.width &&
                    s.y + s.height > area.y && s.y < area.y + area.height;
    return visible ? s : { width: s.width, height: s.height, maximized: s.maximized };
  } catch { return null; }
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const b = mainWindow.isMaximized() || mainWindow.isFullScreen() ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    const dest = stateFile();
    const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...b, maximized: mainWindow.isMaximized() }), 'utf8');
    fs.renameSync(tmp, dest);
  } catch { /* not worth bothering the user about */ }
}          // .gazboard file passed on the command line

function boardFileFromArgv(argv) {
  return argv.slice(1).find((a) => /\.(gaussboard|gazboard|openboard|json)$/i.test(a) && fs.existsSync(a)) || null;
}

function registerDeepLinkSchemes() {
  if (process.argv.includes('--smoke')) return;
  for (const scheme of ['gaussboard', 'gazboard']) {
    try {
      if (process.defaultApp && process.argv.length >= 2) {
        app.setAsDefaultProtocolClient(scheme, process.execPath, [path.resolve(process.argv[1])]);
      } else {
        app.setAsDefaultProtocolClient(scheme);
      }
    } catch { /* ignore protocol registration failure in restricted environments */ }
  }
}

function openDeepLink(input) {
  const parsed = typeof input === 'string' ? triarchyBridge.parseGaussBoardDeepLink(input) : input;
  if (!parsed || !parsed.boardId) return false;
  openedFromFile = true;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoadingMainFrame()) {
    send('board:deepLink', parsed);
  } else {
    pendingDeepLink = parsed;
  }
  return true;
}

async function openBoardPath(filePath) {
  if (!filePath) return;
  try {
    const buf = await fsp.readFile(filePath);
    let data;
    if (buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04) {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(buf);
      const entry = zip.file('board.json');
      if (!entry) throw new Error('Invalid .gazboard archive: missing board.json');
      data = JSON.parse(await entry.async('text'));
      for (const [relPath, fileEntry] of Object.entries(zip.files || {})) {
        if (fileEntry.dir || !relPath.startsWith('assets/')) continue;
        const assetId = relPath.slice('assets/'.length);
        if (!ASSET_NAME.test(assetId)) continue;
        const assetBuf = await fileEntry.async('nodebuffer');
        await fsp.mkdir(assetsDir(), { recursive: true });
        await writeAtomic(path.join(assetsDir(), assetId), assetBuf);
      }
    } else {
      data = JSON.parse(buf.toString('utf8'));
    }
    // Which file this is, not just what is in it. An exported board keeps the
    // id of the board it came from, so two different files can carry the same
    // id; the renderer needs the path to tell them apart. See claimLocalBoard().
    data.origin = filePath;
    openedFromFile = true;
    if (mainWindow && !mainWindow.isDestroyed()) send('board:open', data);
    else pendingOpen = data;
  } catch (e) {
    dialog.showErrorBox('Could not open board', `${filePath}\n\n${e.message}`);
  }
}

let makingWindow = false;
function createWindow() {
  if (makingWindow || (mainWindow && !mainWindow.isDestroyed())) return mainWindow;
  makingWindow = true;
  try {
  const saved = loadWindowState();
  mainWindow = new BrowserWindow({
    width: saved?.width ?? 1440, height: saved?.height ?? 900,
    x: saved?.x, y: saved?.y,
    // Small enough to snap beside another window. Windows Snap works in
    // LOGICAL pixels, so on a 1920-wide screen at 150% scaling half the desktop
    // is only 640 logical px - a 900px minimum silently refuses to fit there and
    // the window ends up overlapping whatever it was meant to sit next to.
    minWidth: 460, minHeight: 480,
    backgroundColor: '#f3f2f1',
    title: 'GaussBoard',
    show: false,
    autoHideMenuBar: true,
    icon: path.join(SRC, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
      /*
       * The preload script cannot see the flags this app was started with -
       * process.argv over there belongs to the renderer, and Chromium fills it
       * with its own switches. Anything the page side needs to know about how
       * the app was launched has to be handed across deliberately, and this is
       * the door for it. Today that is one flag: --smoke, which is how preload
       * knows to hand the suite a way to put something on the machine's
       * clipboard. A normal launch passes nothing and the page gets nothing.
       */
      additionalArguments: process.argv.includes('--smoke') ? ['--smoke'] : [],
      // The renderer's half of the switches above: never slow the board's
      // drawing down because something appears to be covering it.
      backgroundThrottling: false
    }
  });
  Menu.setApplicationMenu(buildMenu());
  mainWindow.loadURL('app://board/index.html');
  let shown = false;
  const reveal = () => {
    if (shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    if (saved?.maximized) mainWindow.maximize();
    mainWindow.show();
    send('window:resized');
    closeSplash();
    startupMark('window shown');
    setTimeout(() => { try { findSoffice(); } catch { /* not found is an answer too */ } }, 4000);
    if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
  };
  revealMainWindow = reveal;
  mainWindow.once('ready-to-show', () => {
    startupMark('page ready');
    if (!splash) { reveal(); return; }
    setTimeout(reveal, 6000);
  });
  mainWindow.webContents.once('did-finish-load', () => {
    if (pendingOpen) { send('board:open', pendingOpen); pendingOpen = null; }
    if (pendingDeepLink) { send('board:deepLink', pendingDeepLink); pendingDeepLink = null; }
    send('window:resized');
  });

  // Belt and braces for the canvas: tell the renderer to re-measure on every
  // window geometry change, including the ones that fire no DOM resize event.
  for (const ev of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen', 'move'])
    mainWindow.on(ev, () => send('window:resized'));
  const onDisplayMetrics = () => send('window:resized');
  screen.on('display-metrics-changed', onDisplayMetrics);
  mainWindow.once('closed', () => { screen.removeListener('display-metrics-changed', onDisplayMetrics); });

  whiteboardWindows.add(mainWindow);
  activeEditorWin = mainWindow;

  mainWindow.on('focus', () => setEditorLease(mainWindow));
  mainWindow.on('close', saveWindowState);
  mainWindow.on('closed', () => {
    whiteboardWindows.delete(mainWindow);
    if (activeEditorWin === mainWindow) {
      activeEditorWin = whiteboardWindows.values().next().value || null;
      broadcastLeaseState();
    }
    mainWindow = whiteboardWindows.values().next().value || null;
  });

  if (process.argv.includes('--smoke')) {
    mainWindow.webContents.on('console-message', (_e, level, message, line, src) => {
      if (/cert_verify|ssl_client/.test(message)) return;
      console.log(`[renderer] ${message}${src ? ' (' + String(src).split('/').pop() + ':' + line + ')' : ''}`);
    });
    mainWindow.webContents.once('did-finish-load', async () => {
      try { await require(process.env.GAZBOARD_TEST || './test/smoke.js').run(mainWindow, app); }
      catch (e) { console.error('SMOKE FAILED:', e?.stack || e); app.exit(1); }
    });
  }

  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (isTrustedAppUrl(target)) return;
    event.preventDefault();
    const safeUrl = safeExternalUrl(target);
    if (safeUrl) shell.openExternal(safeUrl).catch(() => {});
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const safeUrl = safeExternalUrl(url);
    if (safeUrl) shell.openExternal(safeUrl).catch(() => {});
    return { action: 'deny' };
  });
  return mainWindow;
  } finally {
    makingWindow = false;
    starting = false;
  }
}

function createWhiteboardWindow(opts = {}) {
  const win = new BrowserWindow({
    width: opts.width ?? 1280,
    height: opts.height ?? 800,
    x: opts.x,
    y: opts.y,
    minWidth: 460, minHeight: 480,
    backgroundColor: '#f3f2f1',
    title: 'GaussBoard',
    show: false,
    autoHideMenuBar: true,
    icon: path.join(SRC, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
      additionalArguments: process.argv.includes('--smoke') ? ['--smoke'] : [],
      backgroundThrottling: false
    }
  });

  whiteboardWindows.add(win);
  activeEditorWin = win;

  win.loadURL('app://board/index.html');

  win.once('ready-to-show', () => {
    win.show();
    broadcastLeaseState();
  });

  win.webContents.once('did-finish-load', () => {
    if (opts.boardId) {
      win.webContents.send('board:openById', opts.boardId);
    }
    broadcastLeaseState();
  });

  win.on('focus', () => {
    setEditorLease(win);
  });

  for (const ev of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen', 'move']) {
    win.on(ev, () => {
      if (!win.isDestroyed()) win.webContents.send('window:resized');
    });
  }

  win.on('closed', () => {
    whiteboardWindows.delete(win);
    if (activeEditorWin === win) {
      activeEditorWin = whiteboardWindows.values().next().value || null;
      broadcastLeaseState();
    }
    if (mainWindow === win) {
      mainWindow = whiteboardWindows.values().next().value || null;
    }
  });

  win.webContents.on('will-navigate', (event, target) => {
    if (isTrustedAppUrl(target)) return;
    event.preventDefault();
    const safeUrl = safeExternalUrl(target);
    if (safeUrl) shell.openExternal(safeUrl).catch(() => {});
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    const safeUrl = safeExternalUrl(url);
    if (safeUrl) shell.openExternal(safeUrl).catch(() => {});
    return { action: 'deny' };
  });

  return win;
}

function isTrustedAppUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'app:' && url.hostname === 'board' && !url.username && !url.password;
  } catch { return false; }
}

function isTrustedRenderer(event) {
  const frame = event?.senderFrame;
  let isWhiteboard = (!!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
  if (!isWhiteboard) {
    for (const win of whiteboardWindows) {
      if (!win.isDestroyed() && event.sender === win.webContents) {
        isWhiteboard = true;
        break;
      }
    }
  }
  return isWhiteboard
    && frame?.parent == null
    && isTrustedAppUrl(frame.url);
}

function isTrustedConversionRead(event, channel, args) {
  if (channel !== 'fs:readFile') return false;
  const frame = event?.senderFrame;
  const allowedPath = event?.sender && trustedConversionFiles.get(event.sender);
  if (!allowedPath || !frame || frame.parent != null || !isTrustedAppUrl(frame.url)) return false;
  try {
    const url = new URL(frame.url);
    return url.pathname === '/convert.html' && typeof args[0] === 'string'
      && path.resolve(args[0]) === allowedPath;
  } catch { return false; }
}

function handleIpc(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedRenderer(event) && !isTrustedConversionRead(event, channel, args))
      throw new Error(`Rejected IPC from an untrusted frame: ${channel}`);
    return listener(event, ...args);
  });
}

function send(channel, payload) { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload); }

/*
 * The menu bar in the app's language. The words come from the same language
 * files the window uses (src/locales), keyed by the English, so there is one
 * translation to keep and not two.
 */
let menuWords = {};
function T(s) { return menuWords[s] || s; }

// Registered once, at load: a window opened again on macOS must not add a
// second listener every time.
ipcMain.on('app:language', (event, code) => {
  if (!isTrustedRenderer(event)) return;
  // A language code and nothing else: it is joined into a path below
  if (typeof code !== 'string' || !/^[A-Za-z]{2,3}(-[A-Za-z]{2,4})?$/.test(code)) return;
  menuWords = {};
  if (code !== 'en') {
    try { menuWords = JSON.parse(fs.readFileSync(path.join(__dirname, 'src', 'locales', code + '.json'), 'utf8')); }
    catch { menuWords = {}; }
  }
  Menu.setApplicationMenu(buildMenu());
});

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const cmd = (id) => () => send('menu:command', id);
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: T('File'),
      submenu: [
        { label: T('New board'), accelerator: 'CmdOrCtrl+N', click: cmd('board.new') },
        { label: T('Open board…'), accelerator: 'CmdOrCtrl+O', click: cmd('board.open') },
        { label: T('Save a copy…'), accelerator: 'CmdOrCtrl+S', click: cmd('board.save') },
        { type: 'separator' },
        { label: T('Insert image…'), click: cmd('insert.image') },
        { label: T('Insert document (Word / PowerPoint / PDF)…'), click: cmd('insert.document') },
        { label: T('Insert answer cover'), click: cmd('insert.curtain') },
        { label: T('Insert link to a board…'), click: cmd('insert.boardlink') },
        { type: 'separator' },
        { label: T('Export as PNG…'), click: cmd('export.png') },
        { label: T('Export as PDF…'), click: cmd('export.pdf') },
        { label: T('Export as SVG…'), click: cmd('export.svg') },
        { type: 'separator' },
        isMac ? { role: 'close', label: T('Close window') } : { role: 'quit', label: T('Quit') }
      ]
    },
    {
      label: T('Edit'),
      submenu: [
        { label: T('Undo'), accelerator: 'CmdOrCtrl+Z', click: cmd('edit.undo') },
        { label: T('Redo'), accelerator: 'CmdOrCtrl+Shift+Z', click: cmd('edit.redo') },
        { type: 'separator' },
        { label: T('Cut'), accelerator: 'CmdOrCtrl+X', click: cmd('edit.cut') },
        { label: T('Copy'), accelerator: 'CmdOrCtrl+C', click: cmd('edit.copy') },
        // registerAccelerator: false shows the shortcut in the menu without
        // claiming the key. The page therefore sees Ctrl+V itself and raises
        // one ordinary paste event, so there is a single path that decides
        // what to paste rather than two racing to answer first.
        { label: T('Paste'), accelerator: 'CmdOrCtrl+V', registerAccelerator: false, click: cmd('edit.paste') },
        { label: T('Duplicate'), accelerator: 'CmdOrCtrl+D', click: cmd('edit.duplicate') },
        { label: T('Delete'), click: cmd('edit.delete') },
        { type: 'separator' },
        { label: T('Select all'), accelerator: 'CmdOrCtrl+A', click: cmd('edit.selectAll') },
        { label: T('Clear canvas'), click: cmd('edit.clear') }
      ]
    },
    {
      label: T('View'),
      submenu: [
        { label: T('Zoom in'), accelerator: 'CmdOrCtrl+=', click: cmd('view.zoomIn') },
        { label: T('Zoom out'), accelerator: 'CmdOrCtrl+-', click: cmd('view.zoomOut') },
        { label: T('Reset zoom'), accelerator: 'CmdOrCtrl+0', click: cmd('view.zoomReset') },
        { label: T('Fit to board'), accelerator: 'CmdOrCtrl+Shift+F', click: cmd('view.fit') },
        { type: 'separator' },
        { label: T('Format background…'), click: cmd('view.background') },
        { label: T('Toggle ruler'), accelerator: 'CmdOrCtrl+R', click: cmd('view.ruler') },
        { type: 'separator' },
        // F5 is shown here but handled by the page, the same way Paste is: the
        // page also has to hear it while presenting, and a menu that claimed
        // the key would stop it getting there.
        { label: T('Present'), accelerator: 'F5', registerAccelerator: false, click: cmd('view.present') },
        { label: T('Class timer'), click: cmd('timer.open') },
        { label: T('Cover answers again'), click: cmd('curtain.coverAll') },
        { type: 'separator' },
        { label: T('Full screen'), accelerator: process.platform === 'darwin' ? 'Ctrl+Cmd+F' : 'F11', role: 'togglefullscreen' },
        { label: T('Maximise window'), click: () => { if (mainWindow) mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(); } },
        { role: 'toggleDevTools', label: T('Developer tools') }
      ]
    },
    { label: T('Help'), submenu: [ { label: T('Keyboard shortcuts'), click: cmd('help.shortcuts') }, { label: T('About GaussBoard'), click: cmd('help.about') } ] }
  ];
  return Menu.buildFromTemplate(template);
}

/* ------------------------------------------------------------------ *
 *  LibreOffice discovery (best-fidelity Office conversion path)
 * ------------------------------------------------------------------ */
/*
 * The updater, loaded the first time it is needed. A build that somehow went
 * out without it (or without electron-updater) falls back to the download
 * page rather than failing to start.
 */
let updaterInstance;
function updater() {
  if (updaterInstance !== undefined) return updaterInstance;
  try {
    const { createUpdater } = require('./updater.js');
    updaterInstance = createUpdater({ app, net, notePath: path.join(app.getPath('userData'), 'update-note.json') });
  } catch (e) {
    console.warn('updater unavailable:', e && e.message);
    updaterInstance = null;
  }
  return updaterInstance;
}

const { resolveSoffice } = require('./soffice.js');
const { convertWithMsOffice } = require('./msoffice.js');
/*
 * Probed once and remembered: the search touches the filesystem a few dozen
 * times and the answer cannot change while the app is open. Installing
 * LibreOffice under a running GazBoard therefore needs a restart before the
 * app sees it, which is why About reports what was found.
 */
let _soffice; // undefined = not probed, null = absent
function findSoffice() {
  if (_soffice !== undefined) return _soffice;
  _soffice = resolveSoffice();
  if (_soffice) console.log('[import] LibreOffice:', _soffice);
  return _soffice;
}

function runSoffice(bin, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, windowsHide: true });
    let err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('LibreOffice timed out')); }, 120000);
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(err || ('exit ' + code))); });
  });
}

async function convertWithSoffice(filePath) {
  const bin = findSoffice();
  if (!bin) return null;
  const out = await fsp.mkdtemp(path.join(os.tmpdir(), 'gazboard-'));
  const profile = pathToFileURL(path.join(out, 'profile')).toString();
  try {
    await runSoffice(bin, ['--headless', '--norestore', '--invisible', `-env:UserInstallation=${profile}`,
      '--convert-to', 'pdf:writer_pdf_Export', '--outdir', out, filePath], out);
    const pdf = (await fsp.readdir(out)).find((f) => f.toLowerCase().endsWith('.pdf'));
    if (!pdf) return null;
    const buf = await fsp.readFile(path.join(out, pdf));
    return buf;
  } catch (e) {
    console.warn('[import] LibreOffice conversion failed:', e.message);
    return null;
  } finally {
    fsp.rm(out, { recursive: true, force: true }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ *
 *  Fallback conversion: hidden window renders the file to HTML
 *  (mammoth for .docx, built-in OOXML reader for .pptx) then printToPDF
 * ------------------------------------------------------------------ */
function convertWithHiddenWindow(filePath, kind, { finalLook = true } = {}) {
  return new Promise((resolve, reject) => {
    const token = 'cv' + Date.now() + Math.random().toString(36).slice(2);
    const win = new BrowserWindow({
      show: false, width: 1280, height: 900,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, offscreen: false }
    });
    trustedConversionFiles.set(win.webContents, path.resolve(filePath));
    let settled = false;
    let convTimer = null;
    const done = (fn, v) => { if (settled) return; settled = true; if (convTimer) { clearTimeout(convTimer); convTimer = null; } trustedConversionFiles.delete(win.webContents); ipcMain.removeListener('convert:ready', onReady); ipcMain.removeListener('convert:error', onError); try { win.destroy(); } catch {} fn(v); };
    const onReady = async (event, msg) => {
      if (event.sender !== win.webContents || !msg || msg.token !== token) return;
      try {
        const pdf = await win.webContents.printToPDF({
          printBackground: true, margins: { marginType: 'none' },
          // Electron's printToPDF takes a custom page size in INCHES
          pageSize: { width: msg.widthMm / 25.4, height: msg.heightMm / 25.4 }
        });
        done(resolve, pdf);
      } catch (e) { done(reject, e); }
    };
    const onError = (event, msg) => { if (event.sender === win.webContents && msg && msg.token === token) done(reject, new Error(msg.message)); };
    ipcMain.on('convert:ready', onReady);
    ipcMain.on('convert:error', onError);
    convTimer = setTimeout(() => done(reject, new Error('Conversion timed out')), 120000);
    const q = new URLSearchParams({ token, kind, file: filePath, finalLook: finalLook ? '1' : '0' });
    win.loadURL('app://board/convert.html?' + q.toString());
  });
}

/* ------------------------------------------------------------------ *
 *  Exporting the board to PDF
 *
 *  The renderer builds one HTML page per sheet (each holding a bitmap of
 *  that sheet, rendered by the same canvas renderer that draws the board,
 *  so what you print is exactly what you saw). We load it in a hidden
 *  window and let Chromium print it at the requested paper size.
 * ------------------------------------------------------------------ */
function printHtmlToPdf(html, { widthIn, heightIn, landscape = false }) {
  return new Promise(async (resolve, reject) => {
    let dir = null, win = null;
    const cleanup = () => {
      try { if (win && !win.isDestroyed()) win.destroy(); } catch {}
      if (dir) fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    };
    const timer = setTimeout(() => { cleanup(); reject(new Error('PDF export timed out')); }, 180000);
    try {
      dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gazboard-pdf-'));
      const file = path.join(dir, 'sheet.html');
      await fsp.writeFile(file, html, 'utf8');
      win = new BrowserWindow({
        show: false, width: 1200, height: 900,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, offscreen: false }
      });
      await win.loadURL(pathToFileURL(file).toString());
      // give the embedded bitmaps a moment to decode before printing
      await win.webContents.executeJavaScript(
        'new Promise(r => { const go = () => requestAnimationFrame(() => requestAnimationFrame(r));' +
        ' if (document.fonts && document.fonts.ready) document.fonts.ready.then(go); else go(); })', true);
      const pdf = await win.webContents.printToPDF({
        printBackground: true,
        margins: { marginType: 'none' },
        landscape: false,          // the page size below is already oriented
        pageSize: { width: widthIn, height: heightIn }   // Electron wants INCHES
      });
      clearTimeout(timer);
      cleanup();
      resolve(pdf);
    } catch (e) {
      clearTimeout(timer);
      cleanup();
      reject(e);
    }
  });
}

/* ------------------------------------------------------------------ *
 *  LAN sync
 *
 *  Off unless switched on. Nothing below runs, binds a port or sends a packet
 *  until the renderer asks it to, so an installed copy whose owner never visits
 *  Settings behaves exactly as it did before any of this existed.
 * ------------------------------------------------------------------ */
let syncService = null;

/**
 * Boards waiting on an answer from the window, by ticket.
 *
 * This used to register an ipcMain handler per ticket and remove it when the
 * question was settled, which had one bad edge. A question that timed out took
 * its channel away with it - so answering a dialog somebody had left on screen
 * for five minutes invoked a channel that no longer existed, which Electron
 * logs as an error and the renderer sees as a rejection. Nobody was at fault
 * there; a person took their time, which is allowed.
 *
 * One permanent handler and a map has no such edge: a ticket nobody is waiting
 * for is answered with `false` and forgotten, quietly, and the caller can tell
 * the person that the sender has already given up.
 */
const asking = new Map();

/**
 * Answer a pending question, once.
 * @returns {boolean} false when nothing was waiting - already answered, timed
 *   out, or from a build that never asked. Never an error.
 */
function settleAsk(ticket, outcome) {
  const entry = asking.get(ticket);
  if (!entry) return false;
  asking.delete(ticket);
  clearTimeout(entry.timer);
  entry.resolve(outcome);
  return true;
}

/** Everyone still waiting is declined. What stopping and quitting both mean. */
function declineAllPending() {
  for (const ticket of [...asking.keys()]) settleAsk(ticket, null);
}

function sync() {
  if (syncService) return syncService;
  const { createSyncService } = require('./sync/desktop.js');
  syncService = createSyncService({
    userDataDir: app.getPath('userData'),
    onPeers: (peers) => send('sync:peers', peers),
    onReceiving: (info) => send('sync:receiving', info),
    // A board that has arrived is a question for the person, not a decision for
    // the main process. This hands it to the window and waits for an answer;
    // no window, no answer, and the transfer is declined.
    askAboutBoard: ({ board, from }) => new Promise((resolve) => {
      if (!mainWindow || mainWindow.isDestroyed()) { resolve(null); return; }
      const ticket = 'ask' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      // A dialog nobody answers must not hold the sending machine for ever.
      const timer = setTimeout(() => settleAsk(ticket, null), 5 * 60 * 1000);
      asking.set(ticket, { resolve, timer });
      try { send('sync:incoming', { ticket, board, from }); }
      catch { settleAsk(ticket, null); }
    })
  });
  return syncService;
}

/* ------------------------------------------------------------------ *
 *  IPC
 * ------------------------------------------------------------------ */
function ipc() {
  // the page, as it starts: what it is opening (shown in the starting-up window), then that it is done
  ipcMain.on('app:startupStep', (event, text) => { if (!isTrustedRenderer(event)) return; startupMark('page: ' + String(text || '').slice(0, 120)); splashStatus(text); });
  ipcMain.on('app:startupDone', (event, info) => {
    if (!isTrustedRenderer(event)) return;
    startupMark('board on screen');
    if (revealMainWindow) revealMainWindow();
    const o = info && typeof info === 'object' ? info : {};
    writeStartupTimes({ 'page timings (ms since the page began)': JSON.stringify(o.page || {}) });
  });
  handleIpc('app:info', async () => ({
    version: app.getVersion(), platform: process.platform,
    electron: process.versions.electron, chrome: process.versions.chrome, boardsDir: dataDir(),
    storage: await storageInfo(),
    libreoffice: _soffice === undefined ? null : !!_soffice, sofficePath: _soffice || null, libreofficeKnown: _soffice !== undefined,
    userData: app.getPath('userData'),
    // the suite drives the app headlessly; it must never be stopped by a
    // consent dialog, and it must never reach the network
    smoke: process.argv.includes('--smoke'),
    // A .gazboard was double-clicked: the renderer must not open anything of
    // its own choosing, or its guess will land on top of what was asked for.
    // Answered from the main process because it knows before the window exists,
    // which is the only way to settle this without a race.
    pendingBoardFile: openedFromFile
  }));

  handleIpc('storage:get', () => storageInfo({ count: true }));
  handleIpc('storage:choose', async () => {
    // open where the boards are now (or were, when that folder has gone missing), as other apps do;
    // the usual place inside the app's own data is no help to anyone, so that one keeps the system's start
    const r = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose where GaussBoard saves boards', properties: ['openDirectory', 'createDirectory'],
      defaultPath: pickerStart(activeDataDir || (storageFallback ? storedStorageLocation?.boardsDir : null))
    });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    return checkPickedFolder(r.filePaths[0]);
  });
  handleIpc('storage:apply', async (_e, opts = {}) =>
    applyStorageLocation(opts.path, opts.mode));
  handleIpc('storage:reset', async (_e, opts = {}) =>
    applyStorageLocation(defaultDataDir(), opts.mode, true));
  handleIpc('storage:delete-old', async (_e, token) => trashOldStorageCopies(token));
  /*
   * The My boards folders, kept beside the boards in a chosen folder so they
   * travel with them (see catalogueOf in src/js/core/folders.js). Only ever
   * the one file, only in a chosen folder - the usual place keeps them in
   * settings exactly as before - and only when it reads as a catalogue.
   */
  const catalogueFile = () => (activeDataDir ? path.join(dataDir(), 'folders.json') : null);
  handleIpc('storage:catalogue:read', async () => {
    const file = catalogueFile();
    if (!file) return null;
    try {
      const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
      return raw && typeof raw === 'object' && !Array.isArray(raw) && Array.isArray(raw.folders) ? raw : null;
    } catch { return null; }
  });
  handleIpc('storage:catalogue:write', async (_e, json) => {
    const file = catalogueFile();
    if (!file || typeof json !== 'string' || json.length > 4 * 1024 * 1024) return false;
    try {
      const raw = JSON.parse(json);
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.folders)) return false;
      await withStorageWrite(async () => { await ensureDataDir(); await writeAtomic(file, json); });
      return true;
    } catch { return false; }
  });
  handleIpc('storage:flush-ack', (_e, ticket, ok = true) => {
    const finish = storageFlushes.get(ticket);
    if (!finish) return false;
    storageFlushes.delete(ticket);
    finish(ok !== false);
    return true;
  });

  handleIpc('fs:readFile', async (_e, p) => { const b = await fsp.readFile(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });

  handleIpc('dialog:open', async (_e, opts) => {
    const r = await dialog.showOpenDialog(mainWindow, opts || {});
    return r.canceled ? [] : r.filePaths;
  });

  handleIpc('dialog:save', async (_e, opts) => {
    const r = await dialog.showSaveDialog(mainWindow, opts || {});
    return r.canceled ? null : r.filePath;
  });

  handleIpc('fs:writeFile', async (_e, { filePath, data }) => {
    await fsp.writeFile(filePath, Buffer.from(data));
    return true;
  });

  handleIpc('shell:showItem', (_e, p) => { shell.showItemInFolder(p); });

  /*
   * Open the boards folder itself, with the boards in it.
   *
   * showItemInFolder was the wrong call here. It opens the folder CONTAINING
   * what you name and highlights it, so asking for the boards folder opened
   * its parent with the boards folder sitting there selected - one click short
   * of what the button says, and confusing enough that people assumed their
   * boards were missing.
   *
   * The path is built here rather than sent in from the window, so it is the
   * same one the app actually saves to, joined the way this operating system
   * joins paths - a renderer gluing on '/boards' was near enough on Windows
   * and not something to keep relying on.
   */
  handleIpc('shell:openBoards', async () => {
    const dir = dataDir();
    try { await fsp.mkdir(dir, { recursive: true }); } catch { /* it is there, or it cannot be */ }
    const err = await shell.openPath(dir);
    // openPath answers with an empty string on success and a reason on failure.
    if (err) { shell.showItemInFolder(dir); return false; }
    return true;
  });
  handleIpc('cas:evalSympy', async (_event, payload) => casSympy.evalSympy(payload || {}));
  handleIpc('ecosystem:services', () => getEcosystemServices());
  handleIpc('spice:status', () => spiceBridge.getSpiceRuntimeStatus());
  handleIpc('spice:launchTina', async (_event, payload) => spiceBridge.launchTinaTi(payload || {}));
  handleIpc('ecosystem:health', async () => triarchyBridge.checkEcosystemHealth());
  handleIpc('rag:ingestEvent', async (_event, payload) => ragBridge.postRagIngestEvent(payload || {}));
  handleIpc('rag:search', async (_event, payload) => ragBridge.searchRagEcosystem(payload || {}));
  handleIpc('rag:transcribe', async (_event, payload) => ragBridge.requestAudioTranscription(payload || {}));
  handleIpc('deeptutor:send', async (_event, payload) => ragBridge.sendToDeepTutor(payload || {}));
  handleIpc('media:findSiblingSubtitle', async (_event, filePath) => mediaBridge.findSiblingSubtitle(filePath));
  handleIpc('media:remuxToMp4', async (_event, filePath) => mediaBridge.remuxToMp4(filePath));
  handleIpc('obsidian:syncFile', async (_event, payload) => triarchyBridge.syncToObsidianVault(payload || {}));
  handleIpc('obsidian:getContext', async () => triarchyBridge.getObsidianLiveContext());
  handleIpc('obsidian:appendNote', async (_event, payload) => triarchyBridge.appendObsidianLiveNote(payload || {}));
  handleIpc('diagram:openInMermaidManager', async (event, payload) => {
    return mermaidBridge.openInMermaidManager({
      id: payload?.id,
      code: payload?.code,
      shellOpenPath: (p) => shell.openPath(p),
      onUpdated: (msg) => { if (!event.sender.isDestroyed()) event.sender.send('diagram:updated', msg); }
    });
  });
  handleIpc('shell:openCommonLibraries', async () => {
    const dir = resolveCommonLibrariesDir();
    try { await fsp.mkdir(dir, { recursive: true }); } catch { /* it is there, or it cannot be */ }
    const err = await shell.openPath(dir);
    if (err) { shell.showItemInFolder(dir); return false; }
    return true;
  });
  handleIpc('libraries:manifest', async () => libraryManager.loadMergedManifest(SRC));
  handleIpc('libraries:check', async () => libraryManager.checkLibraryAvailability(SRC));
  handleIpc('libraries:download', async (event, ids = []) => libraryManager.downloadLibraries(SRC, ids, (progress) => {
    if (!event.sender.isDestroyed()) event.sender.send('libraries:downloadProgress', progress);
  }));
  handleIpc('window:new', async (event, opts = {}) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    const bounds = senderWin ? senderWin.getBounds() : { x: 100, y: 100, width: 1280, height: 800 };
    const newWin = createWhiteboardWindow({
      x: (bounds.x || 100) + 40,
      y: (bounds.y || 100) + 40,
      width: bounds.width || 1280,
      height: bounds.height || 800,
      boardId: opts.boardId || null
    });
    return { ok: true, windowId: newWin.id };
  });
  handleIpc('window:claimLease', (event) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (senderWin && !senderWin.isDestroyed()) {
      setEditorLease(senderWin);
      return { ok: true, isEditor: true };
    }
    return { ok: false };
  });
  handleIpc('window:getLeaseState', (event) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    const windowCount = whiteboardWindows.size;
    const isEditor = (windowCount <= 1) || (activeEditorWin === senderWin);
    return { isEditor, windowCount, windowId: senderWin ? senderWin.id : null };
  });
  handleIpc('shell:openExternal', async (_e, url) => {
    // only ever our own releases page - never an arbitrary URL from the board
    if (!isReleaseUrl(url, RELEASES_URL)) return false;
    await shell.openExternal(url);
    return true;
  });

  /**
   * Ask GitHub what the newest release is.
   *
   * The only network call the app ever makes, and it happens solely because
   * the user said yes to it. Nothing is sent: no board data, no identifier,
   * not even a query string - it is a plain GET of a public endpoint, and
   * GitHub sees what any web request shows it. The answer is a version string
   * and a URL; deciding what to do with them belongs to the renderer.
   */
  handleIpc('updates:check', async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const endpoint = process.env.GAZBOARD_UPDATE_API || UPDATE_API;
      const res = await net.fetch(endpoint, {
        signal: ctl.signal,
        headers: { 'User-Agent': `GazBoard/${app.getVersion()}`, Accept: 'application/vnd.github+json' }
      });
      if (!res.ok) return { ok: false, error: `GitHub replied ${res.status}` };
      const j = newestRelease(await res.json());
      if (!j || typeof j.tag_name !== 'string') return { ok: false, error: 'Unexpected reply from GitHub' };
      return {
        ok: true,
        version: j.tag_name.replace(/^v/i, ''),
        name: typeof j.name === 'string' ? j.name : j.tag_name,
        url: RELEASES_URL + '/tag/' + encodeURIComponent(j.tag_name),
        prerelease: !!j.prerelease
      };
    } catch (e) {
      // offline, blocked, rate-limited or timed out - all the same to the caller
      return { ok: false, error: e.name === 'AbortError' ? 'The check timed out' : 'No connection' };
    } finally {
      clearTimeout(timer);
    }
  });

  /*
   * Download-and-install (updater.js). Like the check above, nothing here
   * runs unless the person presses the button: download fetches the version
   * the check found, install puts it in place on a restart.
   */
  handleIpc('updates:mode', async () => {
    const u = updater();
    return u ? u.mode() : { mode: 'page', reason: 'unavailable' };
  });
  handleIpc('updates:download', async (e, version) => {
    const u = updater();
    if (!u) return { ok: false, error: 'The updater is not part of this build' };
    let last = 0;
    return u.download(String(version || ''), (frac, got, total) => {
      const now = Date.now();
      if (now - last < 120 && frac < 1) return;      // a few updates a second is plenty for a bar
      last = now;
      try { e.sender.send('updates:progress', { frac, got, total }); } catch { /* window gone */ }
    });
  });
  handleIpc('updates:install', async (_e, opts) => {
    const u = updater();
    return u ? u.install({ now: !(opts && opts.now === false) }) : { ok: false, error: 'The updater is not part of this build' };
  });
  handleIpc('updates:note', async () => {
    const u = updater();
    return u ? u.takeNote() : null;
  });

  handleIpc('safety:get', () => safetyInfo());
  handleIpc('safety:choose', async () => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose where GaussBoard keeps safety copies', properties: ['openDirectory', 'createDirectory'], defaultPath: safetyDir()
    });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    return moveSafetyCopies(r.filePaths[0]);
  });
  handleIpc('safety:apply', (_e, dir) => withStorageWrite(() => moveSafetyCopies(dir)));
  handleIpc('safety:reset', () => withStorageWrite(() => moveSafetyCopies(null, true)));
  handleIpc('safety:setOff', (_e, off) => withStorageWrite(() => setSafetyOff(off)));
  handleIpc('safety:backfill', () => { backfillSafetyCopies().catch(() => {}); return { started: true }; });
  handleIpc('safety:busy', () => safetyBackfilling);
  handleIpc('safety:open', async () => { const d = safetyDir(); await fsp.mkdir(d, { recursive: true }).catch(() => {}); return shell.openPath(d); });

  /* --- board persistence --- */
  handleIpc('boards:list', async () => {
    await ensureDataDir();
    const dir = dataDir();
    const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json'));
    const index = await boardIndex(dir);
    const seen = new Set(files);
    let changed = false;
    const out = [];
    const one = async (f) => {
      try {
        const st = await fsp.stat(path.join(dir, f));
        const was = index[f];
        if (was && was.mtime === st.mtimeMs && was.size === st.size) {
          if (was.meta) out.push({ ...was.meta, modified: st.mtimeMs });
          return;
        }
        const raw = JSON.parse(await fsp.readFile(path.join(dir, f), 'utf8'));
        changed = true;
        if (!StorageLocation.isBoardFile(raw)) { index[f] = { mtime: st.mtimeMs, size: st.size, meta: null }; return; }
        const meta = {
          id: raw.id || path.basename(f, '.json'),
          name: raw.name || raw.title || 'Untitled board',
          objects: (raw.objects || []).length,
          thumb: raw.thumb || null,
          origin: raw.origin || null,
          properties: raw.properties || null,
          tags: raw.tags || raw.properties?.tags || null,
          aliases: raw.aliases || raw.properties?.aliases || null
        };
        index[f] = { mtime: st.mtimeMs, size: st.size, meta };
        out.push({ ...meta, modified: st.mtimeMs });
      } catch {
        try {
          const st = await fsp.stat(path.join(dir, f));
          const was = index[f];
          if (st && was && was.meta) out.push({ ...was.meta, modified: st.mtimeMs, damaged: true });
        } catch {}
      }
    };
    for (let i = 0; i < files.length; i += 6) await Promise.all(files.slice(i, i + 6).map(one));
    for (const f of Object.keys(index)) if (!seen.has(f)) { delete index[f]; changed = true; }
    if (changed) saveBoardIndex(dir, index);
    return out.sort((a, b) => b.modified - a.modified);
  });
  const safeBoardId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 200
    && !/[\\/:*?"<>|\u0000-\u001f]/.test(id) && !id.startsWith('.') && id.trim() === id;
  handleIpc('boards:check', async (_e, id) => {
    if (!safeBoardId(id)) return { state: 'missing', safety: null };
    let state = 'ok';
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(dataDir(), id + '.json'), 'utf8'));
      if (!StorageLocation.isBoardFile(raw)) state = 'damaged';
    } catch (e) {
      state = e?.code === 'ENOENT' ? 'missing' : (e instanceof SyntaxError ? 'damaged' : 'unreadable');
    }
    let safety = null;
    try { safety = (await fsp.stat(path.join(safetyDir(), id + '.json'))).mtimeMs; } catch {}
    return { state, safety };
  });
  handleIpc('boards:loadSafety', async (_e, id) => {
    if (!safeBoardId(id)) return null;
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(safetyDir(), id + '.json'), 'utf8'));
      return StorageLocation.isBoardFile(raw) ? raw : null;
    } catch { return null; }
  });
  handleIpc('boards:load', async (_e, id) => {
    await ensureDataDir();
    if (!safeBoardId(id)) return null;
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(dataDir(), id + '.json'), 'utf8'));
      if (!StorageLocation.isBoardFile(raw)) return null;
      keepOpenedBoard(dataDir(), id);
      return raw;
    } catch { return null; }
  });
  async function saveBoardFile(event, id, write, moveLast) {
    await ensureDataDir();
    if (!safeBoardId(id)) return false;
    const dir = dataDir();
    if (boardIndexes.has(dir)) delete boardIndexes.get(dir)[id + '.json'];
    await takeSafetyCopy(dir, id);
    await Promise.all([
      write(path.join(dir, id + '.json')),
      moveLast ? setLastBoard(id, dir) : Promise.resolve()
    ]);
    for (const w of whiteboardWindows) {
      if (!w.isDestroyed() && w.webContents && w.webContents !== event.sender) {
        w.webContents.send('board:externalUpdate', { id });
      }
    }
    return true;
  }
  handleIpc('boards:save', async (event, payload) => withStorageWrite(async () => {
    // The renderer sends { id, json }. An older shape - the board object itself -
    // is still accepted so nothing breaks if the two sides are ever out of step.
    const board = (payload && typeof payload.json === 'string')
      ? { id: payload.id, json: payload.json }
      : { id: payload.id, json: JSON.stringify(payload) };
    const moveLast = !(payload && payload.setLast === false);
    return saveBoardFile(event, board.id, (file) => writeAtomic(file, board.json), moveLast);
  }));
  const partSaves = new Map();
  const PART_LIMIT = 1 << 29;
  const dropStaleParts = () => { const now = Date.now(); for (const [k, v] of partSaves) if (now - v.at > 120000) partSaves.delete(k); };
  handleIpc('boards:savePart', (_e, token, text) => {
    if (typeof token !== 'string' || !token || token.length > 80 || typeof text !== 'string') return false;
    dropStaleParts();
    let job = partSaves.get(token);
    if (!job) {
      if (partSaves.size >= 8) return false;
      job = { parts: [], chars: 0, at: Date.now() };
      partSaves.set(token, job);
    }
    if (job.chars + text.length > PART_LIMIT) { partSaves.delete(token); return false; }
    job.parts.push(text); job.chars += text.length; job.at = Date.now();
    return true;
  });
  handleIpc('boards:saveParts', async (event, payload) => {
    const token = payload && payload.token;
    const job = typeof token === 'string' ? partSaves.get(token) : null;
    partSaves.delete(token);
    if (!job || !payload || job.parts.length !== payload.count || !payload.id) return false;
    const moveLast = payload.setLast !== false;
    return withStorageWrite(() => saveBoardFile(event, payload.id, (file) => writeAtomicParts(file, job.parts), moveLast));
  });
  /**
   * Store one picture and return the name the board should remember. Returns
   * null if it cannot - the caller then keeps the picture inline, exactly as
   * before, so a failure here can never lose an image.
   */
  handleIpc('assets:put', async (_e, dataUrl) => withStorageWrite(async () => {
    try {
      const d = decodeDataUrl(dataUrl);
      if (!d || !d.buf.length) return null;
      const ext = ASSET_EXT[d.mime] || 'bin';
      const id = crypto.createHash('sha256').update(d.buf).digest('hex') + '.' + ext;
      await fsp.mkdir(assetsDir(), { recursive: true });
      const file = path.join(assetsDir(), id);
      // already stored: the name IS the contents, so there is nothing to do
      try { await fsp.access(file); return { id }; } catch { /* first time */ }
      await writeAtomic(file, d.buf);
      if (!safetyOff()) setTimeout(() => { spareMedia(id).catch(() => {}); }, process.argv.includes('--smoke') ? 50 : 5000);
      return { id };
    } catch { return null; }
  }));

  /** Read one picture back as a data: URL, auto-healing from safety copy if missing/corrupt (cached SHA-256). */
  handleIpc('assets:get', async (_e, id) => {
    if (!ASSET_NAME.test(String(id || ''))) return null;
    const file = path.join(assetsDir(), id);
    let buf = null, ok = false;
    try {
      const st = await fsp.stat(file);
      buf = await fsp.readFile(file);
      const cached = assetHashCache.get(file);
      if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && cached.ok) {
        ok = true;
      } else {
        ok = await bytesMatchName(buf, id);
        setBoundedMap(assetHashCache, file, { mtimeMs: st.mtimeMs, size: st.size, ok }, ASSET_HASH_CACHE_MAX);
      }
    } catch { buf = null; ok = false; }
    if (!safetyOff() && (!buf || !ok)) {
      const spare = await mediaFromSpare(id).catch(() => null);
      if (spare) { buf = spare; ok = true; }
    }
    if (!buf || !ok) return null;
    const mime = ASSET_MIME[String(id).split('.').pop()] || 'application/octet-stream';
    return 'data:' + mime + ';base64,' + buf.toString('base64');
  });

  /** Which of these are already stored. Used to avoid sending bytes needlessly. */
  handleIpc('assets:have', async (_e, ids) => {
    const out = {};
    for (const id of Array.isArray(ids) ? ids : []) {
      if (!ASSET_NAME.test(String(id || ''))) { out[id] = false; continue; }
      try { await fsp.access(path.join(assetsDir(), id)); out[id] = true; } catch { out[id] = false; }
    }
    return out;
  });

  const activeRecordings = new Map();
  const abortRecording = (safeId) => {
    const entry = activeRecordings.get(safeId);
    if (!entry) return;
    activeRecordings.delete(safeId);
    try { entry.ws.destroy(); } catch {}
    fsp.rm(entry.tmpFile, { force: true }).catch(() => {});
  };
  app.on('will-quit', () => { for (const id of [...activeRecordings.keys()]) abortRecording(id); });

  handleIpc('recording:start', async (event, sessionId) => {
    const safeId = String(sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return false;
    abortRecording(safeId);
    const tmpFile = path.join(app.getPath('userData'), 'temp', `${safeId}.tmp`);
    await fsp.mkdir(path.dirname(tmpFile), { recursive: true });
    const ws = fs.createWriteStream(tmpFile);
    const entry = { ws, tmpFile, error: null, sender: event.sender };
    ws.on('error', (err) => {
      entry.error = err;
      activeRecordings.delete(safeId);
      fsp.rm(tmpFile, { force: true }).catch(() => {});
    });
    event.sender.once('destroyed', () => abortRecording(safeId));
    activeRecordings.set(safeId, entry);
    return true;
  });

  handleIpc('recording:appendChunk', async (_e, { sessionId, chunk }) => {
    const safeId = String(sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const entry = activeRecordings.get(safeId);
    if (!entry || entry.error) return false;
    if (chunk) {
      const ok = entry.ws.write(Buffer.from(chunk));
      if (!ok) {
        await new Promise((resolve) => {
          const done = () => { entry.ws.off('drain', done); entry.ws.off('error', done); entry.ws.off('close', done); resolve(); };
          entry.ws.once('drain', done); entry.ws.once('error', done); entry.ws.once('close', done);
        });
      }
      if (entry.error) return false;
    }
    return true;
  });

  handleIpc('recording:finish', async (_e, { sessionId, durationMs }) => withStorageWrite(async () => {
    const safeId = String(sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const entry = activeRecordings.get(safeId);
    if (!entry) return null;
    activeRecordings.delete(safeId);
    if (entry.error) {
      await fsp.rm(entry.tmpFile, { force: true }).catch(() => {});
      return null;
    }
    await new Promise((resolve, reject) => {
      entry.ws.once('error', reject);
      entry.ws.end(resolve);
    });

    const buf = await fsp.readFile(entry.tmpFile);
    const hash = crypto.createHash('sha256').update(buf).digest('hex') + '.webm';
    const dest = path.join(assetsDir(), hash);
    await fsp.mkdir(assetsDir(), { recursive: true });
    await fsp.rename(entry.tmpFile, dest).catch(async () => {
      const stageTmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
      await fsp.copyFile(entry.tmpFile, stageTmp);
      await fsp.rename(stageTmp, dest);
      await fsp.unlink(entry.tmpFile).catch(() => {});
    });
    return { assetId: hash, durationMs };
  }));

  handleIpc('recording:readAsset', async (_e, assetId) => {
    if (!ASSET_NAME.test(String(assetId || ''))) return null;
    try {
      const buf = await fsp.readFile(path.join(assetsDir(), assetId));
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    } catch { return null; }
  });

  handleIpc('assets:putBinaryDirect', async (_e, { assetId, buffer }) => withStorageWrite(async () => {
    if (!ASSET_NAME.test(String(assetId || ''))) return false;
    const dest = path.join(assetsDir(), assetId);
    await fsp.mkdir(assetsDir(), { recursive: true });
    await writeAtomic(dest, Buffer.from(buffer));
    return true;
  }));

  /* --- LAN sync. Every one of these is inert until sync:start is called. --- */
  handleIpc('sync:state', () => (syncService ? syncService.state() : {
    running: false, deviceName: '', deviceId: '', port: 0, unusualPort: false,
    expectedPort: 0, error: null, peers: [], paired: []
  }));
  handleIpc('sync:start', () => sync().start());
  handleIpc('sync:stop', async () => {
    // Switching sharing off with a question still on screen would leave the
    // sender holding a socket open on an answer that can no longer come.
    declineAllPending();
    return syncService ? syncService.stop() : null;
  });
  /**
   * The renderer's answer to "somebody is sending you a board".
   *
   * One channel for every question, rather than one per question - see the
   * note on `asking`. Returns false when nothing was waiting, which is a
   * normal outcome rather than a fault, so it is reported rather than thrown.
   */
  handleIpc('sync:answer', (_e, msg) => {
    const { ticket, outcome } = msg || {};
    return settleAsk(ticket, outcome || null);
  });
  handleIpc('sync:setName', (_e, name) => sync().setDeviceName(name));
  handleIpc('sync:beginPairing', (_e, opts) => sync().beginPairing(opts || {}));
  handleIpc('sync:cancelPairing', () => { sync().cancelPairing(); return true; });
  handleIpc('sync:pairWith', async (_e, { peer, code }) => {
    try { return { ok: true, device: await sync().pairWith(peer, code) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handleIpc('sync:send', async (_e, { peer, board }) => {
    /*
     * A board of imported pages is tens of megabytes on the wire, and on
     * classroom wifi that is a real wait. Reporting bytes as they go is the
     * difference between "it is working" and "it has hung" - and the two look
     * identical without it.
     */
    let last = 0;
    const onProgress = (sent, total) => {
      // Throttled: a 40 MB board is 160 chunks, and the window does not need
      // every one of them.
      const now = Date.now();
      if (sent < total && now - last < 120) return;
      last = now;
      try { send('sync:sendProgress', { sent, total }); } catch {}
    };
    try { return { ok: true, result: await sync().send(peer, board, onProgress) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handleIpc('sync:addByAddress', async (_e, address) => {
    try { return { ok: true, peer: await sync().addByAddress(address) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  // Resolves to whether the other machine was actually told. Forgetting here
  // has happened either way by the time this returns.
  handleIpc('sync:stillPaired', async (_e, peer) => {
    try { return await sync().stillPaired(peer); } catch { return null; }
  });
  handleIpc('sync:unpair', async (_e, deviceId) => {
    try { return { ok: true, told: await sync().unpair(deviceId) }; }
    catch (e) { return { ok: true, told: false, error: e.message }; }
  });
  handleIpc('sync:endSession', () => sync().endSession());

  /*
   * The firewall. Reading is free and quiet; the other two raise a UAC prompt
   * and therefore only ever run because somebody pressed a button. Loaded on
   * demand so a machine that never shares a board never loads it at all.
   */
  const firewall = () => require('./sync/firewall.js');
  handleIpc('sync:firewall:check', async () => {
    try { return await firewall().inspect(); }
    catch (e) { return { supported: false, state: 'unknown', detail: e.message }; }
  });
  handleIpc('sync:firewall:repair', async () => {
    try { return await firewall().repair(); }
    catch (e) { return { ok: false, reason: 'failed', detail: e.message }; }
  });
  handleIpc('sync:firewall:remove', async () => {
    try { return await firewall().remove(); }
    catch (e) { return { ok: false, reason: 'failed', detail: e.message }; }
  });
  /*
   * The commands for THIS machine: PowerShell on Windows, socketfilterfw on
   * macOS, ufw or firewall-cmd on Linux depending on which one is actually in
   * charge there. Handing somebody the wrong platform's commands would be
   * worse than handing them none, so which firewall is running is looked up
   * first rather than assumed.
   */
  handleIpc('sync:firewall:commands', async () => {
    try {
      const fw = firewall();
      if (!fw.supported()) return [];
      const info = await fw.inspect();
      return fw.manualCommands(process.execPath, process.platform, info && info.tool);
    } catch { return []; }
  });

  handleIpc('boards:last', () => getLastBoard());
  // idempotent, and safe to call any time: it only ever copies files that are missing
  handleIpc('boards:migrate', () => migrateLegacyData());
  handleIpc('boards:setLast', (_e, id) => setLastBoard(id));

  /**
   * The board to open on launch: the one that was last open, or failing that
   * the most recently touched one. Falling back to a blank canvas while the
   * user's work sits on disk is the one thing this must never do.
   */
  handleIpc('boards:resume', async (_e, opts) => {
    const asText = !!(opts && opts.asText);
    await ensureDataDir();
    const read = async (id) => {
      try {
        const raw = JSON.parse(await fsp.readFile(path.join(dataDir(), id + '.json'), 'utf8'));
        return StorageLocation.isBoardFile(raw) ? raw : null;
      } catch { return null; }
    };
    const wanted = await getLastBoard();
    if (wanted) {
      let doc = null, text = null;
      const asked = startupSteps.length && !startupSteps.some(([w]) => w === 'page asked for the last board');
      if (asked) startupMark('page asked for the last board');
      text = await takeEarlyRead(dataDir(), wanted);
      if (text === null && /^[^\\/:*?"<>|\u0000-\u001f.][^\\/:*?"<>|\u0000-\u001f]*$/.test(wanted)) {
        try { text = await fsp.readFile(path.join(dataDir(), wanted + '.json'), 'utf8'); } catch { text = null; }
      }
      if (text !== null) { try { const raw = JSON.parse(text); if (StorageLocation.isBoardFile(raw)) doc = raw; } catch { doc = null; } }
      if (asked) startupMark('last board ready to hand over');
      if (doc) {
        keepOpenedBoard(dataDir(), wanted);
        return asText ? { json: text, reason: 'pointer' } : { board: doc, reason: 'pointer' };
      }
    }
    // pointer missing or stale - fall back to the newest board that has anything in it
    const files = (await fsp.readdir(dataDir())).filter((f) => f.endsWith('.json'));
    const stats = [];
    for (const f of files) {
      try {
        const st = await fsp.stat(path.join(dataDir(), f));
        stats.push({ id: path.basename(f, '.json'), mtime: st.mtimeMs });
      } catch {}
    }
    stats.sort((a, b) => b.mtime - a.mtime);
    for (const c of stats) {
      const doc = await read(c.id);
      if (doc && (doc.objects || []).length) return { board: doc, reason: 'newest' };
    }
    for (const c of stats) {                     // nothing with content: take the newest empty one
      const doc = await read(c.id);
      if (doc) return { board: doc, reason: 'empty' };
    }
    return { board: null, reason: 'none' };
  });
  handleIpc('boards:delete', (_e, id) => withStorageWrite(async () => {
    let ok = false;
    const file = path.join(dataDir(), String(id) + '.json');
    let isBoard = false;
    try { isBoard = safeBoardId(id) && StorageLocation.isBoardFile(JSON.parse(await fsp.readFile(file, 'utf8'))); } catch {}
    if (isBoard) { try { await fsp.unlink(file); ok = true; } catch { ok = false; } }
    if (ok) await fsp.rm(path.join(safetyDir(), String(id) + '.json'), { force: true }).catch(() => {});
    try { if (await getLastBoard() === id) await setLastBoard(null); } catch {}
    return ok;
  }));

  /* --- document import: anything -> PDF bytes --- */
  handleIpc('export:pdf', async (_e, { html, widthIn, heightIn }) => {
    try {
      const pdf = await printHtmlToPdf(html, { widthIn, heightIn });
      return { ok: true, data: pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) };
    } catch (e) {
      console.warn('[export] PDF failed:', e.message);
      return { ok: false, error: e.message };
    }
  });

  handleIpc('ink:recognize', async (_e, request) => {
    try { return await readHandwriting(request || {}); }
    catch (e) { return { ok: false, code: 'failed', error: e.message }; }
  });

  handleIpc('import:toPdf', async (_e, filePath, opts = {}) => {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.pdf') {
      const b = await fsp.readFile(filePath);
      return { ok: true, engine: 'native', data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), name: path.basename(filePath) };
    }
    const office = ['.doc', '.docx', '.rtf', '.odt', '.ppt', '.pptx', '.odp', '.xls', '.xlsx', '.ods', '.txt'];
    if (!office.includes(ext)) return { ok: false, error: 'Unsupported file type: ' + ext };

    /*
     * A deck whose blank video stills or empty GIF frames were fixed up by the
     * page arrives as bytes: it is written next to nothing of the person's,
     * under the same name (converters title the pages after it), converted,
     * and thrown away. The original file is never touched.
     */
    let source = filePath, scratch = null;
    if (opts.bytes && opts.bytes.byteLength) {
      scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'gazboard-src-'));
      source = path.join(scratch, path.basename(filePath));
      await fsp.writeFile(source, Buffer.from(opts.bytes.buffer || opts.bytes, opts.bytes.byteOffset || 0, opts.bytes.byteLength));
    }
    const pack = (buf, engine, extra = {}) => ({ ok: true, engine, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), name: path.basename(filePath), ...extra });
    try {
      // Microsoft Office first, when it was asked for (Settings, Windows only)
      let officeNote = null;
      if (opts.office && process.platform === 'win32') {
        try {
          const pdf = await convertWithMsOffice(source, { fitWide: opts.fitWide !== false });
          return pack(pdf, 'msoffice');
        } catch (e) {
          console.warn('[import] Microsoft Office conversion failed:', e.code, e.message);
          officeNote = e.code === 'absent' ? 'absent' : 'failed';
        }
      }

      const viaOffice = await convertWithSoffice(source);
      if (viaOffice) return pack(viaOffice, 'libreoffice', { officeNote });

      const kind = ext === '.txt' ? 'txt'
        : ['.docx', '.doc', '.odt', '.rtf'].includes(ext) ? 'word'
        : ['.pptx', '.ppt', '.odp'].includes(ext) ? 'slides' : null;
      if (!kind) return { ok: false, error: 'Install LibreOffice to import ' + ext + ' files.', officeNote };
      if (ext === '.doc' || ext === '.ppt' || ext === '.odt' || ext === '.odp' || ext === '.rtf')
        return { ok: false, error: 'Legacy/ODF formats need LibreOffice installed. Save as .docx / .pptx and try again.', officeNote };
      try {
        const pdf = await convertWithHiddenWindow(source, kind, { finalLook: opts.finalLook !== false });
        return pack(pdf, 'builtin', { officeNote });
      } catch (e) {
        return { ok: false, error: e.message, officeNote };
      }
    } finally {
      if (scratch) fsp.rm(scratch, { recursive: true, force: true }).catch(() => {});
    }
  });
}

/* ------------------------------------------------------------------ */
// Headless CLI mode (--inspect / --export-md / --export-canvas --json) bypasses GUI & single-instance lock.
const isHeadlessCli = cliExport.hasCliFlags(process.argv);
if (isHeadlessCli) {
  cliExport.runCli(process.argv)
    .then((code) => app.exit(code))
    .catch((err) => {
      process.stderr.write(`${err?.message || err}\n`);
      app.exit(1);
    });
}
// One window owns the app; a second launch (or a double-clicked .gazboard
// file) hands its argument to the running instance instead.
const handoverToken = Instance.newToken();
const singleInstance = isHeadlessCli ? false : (process.argv.includes('--smoke') ? true : app.requestSingleInstanceLock({ token: handoverToken }));

async function prepareConfiguredStorage() {
  if (!storedStorageLocation) return;
  for (;;) {
    const check = StorageLocation.validateBoardsDir(activeDataDir, {
      currentDir: null, protectedDir: defaultDataDir(), appPath: app.getAppPath(), create: false, count: false
    });
    if (check.ok) return;
    const choice = process.argv.includes('--smoke') && process.env.GAZBOARD_TEST_STORAGE_FALLBACK === 'default'
      ? { response: 1 } : await dialog.showMessageBox({
      type: 'warning', title: 'GaussBoard storage folder unavailable',
      message: 'GaussBoard could not use your saved boards folder.',
      detail: `${activeDataDir}\n\n${check.reason}\n\nYour saved folder setting has not been changed.`,
      buttons: ['Retry', 'Use the default folder for this session', 'Choose a different folder'],
      defaultId: 0, cancelId: 0, noLink: true
    });
    if (choice.response === 0) continue;
    if (choice.response === 1) { activeDataDir = null; storageFallback = true; return; }
    const picked = await dialog.showOpenDialog({
      title: 'Choose another boards folder', properties: ['openDirectory', 'createDirectory'],
      defaultPath: pickerStart(activeDataDir)
    });
    if (picked.canceled || !picked.filePaths[0]) continue;
    const valid = StorageLocation.validateBoardsDir(StorageLocation.boardsFolderFor(picked.filePaths[0]), {
      currentDir: activeDataDir, protectedDir: defaultDataDir(), appPath: app.getAppPath()
    });
    if (!valid.ok) {
      await dialog.showMessageBox({ type: 'error', title: 'Cannot use this folder', message: valid.reason, buttons: ['OK'] });
      continue;
    }
    const mode = valid.existingBoards ? 'use-as-is' : 'empty';
    const applied = await applyStorageLocation(valid.path, mode);
    if (applied.ok) return;
    await dialog.showMessageBox({ type: 'error', title: 'Could not change boards folder', message: applied.error, buttons: ['OK'] });
  }
}

const bootAt = Date.now() - Math.round(process.uptime() * 1000);
const startupSteps = [];
const startupMark = (what) => { startupSteps.push([what, Date.now() - bootAt]); };
let splash = null;
function showSplash() {
  if (process.argv.includes('--smoke') || process.env.GAZBOARD_TEST || process.env.GAZBOARD_NO_SPLASH) return;
  try {
    splash = new BrowserWindow({
      width: 420, height: 300, frame: false, resizable: false, movable: true, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, show: false, center: true, alwaysOnTop: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f1f1f' : '#ffffff',
      icon: path.join(SRC, 'assets', 'icon.png'),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    splash.loadURL('app://board/splash.html?v=' + encodeURIComponent(app.getVersion()));
    splash.once('ready-to-show', () => setTimeout(() => { if (splash && !splash.isDestroyed()) splash.show(); }, 250));
    splash.on('closed', () => { splash = null; });
  } catch { splash = null; }
}
function splashStatus(text) {
  if (!splash || splash.isDestroyed()) return;
  splash.webContents.executeJavaScript(`window.setStatus && window.setStatus(${JSON.stringify(String(text || ''))})`).catch(() => {});
}
function closeSplash() {
  if (splash && !splash.isDestroyed()) { try { splash.close(); } catch { /* already going */ } }
  splash = null;
}
function writeStartupTimes(extra = {}) {
  const lines = [`GazBoard ${app.getVersion()} on ${process.platform} ${process.arch}, ${new Date().toISOString()}`,
    `boards folder: ${activeDataDir || 'the usual place'}`];
  for (const [what, ms] of startupSteps) lines.push(`${String(ms).padStart(6)} ms  ${what}`);
  for (const [k, v] of Object.entries(extra)) lines.push(`${k}: ${v}`);
  fsp.writeFile(path.join(app.getPath('userData'), 'startup-time.txt'), lines.join('\n') + '\n').catch(() => {});
}

async function whenAnotherIsRunning() {
  const dir = app.getPath('userData');
  if (await Instance.waitForAck(dir, handoverToken, 4000)) { app.quit(); return; }
  const id = Instance.readIdentity(dir);
  if (process.argv.includes('--after-stuck') || !id || !Instance.isAlive(id.pid)) {
    await dialog.showMessageBox({
      type: 'warning', title: 'GaussBoard', message: 'GaussBoard is already running but is not answering.',
      detail: 'Restart the computer, or close GaussBoard in Task Manager, then open it again.', buttons: ['OK']
    });
    app.quit(); return;
  }
  const r = await dialog.showMessageBox({
    type: 'warning', title: 'GaussBoard', message: 'An earlier GaussBoard is stuck and not responding.',
    detail: 'It may have been left running when the computer went to sleep. Close it and open GaussBoard again? Anything it had not saved yet may be lost.',
    buttons: ['Close it and open GaussBoard', 'Cancel'], defaultId: 0, cancelId: 1
  });
  if (r.response !== 0) { app.quit(); return; }
  await Instance.endStuck(id.pid);
  app.relaunch({ args: process.argv.slice(1).concat('--after-stuck') });
  app.exit(0);
}

let quitting = false, relaunchAsked = false, starting = true;
function onSecondInstance(argv, additionalData) {
  Instance.acknowledge(app.getPath('userData'), additionalData && additionalData.token);
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  } else if (quitting) {
    if (!relaunchAsked) { relaunchAsked = true; app.relaunch(); }
    return;
  } else if (starting) {
    // Still booting the first window; do not spawn a duplicate window.
    return;
  } else if (app.isReady()) {
    createWindow();
  }
  const dl = triarchyBridge.deepLinkFromArgv(argv);
  if (dl) openDeepLink(dl);
  else openBoardPath(boardFileFromArgv(argv));
}

if (isHeadlessCli) {
  // Handled above without opening a GUI window or acquiring the single-instance lock.
} else if (!singleInstance) {
  app.whenReady().then(() => whenAnotherIsRunning()).catch(() => app.quit());
} else {
  app.on('second-instance', (_e, argv, _cwd, additionalData) => onSecondInstance(argv, additionalData));

  app.on('open-file', (e, filePath) => { e.preventDefault(); openBoardPath(filePath); });   // macOS
  app.on('open-url', (e, url) => { e.preventDefault(); openDeepLink(url); });

  app.whenReady().then(async () => {
    Instance.writeIdentity(app.getPath('userData'));
    scheduleSafetyCatchUp();
    startupMark('Electron ready');
    const MEDIA_PERMISSIONS = new Set(['media', 'microphone', 'audioCapture']);
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const url = (details && details.requestingOrigin) || webContents.getURL();
      if (!url.startsWith('app://') || !isTrustedAppUrl(url) || !MEDIA_PERMISSIONS.has(permission)) {
        callback(false);
        return;
      }
      if (permission === 'media' && Array.isArray(details?.mediaTypes)) {
        callback(details.mediaTypes.length > 0 && details.mediaTypes.every((t) => t === 'audio'));
        return;
      }
      callback(true);
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
      return isTrustedAppUrl(requestingOrigin) && MEDIA_PERMISSIONS.has(permission);
    });
    registerProtocol();
    registerDeepLinkSchemes();
    showSplash();
    ipc();
    if (storedStorageLocation && activeDataDir) splashStatus(activeDataDir);
    await prepareConfiguredStorage();
    startupMark('boards folder checked');
    if (!storedStorageLocation) await migrateLegacyData();
    const initialDeepLink = triarchyBridge.deepLinkFromArgv(process.argv);
    if (initialDeepLink) openDeepLink(initialDeepLink);
    else await openBoardPath(boardFileFromArgv(process.argv));
    if (!pendingOpen && !pendingDeepLink) readLastBoardEarly();
    createWindow();
    startupMark('window created');
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}
/**
 * Give the renderer a moment to write out anything the autosave debounce is
 * still holding, before the process goes away. Bounded, because a quit that
 * hangs is worse than losing the last half-second.
 */
let flushed = false;
app.on('before-quit', (e) => {
  quitting = true;
  if (flushed || !mainWindow || mainWindow.isDestroyed()) return;
  e.preventDefault();
  const finish = () => { if (flushed) return; flushed = true; app.quit(); };
  const timer = setTimeout(finish, 2000);
  ipcMain.once('app:flushed', () => { clearTimeout(timer); finish(); });
  try { mainWindow.webContents.send('app:flush'); } catch { clearTimeout(timer); finish(); }
});

// A listening socket must not outlive the window that opened it, and pairings
// made "just for now" are forgotten here rather than lingering until a crash.
app.on('will-quit', () => {
  // an update the person chose to install "when I close GazBoard" goes in now
  if (updaterInstance) { try { updaterInstance.onQuit(); } catch { /* the old version stays */ } }
  declineAllPending();
  if (syncService) { try { syncService.stop(); } catch {} }
  if (!process.argv.includes('--smoke')) setTimeout(() => app.exit(0), 6000);
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
