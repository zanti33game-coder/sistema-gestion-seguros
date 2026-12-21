import { env } from '../../config/env.js';

/**
 * Cliente Siigo Nube.
 * - Auth: username + access_key (+ expiry).
 * - Idempotencia: Soportada oficialmente por Siigo — se envía
 *   el mismo idempotency key en reintentos.
 * - Webhooks entrantes se verifican en webhooks/siigo.ts.
 * - SIIGO_MOCK=true permite desarrollo sin credenciales.
 */

function authHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Basic ${Buffer.from(`${env.SIIGO_USERNAME}:${env.SIIGO_ACCESS_KEY}`).toString('base64')}`,
    Partner_Id: env.SIIGO_USERNAME ?? '',
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${env.SIIGO_BASE_URL.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
  const res = await fetch(url, {
    ...init,
    headers: { ...authHeaders(), ...(init?.headers as Record<string, string> ?? {}) },
  });
  if (!res.ok) throw new Error(`Siigo ${res.status}: ${await res.text()}`);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const siigo = {
  // Terceros
  listarClientes: (page = 1) => request<unknown>(`customers?page=${page}`),
  crearCliente: (payload: unknown, idempotencyKey?: string) =>
    request<unknown>('customers', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {},
    }),

  // Facturación electrónica DIAN
  crearFactura: (payload: unknown, idempotencyKey?: string) =>
    request<unknown>('invoices', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {},
    }),
  crearNotaCredito: (payload: unknown, idempotencyKey?: string) =>
    request<unknown>('credit-notes', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {},
    }),

  // Recibos de caja
  crearVoucher: (payload: unknown, idempotencyKey?: string) =>
    request<unknown>('vouchers', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {},
    }),

  // Reportes
  reporteFacturas: (params: Record<string, string>) =>
    request<unknown>(`reports/invoices?${new URLSearchParams(params)}`),
};

// Mock mínimo para desarrollo
export const siigoMock = {
  listarClientes: async () => ({ results: [], next: null }),
};
