import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { env } from '../../config/env.js';
import { requireRole } from '../../middleware/auth.js';

export const metasRouter = Router();

// Las metas son información de gerencia: el rol 'asesor' no tiene acceso
// (ver seeds de roles_permisos). Esto también cubre /cumplimiento.
metasRouter.use(requireRole('gerencia', 'admin'));

const ALCANCES = [
  'global', 'ramo', 'aseguradora', 'asesor', 'aseguradora_ramo',
  'asesor_aseguradora', 'asesor_ramo', 'asesor_aseguradora_ramo',
] as const;

const metaBaseSchema = z.object({
  periodo: z.string().regex(/^\d{4}-\d{2}$/, 'formato YYYY-MM'),
  tipo_periodo: z.enum(['mensual', 'anual']).default('mensual'),
  tipo_base: z.enum(['prima_neta', 'recaudo', 'comision']).default('prima_neta'),
  alcance: z.enum(ALCANCES).default('global'),
  aseguradora_id: z.number().int().optional(),
  ramo_id: z.number().int().optional(),
  asesor_id: z.string().uuid().optional(),
  monto_objetivo: z.number().positive(),
  umbral_verde: z.number().min(0).max(100).default(90),
  umbral_amarillo: z.number().min(0).max(100).default(70),
  umbral_naranja: z.number().min(0).max(100).default(50),
  prioridad: z.number().int().min(1).max(5).default(1),
  activo: z.boolean().default(true),
});

const metaSchema = metaBaseSchema.superRefine((d, ctx) => {
  const req: Record<string, boolean> = {
    ramo: !!d.ramo_id,
    aseguradora: !!d.aseguradora_id,
    asesor: !!d.asesor_id,
    aseguradora_ramo: !!(d.aseguradora_id && d.ramo_id),
    asesor_aseguradora: !!(d.asesor_id && d.aseguradora_id),
    asesor_ramo: !!(d.asesor_id && d.ramo_id),
    asesor_aseguradora_ramo: !!(d.asesor_id && d.aseguradora_id && d.ramo_id),
    global: true,
  };
  if (!req[d.alcance]) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `El alcance '${d.alcance}' requiere sus IDs de dimensión` });
  }
});

metasRouter.get('/', async (req, res) => {
  const { periodo } = req.query as Record<string, string | undefined>;
  const params: unknown[] = [];
  let where = 'WHERE activo = TRUE';
  if (periodo) { params.push(periodo); where += ` AND periodo = $${params.length}`; }
  const { rows } = await query(`SELECT * FROM metas ${where} ORDER BY periodo DESC, prioridad`, params);
  res.json(rows);
});

