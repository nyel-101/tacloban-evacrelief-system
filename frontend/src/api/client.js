const TOKEN_KEY = 'tacloban_evac_token';
const USER_KEY = 'tacloban_evac_user';

// Empty string uses same-origin (ideal for local Vite proxy & Render single-service Docker).
// Set VITE_API_URL=https://your-backend.onrender.com only if deploying frontend separately on Vercel.
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getSavedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && path !== '/api/auth/login') {
    clearAuth();
    window.dispatchEvent(new Event('auth-expired'));
    throw new Error('Session expired or revoked. Please sign in again.');
  }

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data.detail === 'string') {
        errMsg = data.detail;
      } else if (Array.isArray(data.detail) && data.detail.length > 0) {
        errMsg = data.detail.map((d) => d.msg).join('; ');
      }
    } catch {
      // ignore json parse failure
    }
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    return res.text();
  }
  return res.json();
}

export async function apiDownloadBackup(path) {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Backup download failed (${res.status})`);
  }
  const sha256 = res.headers.get('x-backup-sha256') || '';
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename=([^;]+)/i);
  const filename = match ? match[1].trim() : 'tacloban_drrm_backup.db';
  const blob = await res.blob();
  return { blob, filename, sha256 };
}

export function createSyncWebSocket(onMessage, onStatusChange) {
  let wsUrl;
  if (API_BASE) {
    const parsed = new URL(API_BASE);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    wsUrl = `${wsProto}//${parsed.host}/ws`;
  } else {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsUrl = `${protocol}//${window.location.host}/ws`;
  }

  let socket = null;
  let closedByApp = false;
  let retryTimer = null;
  let pingTimer = null;

  function connect() {
    if (closedByApp) return;
    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
      onStatusChange(true);
      pingTimer = setInterval(() => {
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send('ping');
        }
      }, 25000);
    };

    socket.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data);
        if (parsed.type === 'SYNC_UPDATE') {
          onMessage(parsed);
        }
      } catch {
        // ignore non-json frames
      }
    };

    socket.onclose = () => {
      onStatusChange(false);
      if (pingTimer) clearInterval(pingTimer);
      if (!closedByApp) {
        retryTimer = setTimeout(connect, 3000);
      }
    };

    socket.onerror = () => {
      onStatusChange(false);
    };
  }

  connect();

  return () => {
    closedByApp = true;
    if (pingTimer) clearInterval(pingTimer);
    if (retryTimer) clearTimeout(retryTimer);
    if (socket) socket.close();
  };
}
