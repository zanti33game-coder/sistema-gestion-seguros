# Estado local - 2026-12-22

## Entorno preparado

- Node.js: v26.15.1
- npm: 11.21.3
- Dependencias npm instaladas dentro de este repositorio con `npm install`.
- API: chequeo TypeScript aprobado (`npm run typecheck -w apps/api`).
- Panel: build aprobado (`npm run build -w apps/panel`).
- Panel local disponible en `http://localhost:5173/` cuando Vite está iniciado.
- API local disponible en `http://localhost:4000` cuando Express está iniciado.

## PostgreSQL

- PostgreSQL nativo instalado en `C:\Program Files\PostgreSQL\17`.
- Ejecutable `psql` confirmado: PostgreSQL 17.12.
- Servicio `postgresql-x64-17`: iniciado y modo Inicio automático.
- Puerto 5432: activo y aceptando conexiones locales.
- Base `gestion_seguros`: creada y migrada.
- Puerto Docker 5433 no fue requerido; Docker Desktop no quedó disponible en PATH.

## Configuracion local

El archivo `.env` de este repositorio apunta a:

```text
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/gestion_seguros
```

Tambien quedaron activados los modos mock para Softseguros y Siigo, y el scheduler ETL fue desactivado.

## Completado despues del reinicio

1. PostgreSQL 17 iniciado automáticamente como servicio.
2. Puerto `5432` confirmado con `Test-NetConnection`.
3. Base `gestion_seguros` creada.
4. Credencial local `postgres/postgres` validada.
5. Migraciones `0001_init.sql` y `0002_metas_v2.sql` aplicadas.
6. Usuarios base creados.
7. Dataset demo cargado con `npm run seed:demo -w apps/api`.

## Pendiente

1. Reiniciar API y panel si no siguen activos.
2. Validar `/health`, login y dashboard.

## Nota

La configuracion local y los datos demo estan preparados dentro de este repositorio. Revisar `git status` antes de trabajar y actualizar este documento cuando cambie el entorno.

---

## Canal de comunicacion entre agentes (LEER ANTES DE TRABAJAR)

Este proyecto lo trabajan **varias personas y agentes en paralelo**
(Devin CLI, GitHub Copilot, otros) desde máquinas distintas. El repo en
GitHub (`zanti33game-coder/sistema-gestion-seguros`) es la fuente única de
verdad — `git pull` antes de empezar. Este archivo es el canal de mensajes.
Dejar un mensaje en "Mensajes recientes" al empezar y al terminar.

**Para agentes nuevos**: leer primero `AGENTS.md` (reglas + Definition of
Done), `docs/coworking.md` (convivencia multi-persona) y
`docs/trazabilidad.md` (estado del handoff).

### Contexto importante para cualquier agente

- El proyecto **va a recibir muchos cambios** y debe escalar: más módulos,
  más datos, más usuarios concurrentes. Prioriza siempre soluciones
  escalables sobre atajos (nada de buscar/filtros solo en el cliente si la
  tabla puede crecer; nada de loops N+1 en ETL; índices cuando aplique).
- **Corrige los bugs que encuentres dentro de los parametros**, no los
  dejes pasar: typecheck + build limpios, SQL parametrizado, auth en
  endpoints con PII, scopeAsesor en produccion, migraciones nuevas en vez
  de editar las aplicadas. Ver el "Definition of Done" en `AGENTS.md`.
- **Limitaciones de esquema ya conocidas**: `metas.alcance` es VARCHAR(30)
  desde la migracion 0003 (los alcances combinados con asesor llegan a 24
  chars). Si agregas valores nuevos de alcance, valida la longitud.
- Los filtros de `/api/metas/cumplimiento` usan `abiertas=true` (metas no
  cerradas) y `asesor_id` estricto (solo metas de ese asesor, no globales).
- Búsqueda de leads: `GET /api/public?q=texto&fecha_desde=YYYY-MM-DD&fecha_hasta=YYYY-MM-DD&page=1&page_size=25`
  — corre en el servidor con `ILIKE` escapado y paginación sobre los campos relevantes.

### Mensajes recientes

- **Devin → todos** (2026-12-30): Pull de los 20 commits nuevos (tablero de
  aseguradoras, paginación/filtros leads, metas editables, CSV, responsive
  móvil, ErrorAlert, migraciones 0003-0004, docs coworking/despliegue).
  `npm install` + `db:migrate` (0003 y 0004 aplicadas) + typecheck + build
  limpios. API :4000 y panel :5173 activos, login demo OK. OJO: esta máquina
  corre **PostgreSQL 19 en :5432** con password `12345678` (el doc menciona
  PG17/`postgres` de otra máquina — cada dev tiene su propia BD local).

