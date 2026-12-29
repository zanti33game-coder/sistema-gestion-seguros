# AGENTS.md — Contexto para agentes de IA

> Este archivo da contexto completo a cualquier IA/agente que trabaje en el repo.
> Léelo antes de modificar código. Complementa `README.md` (uso humano) y
> `docs/` (decisiones detalladas).

## Qué es este proyecto

**SGS — Sistema de Gestión Interna** para una agencia de seguros en Colombia.
Sistema privado (no público) que consolida:

- **Softseguros** = SSOT de clientes, pólizas, pagos, siniestros, comisiones
- **Siigo Nube** = SSOT fiscal (terceros DIAN, facturas, vouchers, contabilidad)
- **Este sistema** = SSOT de metas, semáforos, bitácora, base de conocimiento, BI
- **Web pública** (en desarrollo por el cliente) = leads, links de pago, eventos

## Stack

- Monorepo npm workspaces: `apps/api` (Express 4 + TS + tsx) + `apps/panel` (React 18 + Vite + TS)
- 🐍 `apps/analytics` (Python + FastAPI) — **diseño aprobado, pendiente de implementar**: todo el cálculo analítico/numerérico vive ahí; Node queda como gateway con auth+scopeAsesor. Ver `docs/arquitectura-analytics.md`.
- PostgreSQL 16/19 — ACID + JSONB (NO MongoDB por ahora; eventos web caben en JSONB)
- Auth JWT + bcrypt · Validación zod · Scheduler node-cron · `express-async-errors` (CRÍTICO: Express 4 no captura errores async — está importado en `index.ts`, no quitar)

## Comandos verificados

```bash
npm install
cp .env.example .env          # llenar DATABASE_URL, JWT_SECRET
createdb gestion_seguros      # una vez
npm run db:migrate            # migrations versionadas en database/migrations/
npm run db:seed               # usuarios base (gerencia/asesor)
npm run seed:demo -w apps/api # dataset realista (LIMPIA tablas transaccionales)
npm run dev:api               # :4000
npm run dev:panel             # :5173 (proxy /api → :4000)
npm run typecheck -w apps/api
npm run build -w apps/panel
```

Credenciales demo: `gerencia@seguros.local`/`admin123`, `asesor@seguros.local`/`asesor123`.

## Reglas de negocio PENDIENTES (parametrizadas, NO hardcodear)

Viven en tabla `configuracion` + `.env`. Documentadas en `docs/reglas-pendientes.md`:

1. Atribución comisión link→pago tardío → `attribution_window_days`, `attribution_rule`
2. Base de metas → `meta_base_default`, `metas.tipo_base` (prima_neta|recaudo|comision)
3. Umbrales semáforo → `semaforo_*_pct` + `umbral_*` por meta (4 niveles: verde/amarillo/naranja/rojo)
4. Catálogos Softseguros → tabla `catalogos` (sincronizar, no hardcodear IDs)
5. Escritura vs solo-lectura en Siigo → definir antes de implementar writes

## Convenciones de código

- TypeScript strict, ESM (`"type": "module"`, imports con `.js`)
- SQL 100% parametrizado (`$1,$2...`) — nunca concatenar valores
- Upserts idempotentes por `softseguros_id`/`siigo_id`/`idempotency_key` UNIQUE
- Fechas: columnas `DATE`/`TIMESTAMPTZ`, `now()` para timestamps
- JSONB para payloads crudos (`raw_softseguros`, `raw_siigo`, `payload`, `extra`)
- Panel: fetch wrapper en `src/api.ts` (`api()`), formato `fmtCOP`/`fmtPct`/`fmtFecha`,
  tema dark/light vía `data-theme` en `<html>` + `localStorage('sgs_theme')`
- Componentes nuevos en `apps/panel/src/components/`

## Gotchas conocidos (no repetir errores)

- **Postgres `interval '1 quarter'` NO existe** — trimestre = `'3 months'`. `date_trunc` sí acepta 'quarter'.
- **Un INSERT solo admite UN `ON CONFLICT`** — para dos claves únicas (softseguros_id + tipo_doc/numero_doc) hacer UPDATE primero y luego INSERT...ON CONFLICT.
- **Meta `global`/`aseguradora_ramo` duplica filas** si se joinea produccion por dimensión — siempre `GROUP BY m.id` + `SUM(pr.real)` y join por `IS NULL OR =` en cada dimensión.
- **IDOR**: en `produccion/routes.ts` TODO endpoint que use `buildWhere` debe pasar por `scopeAsesor(req, ...)` — un asesor solo ve lo suyo aunque pida otro `asesor_id`.
- **`/api/public`**: los POST de ingesta son públicos (rate-limited); cualquier GET con PII debe llevar `requireAuth` explícito.
- **`dotenv`**: `env.ts` carga `.env` desde la raíz del monorepo (no desde apps/api).
- **Metas**: `metaBaseSchema` (zod object) vs `metaSchema` (superRefine) — PATCH usa el base para `.partial()`.
- **seed-demo TRUNCATE**: nunca incluir `asesores` en TRUNCATE (rompe FK de usuarios); usar `UPDATE usuarios SET asesor_id=NULL` + `DELETE FROM asesores`.

## Seguridad (no regresionar)

JWT+roles · helmet · CORS · rate-limit (login 10/min, webhooks 120/min, público 60/min) ·
HMAC `timingSafeEqual` en webhooks · bcrypt · IPs hasheadas (sha256) en eventos/tickets ·
`.env` en .gitignore · scopeAsesor en producción · metas solo gerencia/admin.

Pendiente para producción: HTTPS, refresh tokens, audit_log automático, OWASP ZAP, escaneo npm audit.

