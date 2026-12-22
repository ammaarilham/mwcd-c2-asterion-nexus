const API_BASE = import.meta.env.VITE_API_BASE || '/api';

let simulatedOffline = false;

export function setSimulatedOffline(offline) {
  simulatedOffline = Boolean(offline);
}

export function isAppOffline() {
  return simulatedOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

export async function apiRequest(path, { method = 'GET', body = null, context = null } = {}) {
  if (isAppOffline() && !path.startsWith('/system/')) {
    const err = new Error('Device is in Offline Field Mode. Request queued or served from IndexedDB.');
    err.code = 'OFFLINE_MODE';
    err.statusCode = 0;
    throw err;
  }

  const headers = {
    'Content-Type': 'application/json',
  };

  if (context) {
    if (context.projectId) headers['x-project-id'] = context.projectId;
    if (context.globalUserId) headers['x-global-user-id'] = context.globalUserId;
    if (context.role) headers['x-user-role'] = context.role;
    if (context.clientCleared !== undefined) {
      headers['x-client-cleared'] = String(context.clientCleared);
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.code = data.code || 'API_ERROR';
    err.statusCode = res.status;
    throw err;
  }

  return data;
}
