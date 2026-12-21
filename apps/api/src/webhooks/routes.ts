import { Router } from 'express';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';

export const webhooksRouter = Router();

function sha256(s: string) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

/**
 * Receptor genérico idempotente.
 * 1. Registra el evento en webhook_events ANTES de procesar.
 * 2. UNIQUE(source, idempotency_key) => replay seguro.
 * 3. Procesa dentro de transacción; marca procesado al final.
 */
async function receiveEvent(
  source: 'siigo' | 'softseguros' | 'web_publica',
  idempotencyKey: string,
  eventType: string | undefined,
  payload: unknown,
  handler: (client: import('pg').PoolClient, payload: unknown) => Promise<void>,
) {
  const payloadStr = JSON.stringify(payload);
  const payloadHash = sha256(payloadStr);

  // 1. Intentar registrar — si ya existe la clave, es duplicado
  const ins = await query<{ id: string }>(
    `INSERT INTO webhook_events (source, idempotency_key, event_type, payload, payload_hash)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (source, idempotency_key) DO NOTHING
     RETURNING id`,
    [source, idempotencyKey, eventType ?? null, payload, payloadHash],
  );

  if (!ins.rows[0]) {
    return { duplicate: true as const };
  }
  const eventId = ins.rows[0].id;

  // 2. Procesar en transacción
  try {
    await withTransaction(async (client) => {
      await handler(client, payload);
      await client.query(
        `UPDATE webhook_events SET procesado = TRUE, procesado_en = now(), intentos = intentos + 1
         WHERE id = $1`, [eventId]);
    });
    return { duplicate: false as const, eventId };
  } catch (err) {
    await query(
      `UPDATE webhook_events SET error = $2, intentos = intentos + 1 WHERE id = $1`,
      [eventId, String(err)]);
    throw err;
  }
}

// ── Webhook Siigo ────────────────────────────────────────────
// Verificación HMAC con SIIGO_WEBHOOK_SECRET si está configurado.
webhooksRouter.post('/siigo', async (req, res) => {
  if (env.SIIGO_WEBHOOK_SECRET) {
    const signature = String(req.headers['x-siigo-signature'] ?? '');
    const expected = crypto
      .createHmac('sha256', env.SIIGO_WEBHOOK_SECRET)
      .update(JSON.stringify(req.body))
      .digest('hex');
    const a = Buffer.from(signature); const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'firma_invalida' });
    }
  }

  const body = req.body as Record<string, unknown>;
  const key = String(body.id ?? body.event_id ?? sha256(JSON.stringify(body)).slice(0, 32));
  const type = String(body.type ?? body.event ?? 'siigo_event');

  try {
    const result = await receiveEvent('siigo', key, type, body, async (client, payload) => {
      // TODO: mapear payload Siigo -> siigo_facturas / siigo_vouchers
      // Por ahora registramos el raw para reproceso manual.
      const p = payload as Record<string, unknown>;
      if (type.includes('invoice') || type.includes('factura')) {
        await client.query(
          `INSERT INTO siigo_facturas (siigo_id, numero, estado_dian, raw, actualizado_en)
           VALUES ($1,$2,$3,$4, now())
           ON CONFLICT (siigo_id) DO UPDATE SET estado_dian = EXCLUDED.estado_dian,
             raw = EXCLUDED.raw, actualizado_en = now()`,
          [String(p.id ?? key), p.number ?? null, p.status ?? null, p]);
      }
    });
    res.status(result.duplicate ? 200 : 202).json(result);
  } catch (err) {
    res.status(500).json({ error: 'procesamiento_fallido', detalle: String(err) });
  }
});

// ── Webhook Softseguros (si la plataforma los emite) ─────────
webhooksRouter.post('/softseguros', async (req, res) => {
  const body = req.body as Record<string, unknown>;
  const key = String(body.id ?? sha256(JSON.stringify(body)).slice(0, 32));
  try {
    const result = await receiveEvent('softseguros', key, String(body.type ?? 'event'), body, async () => {
      // La fuente de verdad de Softseguros se sincroniza por ETL;
      // el webhook solo marca "dirty" para adelantar el próximo sync.
      await query(`INSERT INTO configuracion (clave, valor) VALUES ('softseguros_dirty', 'true'::jsonb)
                   ON CONFLICT (clave) DO UPDATE SET valor = 'true'::jsonb`);
    });
    res.status(result.duplicate ? 200 : 202).json(result);
  } catch (err) {
    res.status(500).json({ error: 'procesamiento_fallido' });
  }
});

// ── Webhook Web Pública (leads, eventos, tickets) ────────────
webhooksRouter.post('/web-publica', async (req, res) => {
  // Verificación HMAC opcional con WEBHOOK_WEB_PUBLICA_SECRET
  if (env.WEBHOOK_WEB_PUBLICA_SECRET) {
    const signature = String(req.headers['x-signature'] ?? '');
    const expected = crypto
      .createHmac('sha256', env.WEBHOOK_WEB_PUBLICA_SECRET)
      .update(JSON.stringify(req.body))
      .digest('hex');
    const a = Buffer.from(signature); const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'firma_invalida' });
    }
  }

  const body = req.body as Record<string, unknown>;
  const key = String(body.event_id ?? body.id ?? sha256(JSON.stringify(body)).slice(0, 32));
  try {
    const result = await receiveEvent('web_publica', key, String(body.type ?? 'event'), body, async (client, payload) => {
      const p = payload as Record<string, unknown>;
      if (p.type === 'lead_created' || p.tipo === 'lead') {
        // Reenviar a Softseguros cuando haya credenciales (Fase 1)
        await client.query(
          `UPDATE leads SET estado = 'enviado_softseguros', actualizado_en = now()
           WHERE id = $1`, [p.lead_id ?? p.id]);
      }
    });
    res.status(result.duplicate ? 200 : 202).json(result);
  } catch (err) {
    res.status(500).json({ error: 'procesamiento_fallido' });
  }
});

// Consulta de eventos recibidos (auditoría)
webhooksRouter.get('/events', async (req, res) => {
  const { source, procesado } = req.query as Record<string, string | undefined>;
  const params: unknown[] = [];
  const conds: string[] = [];
  if (source) { params.push(source); conds.push(`source = $${params.length}`); }
  if (procesado !== undefined) { params.push(procesado === 'true'); conds.push(`procesado = $${params.length}`); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { rows } = await query(
    `SELECT id, source, event_type, procesado, intentos, error, recibido_en, procesado_en
     FROM webhook_events ${where} ORDER BY recibido_en DESC LIMIT 100`, params);
  res.json(rows);
});
