import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

import * as Bin from '../src/js/core/bin.js';
import { ClassTimer, formatClock, formatTimeOfDay, parseDuration } from '../src/js/ui/timer.js';

const require = createRequire(import.meta.url);
const Instance = require('../instance.js');
const Doctor = require('../scripts/board-doctor.js');

const DAY = 24 * 3600 * 1000;

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-v71-'));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

/* ---------------- core/bin.js ---------------- */

test('bin: binBoard, shown, binList, binCount, unbin, forget, expired, daysLeft', () => {
  const s = {};
  const t0 = 1_700_000_000_000;
  assert.equal(Bin.binCount(s), 0);
  assert.equal(Bin.binBoard(s, '', { at: t0 }), false);
  assert.equal(Bin.binBoard(s, 'b1', { name: 'Alpha', folder: 'f1', at: t0 }), true);
  assert.equal(Bin.binBoard(s, 'b2', { name: 'Beta', folder: null, at: t0 + 10 * DAY }), true);
  assert.equal(Bin.isBinned(s, 'b1'), true);
  assert.equal(Bin.isBinned(s, 'toString'), false);
  assert.equal(Bin.binCount(s), 2);
  assert.deepEqual(Bin.binList(s).map((e) => e.id), ['b2', 'b1']);

  const all = [{ id: 'b1' }, { id: 'b2' }, { id: 'b3' }];
  assert.deepEqual(Bin.shown(s, all).map((b) => b.id), ['b3']);

  assert.equal(Bin.daysLeft({ at: t0 }, t0 + 10 * DAY), 20);
  assert.equal(Bin.daysLeft({ at: t0 }, t0 + 35 * DAY), 0);
  assert.deepEqual(Bin.expired(s, t0 + 30 * DAY), ['b1']);
  assert.deepEqual(Bin.expired(s, t0 + 40 * DAY), ['b2', 'b1']);

  const back = Bin.unbin(s, 'b1', t0 + 5 * DAY);
  assert.deepEqual(back, { id: 'b1', at: t0, name: 'Alpha', folder: 'f1' });
  assert.equal(Bin.isBinned(s, 'b1'), false);
  assert.equal(Bin.unbin(s, 'b1'), null);
  assert.equal(Bin.forget(s, 'b2'), true);
  assert.equal(Bin.forget(s, 'missing'), false);
  assert.equal(Bin.binCount(s), 0);
});

test('bin: mergeBin keeps newer deletion and respects newer restore', () => {
  const t0 = 1_700_000_000_000;
  const local = {
    bin: { b1: { at: t0, name: 'Old', folder: null }, b2: { at: t0 + 5 * DAY, name: 'Two', folder: 'f2' } },
    unbinned: { b3: t0 + 10 * DAY }
  };
  const incoming = {
    bin: {
      // Newer deletion of b1 must overwrite older deletion so 30-day clock resets.
      b1: { at: t0 + 20 * DAY, name: 'Re-deleted', folder: 'f1' },
      // Older deletion of b3 must be ignored because local restored it later.
      b3: { at: t0 + 2 * DAY, name: 'OldDelete', folder: null },
      // Brand new deletion of b4.
      b4: { at: t0 + 12 * DAY, name: 'Four', folder: null }
    },
    unbinned: {
      // Restore newer than local b2 deletion removes b2 from Bin.
      b2: t0 + 6 * DAY
    }
  };
  assert.equal(Bin.mergeBin(local, incoming), true);
  assert.equal(local.bin.b1.at, t0 + 20 * DAY);
  assert.equal(local.bin.b1.name, 'Re-deleted');
  assert.equal(local.bin.b1.folder, 'f1');
  assert.equal(Bin.isBinned(local, 'b2'), false);
  assert.equal(Bin.isBinned(local, 'b3'), false);
  assert.equal(Bin.isBinned(local, 'b4'), true);

  // Older incoming deletion must NOT replace newer local deletion.
  assert.equal(Bin.mergeBin(local, { bin: { b1: { at: t0 + 1 * DAY, name: 'Stale', folder: null } } }), false);
  assert.equal(local.bin.b1.at, t0 + 20 * DAY);

  // Catalogue round-trip carries bin & unbinned.
  const cat = Bin.binCatalogue(local);
  assert.ok(cat.bin.b1 && cat.unbinned.b2 === t0 + 6 * DAY);
});

/* ---------------- ui/timer.js ---------------- */

