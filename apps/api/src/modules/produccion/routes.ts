import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';

export const produccionRouter = Router();

// Filtros granulares: asesor, canal, tipo venta, aseguradora, ramo, periodo
const filtroSchema = z.object({
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  asesor_id: z.string().uuid().optional(),
  canal: z.string().optional(),
  aseguradora_id: z.coerce.number().int().optional(),
  ramo_id: z.coerce.number().int().optional(),
  tipo_poliza: z.enum(['individual', 'colectiva']).optional(),
  estado: z.string().optional(),
});

function buildWhere(q: z.infer<typeof filtroSchema>) {
  const params: unknown[] = [];
  const conds: string[] = [];
  const add = (cond: string, val: unknown) => { params.push(val); conds.push(cond.replace('?', `$${params.length}`)); };

  if (q.desde) add('p.fecha_emision >= ?', q.desde);
  if (q.hasta) add('p.fecha_emision <= ?', q.hasta);
  if (q.aseguradora_id) add('p.aseguradora_id = ?', q.aseguradora_id);
  if (q.ramo_id) add('p.ramo_id = ?', q.ramo_id);
  if (q.tipo_poliza) add('p.tipo = ?', q.tipo_poliza);
  if (q.estado) add('p.estado = ?', q.estado);
  if (q.canal) add('n.canal = ?', q.canal);
  if (q.asesor_id) add('n.asesor_id = ?', q.asesor_id);
  return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
}

// IDOR guard: un asesor SIEMPRE ve solo su propia producción,
// sin importar el asesor_id que envíe en la query.
const ASESOR_NULO = '00000000-0000-0000-0000-000000000000';
function scopeAsesor(req: import('express').Request, f: z.infer<typeof filtroSchema>) {
  if (req.user?.rol === 'asesor') {
    f.asesor_id = req.user.asesor_id ?? ASESOR_NULO;
  }
  return f;
}

const BASE_FROM = `
  FROM polizas p
  LEFT JOIN negocios n ON n.id = p.negocio_id
  LEFT JOIN clientes c ON c.id = p.cliente_id
  LEFT JOIN catalogos asm ON asm.id = p.aseguradora_id
  LEFT JOIN catalogos rm  ON rm.id = p.ramo_id
  LEFT JOIN asesores a   ON a.id = n.asesor_id`;

// Resumen ejecutivo del dashboard
produccionRouter.get('/resumen', async (req, res) => {
  const parsed = filtroSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'filtros_invalidos', details: parsed.error.issues });
  const { where, params } = buildWhere(scopeAsesor(req, parsed.data));

  const { rows } = await query(`
    SELECT
      count(*) AS polizas,
      count(DISTINCT p.cliente_id) AS clientes,
      COALESCE(SUM(p.prima_neta), 0)  AS prima_neta,
      COALESCE(SUM(p.prima_total), 0) AS prima_total,
      COALESCE(SUM(pg.recaudado), 0)  AS recaudo,
      COALESCE(SUM(pg.comision), 0)   AS comision
    ${BASE_FROM}
    LEFT JOIN LATERAL (
      SELECT SUM(pa.valor) AS recaudado, SUM(pa.comision) AS comision
      FROM pagos pa WHERE pa.poliza_id = p.id
    ) pg ON TRUE
    ${where}`, params);
  res.json(rows[0]);
});

// Producción por asesor (ranking)
produccionRouter.get('/por-asesor', async (req, res) => {
  const parsed = filtroSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'filtros_invalidos' });
  const { where, params } = buildWhere(scopeAsesor(req, parsed.data));
  const { rows } = await query(`
    SELECT a.id AS asesor_id, a.nombre,
           count(DISTINCT p.id) AS polizas,
           COALESCE(SUM(p.prima_neta), 0) AS prima_neta,
           COALESCE(SUM(pg.recaudado), 0) AS recaudo,
           COALESCE(SUM(pg.comision), 0) AS comision
    ${BASE_FROM}
    LEFT JOIN LATERAL (
      SELECT SUM(pa.valor) AS recaudado, SUM(pa.comision) AS comision
      FROM pagos pa WHERE pa.poliza_id = p.id
    ) pg ON TRUE
    ${where}
    GROUP BY a.id, a.nombre
    ORDER BY prima_neta DESC NULLS LAST
    LIMIT 100`, params);
  res.json(rows);
});

