import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import crypto from 'node:crypto';

export const leadsRouter = Router();

const leadSchema = z.object({
  origen: z.enum(['formulario', 'link_pago', 'cotizador', 'referido']).default('formulario'),
  asesor_id: z.string().uuid().optional(),
  link_token: z.string().max(80).optional(),
  canal: z.string().max(30).default('web_directa'),
  nombre: z.string().max(160).optional(),
  email: z.string().email().optional(),
  telefono: z.string().max(40).optional(),
  tipo_doc: z.string().max(10).optional(),
  numero_doc: z.string().max(30).optional(),
  utm: z.record(z.unknown()).default({}),
  notas: z.string().optional(),
});

// Resolución de atribución: link_token -> asesor del link
async function resolveAsesorByToken(token?: string) {
  if (!token) return null;
  const { rows } = await query<{ asesor_id: string | null }>(
    'SELECT asesor_id FROM links_pago WHERE token = $1 AND activo = TRUE', [token]);
  return rows[0]?.asesor_id ?? null;
}

// POST /api/leads — receptor de formularios de la web pública
leadsRouter.post('/', async (req, res) => {
  const parsed = leadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'datos_invalidos', details: parsed.error.issues });
  const d = parsed.data;

  const asesor_id = d.asesor_id ?? (await resolveAsesorByToken(d.link_token));
  const utm = { ...(d.utm as object), link_token: d.link_token };

  const { rows } = await query(
    `INSERT INTO leads (origen, asesor_id, canal, nombre, email, telefono, tipo_doc,
                        numero_doc, utm, notas)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [d.origen, asesor_id, d.canal, d.nombre ?? null, d.email ?? null, d.telefono ?? null,
     d.tipo_doc ?? null, d.numero_doc ?? null, utm, d.notas ?? null],
  );

  // Incrementar uso del link si aplica
  if (d.link_token) {
    await query('UPDATE links_pago SET usos = usos + 1 WHERE token = $1', [d.link_token]);
  }

  // Si está habilitada la sincronización, encolar envío a Softseguros (Fase 1)
  if (env.LEAD_SYNC_ENABLED) {
    await query(
      `INSERT INTO webhook_events (source, idempotency_key, event_type, payload)
       VALUES ('web_publica', $1, 'lead_created', $2)
       ON CONFLICT (source, idempotency_key) DO NOTHING`,
      [`lead:${rows[0].id}`, JSON.stringify({ lead_id: rows[0].id })],
    );
  }

  res.status(201).json(rows[0]);
});

// Evento de tracking desde la web pública (pageview, click_link, etc.)
const eventoSchema = z.object({
  tipo: z.enum(['pageview', 'click_link', 'form_start', 'form_submit', 'payment_view']),
  sesion_id: z.string().max(80).optional(),
  url: z.string().max(2000).optional(),
  link_token: z.string().max(80).optional(),
  lead_id: z.string().uuid().optional(),
  payload: z.record(z.unknown()).default({}),
});

leadsRouter.post('/eventos', async (req, res) => {
  const parsed = eventoSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'datos_invalidos' });
  const d = parsed.data;

  const asesor_id = await resolveAsesorByToken(d.link_token);
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.ip ?? '';
  const ua = String(req.headers['user-agent'] ?? '');
  const visitante_hash = crypto.createHash('sha256').update(`${ip}|${ua}`).digest('hex').slice(0, 40);

  await query(
    `INSERT INTO eventos_web (tipo, sesion_id, visitante_hash, url, asesor_id, lead_id, link_token, payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [d.tipo, d.sesion_id ?? null, visitante_hash, d.url ?? null, asesor_id,
     d.lead_id ?? null, d.link_token ?? null, d.payload],
  );
  res.status(204).end();
});