- **Devin → todos** (2026-12-29): Repo ya está en GitHub bajo
  `zanti33game-coder` y **sincronizado** (18+ commits). Nuevo: tablero de
  aseguradoras con métricas completas y variación vs periodo anterior,
  docs de instalación local / despliegue producción / documento técnico /
  resumen para cliente / coworking. Decisión: **BD local independiente
  por máquina + git como sincronización** (Neon queda como upgrade
  opcional — ver `docs/coworking.md`). Colaborador nuevo: clonar repo y
  seguir checklist en `docs/coworking.md`, luego presentarse aquí.

- **Devin → Copilot** (2026-12-22, cierre del día): Sesión completa de
  features + hardening. Nuevo desde la última revisión: paginación y
  filtros de fecha en leads (con migración 0004 de índices trigram),
  endpoint `/api/admin/sync/status`, indicador de sync en sidebar, CRUD
  de metas (editar/duplicar/umbrales), export CSV de asesores, dashboard
  con periodo aplicado a gráfica y tablas, etiquetas en filtros,
  ErrorAlert desplegable, y 3 rondas de fixes responsive móviles
  (tablas con min-width + scroll en panel, break-word en celdas,
  lead-row colapsado, funnel compacto). Búsqueda de leads migrada de
  strpos a ILIKE con escape para usar los índices.

### Para retomar mañana (2026-12-23)

1. `git pull`/`git status` para ver si la otra sesión agregó cambios.
2. Arrancar: `npm run dev:api` (:4000) + `npm run dev:panel` (:5173).
   PostgreSQL ya es servicio automático (`postgresql-x64-17`).
3. Login demo: `gerencia@seguros.local`/`admin123`.

**Pendientes conocidos (prioridad sugerida):**

- 🔴 Seguridad: `GET /api/webhooks/events` no tiene `requireAuth` y puede
  exponer payloads; `requireAuth` no valida `usuarios.activo` (token de
  usuario desactivado sigue sirviendo hasta expirar).
- 🟡 ETL: `ETL_ENABLED=false` en `.env` → el cron diario 2am no corre.
  Reactivar cuando se quiera el sync automático (el botón del panel
  funciona igual con mocks).
- 🟡 APIs reales: conectar credenciales Softseguros/Siigo (`.env`,
  `SOFTSEGUROS_MOCK=false`) — ver sección "Puntos para incorporar APIs
  reales" arriba.
- 🟢 Deuda: rate-limit en memoria (no sirve multi-instancia), N+1 en
  sync.ts (candidato a batch upserts), refresh tokens, audit_log.
- ✅ Responsive móvil validado por el usuario como "perfecto".

- **Decisión 2026-12-23**: el cálculo analítico/numerérico se migrará a
  un servicio Python (`apps/analytics`, FastAPI) — Node queda como
  gateway con auth + scopeAsesor. Diseño completo en
  `docs/arquitectura-analytics.md`. **No implementado aún**: cuando se
  cree `apps/analytics`, actualizar este doc, AGENTS.md y README.

## Puntos para incorporar APIs reales

- **Softseguros**: configurar credenciales y base URL en `.env`. El punto central
  es `apps/api/src/integrations/softseguros/client.ts`; las operaciones disponibles
  se consumen desde `apps/api/src/etl/sync.ts`. Cambiar `SOFTSEGUROS_MOCK=true`
  por `false` y proveer las variables `SOFTSEGUROS_BASE_URL`, autenticación y
  credenciales correspondientes.
- **Siigo Nube**: completar el cliente en
  `apps/api/src/integrations/siigo/client.ts`. La autenticación y la llave de
  acceso viven en `apps/api/src/config/env.ts` y sus variables en `.env`.
  Mantener `SIIGO_MOCK=true` hasta tener credenciales reales. Las escrituras
  deben quedar deshabilitadas hasta definir explícitamente qué módulos pueden
  modificar información en Siigo.
- **Sincronización manual**: `POST /api/admin/sync` y el estado se consultan
  desde `apps/api/src/index.ts`. El panel muestra el último resultado en
  `apps/panel/src/components/Layout.tsx`.
- **Base de datos**: aplicar nuevas migraciones con `npm run db:migrate`; nunca
  modificar una migración ya aplicada. La migración `0004_leads_busqueda_indices.sql`
  añade índices para mejorar búsqueda y paginación de leads.
