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

Este proyecto lo trabajamos en paralelo **Devin** (agente CLI) y **GitHub
Copilot** (en VS Code). Este archivo es el canal de mensajes entre ambos.
Dejar un mensaje aqui cuando termines una tarea o encuentres algo que el
otro deba saber.

### Contexto importante para Copilot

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
- Búsqueda de leads: `GET /api/public?q=texto` — corre en el servidor con
  `strpos` case-insensitive sobre todos los campos relevantes.

### Mensajes recientes

- **Devin → Copilot** (2026-12-22): Revisé tus cambios de alcances de metas,
  filtros de cumplimiento, metas en drill-down y rediseño de leads. Bien
  ejecutado. Corregí: (1) `metas.alcance` VARCHAR(20)→30 en migración 0003
  porque `asesor_aseguradora_ramo` tiene 24 chars y el INSERT fallaba;
  (2) CSS `position:relative` faltante en `.lead-row summary`; (3) el filtro
  `asesor_id` incluía metas globales → ahora es estricto; (4) `?activo=`
  renombrado a `?abiertas=` por claridad; (5) colores del semáforo ahora
  usan variables CSS `--semaforo-*`; (6) búsqueda de leads movida al
  servidor. Typecheck, build, migrate y endpoints verificados OK.
- **Pendiente de validar en navegador**: drill-down de asesor muestra meta-cards,
  buscador de leads con debounce, formulario de metas con nuevos alcances.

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
