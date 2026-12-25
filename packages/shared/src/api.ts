/** Gọi API backend. Token lưu trong localStorage theo từng app. */
const TOKEN_KEY = import.meta.env.VITE_TOKEN_KEY ?? 'salon_token';

export class ApiError extends Error {
  constructor(public status: number, message: string, public rule?: string) {
    super(message);
  }
}

const AUTH_CLEARED_EVENT = 'salon-auth-cleared';
const authClearedListeners = new Set<() => void>();

export function onAuthCleared(listener: () => void): () => void {
  authClearedListeners.add(listener);
  return () => {
    authClearedListeners.delete(listener);
  };
}

function notifyAuthCleared() {
  for (const listener of authClearedListeners) {
    try {
      listener();
    } catch {
      /* bỏ qua lỗi listener */
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_CLEARED_EVENT));
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* trình duyệt chặn storage */
  }
}

export async function api<T = any>(path: string, options: { method?: string; body?: unknown; query?: Record<string, unknown>; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<T> {
  const qs = options.query
    ? '?' + Object.entries(options.query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
    : '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...options.headers };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}${qs}`, {
    method: options.method ?? (options.body ? 'POST' : 'GET'),
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message.join('. ') : data?.message ?? `Lỗi ${res.status}`;
    if (res.status === 401 && token) {
      setToken(null);
      notifyAuthCleared();
    }
    throw new ApiError(res.status, msg, data?.rule);
  }
  return data as T;
}

/** Gọi endpoint SSE streaming với Authorization + AbortSignal + xử lý 401 đồng bộ AuthProvider. */
export async function apiStream(
  path: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    ...options.headers,
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, {
    method: options.method ?? 'POST',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
  if (!res.ok) {
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    const msg = Array.isArray(data?.message) ? data.message.join('. ') : data?.message ?? `Lỗi ${res.status}`;
    if (res.status === 401 && token) {
      setToken(null);
      notifyAuthCleared();
    }
    throw new ApiError(res.status, msg, data?.rule);
  }
  return res;
}

/** Tải lên multipart/form-data (ảnh, file) qua cùng đường ống Authorization và xử lý 401. */
export async function apiUpload<T = any>(
  path: string,
  formData: FormData,
  options: { method?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, {
    method: options.method ?? 'POST',
    headers,
    body: formData,
    signal: options.signal,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message.join('. ') : data?.message ?? `Lỗi ${res.status}`;
    if (res.status === 401 && token) {
      setToken(null);
      notifyAuthCleared();
    }
    throw new ApiError(res.status, msg, data?.rule);
  }
  return data as T;
}