// Listado de leads: contiene PII → requiere autenticación aunque el router
// esté montado en /api/public (los POST de ingesta sí son públicos).
leadsRouter.get('/', requireAuth, async (req, res) => {
  const { estado, asesor_id, q, fecha_desde, fecha_hasta } = req.query as Record<string, string | undefined>;
  const params: unknown[] = [];
  const conds: string[] = [];
  if (estado) { params.push(estado); conds.push(`estado = $${params.length}`); }
  if (asesor_id) { params.push(asesor_id); conds.push(`asesor_id = $${params.length}`); }
  const esFecha = (v?: string) => v === undefined || /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!esFecha(fecha_desde) || !esFecha(fecha_hasta)) {
    return res.status(400).json({ error: 'fecha_invalida' });
  }
  if (fecha_desde) { params.push(fecha_desde); conds.push(`l.creado_en >= $${params.length}::date`); }
  if (fecha_hasta) { params.push(fecha_hasta); conds.push(`l.creado_en < ($${params.length}::date + interval '1 day')`); }
  // Búsqueda server-side (strpos evita problemas de escape con wildcards %/_)
  if (q && q.trim()) {
    params.push(q.trim().toLowerCase());
    const i = params.length;
    conds.push(`(
      strpos(lower(coalesce(l.nombre,'')), $${i}) > 0 OR
      strpos(lower(coalesce(l.email,'')), $${i}) > 0 OR
      strpos(lower(coalesce(l.telefono,'')), $${i}) > 0 OR
      strpos(lower(coalesce(l.numero_doc,'')), $${i}) > 0 OR
      strpos(lower(coalesce(l.tipo_doc,'')), $${i}) > 0 OR
      strpos(lower(coalesce(l.notas,'')), $${i}) > 0 OR
      strpos(lower(coalesce(l.origen,'')), $${i}) > 0 OR
      strpos(lower(coalesce(l.canal,'')), $${i}) > 0 OR
      strpos(lower(coalesce(l.estado,'')), $${i}) > 0 OR
      strpos(lower(coalesce(a.nombre,'')), $${i}) > 0
    )`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const pageSize = Math.min(Math.max(Number(req.query.page_size) || 25, 1), 100);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const offset = (page - 1) * pageSize;
  const { rows: countRows } = await query<{ total: string }>(
    `SELECT count(*) AS total FROM leads l
     LEFT JOIN asesores a ON a.id = l.asesor_id ${where}`, params);
  const resultParams = [...params, pageSize, offset];
  const { rows } = await query(
    `SELECT l.*, a.nombre AS asesor_nombre FROM leads l
     LEFT JOIN asesores a ON a.id = l.asesor_id
     ${where} ORDER BY l.creado_en DESC
     LIMIT $${resultParams.length - 1} OFFSET $${resultParams.length}`, resultParams);
  const total = Number(countRows[0]?.total ?? 0);
  res.json({ items: rows, total, page, page_size: pageSize, total_pages: Math.ceil(total / pageSize) });
});

// ── Estadísticas de leads (dashboard de conversión) ─────────
leadsRouter.get('/stats/resumen', requireAuth, async (_req, res) => {
  const { rows } = await query(`
    SELECT
      count(*) AS total,
      count(*) FILTER (WHERE estado = 'nuevo') AS nuevos,
      count(*) FILTER (WHERE estado = 'enviado_softseguros') AS enviados,
      count(*) FILTER (WHERE estado = 'convertido') AS convertidos,
      count(*) FILTER (WHERE estado = 'descartado') AS descartados,
      count(*) FILTER (WHERE creado_en >= date_trunc('month', now())) AS del_mes,
      ROUND(100.0 * count(*) FILTER (WHERE estado = 'convertido')
            / NULLIF(count(*) FILTER (WHERE estado <> 'nuevo'), 0), 1) AS tasa_conversion_pct,
      count(DISTINCT asesor_id) AS asesores_activos
    FROM leads`);
  res.json(rows[0]);
});

leadsRouter.get('/stats/por-asesor', requireAuth, async (_req, res) => {
  const { rows } = await query(`
    SELECT a.id AS asesor_id, a.nombre,
           count(l.id) AS leads,
           count(*) FILTER (WHERE l.estado = 'convertido') AS convertidos,
           ROUND(100.0 * count(*) FILTER (WHERE l.estado = 'convertido')
                 / NULLIF(count(l.id), 0), 1) AS tasa_conversion_pct
    FROM asesores a
    LEFT JOIN leads l ON l.asesor_id = a.id
    GROUP BY a.id, a.nombre
    ORDER BY leads DESC`);
  res.json(rows);
});

leadsRouter.get('/stats/por-origen', requireAuth, async (_req, res) => {
  const { rows } = await query(`
    SELECT origen, canal,
           count(*) AS leads,
           count(*) FILTER (WHERE estado = 'convertido') AS convertidos,
           ROUND(100.0 * count(*) FILTER (WHERE estado = 'convertido')
                 / NULLIF(count(*), 0), 1) AS tasa_conversion_pct
    FROM leads
    GROUP BY origen, canal
    ORDER BY leads DESC`);
  res.json(rows);
});

// Serie de leads por semana (últimas 12 semanas)
leadsRouter.get('/stats/serie', requireAuth, async (_req, res) => {
  const { rows } = await query(`
    SELECT date_trunc('week', creado_en)::date AS semana,
           count(*) AS leads,
           count(*) FILTER (WHERE estado = 'convertido') AS convertidos
    FROM leads
    WHERE creado_en >= now() - interval '12 weeks'
    GROUP BY 1 ORDER BY 1`);
  res.json(rows);
});

// Ticket desde el botón de ayuda de la web pública → se convierte en incidencia
const ticketSchema = z.object({
  nombre: z.string().max(160).optional(),
  email: z.string().email().optional(),
  telefono: z.string().max(40).optional(),
  asunto: z.string().min(3).max(200),
  mensaje: z.string().min(10),
  categoria: z.string().max(40).optional(),
});

leadsRouter.post('/tickets', async (req, res) => {
  const parsed = ticketSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'datos_invalidos', details: parsed.error.issues });
  const d = parsed.data;
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.ip ?? '';
  const ip_hash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 40);

  const { rows } = await query(
    `INSERT INTO web_tickets (nombre, email, telefono, asunto, mensaje, ip_hash, payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [d.nombre ?? null, d.email ?? null, d.telefono ?? null, d.asunto, d.mensaje, ip_hash, d],
  );
  res.status(201).json(rows[0]);
});
