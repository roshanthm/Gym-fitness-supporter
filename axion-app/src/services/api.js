/**
 * API client for FitFusion-AI FastAPI backend.
 * - On localhost dev: defaults to '' (uses Vite proxy /api and /static -> 127.0.0.1:8000).
 * - On Vercel / Mobile: uses VITE_API_BASE_URL, ?api=https://... query param, or localStorage.
 */

const STORAGE_KEY = 'axion_api_base_url';

function normalizeBaseUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '');
}

export function getApiBaseUrl() {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const qp = params.get('api');
    if (qp !== null) {
      const cleaned = normalizeBaseUrl(qp);
      try {
        if (cleaned) window.localStorage.setItem(STORAGE_KEY, cleaned);
        else window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      return cleaned;
    }

    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) return normalizeBaseUrl(stored);
    } catch {
      // Ignore storage errors
    }
  }

  return normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL || '');
}

export function setApiBaseUrl(url) {
  const cleaned = normalizeBaseUrl(url);
  if (typeof window !== 'undefined') {
    try {
      if (cleaned) window.localStorage.setItem(STORAGE_KEY, cleaned);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return cleaned;
}

export function resolveBackendUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  if (!base) return path;
  return path.startsWith('/') ? `${base}${path}` : `${base}/${path}`;
}

async function parseError(res) {
  let detail = `HTTP ${res.status} ${res.statusText}`;
  try {
    const body = await res.json();
    if (body && typeof body.detail === 'string') {
      detail = body.detail;
    } else if (body && Array.isArray(body.detail)) {
      detail = body.detail.map((d) => d.msg || JSON.stringify(d)).join('; ');
    }
  } catch {
    try {
      const text = await res.text();
      if (text) detail = text;
    } catch {
      // Ignore secondary parse error
    }
  }
  return detail;
}

export async function apiRequest(endpoint, options = {}) {
  const { method = 'GET', body = null, headers = {}, signal } = options;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const finalHeaders = isFormData
    ? headers
    : {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      };

  const url = resolveBackendUrl(endpoint);

  let res;
  try {
    res = await fetch(url, {
      method,
      headers: finalHeaders,
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Backend server unreachable. Start FastAPI or set Backend URL.');
  }

  if (!res.ok) {
    const detail = await parseError(res);
    throw new Error(detail);
  }

  return res.json();
}

export const poseApi = {
  health: () => apiRequest('/api/health'),

  getExercises: () => apiRequest('/api/exercises'),

  createCustomExercise: (payload) =>
    apiRequest('/api/exercises', {
      method: 'POST',
      body: payload,
    }),

  sendRealtimeFrame: ({
    type,
    sessionId,
    engine = 'auto',
    frameBlob,
    includeFrame = false,
    signal,
  }) => {
    const params = new URLSearchParams({
      type,
      session_id: sessionId,
      engine,
      include_frame: includeFrame ? 'true' : 'false',
    });
    const fd = new FormData();
    fd.append('frame', frameBlob, 'frame.jpg');
    return apiRequest(`/api/realtime/frame?${params.toString()}`, {
      method: 'POST',
      body: fd,
      signal,
    });
  },

  resetRealtime: ({ type, sessionId, engine = 'auto' }) => {
    const params = new URLSearchParams({
      type,
      session_id: sessionId,
      engine,
    });
    return apiRequest(`/api/realtime/reset?${params.toString()}`, {
      method: 'POST',
    });
  },

  closeRealtime: (sessionId) => {
    const params = new URLSearchParams({ session_id: sessionId });
    return apiRequest(`/api/realtime/close?${params.toString()}`, {
      method: 'POST',
    });
  },

  getRealtimeStatus: ({ type, sessionId, engine = 'auto' }) => {
    const params = new URLSearchParams({
      type,
      session_id: sessionId,
      engine,
    });
    return apiRequest(`/api/realtime/status?${params.toString()}`);
  },

  getLocalCameraStreamUrl: ({ type, sessionId, engine = 'auto' }) => {
    const params = new URLSearchParams({
      type,
      session_id: sessionId,
      engine,
      t: String(Date.now()),
    });
    return resolveBackendUrl(`/api/realtime/local-camera?${params.toString()}`);
  },

  stopLocalCamera: () =>
    apiRequest('/api/realtime/stop-local-camera', {
      method: 'POST',
    }),

  uploadVideo: ({ type, engine = 'auto', file }) => {
    const params = new URLSearchParams({ type, engine });
    const fd = new FormData();
    fd.append('file', file);
    return apiRequest(`/api/video/upload?${params.toString()}`, {
      method: 'POST',
      body: fd,
    });
  },

  analyzeDemo: ({ demoName, type, engine = 'auto' }) => {
    const params = new URLSearchParams({
      demo_name: demoName,
      type,
      engine,
    });
    return apiRequest(`/api/video/analyze-demo?${params.toString()}`, {
      method: 'POST',
    });
  },

  getDemoDownloadUrl: (demoName) => {
    const params = new URLSearchParams({ demo_name: demoName });
    return resolveBackendUrl(`/api/video/demo-download?${params.toString()}`);
  },

  getStats: (year = null, month = null) => {
    const params = new URLSearchParams();
    if (year != null) params.set('year', String(year));
    if (month != null) params.set('month', String(month));
    const qs = params.toString();
    return apiRequest(`/api/stats${qs ? `?${qs}` : ''}`);
  },

  recordStats: ({ exercise, count, errors = 0, source = 'realtime' }) =>
    apiRequest('/api/stats/record', {
      method: 'POST',
      body: { exercise, count, errors, source },
    }),

  askCoach: ({ message, mode = 'Power', history = [], clientContext = {} }) =>
    apiRequest('/api/coach/chat', {
      method: 'POST',
      body: {
        message,
        mode,
        history,
        client_context: clientContext,
      },
    }),

  streamCoachChat: async ({
    message,
    history = [],
    clientContext = {},
    signal,
    onDelta,
    onDone,
  }) => {
    const url = resolveBackendUrl('/api/coach/chat/stream');
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          mode: 'Unified',
          history,
          client_context: clientContext,
        }),
        signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw new Error('Backend server unreachable. Start FastAPI or set Backend URL.');
    }

    if (!res.ok) {
      const detail = await parseError(res);
      throw new Error(detail);
    }

    if (!res.body) {
      throw new Error('Streaming is not supported in this browser response.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let doneMeta = null;

    const processChunk = (chunk) => {
      const lines = chunk.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payloadStr = trimmed.slice(5).trim();
        if (!payloadStr) continue;
        try {
          const evt = JSON.parse(payloadStr);
          if (evt.type === 'delta' && evt.text) {
            onDelta?.(evt.text);
          } else if (evt.type === 'done') {
            doneMeta = evt.meta || {};
            onDone?.(doneMeta);
          }
        } catch {
          // Ignore malformed SSE chunk
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const chunk of parts) {
        processChunk(chunk);
      }
    }

    if (buffer.trim()) {
      processChunk(buffer);
    }

    return doneMeta;
  },

  getCoachStatus: () => apiRequest('/api/coach/status'),

  getProactiveBrief: ({ mode = 'Power', clientContext = {} }) =>
    apiRequest('/api/coach/proactive', {
      method: 'POST',
      body: {
        mode,
        client_context: clientContext,
      },
    }),

  getCoachSuggestions: ({ mode = 'Power', clientContext = {} }) =>
    apiRequest('/api/coach/suggestions', {
      method: 'POST',
      body: {
        mode,
        client_context: clientContext,
      },
    }),

  getCoachModeSummary: ({ mode = 'Power', clientContext = {} }) =>
    apiRequest('/api/coach/mode-summary', {
      method: 'POST',
      body: {
        mode,
        client_context: clientContext,
      },
    }),

  getTrainingHistory: ({ exercise = '', sourceType = '', limit = 100 } = {}) => {
    const params = new URLSearchParams();
    if (exercise && exercise !== 'all') params.set('exercise', exercise);
    if (sourceType && sourceType !== 'all') params.set('source_type', sourceType);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    return apiRequest(`/api/history/sessions${qs ? `?${qs}` : ''}`);
  },

  saveTrainingHistory: (payload) =>
    apiRequest('/api/history/sessions', {
      method: 'POST',
      body: payload,
    }),

  compareTrainingHistory: ({ exercise = '', sourceType = '' } = {}) => {
    const params = new URLSearchParams();
    if (exercise && exercise !== 'all') params.set('exercise', exercise);
    if (sourceType && sourceType !== 'all') params.set('source_type', sourceType);
    const qs = params.toString();
    return apiRequest(`/api/history/compare${qs ? `?${qs}` : ''}`);
  },
};