// Producción por ramo / aseguradora (para semáforo)
produccionRouter.get('/por-ramos', async (req, res) => {
  const parsed = filtroSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'filtros_invalidos' });
  const { where, params } = buildWhere(scopeAsesor(req, parsed.data));
  const { rows } = await query(`
    SELECT rm.id AS ramo_id, rm.nombre AS ramo,
           count(DISTINCT p.id) AS polizas,
           COALESCE(SUM(p.prima_neta), 0) AS prima_neta,
           COALESCE(SUM(pg.recaudado), 0) AS recaudo
    ${BASE_FROM}
    LEFT JOIN LATERAL (
      SELECT SUM(pa.valor) AS recaudado FROM pagos pa WHERE pa.poliza_id = p.id
    ) pg ON TRUE
    ${where}
    GROUP BY rm.id, rm.nombre
    ORDER BY prima_neta DESC NULLS LAST`, params);
  res.json(rows);
});

// Serie mensual para gráficos (últimos N meses)
produccionRouter.get('/serie-mensual', async (req, res) => {
  const meses = Math.min(Number(req.query.meses ?? 12), 36);
  const params: unknown[] = [meses - 1];
  let asesorCond = '';
  if (req.user?.rol === 'asesor') {
    params.push(req.user.asesor_id ?? ASESOR_NULO);
    asesorCond = 'AND n.asesor_id = $2';
  }
  const { rows } = await query(`
    SELECT date_trunc('month', p.fecha_emision)::date AS mes,
           count(DISTINCT p.id) AS polizas,
           COALESCE(SUM(p.prima_neta), 0) AS prima_neta,
           COALESCE(SUM(pg.recaudado), 0) AS recaudo
    FROM polizas p
    LEFT JOIN negocios n ON n.id = p.negocio_id
    LEFT JOIN LATERAL (
      SELECT SUM(pa.valor) AS recaudado FROM pagos pa WHERE pa.poliza_id = p.id
    ) pg ON TRUE
    WHERE p.fecha_emision >= date_trunc('month', now()) - ($1 || ' months')::interval
      ${asesorCond}
    GROUP BY 1 ORDER BY 1`, params);
  res.json(rows);
});

// ── KPIs comparativos: periodo actual vs anterior ────────────
// ?periodo=semana|mes|trimestre|ano&asesor_id&aseguradora_id&ramo_id&canal
produccionRouter.get('/kpis', async (req, res) => {
  const periodo = String(req.query.periodo ?? 'mes');
  const truncMap: Record<string, string> = { semana: 'week', mes: 'month', trimestre: 'quarter', ano: 'year' };
  const trunc = truncMap[periodo] ?? 'month';
  // Postgres no acepta 'quarter' como intervalo → se traduce a meses/años
  const intervaloMap: Record<string, string> = { semana: '1 week', mes: '1 month', trimestre: '3 months', ano: '1 year' };
  const intervalo = intervaloMap[periodo] ?? '1 month';

  const parsed = filtroSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'filtros_invalidos' });
  const filtros = scopeAsesor(req, parsed.data);
  const { where, params } = buildWhere(filtros);

  // Parametriza el rango: fecha_emision dentro del periodo actual y del anterior
  const rangos = `
    WITH periodos AS (
      SELECT
        date_trunc('${trunc}', CURRENT_DATE) AS ini_actual,
        date_trunc('${trunc}', CURRENT_DATE) + interval '${intervalo}' AS fin_actual,
        date_trunc('${trunc}', CURRENT_DATE) - interval '${intervalo}' AS ini_anterior,
        date_trunc('${trunc}', CURRENT_DATE) AS fin_anterior
    )`;

  const { rows } = await query<Record<string, unknown>>(`
    ${rangos}
    SELECT
      CASE WHEN p.fecha_emision >= per.ini_actual THEN 'actual' ELSE 'anterior' END AS periodo,
      count(DISTINCT p.id) AS polizas,
      count(DISTINCT p.cliente_id) AS clientes,
      COALESCE(SUM(p.prima_neta), 0) AS prima_neta,
      COALESCE(SUM(p.prima_total), 0) AS prima_total,
      COALESCE(SUM(pg.recaudado), 0) AS recaudo,
      COALESCE(SUM(pg.comision), 0) AS comision,
      COALESCE(AVG(NULLIF(p.prima_total, 0)), 0) AS ticket_promedio
    FROM polizas p
    CROSS JOIN periodos per
    LEFT JOIN negocios n ON n.id = p.negocio_id
    LEFT JOIN LATERAL (
      SELECT SUM(pa.valor) AS recaudado, SUM(pa.comision) AS comision
      FROM pagos pa WHERE pa.poliza_id = p.id
    ) pg ON TRUE
    ${where || 'WHERE TRUE'}
      AND p.fecha_emision >= per.ini_anterior
      AND p.fecha_emision < per.fin_actual
    GROUP BY 1`, params);

  const actual = (rows.find((r) => r.periodo === 'actual') ?? {}) as Record<string, unknown>;
  const anterior = (rows.find((r) => r.periodo === 'anterior') ?? {}) as Record<string, unknown>;
  const delta = (a: unknown, b: unknown) => {
    const av = Number(a ?? 0), bv = Number(b ?? 0);
    if (bv === 0) return av > 0 ? 100 : 0;
    return Math.round(((av - bv) / bv) * 1000) / 10;
  };
  res.json({
    periodo,
    actual,
    anterior,
    variacion: {
      polizas: delta(actual.polizas, anterior.polizas),
      prima_neta: delta(actual.prima_neta, anterior.prima_neta),
      recaudo: delta(actual.recaudo, anterior.recaudo),
      comision: delta(actual.comision, anterior.comision),
      clientes: delta(actual.clientes, anterior.clientes),
    },
  });
});

