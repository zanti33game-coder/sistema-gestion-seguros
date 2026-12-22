# Trazabilidad del trabajo

> Documento de reanudación para Copilot, Devin y otros agentes.
> Fecha de corte: 2026-12-22.

## Estado actual

- Proyecto prototipo funcional ejecutado en local.
- PostgreSQL activo en `localhost:5432`.
- API activa en `http://localhost:4000`.
- Panel activo en `http://localhost:5173`.
- Softseguros y Siigo usan mocks por falta de credenciales reales.
- Los cambios recientes están integrados en `master` y Git está limpio salvo documentación nueva.

## Entrega funcional

- Metas por alcance global, aseguradora, ramo, asesor y combinaciones.
- Metas editables, duplicables y cerrables.
- Drill-down de asesor con metas abiertas del mes.
- Leads desplegables con búsqueda server-side y paginación.
- Filtros de Leads por texto y rango de fechas.
- Estado de sincronización ETL visible para gerencia/admin.
- Exportación CSV del ranking de asesores.
- Dashboard responsive con filtros etiquetados y tablas con scroll.
- Mensajes de error desplegables con componente compartido.

## Historial reciente relevante

- `d58ed33`: alcances de metas combinados, drill-down y rediseño de leads.
- `c3f002d`: botón de actualización y sincronización desde el panel.
- `6ca33ff`: paginación/filtros, sync status, metas editables y CSV.
- `6749db5`: búsqueda ILIKE escapada para índices trigram.
- `bcc2bc1`: dashboard respeta el periodo en gráfica y tablas.
- `ed48792`: ajustes responsive móvil.
- `e14522a`: ErrorAlert compartido desplegable.
- `9fd7eb0`: tablas con ancho mínimo legible en móvil.
- `64cc206`: punto de reanudación y pendientes para la próxima sesión.

## Archivos principales modificados

- `apps/api/src/modules/metas/routes.ts`: alcances y cumplimiento.
- `apps/api/src/modules/leads/routes.ts`: búsqueda, fechas y paginación.
- `apps/api/src/index.ts`: endpoint de estado de sincronización.
- `apps/panel/src/pages/Metas.tsx`: crear, editar, duplicar y cerrar.
- `apps/panel/src/pages/Leads.tsx`: filtros, paginación y filas desplegables.
- `apps/panel/src/pages/Dashboard.tsx`: periodo, drill-down y CSV.
- `apps/panel/src/components/Layout.tsx`: sync status y navegación responsive.
- `apps/panel/src/components/ErrorAlert.tsx`: mensajes de error compartidos.
- `database/migrations/0004_leads_busqueda_indices.sql`: índices trigram y fecha.

## Integraciones pendientes

### Softseguros

- Implementación: `apps/api/src/integrations/softseguros/client.ts`.
- ETL: `apps/api/src/etl/sync.ts`.
- Variables: `SOFTSEGUROS_BASE_URL`, autenticación, usuario/token, password,
  page size, rate limit y reintentos.
- Al recibir credenciales reales: cambiar `SOFTSEGUROS_MOCK=false`.

### Siigo Nube

- Implementación: `apps/api/src/integrations/siigo/client.ts`.
- Variables: `SIIGO_BASE_URL`, usuario, access key y webhook secret.
- Mantener `SIIGO_MOCK=true` hasta validar credenciales y permisos.
- No implementar escrituras sin una decisión formal sobre módulos permitidos.

## Pendientes prioritarios

1. Proteger `GET /api/webhooks/events` con autenticación y validar usuarios activos en cada token.
2. Activar `ETL_ENABLED=true` solo cuando el entorno esté listo para sync automático.
3. Conectar Softseguros real y validar campos de pólizas, pagos y comisiones.
4. Conectar Siigo real sin escrituras hasta aprobación de alcance fiscal.
5. Sustituir el rate-limit en memoria si se despliega con varias instancias.
6. Revisar alertas de TypeScript obsoletas y ejecutar auditoría de dependencias.

## Comandos de reanudación

```bash
npm run dev:api
npm run dev:panel
npm run typecheck -w apps/api
npm run build -w apps/panel
npm run db:migrate
```

## Inicio recomendado para el próximo agente

1. Leer `AGENTS.md`.
2. Leer `docs/estado-local.md` y `docs/trazabilidad.md`.
3. Ejecutar `git pull`/`git status`.
4. Validar API y panel.
5. Resolver primero los pendientes de seguridad antes de nuevas integraciones.
