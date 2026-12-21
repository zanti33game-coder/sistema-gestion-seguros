import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';

export const incidenciasRouter = Router();

const createSchema = z.object({
  categoria: z.enum(['error_direccion', 'validacion_documento', 'sincronizacion', 'pago_rechazado', 'poliza_anulada', 'otro']),
  titulo: z.string().min(3).max(200),
  descripcion: z.string().min(10),
  causa_raiz: z.string().optional(),
  solucion: z.string().optional(),
  severidad: z.enum(['baja', 'media', 'alta', 'critica']).default('media'),
  cliente_id: z.string().uuid().optional(),
  poliza_id: z.string().uuid().optional(),
  etiquetas: z.array(z.string()).default([]),
});

const updateSchema = createSchema.partial().extend({
  estado: z.enum(['abierta', 'en_proceso', 'resuelta', 'cerrada']).optional(),
  tiempo_resolucion_min: z.number().int().nonnegative().optional(),
});

// GET /api/incidencias?estado=&categoria=&q=
incidenciasRouter.get('/', async (req, res) => {
  const { estado, categoria, q } = req.query as Record<string, string | undefined>;
  const params: unknown[] = [];
  const conds: string[] = [];
  if (estado) { params.push(estado); conds.push(`estado = $${params.length}`); }
  if (categoria) { params.push(categoria); conds.push(`categoria = $${params.length}`); }
  if (q) { params.push(`%${q}%`); conds.push(`(titulo ILIKE $${params.length} OR descripcion ILIKE $${params.length})`); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { rows } = await query(
    `SELECT i.*, u.nombre AS reportada_por_nombre
     FROM incidencias i LEFT JOIN usuarios u ON u.id = i.reportada_por
     ${where} ORDER BY i.creado_en DESC LIMIT 200`,
    params,
  );
  res.json(rows);
});

incidenciasRouter.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'datos_invalidos', details: parsed.error.issues });
  const d = parsed.data;
  const { rows } = await query(
    `INSERT INTO incidencias
       (categoria, titulo, descripcion, causa_raiz, solucion, severidad,
        reportada_por, cliente_id, poliza_id, etiquetas)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [d.categoria, d.titulo, d.descripcion, d.causa_raiz ?? null, d.solucion ?? null,
     d.severidad, req.user?.id ?? null, d.cliente_id ?? null, d.poliza_id ?? null, d.etiquetas],
  );
  res.status(201).json(rows[0]);
});

incidenciasRouter.patch('/:id', async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'datos_invalidos', details: parsed.error.issues });
  const d = parsed.data as Record<string, unknown>;
  const campos = ['categoria','titulo','descripcion','causa_raiz','solucion','severidad','estado','tiempo_resolucion_min','etiquetas']
    .filter((c) => c in d);
  if (!campos.length) return res.status(400).json({ error: 'nada_que_actualizar' });
  const sets = campos.map((c, i) => `${c} = $${i + 2}`).join(', ');
  const resuelta = d.estado === 'resuelta' || d.estado === 'cerrada';
  const extra = resuelta ? ', resuelta_en = COALESCE(resuelta_en, now())' : '';
  const params = campos.map((c) => d[c]);
  const { rows } = await query(
    `UPDATE incidencias SET ${sets}, actualizado_en = now()${extra} WHERE id = $1 RETURNING *`,
    [req.params.id, ...params],
  );
  if (!rows[0]) return res.status(404).json({ error: 'no_encontrada' });
  res.json(rows[0]);
});

// Métricas rápidas para dashboard
incidenciasRouter.get('/stats/resumen', async (_req, res) => {
  const { rows } = await query(`
    SELECT
      count(*) FILTER (WHERE estado IN ('abierta','en_proceso')) AS abiertas,
      count(*) FILTER (WHERE estado = 'resuelta') AS resueltas_mes,
      count(*) AS total,
      avg(tiempo_resolucion_min) FILTER (WHERE tiempo_resolucion_min IS NOT NULL) AS tiempo_promedio_min,
      count(*) FILTER (WHERE creado_en >= date_trunc('month', now())) AS del_mes
    FROM incidencias`);
  res.json(rows[0]);
});
