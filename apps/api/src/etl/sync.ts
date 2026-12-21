import { env } from '../config/env.js';
import { softseguros, softsegurosMock } from '../integrations/softseguros/client.js';
import { query, withTransaction } from '../db/pool.js';

/**
 * ETL de Softseguros -> PostgreSQL.
 * - Lee TODOS los registros paginados (10/página) con reintentos.
 * - Upserts idempotentes por softseguros_id UNIQUE.
 * - Registra cada corrida en sync_log.
 */

type Row = Record<string, unknown>;

async function upsertCatalogo(tipo: string, items: Row[]) {
  for (const it of items) {
    const externoId = String(it.id ?? it.codigo ?? '');
    const nombre = String(it.nombre ?? it.descripcion ?? externoId);
    await query(
      `INSERT INTO catalogos (tipo, origen, externo_id, nombre, extra, sincronizado_en)
       VALUES ($1,'softseguros',$2,$3,$4, now())
       ON CONFLICT (tipo, origen, externo_id)
       DO UPDATE SET nombre = EXCLUDED.nombre, extra = EXCLUDED.extra, sincronizado_en = now()`,
      [tipo, externoId, nombre, JSON.stringify(it)],
    );
  }
}

async function syncClientes() {
  const source = env.SOFTSEGUROS_MOCK ? softsegurosMock.clientes() : softseguros.clientes();
  let leidos = 0, upsert = 0, errores = 0;
  for await (const page of source as AsyncGenerator<Row[]>) {
    for (const c of page) {
      leidos++;
      try {
        const tipoDoc = String(c.tipo_documento ?? c.tipo_doc ?? '');
        const numDoc = String(c.numero_documento ?? c.numero_doc ?? '');
        const ssId = c.id ?? null;
        // 1) Si ya existe por softseguros_id → update directo
        const upd = await query(
          `UPDATE clientes SET nombres=$2, apellidos=$3, email=$4, telefono=$5,
             raw_softseguros=$6, actualizado_en=now()
           WHERE softseguros_id = $1 RETURNING id`,
          [ssId, c.nombres ?? null, c.apellidos ?? null, c.email ?? null, c.telefono ?? null, c]);
        if (!upd.rows[0]) {
          // 2) Upsert por clave natural (tipo_doc, numero_doc)
          await query(
            `INSERT INTO clientes (tipo_doc, numero_doc, nombres, apellidos, email, telefono,
                                   softseguros_id, raw_softseguros, actualizado_en)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
             ON CONFLICT (tipo_doc, numero_doc) DO UPDATE SET
               nombres = EXCLUDED.nombres, apellidos = EXCLUDED.apellidos,
               email = EXCLUDED.email, telefono = EXCLUDED.telefono,
               softseguros_id = EXCLUDED.softseguros_id,
               raw_softseguros = EXCLUDED.raw_softseguros, actualizado_en = now()`,
            [tipoDoc, numDoc, c.nombres ?? null, c.apellidos ?? null,
             c.email ?? null, c.telefono ?? null, ssId, c],
          );
        }
        upsert++;
      } catch { errores++; }
    }
  }
  return { leidos, upsert, errores };
}

