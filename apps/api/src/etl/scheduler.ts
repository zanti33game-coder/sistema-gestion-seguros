import cron from 'node-cron';
import { env } from '../config/env.js';
import { runSync } from './sync.js';

/**
 * Scheduler ETL. Se activa con ETL_ENABLED=true.
 * - sync_polizas: cada 15 min (cron configurable)
 * - sync_pagos:   cada hora
 * - full sync:    diario 2am (carga histórica completa)
 */
export function startScheduler() {
  if (!env.ETL_ENABLED) {
    console.log('[etl] ETL_ENABLED=false, scheduler desactivado');
    return;
  }

  cron.schedule(env.ETL_CRON_POLIZAS, async () => {
    console.log('[etl] sync pólizas programado');
    await runSync('sync_polizas');
  });

  cron.schedule(env.ETL_CRON_PAGOS, async () => {
    console.log('[etl] sync pagos programado');
    await runSync('sync_pagos');
  });

  cron.schedule(env.ETL_CRON_FULL_SYNC, async () => {
    console.log('[etl] full sync nocturno');
    await runSync('full');
  });

  console.log('[etl] scheduler activo');
}
