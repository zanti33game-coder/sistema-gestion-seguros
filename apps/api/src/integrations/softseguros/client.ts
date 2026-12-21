import { env } from '../../config/env.js';

/**
 * Cliente REST para Softseguros.
 * - Paginación: la API devuelve máx SOFTSEGUROS_PAGE_SIZE (10) registros/página.
 * - Reintentos con backoff exponencial en errores 5xx / red.
 * - Rate limit por SOFTSEGUROS_RATE_LIMIT_MS entre requests.
 * - Modo mock (SOFTSEGUROS_MOCK=true) para desarrollo sin credenciales.
 */

export interface SoftsegurosPaginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

let lastRequestAt = 0;

async function throttle() {
  const wait = env.SOFTSEGUROS_RATE_LIMIT_MS - (Date.now() - lastRequestAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequestAt = Date.now();
}

function authHeaders(): Record<string, string> {
  if (env.SOFTSEGUROS_AUTH_TYPE === 'basic') {
    const token = Buffer.from(`${env.SOFTSEGUROS_USERNAME}:${env.SOFTSEGUROS_PASSWORD}`).toString('base64');
    return { Authorization: `Basic ${token}`, 'Content-Type': 'application/json' };
  }
  return {
    Authorization: `Token ${env.SOFTSEGUROS_TOKEN}`,
    'Content-Type': 'application/json',
  };
}

async function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${env.SOFTSEGUROS_BASE_URL.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= env.SOFTSEGUROS_RETRY_MAX; attempt++) {
    await throttle();
    try {
      const res = await fetch(url, {
        ...init,
        headers: { ...authHeaders(), ...(init?.headers as Record<string, string> ?? {}) },
      });
      if (res.status === 429 || res.status >= 500) {
        const backoff = env.SOFTSEGUROS_RETRY_BACKOFF_MS * 2 ** attempt;
        await sleep(backoff);
        continue;
      }
      if (!res.ok) throw new Error(`Softseguros ${res.status}: ${await res.text()}`);
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < env.SOFTSEGUROS_RETRY_MAX) {
        await sleep(env.SOFTSEGUROS_RETRY_BACKOFF_MS * 2 ** attempt);
      }
    }
  }
  throw lastErr;
}

/** Itera TODAS las páginas de un endpoint paginado (10/página). */
export async function* paginate<T>(path: string, params: Record<string, string> = {}): AsyncGenerator<T[]> {
  let nextUrl: string | null = path;
  const qs = new URLSearchParams({ page_size: String(env.SOFTSEGUROS_PAGE_SIZE), ...params });

  while (nextUrl) {
    const isAbsolute = nextUrl.startsWith('http');
    const data: SoftsegurosPaginated<T> = isAbsolute
      ? await requestAbsolute<SoftsegurosPaginated<T>>(nextUrl)
      : await request<SoftsegurosPaginated<T>>(`${nextUrl}${nextUrl.includes('?') ? '&' : '?'}${qs}`);
    if (data.results?.length) yield data.results;
    nextUrl = data.next;
    if (nextUrl) qs.delete('page'); // la URL `next` ya trae su página
  }
}

// Las URLs `next` de DRF son absolutas; se reusan headers pero sin reintentar el querystring armado
async function requestAbsolute<T>(url: string): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= env.SOFTSEGUROS_RETRY_MAX; attempt++) {
    await throttle();
    try {
      const res = await fetch(url, { headers: authHeaders() });
      if (res.status === 429 || res.status >= 500) { await sleep(env.SOFTSEGUROS_RETRY_BACKOFF_MS * 2 ** attempt); continue; }
      if (!res.ok) throw new Error(`Softseguros ${res.status}: ${await res.text()}`);
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < env.SOFTSEGUROS_RETRY_MAX) await sleep(env.SOFTSEGUROS_RETRY_BACKOFF_MS * 2 ** attempt);
    }
  }
  throw lastErr;
}

// ── Endpoints conocidos ──────────────────────────────────────
export const softseguros = {
  listarClientePorDocumento: (tipo: string, numero: string) =>
    request<unknown>(`cliente/listar_cliente_por_documento/?tipo_documento=${tipo}&numero_documento=${numero}`),

  crearNegocio: (payload: unknown) => request<unknown>('negocio/', { method: 'POST', body: JSON.stringify(payload) }),
  actualizarNegocio: (id: number, payload: unknown) =>
    request<unknown>(`negocio/${id}/`, { method: 'PUT', body: JSON.stringify(payload) }),

  crearPagoPoliza: (payload: unknown) => request<unknown>('pagopoliza/', { method: 'POST', body: JSON.stringify(payload) }),
  actualizarSiniestro: (id: number, payload: unknown) =>
    request<unknown>(`siniestro/${id}/`, { method: 'PUT', body: JSON.stringify(payload) }),

  obtenerAseguradora: (id: number) => request<unknown>(`aseguradora/${id}/`),
  obtenerRamoMarca: (id: number) => request<unknown>(`ramomarca/${id}/`),

  // Listados paginados para ETL
  polizas: () => paginate<Record<string, unknown>>('poliza/'),
  clientes: () => paginate<Record<string, unknown>>('cliente/'),
  negocios: () => paginate<Record<string, unknown>>('negocio/'),
  pagos: () => paginate<Record<string, unknown>>('pagopoliza/'),
  siniestros: () => paginate<Record<string, unknown>>('siniestro/'),
};

// ── Mock para desarrollo sin credenciales ────────────────────
function mockPage<T>(items: T[], page: number, size: number): SoftsegurosPaginated<T> {
  const start = (page - 1) * size;
  return {
    count: items.length,
    next: start + size < items.length ? `?page=${page + 1}` : null,
    previous: page > 1 ? `?page=${page - 1}` : null,
    results: items.slice(start, start + size),
  };
}

export const softsegurosMock = {
  async *clientes() {
    const items = Array.from({ length: 12 }, (_, i) => ({
      id: 5000 + i,
      tipo_documento: 'CC',
      numero_documento: `10000000${i}`,
      nombres: `Cliente${i}`,
      apellidos: 'Demo',
      email: `cliente${i}@demo.local`,
      telefono: `30000000${i}`,
    }));
    let page = 1;
    while (true) {
      const data = mockPage(items, page, env.SOFTSEGUROS_PAGE_SIZE);
      if (!data.results.length) break;
      yield data.results;
      if (!data.next) break;
      page++;
    }
  },
  async *polizas() {
    // Simula ~35 pólizas en páginas de 10 para probar la paginación
    const items = Array.from({ length: 35 }, (_, i) => ({
      id: 1000 + i,
      cliente: { tipo_documento: 'CC', numero_documento: `10000000${i}` },
      aseguradora: 1 + (i % 3),
      ramo: 10 + (i % 5),
      tipo: i % 4 === 0 ? 'colectiva' : 'individual',
      estado: i % 7 === 0 ? 'anulada' : 'vigente',
      prima_neta: 500000 + i * 12345,
      prima_total: 650000 + i * 14000,
      fecha_emision: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`,
    }));
    let page = 1;
    while (true) {
      const data = mockPage(items, page, env.SOFTSEGUROS_PAGE_SIZE);
      if (!data.results.length) break;
      yield data.results;
      if (!data.next) break;
      page++;
    }
  },
};
