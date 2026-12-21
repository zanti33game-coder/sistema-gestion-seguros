# Reglas de negocio pendientes de confirmación

Estas reglas están **parametrizadas** (tabla `configuracion` + `.env`) hasta que
el cliente confirme los valores finales. No hardcodear.

| # | Regla | Dónde se configura | Valor actual |
|---|-------|--------------------|--------------|
| 1 | Atribución de comisión: cliente entra por link de asesor pero paga días después | `attribution_window_days`, `attribution_rule` | 30 días, `first_touch` |
| 2 | Base de cálculo de metas (prima neta / recaudo / comisión) | `meta_base_default`, `metas.tipo_base` | `prima_neta` |
| 3 | Umbrales del semáforo (% verde / amarillo) | `semaforo_verde_pct`, `semaforo_amarillo_pct`, `metas.umbral_*` | 90 / 70 |
| 4 | IDs de sedes, etapas, estados de póliza y vendedores en Softseguros | tabla `catalogos` (se sincroniza) + `poliza_estados_activos` | `['vigente','emitida','renovada']` |
| 5 | Alcance escritura vs solo lectura en Siigo Nube | flag por módulo (pendiente implementar) | solo lectura por defecto |

## Notas de integración

- **Softseguros `/poliza/`** devuelve máx. 10 registros/página → `paginate()` itera `next` hasta agotar. Reintentos con backoff exponencial + rate limit configurable.
- **Siigo Nube** soporta idempotencia oficial → enviar `X-Idempotency-Key` en POSTs.
- **Autenticación Softseguros**: soporta `Token` y `Basic` (`SOFTSEGUROS_AUTH_TYPE`).
- **Autenticación Siigo**: `username` + `access_key` con fecha de expiración → renovar manual o programar.
