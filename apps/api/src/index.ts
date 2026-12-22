import express from 'express';
import 'express-async-errors'; // parche: errores async en rutas → error handler
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { requireAuth, requireRole, rateLimit } from './middleware/auth.js';
import { authRouter } from './modules/auth/routes.js';
import { incidenciasRouter } from './modules/incidencias/routes.js';
import { metasRouter } from './modules/metas/routes.js';
import { produccionRouter } from './modules/produccion/routes.js';
import { leadsRouter } from './modules/leads/routes.js';
import { webhooksRouter } from './webhooks/routes.js';
import { startScheduler } from './etl/scheduler.js';
import { runSync } from './etl/sync.js';

const app = express();

// Evita que un error async no controlado tumbe el proceso completo.
// Express 4 no captura rechazos de promesas en rutas async; esto lo loguea
// y el error handler central responde 500 al cliente.
process.on('unhandledRejection', (reason) => {
  console.error('[api] unhandledRejection:', reason);
});

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: env.NODE_ENV === 'production' ? env.APP_URL : true, credentials: true }));
app.use(express.json({ limit: '1mb' }));

// Health check público
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'up', env: env.NODE_ENV });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'down' });
  }
});

// ── Rutas públicas (webhooks + ingestión web) ────────────────
app.use('/api/webhooks', rateLimit({ windowMs: 60_000, max: 120 }), webhooksRouter);
// Leads/eventos/tickets desde la web pública (sin JWT, con rate limit)
app.use('/api/public', rateLimit({ windowMs: 60_000, max: 60 }), leadsRouter);

// ── Auth ─────────────────────────────────────────────────────
app.use('/api/auth', authRouter);

// ── Módulos protegidos ───────────────────────────────────────
app.use('/api/produccion', requireAuth, produccionRouter);
app.use('/api/metas', requireAuth, metasRouter);
app.use('/api/incidencias', requireAuth, incidenciasRouter);

// Sync manual (solo gerencia/admin) — útil antes de configurar cron
app.post('/api/admin/sync', requireAuth, requireRole('gerencia', 'admin'), async (req, res) => {
  const job = (req.body?.job as string) ?? 'full';
  if (!['full', 'sync_clientes', 'sync_polizas', 'sync_pagos', 'sync_siniestros'].includes(job)) {
    return res.status(400).json({ error: 'job_invalido' });
  }
  res.json(await runSync(job as 'full'));
});

app.get('/api/admin/sync/status', requireAuth, requireRole('gerencia', 'admin'), async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT id, job, origen, estado, registros_leidos, registros_upsert,
           registros_error, detalle, iniciado_en, terminado_en
    FROM sync_log
    ORDER BY iniciado_en DESC
    LIMIT 20`);
  res.json(rows);
});

// 404
app.use((_req, res) => res.status(404).json({ error: 'no_encontrado' }));

// Error handler central
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[api] error:', err);
  res.status(500).json({ error: 'error_interno' });
});

app.listen(env.APP_PORT, () => {
  console.log(`[api] escuchando en ${env.APP_URL} (puerto ${env.APP_PORT})`);
  startScheduler();
});
