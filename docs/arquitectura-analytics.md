# Arquitectura — Servicio de Analytics en Python

> Estado: **diseño aprobado, pendiente de implementación** (decisión 2026-12-23).
> Motivo: todo el cálculo analítico y numérico pesado se mueve a Python
> (pandas/numpy/scipy). TypeScript queda para auth, CRUD, ETL y orquestación.

## Visión general

```
Panel (React) ──► API Node (:4000) ──► Analytics Python (:8000)
                      │                      │
                      │ JWT + scopeAsesor    │ SELECT-only
                      ▼                      ▼
                  PostgreSQL (SSOT única — ambos servicios la leen)
```

- **`apps/api` (Node/TS)**: auth JWT, roles, CRUD, ETL Softseguros/Siigo,
  webhooks, y **gateway** hacia analytics. Valida todo antes de delegar.
- **`apps/analytics` (Python/FastAPI)**: TODO lo numérico — proyecciones,
  ratios, estadística, cohortes, scoring futuro. Solo lectura de Postgres.
- **`apps/panel` (React)**: sin cambios — sigue llamando `/api/...`.

## Estructura propuesta

```
apps/
  api/            # Express+TS — auth, CRUD, ETL, proxy a /api/analytics/*
  analytics/      # Python + FastAPI (NUEVO)
    app/
      main.py         # FastAPI app + middleware token interno
      db.py           # engine SQLAlchemy/psycopg (rol read-only)
      routers/        # produccion.py, metas.py, leads.py ...
      services/       # calculos.py (pandas), proyecciones.py, ratios.py
    requirements.txt  # o pyproject.toml + uv/pip
    tests/
  panel/          # React — sin cambios
```

## Contrato de comunicación

1. Panel llama `GET /api/analytics/<recurso>?filtros` al Node API.
2. Node valida JWT (`requireAuth`) + aplica `scopeAsesor` (IDOR) y
   `requireRole` si aplica.
3. Node reenvía a `ANALYTICS_URL` con header `X-Internal-Token`
   (secreto compartido en `.env`, distinto de JWT_SECRET).
4. Python verifica el token interno, ejecuta el cálculo y devuelve JSON.
5. Node devuelve la respuesta tal cual al panel.

**Regla de seguridad**: analytics NUNCA se expone a internet ni al panel
directo — solo `127.0.0.1:8000` o red interna, y solo acepta el token
interno. Toda la autorización vive en Node.

## Acceso a datos

- Rol PostgreSQL **`sgs_analytics_ro`** con `GRANT SELECT` únicamente.
  Python no puede escribir jamás — el ETL sigue siendo exclusivo de Node.
- Queries analíticas en SQL del servicio Python (no reusar las del API);
  pandas para series temporales, promedios móviles, percentiles.

## Qué se migra a Python (prioridad)

| Cálculo | Por qué Python |
|---|---|
| Proyecciones de producción (regresión/estacionalidad) | statsmodels/scipy |
| Semáforo de metas con umbrales estadísticos (z-score) | numpy/scipy |
| Siniestralidad por ramo/aseguradora (ratios, percentiles) | pandas |
| Cohortes de leads/conversión | pandas groupby |
| Lead scoring / ML | scikit-learn (futuro) |
| KPIs simples del dashboard | Opcional — pueden quedarse en Node |

Lo que NO se mueve: auth, CRUD de metas/incidencias/leads, ETL,
webhooks, ingestión pública (todo sigue en Node).

## Variables de entorno nuevas (`.env`)

```bash
# Servicio analytics
ANALYTICS_ENABLED=false          # true cuando el servicio exista
ANALYTICS_URL=http://127.0.0.1:8000
ANALYTICS_INTERNAL_TOKEN=        # secreto compartido Node↔Python
ANALYTICS_TIMEOUT_MS=10000

# Postgres read-only para analytics (crear con migrate o manual)
ANALYTICS_DATABASE_URL=postgresql://sgs_analytics_ro:***@localhost:5432/gestion_seguros
```

## Puesta en marcha (cuando se implemente)

```bash
cd apps/analytics
python -m venv .venv && .venv\Scripts\activate   # Windows
pip install -r requirements.txt
uvicorn app.main:app --port 8000 --host 127.0.0.1
```

Node lo detecta con `ANALYTICS_ENABLED=true`; si está apagado, los
endpoints `/api/analytics/*` responden 503 `analytics_deshabilitado`
(fallback graceful — el resto del sistema sigue igual).

## Infraestructura (VPS)

Un solo VPS aloja: nginx (HTTPS) → panel estático + Node :4000 +
Python :8000 (interno) + Postgres :5432 (interno). Costo de RAM extra
del servicio Python: ~100-200 MB. Supervisión con systemd
(`sgs-api.service`, `sgs-analytics.service`).

## Alternativas consideradas

- **Todo en Node**: más simple pero pandas/numpy no tienen equivalente
  maduro en JS para análisis estadístico.
- **Subprocesos Python desde Node**: frágil, sin aislamiento, sin tests
  independientes — descartado.
- **Reescribir todo en Python**: innecesario — Node ya cubre bien
  I/O, auth y ETL; el cambio es quirúrgico.
