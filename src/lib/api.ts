const PILOT_BY_ROLE: Record<string, string> = {
  nurse: 'pilot-nurse',
  exec: 'pilot-exec',
  data: 'pilot-data',
};

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(typeof body === 'object' && body && 'error' in body ? String((body as { error: unknown }).error) : `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

function currentPilotUser(): string {
  const role = localStorage.getItem('nursing.role') ?? 'nurse';
  return PILOT_BY_ROLE[role] ?? 'pilot-nurse';
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-pilot-user', currentPilotUser());
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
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