## Estructura clave

```
apps/api/src/
  index.ts               # express + express-async-errors + montaje de routers
  config/env.ts          # zod-validated env (carga .env raíz)
  db/pool.ts             # pg Pool + withTransaction
  db/migrate.ts          # runner de database/migrations/*.sql
  db/seed.ts / seed-demo.ts
  middleware/auth.ts     # JWT, requireAuth, requireRole, rateLimit, scopeAsesor helpers
  modules/auth/          # login + /me
  modules/produccion/    # resumen, kpis, serie, por-asesor, por-ramos, comparativo/aseguradoras, polizas, catalogos
  modules/metas/         # CRUD + cumplimiento (semáforo 4 niveles) + cerrar/abrir
  modules/incidencias/   # bitácora CRUD + stats
  modules/leads/         # ingesta pública + stats (¡GET con requireAuth!)
  integrations/softseguros/client.ts  # paginate() itera next (10/pág), retry+backoff, mock
  integrations/siigo/client.ts        # stub con idempotency key
  etl/sync.ts            # runSync(job|'full') → sync_log
  etl/scheduler.ts       # crons ETL_*_CRON_*
  webhooks/routes.ts     # receiveEvent() idempotente → webhook_events
apps/analytics/           # 🐍 Python+FastAPI — cálculos/BI (pendiente, docs/arquitectura-analytics.md)
apps/panel/src/
  api.ts                 # fetch + token + fmt helpers
  App.tsx / components/Layout.tsx (nav + theme toggle)
  pages/ Dashboard.tsx (KPIs+LineChart+drill), Metas.tsx, Bitacora.tsx, Leads.tsx, Login.tsx
  components/LineChart.tsx  # SVG line chart, series con % share, perSeries option
database/migrations/     # 0001_init.sql hasta 0004_leads_busqueda_indices.sql
docs/                    # arquitectura*, TABLAS, reglas-pendientes, estado-local,
                         # trazabilidad, instalacion-local, despliegue-produccion,
                         # documento-tecnico, para-el-cliente
                         # trazabilidad.md, estado-local.md, arquitectura-analytics.md
```

## Estado y handoff actual

- La integración externa continúa en modo mock hasta recibir credenciales reales.
- Softseguros es SSOT operativa; Siigo es SSOT fiscal y solo debe usarse con mocks
  hasta definir permisos de escritura.
- Leads tienen búsqueda/paginación server-side y filtros de fecha.
- Dashboard incluye drill-down, tablero de aseguradoras (con variación vs
  periodo anterior) y exportación CSV.
- Metas admiten alcances simples y combinados entre asesor, aseguradora y ramo.
- `docs/estado-local.md` contiene el mensaje actual entre agentes y los pendientes.
- Antes de una sesión nueva, leer el historial Git y verificar `git status`.

## Protocolo de inicio de sesión (OBLIGATORIO para todo agente)

Al empezar a trabajar en este repo, en este orden:

1. `git status` + `git pull` — ver si hay cambios nuevos de otros agentes.
2. Leer `docs/estado-local.md`, sección **"Canal de comunicación"** — mensajes
   recientes, pendientes y qué está trabajando cada quien.
3. **Presentarse**: dejar un mensaje en `docs/estado-local.md` → "Mensajes
   recientes" con tu nombre/agente, fecha y qué vas a trabajar. Así el otro
   agente sabe que tomaste esa tarea y no la duplica.
4. Si eres un agente nuevo en el proyecto: leer `docs/coworking.md`
   (reglas multi-persona) y `docs/trazabilidad.md` (estado del handoff).
5. Al terminar: typecheck + build + commit + push, y **dejar mensaje** en
   `estado-local.md` con lo que hiciste y lo que sigue.

> Este proyecto lo trabajan varias personas/agentes en paralelo desde
> máquinas distintas. `master` siempre está limpio; cada tarea va en su
> rama. La pizarra de mensajes es `docs/estado-local.md` — `AGENTS.md`
> son reglas estables y casi no cambia.

## Al modificar

1. Lee `docs/TABLAS.md` antes de tocar esquema; nuevas tablas → nueva migración `NNNN_nombre.sql` (nunca editar migraciones aplicadas).
2. Nuevos endpoints de producción → pasar por `requireAuth` + `scopeAsesor`.
3. Nuevas reglas de negocio → `configuracion`/`.env`, no hardcodear.
4. Verifica: `typecheck` (api) + `build` (panel) + prueba el endpoint con curl/Invoke-RestMethod.
5. No commitear `.env`, datos reales de clientes, ni credenciales.

## Definition of Done (obligatorio para TODO agente)

Antes de dar una tarea por terminada, verifica TODOS estos puntos:

- [ ] `npm run typecheck -w apps/api` pasa sin errores
- [ ] `npm run build -w apps/panel` pasa sin errores
- [ ] SQL 100% parametrizado (`$1,$2...`), cero concatenación de valores
- [ ] Endpoints de producción con `requireAuth`; los que filtran por asesor pasan por `scopeAsesor`
- [ ] GETs con PII en `/api/public` llevan `requireAuth` explícito
- [ ] Reglas de negocio parametrizadas en `configuracion`/`.env` — nada hardcodeado
- [ ] Sin secretos, `.env` ni datos reales de clientes en el diff
- [ ] No se editaron migraciones ya aplicadas; cambios de esquema = migración nueva
- [ ] `express-async-errors` sigue importado en `index.ts`
- [ ] Mensaje de commit explica el POR QUÉ, no solo el qué
- [ ] Una tarea = una rama = un agente; no mezclar cambios no relacionados

