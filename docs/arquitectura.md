# Arquitectura — Sistema de Gestión Interna (Seguros)

## Visión general

```
┌─────────────┐   ┌──────────────┐   ┌──────────────────┐
│ Web Pública │──▶│  API interna │──▶│  PostgreSQL      │
│ (en dev.)   │   │  (apps/api)  │   │  (SSOT + JSONB)  │
└─────────────┘   └──────┬───────┘   └────────┬─────────┘
       │                 │                    │
       │ webhooks/leads  │ ETL (cron)         │
       ▼                 ▼                    ▼
              ┌─────────────────┐   ┌─────────────────┐
              │ Softseguros API │   │ Siigo Nube API  │
              │ (pólizas/pagos) │   │ (facturas/DIAN) │
              └─────────────────┘   └─────────────────┘
```

## Piezas

- **apps/api** — Express + TypeScript. Auth JWT con roles (`asesor`/`gerencia`/`admin`), módulos de producción/BI, metas con semáforo, bitácora, leads y webhooks.
- **apps/panel** — React + Vite. Dashboard, metas, bitácora, leads. Consume `/api` vía proxy en dev.
- **database/migrations** — SQL versionado; `npm run db:migrate` aplica en orden.
- **Capa ETL** (`apps/api/src/etl`) — `node-cron` + cliente Softseguros con paginación de 10, rate limit y backoff. Cada corrida queda en `sync_log`.
- **Webhooks** (`apps/api/src/webhooks`) — receptor idempotente: registra en `webhook_events` (UNIQUE source+key) antes de procesar.

## Reglas SSOT

| Dato | Fuente de verdad | Copia local |
|---|---|---|
| Clientes, pólizas, pagos, siniestros, comisiones | Softseguros | `clientes`, `polizas`, `pagos`, `siniestros` |
| Terceros, facturas DIAN, recibos de caja | Siigo Nube | `siigo_*` |
| Metas, semáforos, bitácora, base de conocimiento, BI consolidado | Este sistema | tablas propias |

## Seguridad implementada

- JWT + verificación de rol en cada módulo.
- `helmet`, CORS restringido, rate limit en login/webhooks/ingesta pública.
- Webhooks firmados con HMAC (si el secreto está configurado).
- Idempotencia obligatoria en `webhook_events`.
- Contraseñas con bcrypt; IPs hasheadas en eventos web (privacidad).
- Payloads crudos en `raw_*`/JSONB para reproceso sin pérdida.

## Variables de entorno

Ver `.env.example`. Las reglas de negocio pendientes (atribución, base de metas,
umbrales de semáforo, catálogos de Softseguros) viven en `configuracion` y `.env`
hasta confirmación del cliente.
