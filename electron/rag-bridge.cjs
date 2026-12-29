'use strict';

const http = require('node:http');
const https = require('node:https');
const { getEcosystemServices, resolveEcosystemSecrets } = require('./global-resources.cjs');

function resolveRagApiConfig() {
  const svcs = getEcosystemServices();
  const secrets = resolveEcosystemSecrets();
  const url = String(process.env.RAG_MANAGER_URL || svcs.ragManager?.url || 'http://127.0.0.1:27130').replace(/\/+$/, '');
  const token = process.env.RAG_MANAGER_TOKEN || secrets?.data?.tokens?.ragManager || null;
  return { url, token };
}

function resolveDeepTutorConfig() {
  const svcs = getEcosystemServices();
  const secrets = resolveEcosystemSecrets();
  const url = String(process.env.DEEPTUTOR_URL || svcs.deepTutor?.url || 'http://127.0.0.1:8001').replace(/\/+$/, '');
  const webUrl = String(process.env.DEEPTUTOR_WEB_URL || svcs.deepTutor?.webUrl || 'http://127.0.0.1:3782').replace(/\/+$/, '');
  const token = process.env.DEEPTUTOR_TOKEN || secrets?.data?.tokens?.deepTutor || null;
  return { url, webUrl, token };
}

function requestLoopbackJson(rawUrl, { method = 'POST', pathSuffix = '/', body = null, token = null, timeoutMs = 4500 } = {}) {
  return new Promise((resolve) => {
    let endpoint;
    try {
      endpoint = new URL(pathSuffix, `${String(rawUrl || '').replace(/\/+$/, '')}/`);
    } catch {
      resolve({ ok: false, offline: true, error: 'Invalid loopback URL' });
      return;
    }

    const host = endpoint.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
      resolve({ ok: false, offline: true, error: 'Refused non-loopback ecosystem host' });
      return;
    }

    const payload = body == null ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (payload != null) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const transport = endpoint.protocol === 'https:' ? https : http;
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = transport.request(
      endpoint,
      { method, timeout: timeoutMs, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch {
            parsed = { raw };
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            done({ ok: true, status: res.statusCode, data: parsed });
          } else {
            done({
              ok: false,
              status: res.statusCode,
              data: parsed,
              error: parsed?.error || parsed?.detail || `HTTP ${res.statusCode}`
            });
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      done({ ok: false, offline: true, error: 'Request timed out' });
    });
    req.on('error', (err) => {
      done({ ok: false, offline: true, error: err?.message || 'Service unreachable' });
    });
    if (payload != null) req.write(payload, 'utf8');
    req.end();
  });
}

const LEGACY_INGEST_EVENT_MAP = Object.freeze({
  'board.synced': 'updated',
  'board.updated': 'updated',
  'board.created': 'created',
  'board.deleted': 'deleted'
});

async function postRagIngestEvent(payload = {}, options = {}) {
  const cfg = resolveRagApiConfig();
  const apiUrl = options.apiUrl || cfg.url;
  const token = options.token !== undefined ? options.token : cfg.token;

  const filePath = payload.file_path
    || payload.filePath
    || payload.obsidian_paths?.markdown
    || payload.obsidianPaths?.markdown
    || payload.board_path
    || payload.boardPath
    || null;
  if (!filePath || typeof filePath !== 'string' || !filePath.trim()) {
    return {
      ok: false,
      offline: false,
      status: 400,
      error: 'Missing required file_path for RAG ingest event'
    };
  }

  const rawEvent = payload.event_type || payload.eventType || payload.event || 'updated';
  const eventType = LEGACY_INGEST_EVENT_MAP[rawEvent] || String(rawEvent || 'updated');
  const clusterSlug = typeof (payload.cluster_slug ?? payload.cluster) === 'string'
    && String(payload.cluster_slug ?? payload.cluster).trim()
    ? String(payload.cluster_slug ?? payload.cluster).trim()
    : null;
  const mediaRefs = Array.isArray(payload.notebooklm_media_refs)
    ? payload.notebooklm_media_refs.filter((r) => typeof r === 'string' && r.trim()).map((r) => r.trim())
    : [];

  const body = {
    ...payload,
    source_app: payload.source_app || 'gaussboard',
    file_path: filePath.trim(),
    event_type: eventType,
    ...(clusterSlug ? { cluster_slug: clusterSlug, cluster: payload.cluster || clusterSlug } : {}),
    ...(mediaRefs.length ? { notebooklm_media_refs: mediaRefs } : {})
  };
  delete body.event;

  return requestLoopbackJson(apiUrl, {
    method: 'POST',
    pathSuffix: '/v1/ingest/event',
    body,
    token,
    timeoutMs: options.timeoutMs || 5000
  });
}

