const TOKEN_KEY = 'sgs_token';

export function getToken() { return localStorage.getItem(TOKEN_KEY); }
export function setToken(t: string | null) {
  t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers as Record<string, string> ?? {}),
    },
  });
  if (res.status === 401 && !path.startsWith('/auth')) {
    setToken(null);
    window.location.href = '/login';
    throw new ApiError(401, 'sesión expirada');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const fmtCOP = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
    .format(Number(n ?? 0));

export const fmtPct = (n: number | string | null | undefined) =>
  `${Number(n ?? 0).toLocaleString('es-CO', { maximumFractionDigits: 1 })}%`;

export const fmtFecha = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('es-CO') : '—';
