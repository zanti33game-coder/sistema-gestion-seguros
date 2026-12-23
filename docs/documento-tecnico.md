# Documento técnico — SGS Sistema de Gestión Interna

> Versión: 1.0 · Fecha: 2026-12-23 · Estado: prototipo funcional en producción local
> Para arquitectura de decisión ver `arquitectura.md`; para esquema de BD ver `TABLAS.md`.

## 1. Propósito

Sistema privado de gestión para agencia de seguros en Colombia. Consolida
en un solo lugar lo que hoy está disperso: producción de Softseguros,
facturación fiscal de Siigo Nube, y la capa de negocio propia (metas,
semáforos, bitácora, leads, BI).

## 2. Stack

| Capa | Tecnología | Rol |
|---|---|---|
| API | Node.js 20+, Express 4, TypeScript (ESM) | Auth, CRUD, ETL, webhooks, gateway analytics |
| Panel | React 18, Vite, TypeScript, CSS propio | SPA interna (dark/light) |
| Base de datos | PostgreSQL 16/17/19 | SSOT transaccional + JSONB |
| Analytics | Python + FastAPI | **Diseñado, pendiente** — cálculos y BI pesado |
| ETL | node-cron + cliente HTTP propio | Sync paginado Softseguros/Siigo |
| Validación | zod (Node), pydantic (Python, futuro) | Contratos de entrada |
| Auth | JWT + bcrypt | Sesiones stateless con roles |
| Monorepo | npm workspaces | `apps/api`, `apps/panel`, futuro `apps/analytics` |

## 3. Modelo de datos (resumen)

Tablas transaccionales: `clientes`, `polizas`, `pagos`, `siniestros`,
`negocios`, `links_pago`, `leads`, `eventos_web`, `web_tickets`.

Tablas de negocio: `metas` (con alcances combinados), `incidencias`,
`base_conocimiento`, `asesores`, `usuarios`, `roles_permisos`.

Tablas de integración: `catalogos` (SSOT de ramos/aseguradoras/subramos),
`siigo_*`, `webhook_events`, `sync_log`, `audit_log`, `configuracion`.

Convenciones: SQL 100% parametrizado, upserts idempotentes por claves
externas (`softseguros_id`, `siigo_id`, `idempotency_key`), JSONB para
payloads crudos, `now()` para timestamps.

## 4. API — superficie principal

| Grupo | Endpoints | Auth |
|---|---|---|
| `/api/auth` | `POST /login`, `GET /me` | público / JWT |
| `/api/produccion` | `resumen`, `kpis`, `serie`, `por-asesor`, `por-ramos`, `comparativo/aseguradoras`, `polizas`, `catalogos/*` | JWT + scopeAsesor |
| `/api/metas` | CRUD + `cumplimiento` (semáforo) + `cerrar`/`abrir` | gerencia/admin |
| `/api/incidencias` | CRUD bitácora + stats | JWT |
| `/api/public` | POST leads/eventos/tickets (ingesta) + GET leads (PII) | POST público rate-limited / GET requireAuth |
| `/api/webhooks` | `siigo`, `softseguros`, `web-publica`, `GET /events` | HMAC opcional / ⚠️ events pendiente de auth |
| `/api/admin` | `POST /sync`, `GET /sync/status` | gerencia/admin |

> ⚠️ Deuda conocida: `GET /api/webhooks/events` aún sin `requireAuth`;
> `requireAuth` no revalida `usuarios.activo`. Ver pendientes.

## 5. ETL e integraciones

- **Softseguros** (SSOT operativa): paginación de 10/página, retry con
  backoff, rate limit configurable, modo mock para desarrollo.
  Upserts idempotentes por `softseguros_id` y clave natural
  `(tipo_doc, numero_doc)` en clientes.
- **Siigo Nube** (SSOT fiscal): stub + idempotency key; escritura
  deshabilitada hasta definir permisos (regla pendiente #5).
- **Webhooks**: `webhook_events` UNIQUE `(source, idempotency_key)` →
  replay seguro; HMAC `timingSafeEqual` cuando hay secreto configurado.
- **Scheduler**: crons configurables (`ETL_CRON_*`); full sync diario 2am.
- **Sync manual**: `POST /api/admin/sync` desde el panel + indicador de
  estado del último `sync_log` en el sidebar.

## 6. Seguridad

Implementado: JWT+roles, helmet, CORS por entorno, rate-limit
(login 10/min, webhooks 120/min, público 60/min), bcrypt, HMAC en
webhooks, IPs hasheadas (sha256) en eventos/tickets, `.env` fuera de git,
scopeAsesor anti-IDOR, SQL parametrizado, validación zod en entradas.

Pendiente producción: HTTPS, refresh tokens, `usuarios.activo` en JWT,
`audit_log` automático, auth en `/api/webhooks/events`, pentest,
`npm audit` en CI, backups Postgres.

## 7. Frontend

SPA React con router: Dashboard (KPIs + LineChart SVG + drill-down +
export CSV), Metas (CRUD + semáforo 4 niveles), Bitácora, Leads
(funnel + lista desplegable + búsqueda/paginación server-side).
Tema dark/light persistente, layout responsive (sidebar off-canvas <900px),
`ErrorAlert` desplegable para errores largos.

## 8. Analytics en Python (diseño aprobado)

`apps/analytics` (FastAPI) absorberá: proyecciones de producción,
semáforo estadístico (z-score), siniestralidad por ramo, cohortes,
lead scoring futuro. Node actúa de gateway (JWT + scopeAsesor +
token interno). Analytics solo lectura con rol DB `sgs_analytics_ro`.
Detalle completo: `docs/arquitectura-analytics.md`.

## 9. Operación

- Dev: `npm run dev:api` (:4000) + `npm run dev:panel` (:5173, proxy /api).
- Deploy: `docs/despliegue-produccion.md` (VPS + nginx + HTTPS + backups).
- Migraciones: `database/migrations/NNNN_*.sql`, nunca editar aplicadas.
- Reglas de negocio parametrizadas en `configuracion`/`.env`
  (`docs/reglas-pendientes.md`).

## 10. Métricas del código actual

- ~20 endpoints REST, 11 migraciones→4 aplicadas, 2 integraciones
  (1 real pendiente, 1 stub), 1 scheduler ETL, 5 páginas en el panel.
- Cobertura de tests: pendiente (no hay suite aún — recomendado pytest
  para analytics y vitest/jest para api al crecer).