async function searchRagEcosystem({ query, top_k, limit = 12, cluster, domain, apiUrl, token, timeoutMs = 4000 } = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: true, results: [], total: 0 };

  const cfg = resolveRagApiConfig();
  const resolvedUrl = apiUrl || cfg.url;
  const resolvedToken = token !== undefined ? token : cfg.token;
  const normalizedCluster = typeof cluster === 'string' && cluster.trim() ? cluster.trim() : null;
  const normalizedDomain = typeof domain === 'string' && domain.trim() ? domain.trim() : null;
  const rawTopK = Number(top_k ?? limit);
  const resolvedTopK = Number.isFinite(rawTopK) ? Math.min(50, Math.max(1, Math.round(rawTopK))) : 12;

  const res = await requestLoopbackJson(resolvedUrl, {
    method: 'POST',
    pathSuffix: '/v1/search',
    body: {
      query: q,
      top_k: resolvedTopK,
      ...(normalizedCluster ? { cluster: normalizedCluster } : {}),
      ...(normalizedDomain ? { domain: normalizedDomain } : {})
    },
    token: resolvedToken,
    timeoutMs
  });

  const rawItems = Array.isArray(res.data?.results)
    ? res.data.results
    : Array.isArray(res.data?.hits)
      ? res.data.hits
      : Array.isArray(res.data?.items)
        ? res.data.items
        : [];

  const results = rawItems.map((item, idx) => ({
    id: item?.id || String(idx),
    title: item?.title || item?.name || item?.path || 'Result',
    snippet: item?.snippet || item?.text || item?.excerpt || '',
    sourceApp: item?.source_app || item?.sourceApp || item?.source || 'rag-manager',
    sourceUri: item?.source_uri || item?.sourceUri || item?.uri || item?.deep_link || '',
    score: typeof item?.score === 'number' ? item.score : null,
    xrefId: item?.xref_id || item?.xrefId || null,
    cluster: item?.cluster || null,
    domain: item?.domain || null
  }));

  return {
    ok: res.ok,
    results,
    total: results.length,
    offline: !!res.offline,
    error: res.ok ? null : (res.error || 'Search failed')
  };
}

async function requestAudioTranscription({ file_path, filePath, audio_path, audioPath, language = 'en', apiUrl, token, timeoutMs = 30000 } = {}) {
  const resolvedFilePath = file_path || filePath || audio_path || audioPath || null;
  if (!resolvedFilePath || typeof resolvedFilePath !== 'string' || !resolvedFilePath.trim()) {
    return {
      ok: false,
      text: '',
      cues: [],
      segments: [],
      engine: 'groq-whisper-v3',
      offline: false,
      error: 'Missing required file_path for transcription'
    };
  }

  const cfg = resolveRagApiConfig();
  const resolvedUrl = apiUrl || cfg.url;
  const resolvedToken = token !== undefined ? token : cfg.token;

  const res = await requestLoopbackJson(resolvedUrl, {
    method: 'POST',
    pathSuffix: '/v1/transcribe',
    body: {
      file_path: resolvedFilePath.trim(),
      ...(language ? { language } : {})
    },
    token: resolvedToken,
    timeoutMs
  });

  const segments = Array.isArray(res.data?.segments)
    ? res.data.segments
    : (Array.isArray(res.data?.cues) ? res.data.cues : []);
  const cues = Array.isArray(res.data?.cues) ? res.data.cues : segments;

  return {
    ok: res.ok,
    text: res.data?.text || '',
    cues,
    segments,
    engine: res.data?.engine || 'groq-whisper-v3',
    offline: !!res.offline,
    error: res.ok ? null : (res.error || 'Transcription failed')
  };
}

async function sendToDeepTutor({ mode = 'ask', prompt = '', title = '', boardId = null, xrefId = null, sourceUri = null, markdown = '', latex = [], imageDataUrl = null, apiUrl, webUrl, token, timeoutMs = 2500 } = {}) {
  const cfg = resolveDeepTutorConfig();
  const resolvedApiUrl = apiUrl || cfg.url;
  const resolvedWebUrl = String(webUrl || cfg.webUrl || 'http://127.0.0.1:3782').replace(/\/+$/, '');
  const resolvedToken = token !== undefined ? token : cfg.token;

  const qs = new URLSearchParams({
    source: 'gaussboard',
    mode: String(mode || 'ask')
  });
  if (boardId) qs.set('board', String(boardId));
  if (xrefId) qs.set('xref', String(xrefId));
  if (title) qs.set('title', String(title));
  if (prompt) qs.set('prompt', String(prompt));
  if (sourceUri) qs.set('source_uri', String(sourceUri));
  const fallbackUrl = `${resolvedWebUrl}/?${qs.toString()}`;

  // Try rich POST /api/v1/context handoff first; gracefully degrade to web deep-link if offline/404.
  try {
    const res = await requestLoopbackJson(resolvedApiUrl, {
      method: 'POST',
      pathSuffix: '/api/v1/context',
      body: {
        source_app: 'gaussboard',
        mode: String(mode || 'ask'),
        prompt: String(prompt || ''),
        title: String(title || ''),
        board_id: boardId || null,
        xref_id: xrefId || null,
        source_uri: sourceUri || null,
        content: String(markdown || ''),
        ...(Array.isArray(latex) && latex.length ? { latex } : {}),
        ...(typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:image/') ? { image_data_url: imageDataUrl } : {})
      },
      token: resolvedToken,
      timeoutMs
    });
    if (res.ok && (res.data?.session_url || res.data?.web_url || res.data?.context_id)) {
      const url = res.data.session_url || res.data.web_url || `${resolvedWebUrl}/?context_id=${encodeURIComponent(res.data.context_id)}&source=gaussboard`;
      return {
        ok: true,
        mode: 'api-context',
        status: res.status || 200,
        data: res.data,
        sessionUrl: url,
        webUrl: url,
        offline: false,
        error: null
      };
    }
  } catch { /* fall back to clean web deep-link */ }

  return {
    ok: true,
    mode: 'web-deeplink',
    status: null,
    data: null,
    sessionUrl: fallbackUrl,
    webUrl: fallbackUrl,
    offline: false,
    error: null
  };
}

module.exports = {
  resolveRagApiConfig,
  resolveDeepTutorConfig,
  postRagIngestEvent,
  searchRagEcosystem,
  requestAudioTranscription,
  sendToDeepTutor
};