test('timer: formatClock, parseDuration, formatTimeOfDay', () => {
  assert.equal(formatClock(299000), '4:59');
  assert.equal(formatClock(3600000), '1:00:00');
  assert.equal(parseDuration('2.5'), 150000);
  assert.equal(parseDuration('1h 30m'), 5400000);
  assert.equal(parseDuration('0s'), null);
  const formatted = formatTimeOfDay(Date.UTC(2026, 0, 1, 12, 30), 'en-US');
  assert.equal(typeof formatted, 'string');
  assert.ok(formatted.length > 0);
  // Invalid locale falls back cleanly instead of throwing.
  assert.ok(formatTimeOfDay(Date.UTC(2026, 0, 1, 12, 30), 'not_a_real_locale_!!!').length > 0);
});

test('timer: endsText stays consistent with monotonic countdown and resets endedAt on restart', () => {
  let mono = 1000;
  let wall = Date.UTC(2026, 0, 1, 9, 0, 0);
  const chimes = [];
  const host = { clientWidth: 800, clientHeight: 600, appendChild() {} };
  const timer = new ClassTimer(host, {
    now: () => mono,
    wallNow: () => wall,
    chime: () => chimes.push(mono)
  });
  timer.render = () => {};
  timer.renderDigits = () => {};
  assert.equal(timer.endsText(), '');

  timer.start(5);
  const expectStartEnd = formatTimeOfDay(wall + 5 * 60000, 'en');
  assert.equal(timer.endsText(), `Ends at ${expectStartEnd}`);

  // Even if wall clock jumps forward by 10 minutes, monotonic remaining() stays 4:00.
  mono += 60000;
  wall += 10 * 60000;
  assert.equal(timer.remaining(), 4 * 60000);
  const expectShiftedEnd = formatTimeOfDay(wall + 4 * 60000, 'en');
  assert.equal(timer.endsText(), `Ends at ${expectShiftedEnd}`);

  timer.pause();
  assert.equal(timer.endsText(), 'Paused');
  assert.equal(timer.remaining(), 4 * 60000);

  timer.resume();
  mono += 4 * 60000;
  wall += 4 * 60000;
  timer.tick();
  assert.equal(timer.state, 'done');
  assert.equal(chimes.length, 1);
  assert.equal(timer.endedAt, wall);
  assert.equal(timer.endsText(), `Ended at ${formatTimeOfDay(wall, 'en')}`);

  timer.start(1);
  assert.equal(timer.endedAt, 0);
  assert.equal(timer.state, 'running');
  timer.stopTicking();
});

/* ---------------- instance.js ---------------- */

test('instance: writeIdentity, readIdentity, acknowledge, waitForAck, isAlive, endStuck', async () => {
  await withTempDir(async (dir) => {
    assert.equal(Instance.readIdentity(dir), null);
    assert.equal(Instance.writeIdentity(dir, -5), false);
    assert.equal(Instance.writeIdentity(dir, process.pid), true);
    const id = Instance.readIdentity(dir);
    assert.equal(id.pid, process.pid);
    assert.ok(id.started > 0);

    // Corrupt identity returns null without throwing.
    fs.writeFileSync(path.join(dir, Instance.ID_FILE), '{broken');
    assert.equal(Instance.readIdentity(dir), null);

    // Handshake token mismatch times out cleanly.
    const tok = Instance.newToken();
    assert.equal(tok.length, 24);
    assert.equal(Instance.acknowledge(dir, 'other-token'), true);
    assert.equal(await Instance.waitForAck(dir, tok, 60), false);

    // Delayed matching ack resolves true.
    setTimeout(() => Instance.acknowledge(dir, tok), 25);
    assert.equal(await Instance.waitForAck(dir, tok, 500), true);

    assert.equal(Instance.isAlive(process.pid), true);
    assert.equal(Instance.isAlive(0), false);
    assert.equal(Instance.isAlive(-1), false);
    assert.equal(Instance.isAlive(NaN), false);

    // Must never kill itself.
    assert.equal(await Instance.endStuck(process.pid, 50), false);

    // Spawns and terminates a real stuck child cleanly.
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], { stdio: 'ignore' });
    await new Promise((res) => setTimeout(res, 100));
    assert.equal(Instance.isAlive(child.pid), true);
    assert.equal(await Instance.endStuck(child.pid, 3000), true);
    assert.equal(Instance.isAlive(child.pid), false);
    // Calling endStuck again on already-exited PID returns true.
    assert.equal(await Instance.endStuck(child.pid, 100), true);
  });
});

/* ---------------- scripts/board-doctor.js ---------------- */

