/*
 * Saving a board without holding up the pen.
 *
 * Turning a busy board into text for the file is real work: on a board with
 * five thousand strokes it is about 80 ms, on fifteen thousand a quarter of a
 * second. Done in one go, a pen put down during that moment waits for it, and
 * the start of the next word comes out late - the small hitch people feel
 * while autosave is on.
 *
 * So the autosave does the same work in small pieces, a few milliseconds each,
 * and steps aside in between so the pen, the screen and everything else go
 * first. Nothing about WHAT is saved changes: the text written is exactly what
 * JSON.stringify would have written for the whole board, character for
 * character, so the file is the same file.
 */

/** Step aside: let everything that is waiting (a pen, a frame to draw) run, then carry on. */
export const pause = () => new Promise((r) => setTimeout(r, 0));

/** How long one piece of the work may take before stepping aside. */
export const SLICE_MS = 6;

/** Roughly how much text goes in one piece handed to the desktop app to write (see App._persistNow). */
export const CHUNK_CHARS = 1 << 20;

/**
 * JSON.stringify(doc), worked through a few objects at a time.
 *
 * @param {object} doc
 * @param {object} [o]
 * @param {() => Promise<void>} [o.step]
 * @param {number} [o.sliceMs]
 * @param {boolean} [o.chunked]
 * @returns {Promise<{ json?: string, chunks?: string[], work: number, pieces: number }>}
 */
export async function stringifyGently(doc, { step = pause, sliceMs = SLICE_MS, chunked = false } = {}) {
  const objects = Array.isArray(doc && doc.objects) ? doc.objects : null;
  let work = 0, pieces = 1;
  let t0 = performance.now();
  const done = (texts) => {
    work += performance.now() - t0;
    if (chunked) return { chunks: texts, work, pieces };
    t0 = performance.now();
    const json = texts.length === 1 ? texts[0] : texts.join('');
    work += performance.now() - t0;
    return { json, work, pieces };
  };
  if (!objects) return done([JSON.stringify(doc)]);
  const mark = 'gb-objects-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  const head = JSON.stringify({ ...doc, objects: [mark] });
  const holder = '["' + mark + '"]';
  const at = head.indexOf(holder);
  if (at < 0 || head.indexOf(mark, at + holder.length) >= 0) return done([JSON.stringify(doc)]);

  const texts = [];
  let cur = [head.slice(0, at) + '['], curLen = cur[0].length;
  const close = () => { if (cur.length) texts.push(cur.length === 1 ? cur[0] : cur.join('')); cur = []; curLen = 0; };
  for (let i = 0; i < objects.length; i++) {
    let piece = JSON.stringify(objects[i]);
    if (piece === undefined) piece = 'null';
    if (i > 0) piece = ',' + piece;
    cur.push(piece); curLen += piece.length;
    if (curLen >= CHUNK_CHARS) close();
    if (i + 1 < objects.length && performance.now() - t0 >= sliceMs) {
      work += performance.now() - t0;
      await step();
      pieces++;
      t0 = performance.now();
    }
  }
  cur.push(']' + head.slice(at + holder.length));
  close();
  return done(texts);
}
