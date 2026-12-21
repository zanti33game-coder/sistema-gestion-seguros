# Tablas de la base de datos — `gestion_seguros`

Base de datos PostgreSQL 16/19. Esquema completo en `database/migrations/0001_init.sql`.
Núcleo transaccional ACID + columnas `JSONB` para datos semiestructurados (equivalente NoSQL).

## Identidad y acceso

| Tabla | Propósito | Clave única / nota |
|---|---|---|
| `usuarios` | Login del panel interno (asesor / gerencia / admin) | `email` UNIQUE, `password_hash` bcrypt |
| `asesores` | Catálogo de asesores comerciales (espejo de vendedores Softseguros) | `softseguros_id` UNIQUE |
| `roles_permisos` | Matriz rol → módulo → acción (sembrada por migración) | `(rol, modulo, accion)` UNIQUE |

## Espejo Softseguros (SSOT remoto → réplica local)

| Tabla | Propósito | Clave única / nota |
|---|---|---|
| `catalogos` | Aseguradoras, ramos, subramos, etapas, sedes, estados | `(tipo, origen, externo_id)` UNIQUE |
| `clientes` | Clientes consolidados de los 3 sistemas | `(tipo_doc, numero_doc)` UNIQUE — cero duplicados |
| `negocios` | Oportunidades comerciales con canal de origen y UTM | `softseguros_id` UNIQUE |
| `polizas` | Pólizas y anexos (individuales/colectivas) | `softseguros_id` UNIQUE, `anexo_de` self-FK |
| `poliza_historial` | Auditoría de cambios de estado/campos de pólizas | append-only |
| `pagos` | Recaudos (oficina / aseguradora / link web) con comisión y retención | `softseguros_id` UNIQUE |
| `siniestros` | Avisos y estados de siniestros | `softseguros_id` UNIQUE |

## Trazabilidad web pública / atribución

| Tabla | Propósito | Clave única / nota |
|---|---|---|
| `leads` | Leads de formularios y links de pago con UTM | `estado` trackeado hasta Softseguros |
| `links_pago` | Links de pago por asesor/campaña con token único | `token` UNIQUE |
| `eventos_web` | Pageviews, clicks, inicios de formulario (alto volumen, JSONB) | particionable/migrable a NoSQL |

## Siigo Nube (validación fiscal / contable)

| Tabla | Propósito | Clave única / nota |
|---|---|---|
| `siigo_terceros` | Terceros validados fiscalmente (DIAN) | `(tipo_doc, numero_doc)` UNIQUE |
| `siigo_facturas` | Facturas electrónicas con CUFE y estado DIAN | `siigo_id` UNIQUE |
| `siigo_vouchers` | Recibos de caja | `siigo_id` UNIQUE |

## BI: metas y configuración

| Tabla | Propósito | Clave única / nota |
|---|---|---|
| `metas` | Presupuesto mensual/anual por ramo, aseguradora o asesor | umbrales de semáforo por meta |
| `configuracion` | Reglas de negocio pendientes parametrizadas (JSONB) | `clave` PK |

## Bitácora y conocimiento

| Tabla | Propósito | Clave única / nota |
|---|---|---|
| `incidencias` | Fallos operativos con causa raíz, solución y tiempo de resolución | `estado`, `severidad`, `categoria` indexados |
| `web_tickets` | Tickets del botón de ayuda de la web pública → se convierten en incidencias | FK `incidencia_id` |
| `base_conocimiento` | Soluciones documentadas derivadas de incidencias resueltas | `publicado`, `vistas`, `utiles` |

## Integración: idempotencia y auditoría

| Tabla | Propósito | Clave única / nota |
|---|---|---|
| `webhook_events` | Todo evento entrante (Siigo/Softseguros/Web) antes de procesar | `(source, idempotency_key)` UNIQUE — idempotencia real |
| `sync_log` | Auditoría de cada corrida ETL (registros leídos/upsert/errores) | append-only |
| `audit_log` | Cambios en entidades locales (quién/cuándo/diff) | append-only |
| `schema_migrations` | Control de migraciones aplicadas | `filename` PK |

## Relaciones clave

```
clientes ──< negocios ──< polizas ──< pagos / siniestros / poliza_historial
   │            │             └── anexo_de (self)
   │            └── lead_id → leads
   ├──< siigo_terceros / siigo_facturas / siigo_vouchers
   └──< incidencias (cliente_id)

metas (alcance → ramo_id | aseguradora_id | asesor_id | global)
links_pago.asesor_id → asesores
leads.asesor_id / eventos_web.asesor_id → asesores
web_tickets ──< incidencias.web_ticket_id
```

## Datos de simulación (`npm run seed:demo -w apps/api`)

El script `apps/api/src/db/seed-demo.ts` limpia las tablas transaccionales y carga:

- 10 aseguradoras + 10 ramos + subramos (nombres reales del mercado: SURA, HDI, Colmena, AXA Colpatria, Bolívar…)
- 5 asesores con links de pago
- ~30 clientes colombianos con cédulas, emails y direcciones
- ~25 leads con UTM (google/facebook/instagram/whatsapp) y estados de conversión
- ~150 eventos web (pageviews, clicks en links, inicio de formularios)
- ~45 pólizas + negocios + pagos con comisión/retención + ~20% con siniestro
- Metas globales + por ramo prioritario (Autos/Vida/Salud) + SURA, 3 meses
- 12 incidencias con causa raíz y solución documentada
- 5 tickets web, datos Siigo de ejemplo, 1 artículo de base de conocimiento