// ── Serie temporal configurable: dia | semana | mes ──────────
produccionRouter.get('/serie', async (req, res) => {
  const granularidad = ['dia', 'semana', 'mes'].includes(String(req.query.granularidad))
    ? String(req.query.granularidad) : 'mes';
  const truncMap: Record<string, string> = { dia: 'day', semana: 'week', mes: 'month' };

  const parsed = filtroSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'filtros_invalidos' });
  const { where, params } = buildWhere(scopeAsesor(req, parsed.data));
  const rangoDias = Math.min(Number(req.query.dias ?? 365), 1095);

  const { rows } = await query(`
    SELECT date_trunc('${truncMap[granularidad]}', p.fecha_emision)::date AS bucket,
           count(DISTINCT p.id) AS polizas,
           COALESCE(SUM(p.prima_neta), 0) AS prima_neta,
           COALESCE(SUM(pg.recaudado), 0) AS recaudo,
           COALESCE(SUM(pg.comision), 0) AS comision
    FROM polizas p
    LEFT JOIN negocios n ON n.id = p.negocio_id
    LEFT JOIN LATERAL (
      SELECT SUM(pa.valor) AS recaudado, SUM(pa.comision) AS comision
      FROM pagos pa WHERE pa.poliza_id = p.id
    ) pg ON TRUE
    ${where || 'WHERE TRUE'}
      AND p.fecha_emision >= CURRENT_DATE - ($${params.length + 1} || ' days')::interval
    GROUP BY 1 ORDER BY 1`, [...params, rangoDias]);
  res.json({ granularidad, data: rows });
});