test('board-doctor: salvage handles truncated and NUL-padded JSON', () => {
  const intact = JSON.stringify({ id: 'b1', name: 'Class', objects: [{ id: 'o1', type: 'note', text: 'hi' }, { id: 'o2', type: 'note', text: 'bye' }], thumb: 'data:image/png;base64,AAAA' });
  // Whole JSON returns null (nothing to salvage).
  assert.equal(Doctor.salvage(intact, NaN), null);

  // Truncated inside thumb: all objects are whole.
  const truncThumb = intact.slice(0, intact.indexOf('data:image'));
  const r1 = Doctor.salvage(truncThumb, NaN);
  assert.ok(r1);
  assert.equal(r1.objectsDone, true);
  assert.equal(r1.board.objects.length, 2);

  // NUL-padded inside second object: keeps first whole object only.
  const cutAt = intact.indexOf('"o2"') - 5;
  const zeroPadded = intact.slice(0, cutAt) + '\u0000'.repeat(64);
  const r2 = Doctor.salvage(zeroPadded, NaN);
  assert.ok(r2);
  assert.equal(r2.objectsDone, false);
  assert.equal(r2.board.objects.length, 1);
  assert.equal(r2.board.objects[0].id, 'o1');
});

test('board-doctor: findAppDataDirs checks GaussBoard and legacy GazBoard', async () => {
  await withTempDir((root) => {
    const appData = path.join(root, 'AppData');
    const gbDir = path.join(appData, 'GaussBoard');
    const legacyDir = path.join(appData, 'GazBoard');
    fs.mkdirSync(gbDir, { recursive: true });
    fs.mkdirSync(legacyDir, { recursive: true });
    const found = Doctor.findAppDataDirs({ APPDATA: appData });
    assert.deepEqual(found.map((p) => path.resolve(p)), [path.resolve(gbDir), path.resolve(legacyDir)]);
  });
});

test('board-doctor: runDoctor checks sibling userData/assets, verifies SHA-256, and rescues without mutating source', async () => {
  await withTempDir((root) => {
    const userData = path.join(root, 'GaussBoard');
    const boardsDir = path.join(userData, 'boards');
    const assetsDir = path.join(userData, 'assets');
    const rescueDir = path.join(root, 'rescued');
    fs.mkdirSync(boardsDir, { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(path.join(userData, 'safety-copies'), { recursive: true });

    const goodBuf = Buffer.from('good-asset-bytes');
    const goodName = crypto.createHash('sha256').update(goodBuf).digest('hex') + '.png';
    const badName = 'a'.repeat(64) + '.png';
    fs.writeFileSync(path.join(assetsDir, goodName), goodBuf);
    fs.writeFileSync(path.join(assetsDir, badName), Buffer.from('corrupt'));

    const okBoard = JSON.stringify({ id: 'ok1', name: 'Healthy', objects: [{ id: 'i1', type: 'image', src: 'asset:' + goodName }] });
    fs.writeFileSync(path.join(boardsDir, 'ok1.json'), okBoard);

    const badBoardFull = JSON.stringify({ id: 'bad1', name: 'Broken', objects: [{ id: 'n1', type: 'note', text: 'keep' }], thumb: 'data:image/png;base64,ZZZ' });
    const badBoardBroken = badBoardFull.slice(0, badBoardFull.indexOf('data:image')) + '\u0000\u0000\u0000';
    fs.writeFileSync(path.join(boardsDir, 'bad1.json'), badBoardBroken);
    fs.writeFileSync(path.join(userData, 'safety-copies', 'bad1.json'), badBoardFull);

    // Other unrelated JSON must be ignored.
    fs.writeFileSync(path.join(boardsDir, 'folders.json'), JSON.stringify({ version: 1, folders: [] }));

    const result = Doctor.runDoctor(boardsDir, { rescueDir, appDataDirs: [userData] });
    assert.equal(result.assetsDir, assetsDir);
    assert.equal(result.tally.ok, 1);
    assert.equal(result.tally.damaged, 1);
    assert.equal(result.tally.rescued, 1);
    assert.equal(result.tally.complete, 1);
    assert.equal(result.tally.other, 1);
    assert.deepEqual(result.brokenAssets, [badName]);
    assert.ok(result.report.includes('safety copy'));
    assert.ok(fs.existsSync(result.reportPath));
    assert.ok(fs.existsSync(result.csvPath));
    const rescuedFiles = fs.readdirSync(rescueDir).filter((f) => f.endsWith('.gaussboard'));
    assert.equal(rescuedFiles.length, 1);
    // Source file must remain untouched.
    assert.equal(fs.readFileSync(path.join(boardsDir, 'bad1.json'), 'utf8'), badBoardBroken);
    // Rescue inside boardsDir must be refused.
    assert.throws(() => Doctor.runDoctor(boardsDir, { rescueDir: path.join(boardsDir, 'sub') }), /OUTSIDE/);
  });
});
