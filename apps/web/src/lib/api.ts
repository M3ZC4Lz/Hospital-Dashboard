export interface SessionUser {
  user: string;
  role: 'nurse' | 'exec' | 'data';
  units?: string[];
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(typeof body === 'object' && body && 'error' in body ? String((body as { error: unknown }).error) : `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

/** ทุกคำขอใช้คุกกี้เซสชันฝั่งเซิร์ฟเวอร์ ไม่มีการส่งสิทธิ์จากเบราว์เซอร์เอง */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(res.ok ? 502 : res.status, { error: 'เซิร์ฟเวอร์ตอบกลับในรูปแบบที่ไม่ถูกต้อง' });
  }
  if (!res.ok && res.status === 503 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('nursing:db-unavailable'));
  }
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

export async function getSession(): Promise<SessionUser | null> {
  try {
    const data = await apiFetch<{ user: SessionUser }>('/api/session');
    return data.user ?? null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export async function login(user: string, password: string): Promise<SessionUser> {
  const data = await apiFetch<{ user: SessionUser }>('/api/login', {
    method: 'POST',
    body: JSON.stringify({ user, password }),
  });
  return data.user;
}

export async function logout(): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/logout', { method: 'POST' }).catch(() => undefined);
}

export async function logoutAll(): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/logout-all', { method: 'POST' }).catch(() => undefined);
}

export function apiAvailable(): boolean {
  return typeof window !== 'undefined';
}

export async function pingApi(): Promise<boolean> {
  try {
    const res = await fetch('/api/health');
    return res.ok;
  } catch {
    return false;
  }
}