// ── Comparativo por aseguradora (tablero) ────────────────────
produccionRouter.get('/comparativo/aseguradoras', async (req, res) => {
  const parsed = filtroSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'filtros_invalidos' });
  const { where, params } = buildWhere(scopeAsesor(req, parsed.data));
  const { rows } = await query(`
    SELECT asm.id AS aseguradora_id, asm.nombre AS aseguradora,
           count(DISTINCT p.id) AS polizas,
           count(DISTINCT p.cliente_id) AS clientes,
           COALESCE(SUM(p.prima_neta), 0) AS prima_neta,
           COALESCE(SUM(p.prima_total), 0) AS prima_total,
           COALESCE(SUM(pg.recaudado), 0) AS recaudo,
           COALESCE(SUM(pg.comision), 0) AS comision,
           count(DISTINCT s.id) AS siniestros,
           ROUND(100.0 * count(DISTINCT s.id) / NULLIF(count(DISTINCT p.id), 0), 1) AS tasa_siniestro_pct
    ${BASE_FROM}
    LEFT JOIN LATERAL (
      SELECT SUM(pa.valor) AS recaudado, SUM(pa.comision) AS comision
      FROM pagos pa WHERE pa.poliza_id = p.id
    ) pg ON TRUE
    LEFT JOIN siniestros s ON s.poliza_id = p.id
    ${where}
    GROUP BY asm.id, asm.nombre
    ORDER BY prima_neta DESC NULLS LAST`, params);

  // Prima del periodo inmediatamente anterior (misma duración) para variación
  const primaAnterior = new Map<number, number>();
  const { desde, hasta } = parsed.data;
  if (desde && hasta) {
    const d1 = new Date(`${desde}T00:00:00`);
    const d2 = new Date(`${hasta}T00:00:00`);
    const len = Math.round((d2.getTime() - d1.getTime()) / 86400000) + 1;
    const pHasta = new Date(d1); pHasta.setDate(pHasta.getDate() - 1);
    const pDesde = new Date(pHasta); pDesde.setDate(pDesde.getDate() - (len - 1));
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const prev = filtroSchema.parse({ ...parsed.data, desde: iso(pDesde), hasta: iso(pHasta) });
    const { where: w2, params: p2 } = buildWhere(scopeAsesor(req, prev));
    const { rows: prevRows } = await query(
      `SELECT p.aseguradora_id, COALESCE(SUM(p.prima_neta), 0) AS prima
       ${BASE_FROM} ${w2}
       GROUP BY p.aseguradora_id`, p2);
    for (const r of prevRows) primaAnterior.set(Number(r.aseguradora_id), Number(r.prima));
  }

  const total = rows.reduce((acc, r) => acc + Number(r.prima_neta), 0);
  res.json(rows.map((r: Record<string, unknown>) => {
    const prima = Number(r.prima_neta);
    const polizas = Number(r.polizas);
    const comision = Number(r.comision);
    const anterior = primaAnterior.get(Number(r.aseguradora_id));
    return {
      ...r,
      share_prima_pct: total > 0 ? Math.round((prima / total) * 1000) / 10 : 0,
      prima_promedio: polizas > 0 ? Math.round(prima / polizas) : 0,
      comision_rate_pct: prima > 0 ? Math.round((comision / prima) * 1000) / 10 : 0,
      prima_anterior: anterior ?? null,
      variacion_prima_pct: anterior && anterior > 0
        ? Math.round(((prima - anterior) / anterior) * 1000) / 10 : null,
    };
  }));
});

// Detalle de pólizas (paginado)
produccionRouter.get('/polizas', async (req, res) => {
  const parsed = filtroSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'filtros_invalidos' });
  const page = Math.max(Number(req.query.page ?? 1), 1);
  const limit = Math.min(Number(req.query.limit ?? 25), 100);
  const { where, params } = buildWhere(scopeAsesor(req, parsed.data));
  const { rows: count } = await query<{ n: string }>(
    `SELECT count(*) AS n ${BASE_FROM} ${where}`, params);
  const { rows } = await query(
    `SELECT p.*, c.numero_doc AS cliente_doc, c.nombres AS cliente_nombre,
            a.nombre AS asesor_nombre, asm.nombre AS aseguradora, rm.nombre AS ramo
     ${BASE_FROM} ${where}
     ORDER BY p.fecha_emision DESC NULLS LAST
     LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
  res.json({ total: Number(count[0]?.n ?? 0), page, limit, data: rows });
});

// Asesores disponibles para el filtro
produccionRouter.get('/catalogos/asesores', async (_req, res) => {
  const { rows } = await query('SELECT id, nombre FROM asesores WHERE activo = TRUE ORDER BY nombre');
  res.json(rows);
});

produccionRouter.get('/catalogos/ramos', async (_req, res) => {
  const { rows } = await query(
    "SELECT id, nombre FROM catalogos WHERE tipo IN ('ramo','subramo') AND activo = TRUE ORDER BY nombre");
  res.json(rows);
});

produccionRouter.get('/catalogos/aseguradoras', async (_req, res) => {
  const { rows } = await query(
    "SELECT id, nombre FROM catalogos WHERE tipo = 'aseguradora' AND activo = TRUE ORDER BY nombre");
  res.json(rows);
});
