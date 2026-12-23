'use strict';
/*
 * One GaussBoard at a time - without ever leaving the person stuck.
 *
 * GaussBoard lets only one copy run, so a second start hands over to the first
 * (which brings its window forward) and closes. That goes wrong when the first
 * copy is there but cannot answer: frozen, half-way through closing, or left
 * behind by a laptop that slept on it. Every double-click then hands over to
 * nothing and closes again, with no window and no message.
 *
 * So the hand-over is answered. The first copy writes down its process id when
 * it starts, and answers each hand-over by writing back the token it was given.
 * A second copy that gets no answer within a few seconds knows the first one is
 * stuck, and offers to close it and start fresh.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ID_FILE = 'instance.json';
const ACK_FILE = 'instance-ack.json';
const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
let writeSeq = 0;

/**
 * Atomically write a small JSON state file (Windows-safe rename retry).
 * Never throws so single-instance bookkeeping cannot block startup or shutdown.
 */
function writeAtomicSync(file, payload) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${++writeSeq}.tmp`;
  let fd = null;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.renameSync(tmp, file);
        return true;
      } catch (e) {
        if (!RETRY_CODES.has(e?.code) || attempt === 4) {
          try { fs.unlinkSync(tmp); } catch { /* already gone */ }
          return false;
        }
        // Brief synchronous backoff for transient Windows AV/indexer locks.
        const waitUntil = Date.now() + 15 * (attempt + 1);
        while (Date.now() < waitUntil) { /* spin */ }
      }
    }
  } catch {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* ignore */ } }
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
  return false;
}

/** The running copy says who it is. */
function writeIdentity(dir, pid = process.pid) {
  if (!dir || typeof dir !== 'string' || !Number.isInteger(pid) || pid <= 0) return false;
  return writeAtomicSync(path.join(dir, ID_FILE), JSON.stringify({ pid, started: Date.now() }));
}

function readIdentity(dir) {
  if (!dir || typeof dir !== 'string') return null;
  try {
    const v = JSON.parse(fs.readFileSync(path.join(dir, ID_FILE), 'utf8'));
    if (!v || !Number.isInteger(v.pid) || v.pid <= 0) return null;
    return { pid: v.pid, started: Number.isFinite(v.started) ? v.started : 0 };
  } catch { return null; }
}

/** The running copy answers a hand-over. */
function acknowledge(dir, token) {
  if (!dir || typeof dir !== 'string' || typeof token !== 'string' || !token || token.length > 128) return false;
  return writeAtomicSync(path.join(dir, ACK_FILE), JSON.stringify({ token, at: Date.now() }));
}

const newToken = () => crypto.randomBytes(12).toString('hex');

/** Did the running copy answer this token within `ms`? Looks every 100 ms. */
async function waitForAck(dir, token, ms = 4000) {
  if (!dir || typeof dir !== 'string' || typeof token !== 'string' || !token) return false;
  const timeout = Math.max(0, Number(ms) || 0);
  const pollMs = Math.min(100, Math.max(10, timeout || 100));
  const end = Date.now() + timeout;
  for (;;) {
    try {
      const v = JSON.parse(fs.readFileSync(path.join(dir, ACK_FILE), 'utf8'));
      if (v && v.token === token) return true;
    } catch { /* not yet or mid-write */ }
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

/** Is a process with this id still there? */
function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

/** Close a stuck copy, and wait (up to `ms`) until it is gone. */
async function endStuck(pid, ms = 5000) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  if (!isAlive(pid)) return true;
  try { process.kill(pid); } catch { /* already gone, or not ours */ }
  const end = Date.now() + Math.max(0, Number(ms) || 0);
  while (isAlive(pid) && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
  if (isAlive(pid)) {
    try { process.kill(pid, 'SIGKILL'); } catch { /* nothing more to do */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  return !isAlive(pid);
}

module.exports = { writeIdentity, readIdentity, acknowledge, newToken, waitForAck, isAlive, endStuck, ID_FILE, ACK_FILE };
