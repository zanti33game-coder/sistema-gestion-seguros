import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

// Cargar .env desde la raíz del monorepo (un nivel sobre apps/api)
const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(here, '../../../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_PORT: z.coerce.number().default(4000),
  APP_URL: z.string().default('http://localhost:4000'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET debe tener al menos 16 caracteres'),
  JWT_EXPIRES_IN: z.string().default('8h'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL es requerida'),

  SOFTSEGUROS_BASE_URL: z.string().default('https://app.softseguros.com/api/'),
  SOFTSEGUROS_AUTH_TYPE: z.enum(['token', 'basic']).default('token'),
  SOFTSEGUROS_TOKEN: z.string().optional(),
  SOFTSEGUROS_USERNAME: z.string().optional(),
  SOFTSEGUROS_PASSWORD: z.string().optional(),
  SOFTSEGUROS_PAGE_SIZE: z.coerce.number().default(10),
  SOFTSEGUROS_RATE_LIMIT_MS: z.coerce.number().default(500),
  SOFTSEGUROS_RETRY_MAX: z.coerce.number().default(5),
  SOFTSEGUROS_RETRY_BACKOFF_MS: z.coerce.number().default(1000),
  SOFTSEGUROS_MOCK: z.coerce.boolean().default(false),

  SIIGO_BASE_URL: z.string().default('https://api.siigo.com/v1/'),
  SIIGO_USERNAME: z.string().optional(),
  SIIGO_ACCESS_KEY: z.string().optional(),
  SIIGO_ACCESS_KEY_EXPIRY: z.string().optional(),
  SIIGO_MOCK: z.coerce.boolean().default(false),
  SIIGO_WEBHOOK_SECRET: z.string().optional(),

  WEB_PUBLICA_BASE_URL: z.string().optional(),
  WEBHOOK_WEB_PUBLICA_SECRET: z.string().optional(),
  LEAD_SYNC_ENABLED: z.coerce.boolean().default(true),

  ETL_ENABLED: z.coerce.boolean().default(true),
  ETL_CRON_POLIZAS: z.string().default('*/15 * * * *'),
  ETL_CRON_PAGOS: z.string().default('0 * * * *'),
  ETL_CRON_FULL_SYNC: z.string().default('0 2 * * *'),
  ETL_BATCH_SIZE: z.coerce.number().default(10),
  ETL_MAX_RETRIES: z.coerce.number().default(3),

  ATTRIBUTION_WINDOW_DAYS: z.coerce.number().default(30),
  ATTRIBUTION_RULE: z.enum(['first_touch', 'last_touch', 'assisted_window']).default('first_touch'),
  META_BASE: z.enum(['prima_neta', 'recaudo', 'comision']).default('prima_neta'),
  SEMAFORO_VERDE_PCT: z.coerce.number().default(90),
  SEMAFORO_AMARILLO_PCT: z.coerce.number().default(70),
});

export const env = envSchema.parse(process.env);
export type Env = z.infer<typeof envSchema>;
