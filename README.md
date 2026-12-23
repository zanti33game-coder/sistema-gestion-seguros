# SGS — Sistema de Gestión Interna para Agencia de Seguros

Plataforma privada de gestión interna para una agencia de seguros en Colombia.
Integra la operación de **Softseguros** (front-office), **Siigo Nube** (back-office
fiscal DIAN) y una **web pública** de captación, con tableros BI, metas
parametrizables y bitácora de incidencias.

> **Estado**: Prototipo funcional — corre 100% local con datos de simulación.
> Las integraciones externas están implementadas con mocks hasta tener credenciales.

---

## Características

### Dashboard BI
- KPIs comparativos (pólizas, prima neta, recaudo, comisión, clientes, ticket
  promedio) con **variación vs periodo anterior**
- Selector de periodo: semana / mes / trimestre / año
- Gráficos de línea (SVG) por día / semana / mes
- Filtros granulares: asesor, aseguradora, ramo, canal, tipo de póliza
- **Drill-down dinámico**: click en aseguradora o asesor → resumen con gráficos
  de quién vendió y cuánto

### Metas y semáforos
- Metas por periodo (mensual/anual) con alcance global, ramo, aseguradora,
  asesor y combinaciones asesor+aseguradora, asesor+ramo o asesor+aseguradora+ramo
- Semáforo de 4 colores: verde / amarillo / naranja / rojo (umbrales por meta)
- Bases de cálculo parametrizables: prima neta / recaudo / comisión
- Metas editables, duplicables y cerrables (congelan periodos pasados)
- Drill-down de asesor con sus metas abiertas del mes

### Leads y conversión
- Ingesta pública de leads (formularios, links de pago, cotizador) con UTM
- Funnel de conversión: nuevo → enviado → convertido / descartado
- Tasa de conversión por asesor, origen y canal
- Busqueda server-side con paginación, filtros de fecha y resultados desplegables
- Links de pago con token único por asesor/campaña y trazabilidad

### Bitácora y conocimiento
- Registro de incidencias operativas con causa raíz, solución y tiempo de
  resolución
- Tickets desde el botón de ayuda de la web pública → se convierten en
  incidencias
- Base de conocimiento con soluciones documentadas

### Integración y operación
- ETL paginado de Softseguros (la API devuelve máx. 10 registros/página)
- Reintentos con backoff exponencial + rate limit configurable
- Sincronización manual desde el panel y estado del último proceso en sidebar
- Exportación CSV del ranking de asesores
- Interfaz responsive para escritorio y móvil
- Webhooks idempotentes (`webhook_events` UNIQUE por source+key)
- Verificación HMAC en webhooks entrantes
- Auditoría: `sync_log`, `audit_log`, payloads crudos JSONB para reproceso

### Seguridad
- JWT + roles (`asesor` / `gerencia` / `admin`)
- Aislamiento por rol: un asesor solo ve su propia producción (anti-IDOR)
- bcrypt, helmet, CORS, rate-limit, SQL parametrizado, IPs hasheadas

---

## Stack

| Capa | Tecnología |
|---|---|
| Backend | Node.js + TypeScript + Express 4 (auth, CRUD, ETL, gateway) |
| Analytics | 🐍 Python + FastAPI (cálculos, proyecciones — pendiente, ver `docs/arquitectura-analytics.md`) |
| Frontend | React 18 + Vite + TypeScript (CSS propio) |
| Base de datos | PostgreSQL 16/19 (ACID + JSONB) |
| Auth | JWT + bcrypt |
| Scheduler ETL | node-cron |
| Validación | zod (Node) / pydantic (Python) |
| Monorepo | npm workspaces |

## Estructura

```
sistema-gestion-seguros/
├── apps/
│   ├── api/            # API REST + ETL + webhooks + scheduler
│   │   └── src/
│   │       ├── modules/       # auth, produccion, metas, incidencias, leads
│   │       ├── integrations/  # clientes Softseguros / Siigo (+ mocks)
│   │       ├── etl/           # sync.ts + scheduler.ts
│   │       ├── webhooks/      # receptores idempotentes
│   │       ├── middleware/    # JWT, roles, rate-limit
│   │       └── analytics/     # proxy → servicio Python (pendiente)
│   ├── analytics/     # 🐍 Python + FastAPI — cálculos/BI (diseño en docs/)
│   └── panel/          # React SPA (dashboard, metas, bitácora, leads)
├── database/migrations/  # SQL versionado (0001_init hasta 0004_leads_busqueda_indices)
├── docs/               # arquitectura.md, TABLAS.md, reglas-pendientes.md,
│                       # arquitectura-analytics.md, trazabilidad.md, estado-local.md
├── docker-compose.yml  # PostgreSQL para producción
├── .env.example        # plantilla de variables
└── package.json        # workspaces
```

## Puesta en marcha (local)

### Prerrequisitos
- Node.js 20+
- PostgreSQL 16/19 corriendo en `localhost:5432`
- Python 3.11+ (opcional — solo para el futuro servicio `apps/analytics`)

### Pasos

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar entorno
cp .env.example .env
# editar .env: DATABASE_URL con tu password de postgres,
# JWT_SECRET propio, etc.

# 3. Crear la base de datos (una sola vez)
createdb gestion_seguros
# o desde pgAdmin / psql: CREATE DATABASE gestion_seguros;

