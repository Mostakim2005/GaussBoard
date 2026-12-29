/**
 * GaussBoard — Pentagram Capture Lasso Helpers
 *
 * Bridges GaussBoard (spatial ink / sketching / textbook annotation) cleanly into the
 * rest of the Study Ecosystem without duplicating sibling app UIs:
 *  - Obsidian (`Zettelkasten`): xref_id-tagged Markdown snippet with `gaussboard://` backlink
 *  - Anki Desktop (`:8765`) / Practice Engine: Image-Occlusion / Cloze payload from lassoed covers & text
 *  - DeepTutor (`:3782`): Context handoff deep-link for "Ask DeepTutor about this selection"
 */

import { ensureCardXrefId } from './anki.js';

function escMd(s) {
  return String(s || '').replace(/\r\n/g, '\n').trim();
}

/**
 * Extract human-readable text, LaTeX math, study covers, and object IDs from a lassoed selection.
 */
export function summarizeSelection(store, selectedIds = []) {
  const idSet = new Set(Array.isArray(selectedIds) ? selectedIds : [...(selectedIds || [])]);
  const objects = (store?.objects || []).filter((o) => o && idSet.has(o.id));
  const texts = [];
  const formulas = [];
  const covers = [];
  const excerpts = [];
  let strokeCount = 0;

  for (const o of objects) {
    if (o.type === 'stroke') strokeCount++;
    else if (o.type === 'text' || o.type === 'note') {
      const txt = escMd(o.text || o.plain || '');
      if (txt) texts.push(txt);
    } else if (o.type === 'math') {
      const tex = escMd(o.tex || o.latex || o.text || '');
      if (tex) formulas.push(tex);
    } else if (o.type === 'curtain') {
      covers.push({
        id: o.id,
        subtype: o.subtype || 'cover',
        label: escMd(o.label || ''),
        xrefId: ensureCardXrefId(o)
      });
    } else if (o.type === 'pdf-markup') {
      const txt = escMd(o.text || '');
      if (txt) excerpts.push(txt);
    }
  }

  return {
    count: objects.length,
    ids: objects.map((o) => o.id),
    primaryObjId: objects[0]?.id || null,
    strokeCount,
    texts,
    formulas,
    covers,
    excerpts
  };
}

/**
 * Build a canonical xref_id-tagged Markdown snippet ready to append/create in Obsidian (`Zettelkasten`).
 */
export function buildObsidianCaptureSnippet(app, selectedIds = [], { title = '' } = {}) {
  const doc = app?.store?.doc || {};
  const boardId = doc.id || 'board';
  const boardName = doc.name || 'GaussBoard';
  const summary = summarizeSelection(app?.store, selectedIds);
  if (!summary.count) return null;

  const anchorObj = summary.primaryObjId;
  const backlink = `gaussboard://open?board=${encodeURIComponent(boardId)}${anchorObj ? `&obj=${encodeURIComponent(anchorObj)}` : ''}`;
  const heading = title || `${boardName} — Captured Excerpt`;
  const lines = [
    `### ${heading}`,
    `> Source: [${boardName}](${backlink}) (${summary.count} objects${summary.strokeCount ? `, ${summary.strokeCount} ink strokes` : ''})`,
    ''
  ];

  for (const ex of summary.excerpts) lines.push(`> ${ex}`, '');
  for (const txt of summary.texts) lines.push(txt, '');
  for (const tex of summary.formulas) lines.push('$$', tex, '$$', '');
  if (summary.covers.length) {
    lines.push(`- **Study Covers:** ${summary.covers.length} occlusion item(s)`);
  }

  return {
    title: heading,
    backlink,
    boardId,
    objId: anchorObj,
    summary,
    markdown: lines.join('\n').trim() + '\n'
  };
}

/**
 * Build an Anki / Practice Engine card payload from a lassoed selection (text, formula, or study covers).
 */
export function buildAnkiCaptureCard(app, selectedIds = [], { prompt = '' } = {}) {
  const doc = app?.store?.doc || {};
  const boardId = doc.id || 'board';
  const boardName = doc.name || 'GaussBoard';
  const summary = summarizeSelection(app?.store, selectedIds);
  if (!summary.count) return null;

  const anchorObj = summary.primaryObjId;
  const backlink = `gaussboard://open?board=${encodeURIComponent(boardId)}${anchorObj ? `&obj=${encodeURIComponent(anchorObj)}` : ''}`;
  const front = escMd(prompt)
    || summary.texts[0]
    || summary.excerpts[0]
    || `Recall derivation / diagram from ${boardName}`;
  const backParts = [];
  if (summary.formulas.length) backParts.push(...summary.formulas.map((f) => `\\[${f}\\]`));
  if (summary.texts.length > 1) backParts.push(...summary.texts.slice(1));
  if (!backParts.length && summary.excerpts.length) backParts.push(...summary.excerpts);
  if (!backParts.length) backParts.push(`Visual ink capture (${summary.strokeCount} strokes, ${summary.covers.length} covers)`);

  return {
    deckName: `GaussBoard::${String(boardName).replace(/[^a-zA-Z0-9_-]+/g, '_')}`,
    front,
    back: backParts.join('<br><br>') + `<br><br><small><a href="${backlink}">Open in GaussBoard</a></small>`,
    backlink,
    tags: ['gaussboard', 'lasso-capture', ...(summary.covers.length ? ['occlusion'] : [])],
    summary
  };
}

/**
 * Build a DeepTutor context handoff payload from the active selection ("Ask DeepTutor").
 */
export function buildDeepTutorCapturePayload(app, selectedIds = [], { mode = 'ask', question = '' } = {}) {
  const doc = app?.store?.doc || {};
  const boardId = doc.id || 'board';
  const boardName = doc.name || 'GaussBoard';
  const summary = summarizeSelection(app?.store, selectedIds);
  const anchorObj = summary.primaryObjId;
  const sourceUri = `gaussboard://open?board=${encodeURIComponent(boardId)}${anchorObj ? `&obj=${encodeURIComponent(anchorObj)}` : ''}`;
  const contextBits = [
    ...summary.excerpts,
    ...summary.texts,
    ...summary.formulas.map((f) => `$${f}$`)
  ];
  const prompt = escMd(question)
    || (contextBits.length
      ? `Explain and check this note from ${boardName}: ${contextBits.join(' | ').slice(0, 600)}`
      : `Help me understand my sketch on ${boardName}`);

  return {
    mode,
    title: boardName,
    boardId,
    sourceUri,
    prompt,
    summary
  };
}