metasRouter.post('/', async (req, res) => {
  const parsed = metaSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'datos_invalidos', details: parsed.error.issues });
  const d = parsed.data;
  const { rows } = await query(
    `INSERT INTO metas (periodo, tipo_periodo, tipo_base, alcance, aseguradora_id, ramo_id,
                        asesor_id, monto_objetivo, umbral_verde, umbral_amarillo, umbral_naranja,
                        prioridad, activo, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [d.periodo, d.tipo_periodo, d.tipo_base, d.alcance, d.aseguradora_id ?? null,
     d.ramo_id ?? null, d.asesor_id ?? null, d.monto_objetivo, d.umbral_verde,
     d.umbral_amarillo, d.umbral_naranja, d.prioridad, d.activo, req.user?.id ?? null],
  );
  res.status(201).json(rows[0]);
});

metasRouter.patch('/:id', async (req, res) => {
  const parsed = metaBaseSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'datos_invalidos', details: parsed.error.issues });
  const d = parsed.data as Record<string, unknown>;
  const campos = Object.keys(d);
  if (!campos.length) return res.status(400).json({ error: 'nada_que_actualizar' });
  const sets = campos.map((c, i) => `${c} = $${i + 2}`).join(', ');
  const { rows } = await query(
    `UPDATE metas SET ${sets}, actualizado_en = now() WHERE id = $1 RETURNING *`,
    [req.params.id, ...campos.map((c) => d[c])],
  );
  if (!rows[0]) return res.status(404).json({ error: 'no_encontrada' });
  res.json(rows[0]);
});

metasRouter.delete('/:id', async (req, res) => {
  const { rows } = await query('UPDATE metas SET activo = FALSE WHERE id = $1 RETURNING id', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'no_encontrada' });
  res.status(204).end();
});

// Cerrar / reabrir una meta (periodo pasado → congelar cumplimiento)
metasRouter.post('/:id/cerrar', async (req, res) => {
  const { rows } = await query(
    `UPDATE metas SET cerrada = TRUE, cerrada_en = now(), actualizado_en = now()
     WHERE id = $1 RETURNING *`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'no_encontrada' });
  res.json(rows[0]);
});

metasRouter.post('/:id/abrir', async (req, res) => {
  const { rows } = await query(
    `UPDATE metas SET cerrada = FALSE, cerrada_en = NULL, actualizado_en = now()
     WHERE id = $1 RETURNING *`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'no_encontrada' });
  res.json(rows[0]);
});

// Cumplimiento + semáforo 4 niveles por meta (usa configuracion como fallback)
metasRouter.get('/cumplimiento', async (req, res) => {
  const { rows: cfg } = await query<{ clave: string; valor: unknown }>(
    "SELECT clave, valor FROM configuracion WHERE clave IN ('meta_base_default','semaforo_verde_pct','semaforo_amarillo_pct','semaforo_naranja_pct','poliza_estados_activos')",
  );
  const conf = Object.fromEntries(cfg.map((c) => [c.clave, c.valor]));
  const verde = Number(conf.semaforo_verde_pct ?? env.SEMAFORO_VERDE_PCT);
  const amarillo = Number(conf.semaforo_amarillo_pct ?? env.SEMAFORO_AMARILLO_PCT);
  const naranja = Number(conf.semaforo_naranja_pct ?? 50);

  const filtros: string[] = [];
  const params: unknown[] = [conf.meta_base_default ?? env.META_BASE, conf.poliza_estados_activos ?? ['vigente', 'emitida', 'renovada']];
  const periodo = typeof req.query.periodo === 'string' ? req.query.periodo : '';
  const asesorId = typeof req.query.asesor_id === 'string' ? req.query.asesor_id : '';
  if (/^\d{4}-\d{2}$/.test(periodo)) {
    params.push(periodo);
    filtros.push(`AND m.periodo = $${params.length}`);
  }
  if (asesorId) {
    params.push(asesorId);
    // Estricto: solo metas de ESE asesor (las globales no son "sus" metas)
    filtros.push(`AND m.asesor_id = $${params.length}`);
  }
  // 'abiertas' = metas no cerradas del período (no confundir con m.activo)
  if (req.query.abiertas === 'true') filtros.push('AND m.cerrada = FALSE');

  // Producción real agrupada por mes + dimensiones; las metas hacen join
  // por ID de dimensión (NULL = comodín), lo que soporta alcance combinado
  // 'aseguradora_ramo' (p.ej. AXA + Autos).
  const { rows } = await query(`
    WITH produccion AS (
      SELECT
        date_trunc('month', p.fecha_emision)::date AS periodo,
        p.ramo_id, p.aseguradora_id,
        COALESCE(n.asesor_id, a.id) AS asesor_id,
        SUM(CASE WHEN $1 = 'recaudo' THEN COALESCE(pg.total_recaudado, 0)
                 WHEN $1 = 'comision' THEN COALESCE(pg.total_comision, 0)
                 ELSE COALESCE(p.prima_neta, 0) END) AS real
      FROM polizas p
      LEFT JOIN negocios n ON n.id = p.negocio_id
      LEFT JOIN clientes c ON c.id = p.cliente_id
      LEFT JOIN asesores a ON a.id = n.asesor_id
      LEFT JOIN LATERAL (
        SELECT SUM(valor) AS total_recaudado, SUM(comision) AS total_comision
        FROM pagos pa WHERE pa.poliza_id = p.id
      ) pg ON TRUE
      WHERE p.estado = ANY($2::text[])
      GROUP BY 1, 2, 3, 4
    )
    SELECT m.id AS meta_id, m.periodo, m.alcance, m.tipo_base, m.monto_objetivo,
           m.umbral_verde, m.umbral_amarillo, m.umbral_naranja, m.prioridad,
           m.ramo_id, m.aseguradora_id, m.asesor_id,
           m.cerrada, m.cerrada_en,
           asm.nombre AS aseguradora_nombre, rm.nombre AS ramo_nombre, ase.nombre AS asesor_nombre,
           COALESCE(SUM(pr.real), 0) AS real
    FROM metas m
    LEFT JOIN catalogos asm ON asm.id = m.aseguradora_id
    LEFT JOIN catalogos rm  ON rm.id = m.ramo_id
    LEFT JOIN asesores ase  ON ase.id = m.asesor_id
    LEFT JOIN produccion pr
      ON pr.periodo = (m.periodo || '-01')::date
     AND (m.ramo_id IS NULL        OR pr.ramo_id = m.ramo_id)
     AND (m.aseguradora_id IS NULL OR pr.aseguradora_id = m.aseguradora_id)
     AND (m.asesor_id IS NULL      OR pr.asesor_id = m.asesor_id)
    WHERE m.activo = TRUE
    ${filtros.join('\n')}
    GROUP BY m.id, asm.nombre, rm.nombre, ase.nombre
    ORDER BY m.periodo DESC, m.prioridad`,
    params,
  );

  const resultado = rows.map((r: Record<string, unknown>) => {
    const real = Number(r.real ?? 0);
    const objetivo = Number(r.monto_objetivo ?? 0);
    const pct = objetivo > 0 ? Math.round((real / objetivo) * 1000) / 10 : 0;
    const umbralV = Number(r.umbral_verde ?? verde);
    const umbralA = Number(r.umbral_amarillo ?? amarillo);
    const umbralN = Number(r.umbral_naranja ?? naranja);
    const semaforo = pct >= umbralV ? 'verde' : pct >= umbralA ? 'amarillo' : pct >= umbralN ? 'naranja' : 'rojo';
    return { ...r, cumplimiento_pct: pct, semaforo, brecha: objetivo - real };
  });
  res.json(resultado);
});