async function syncPolizas() {
  const source = env.SOFTSEGUROS_MOCK ? softsegurosMock.polizas() : softseguros.polizas();
  let leidos = 0, upsert = 0, errores = 0;

  for await (const page of source as AsyncGenerator<Row[]>) {
    for (const p of page) {
      leidos++;
      try {
        await withTransaction(async (client) => {
          // Resolver cliente por documento (clave natural) o softseguros_id
          const cli = (p.cliente ?? {}) as Row;
          const tipoDoc = String(cli.tipo_documento ?? '');
          const numDoc = String(cli.numero_documento ?? '');
          let clienteId: string | null = null;
          if (numDoc) {
            const r = await client.query<{ id: string }>(
              'SELECT id FROM clientes WHERE numero_doc = $1 ORDER BY actualizado_en DESC LIMIT 1', [numDoc]);
            clienteId = r.rows[0]?.id ?? null;
          }
          if (!clienteId) {
            // Cliente no sincronizado aún: crear stub mínimo para no perder la póliza
            const ins = await client.query<{ id: string }>(
              `INSERT INTO clientes (tipo_doc, numero_doc, softseguros_id, raw_softseguros)
               VALUES ($1,$2,$3,$4)
               ON CONFLICT (tipo_doc, numero_doc) DO UPDATE SET actualizado_en = now()
               RETURNING id`,
              [tipoDoc || 'ND', numDoc || `SS-${p.id}`, p.cliente_id ?? null, cli]);
            clienteId = ins.rows[0].id;
          }

          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO polizas (softseguros_id, cliente_id, aseguradora_id, ramo_id, subramo_id,
                                 tipo, estado, prima_neta, prima_total, fecha_emision,
                                 fecha_vencimiento, raw_softseguros, actualizado_en)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now())
             ON CONFLICT (softseguros_id) DO UPDATE SET
               estado = EXCLUDED.estado, prima_neta = EXCLUDED.prima_neta,
               prima_total = EXCLUDED.prima_total, raw_softseguros = EXCLUDED.raw_softseguros,
               actualizado_en = now()
             RETURNING id`,
            [p.id ?? null, clienteId,
             await catalogoId(client, 'aseguradora', p.aseguradora),
             await catalogoId(client, 'ramo', p.ramo),
             await catalogoId(client, 'subramo', p.subramo),
             String(p.tipo ?? 'individual'), String(p.estado ?? ''),
             num(p.prima_neta), num(p.prima_total),
             fecha(p.fecha_emision), fecha(p.fecha_vencimiento), p],
          );
          void rows;
        });
        upsert++;
      } catch { errores++; }
    }
  }
  return { leidos, upsert, errores };
}

async function catalogoId(client: import('pg').PoolClient, tipo: string, valor: unknown): Promise<number | null> {
  if (valor == null) return null;
  const externoId = String(valor);
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO catalogos (tipo, origen, externo_id, nombre)
     VALUES ($1,'softseguros',$2,$2)
     ON CONFLICT (tipo, origen, externo_id) DO UPDATE SET sincronizado_en = now()
     RETURNING id`, [tipo, externoId]);
  return rows[0]?.id ?? null;
}

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function fecha(v: unknown): string | null {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

async function syncPagos() {
  const source = env.SOFTSEGUROS_MOCK ? null : softseguros.pagos();
  if (!source) return { leidos: 0, upsert: 0, errores: 0 };
  let leidos = 0, upsert = 0, errores = 0;
  for await (const page of source as AsyncGenerator<Row[]>) {
    for (const pg of page) {
      leidos++;
      try {
        const polizaSsId = pg.poliza ?? pg.id_poliza;
        await query(
          `INSERT INTO pagos (softseguros_id, poliza_id, valor, fecha_pago, medio_pago,
                              comision, retencion, estado, raw_softseguros, actualizado_en)
           SELECT $1, p.id, $3, $4, $5, $6, $7, $8, $9, now()
           FROM polizas p WHERE p.softseguros_id = $2
           ON CONFLICT (softseguros_id) DO UPDATE SET
             valor = EXCLUDED.valor, estado = EXCLUDED.estado,
             raw_softseguros = EXCLUDED.raw_softseguros, actualizado_en = now()`,
          [pg.id ?? null, polizaSsId ?? null, num(pg.valor), fecha(pg.fecha),
           pg.medio_pago ?? null, num(pg.comision), num(pg.retencion),
           pg.estado ?? null, pg],
        );
        upsert++;
      } catch { errores++; }
    }
  }
  return { leidos, upsert, errores };
}

async function syncSiniestros() {
  const source = env.SOFTSEGUROS_MOCK ? null : softseguros.siniestros();
  if (!source) return { leidos: 0, upsert: 0, errores: 0 };
  let leidos = 0, upsert = 0, errores = 0;
  for await (const page of source as AsyncGenerator<Row[]>) {
    for (const s of page) {
      leidos++;
      try {
        const polizaSsId = s.poliza ?? s.id_poliza;
        await query(
          `INSERT INTO siniestros (softseguros_id, poliza_id, tipo_siniestro, estado,
                                   fecha_aviso, fecha_cierre, valor_reclamado, valor_pagado,
                                   raw_softseguros, actualizado_en)
           SELECT $1, p.id, $3, $4, $5, $6, $7, $8, $9, now()
           FROM polizas p WHERE p.softseguros_id = $2
           ON CONFLICT (softseguros_id) DO UPDATE SET
             estado = EXCLUDED.estado, raw_softseguros = EXCLUDED.raw_softseguros,
             actualizado_en = now()`,
          [s.id ?? null, polizaSsId ?? null, s.tipo ?? s.descripcion ?? null,
           s.estado ?? null, fecha(s.fecha_aviso ?? s.fecha), fecha(s.fecha_cierre),
           num(s.valor_reclamado ?? s.valor), num(s.valor_pagado), s],
        );
        upsert++;
      } catch { errores++; }
    }
  }
  return { leidos, upsert, errores };
}

const JOBS: Record<string, () => Promise<{ leidos: number; upsert: number; errores: number }>> = {
  sync_clientes: syncClientes,
  sync_polizas: syncPolizas,
  sync_pagos: syncPagos,
  sync_siniestros: syncSiniestros,
};

export async function runSync(job: keyof typeof JOBS | 'full') {
  const jobs = job === 'full' ? Object.keys(JOBS) as (keyof typeof JOBS)[] : [job];
  const resultados: Record<string, unknown> = {};

  for (const j of jobs) {
    const { rows } = await query<{ id: string }>(
      `INSERT INTO sync_log (job, origen, estado) VALUES ($1,'softseguros','running') RETURNING id`, [j]);
    const logId = rows[0].id;
    try {
      const r = await JOBS[j]();
      await query(
        `UPDATE sync_log SET estado='success', registros_leidos=$2, registros_upsert=$3,
                           registros_error=$4, terminado_en=now() WHERE id=$1`,
        [logId, r.leidos, r.upsert, r.errores]);
      resultados[j] = { ...r, estado: 'success' };
    } catch (err) {
      await query(
        `UPDATE sync_log SET estado='failed', detalle=$2, terminado_en=now() WHERE id=$1`,
        [logId, { error: String(err) }]);
      resultados[j] = { estado: 'failed', error: String(err) };
    }
  }
  return resultados;
}
