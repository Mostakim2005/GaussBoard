// Shared microphone access and enumeration helper.
//
// Extracted so voice notes (ui/voice.js) and any future recorder can share
// microphone permission checks, optional device selection with graceful fallback
// to the default microphone, and device listing without depending on lesson.js.

import { t } from '../i18n.js';

/**
 * Open the microphone with echo cancellation, noise suppression, and auto-gain.
 * Never throws: returns `{ stream, why }` where `stream` is null on failure.
 *
 * @param {string} [deviceId] Preferred audioinput deviceId; falls back to the
 *   default microphone if that device was unplugged or unavailable.
 */
export async function openMicrophone(deviceId = '') {
  try {
    // macOS asks the person first, and only when GaussBoard says what it wants the microphone for.
    if (typeof window !== 'undefined' && window.board && typeof window.board.askMicrophone === 'function') {
      const ok = await window.board.askMicrophone();
      if (ok === false) return { stream: null, why: t('not allowed') };
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      return { stream: null, why: t('none found') };
    }
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
    if (deviceId) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: deviceId } }, video: false });
        return { stream, why: '' };
      } catch (e) {
        // Permission denial must not silently retry another microphone.
        if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw e;
        // Otherwise fall back to the default microphone (e.g. chosen mic unplugged).
      }
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
    return { stream, why: '' };
  } catch (e) {
    const why = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? t('not allowed')
      : e && e.name === 'NotFoundError' ? t('none found')
      : (e && e.message) || String(e);
    return { stream: null, why };
  }
}

/**
 * List available microphones: `[{ id, label }]`.
 * Device labels are populated only after microphone permission has been granted
 * once; before that, entries are numbered.
 */
export async function listMicrophones() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
    return [];
  }
  let devs = [];
  try { devs = await navigator.mediaDevices.enumerateDevices(); } catch { return []; }
  const mics = devs.filter((d) => d && d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
  return mics.map((d, i) => ({ id: d.deviceId, label: d.label || t('Microphone {n}', { n: i + 1 }) }));
}