# 4. Migraciones + usuarios base
npm run db:migrate
npm run db:seed

# 5. Datos de simulación (opcional pero recomendado para demo)
npm run seed:demo -w apps/api

# 6. Levantar API y panel (dos terminales)
npm run dev:api      # → http://localhost:4000
npm run dev:panel    # → http://localhost:5173
```

### Credenciales demo

| Rol | Email | Password |
|---|---|---|
| Gerencia | gerencia@seguros.local | admin123 |
| Asesor | asesor@seguros.local | asesor123 |

---

## Scripts útiles

```bash
npm run dev:api          # API en modo watch (tsx)
npm run dev:panel        # Panel Vite en :5173
npm run db:migrate       # aplicar migraciones pendientes
npm run db:seed          # usuarios base
npm run seed:demo -w apps/api   # dataset de simulación realista
npm run build            # build de api + panel
npm run typecheck -w apps/api
```

## Variables de entorno clave

Ver `.env.example`. Destacadas:

| Variable | Propósito |
|---|---|
| `DATABASE_URL` | Conexión PostgreSQL |
| `JWT_SECRET` | Firma de tokens (cambiar en producción) |
| `SOFTSEGUROS_*` | URL, auth (token/basic), page_size=10, mock |
| `SIIGO_*` | Credenciales Siigo Nube + webhook secret |
| `WEBHOOK_WEB_PUBLICA_SECRET` | Firma HMAC de la web pública |
| `ETL_*` | Crons de sincronización y reintentos |
| `ATTRIBUTION_*`, `META_BASE`, `SEMAFORO_*` | **Reglas de negocio pendientes** parametrizadas |

## Reglas de negocio pendientes (parametrizadas)

Estas reglas esperan confirmación del cliente y están configurables sin tocar
código (tabla `configuracion` + `.env`):

1. Atribución de comisión link→pago tardío (`ATTRIBUTION_WINDOW_DAYS`, `ATTRIBUTION_RULE`)
2. Base de metas: prima neta / recaudo / comisión (`META_BASE`)
3. Umbrales de semáforo (`SEMAFORO_*` + `umbral_*` por meta)
4. Catálogos de Softseguros (sedes, etapas, estados, vendedores) → tabla `catalogos`
5. Alcance escritura vs solo lectura en Siigo Nube

Detalle en `docs/reglas-pendientes.md`.

## Integraciones

### Softseguros (`integrations/softseguros/client.ts`)
- Auth: Token o Basic · Paginación automática (10/página) · Backoff exponencial
- Endpoints: cliente por documento, negocio, póliza, pagopoliza, siniestro,
  aseguradora, ramomarca
- `SOFTSEGUROS_MOCK=true` → datos ficticios para desarrollo

### Siigo Nube (`integrations/siigo/client.ts`)
- customers, invoices (DIAN), credit-notes, vouchers, journals, reportes
- Soporta `X-Idempotency-Key` oficial de Siigo
- `SIIGO_MOCK=true` para desarrollo

### Webhooks (`webhooks/routes.ts`)
- `POST /api/webhooks/siigo` · `/softseguros` · `/web-publica`
- Idempotencia obligatoria: registra en `webhook_events` antes de procesar
- HMAC-SHA256 con `timingSafeEqual` si hay secreto configurado

## Despliegue

- `docker-compose.yml` levanta PostgreSQL (puerto 5433, alterno al nativo)
- Panel: `npm run build -w apps/panel` → servir `apps/panel/dist` estático
- API: `npm run build -w apps/api` → `node apps/api/dist/index.js`
- Recomendado: Railway/Render para MVP · VPS + nginx + SSL para producción

## Documentación

- `docs/para-el-cliente.md` — resumen ejecutivo sin tecnicismos
- `docs/documento-tecnico.md` — documento técnico completo del sistema
- `docs/instalacion-local.md` — instalar y correr en tu PC
- `docs/despliegue-produccion.md` — guía de despliegue a servidor
- `docs/arquitectura.md` — diagrama y decisiones técnicas
- `docs/arquitectura-analytics.md` — diseño del servicio Python de análisis
- `docs/TABLAS.md` — las 20 tablas con propósito y relaciones
- `docs/reglas-pendientes.md` — reglas de negocio por confirmar
- `docs/estado-local.md` — estado del entorno y canal entre agentes
- `docs/trazabilidad.md` — handoff entre sesiones/equipos
- `docs/refs/` — referencias visuales del cliente

## Estado del prototipo

| Módulo | Estado |
|---|---|
| Auth + roles + anti-IDOR | ✅ funcional |
| Dashboard BI + drill-down + línea/% | ✅ funcional |
| Metas combinadas + semáforo + edición/duplicado | ✅ funcional |
| Leads funnel + búsqueda/paginación desplegable | ✅ funcional |
| Sync manual + estado en sidebar + export CSV | ✅ funcional |
| Responsive móvil | ✅ validado |
| Bitácora + tickets | ✅ funcional |
| ETL Softseguros | ✅ con mock (falta credenciales reales) |
| Siigo Nube | ⚠️ stub (falta credenciales + mapeo de campos) |
| Web pública | ⏳ en desarrollo por el cliente |
| HTTPS / despliegue | ⏳ pendiente |
| Multi-tenant (SaaS) | ❌ no implementado (un cliente = una instalación) |
