# SGS — Sistema de Gestión Interna
## Resumen para el cliente

> Documento ejecutivo · Sin tecnicismos · Versión dic-2026

## ¿Qué es?

Un sistema web privado que reúne en **una sola pantalla** toda la
información de la agencia que hoy está repartida entre varias plataformas:
producción de pólizas, recaudo, comisiones, metas del equipo y el
seguimiento de clientes potenciales (leads).

## ¿Qué hace hoy?

| Módulo | Qué resuelve |
|---|---|
| **Dashboard** | KPIs del negocio: pólizas, prima, recaudo y comisión del período — con comparativo contra el período anterior. Filtros por asesor, aseguradora y ramo. Gráfica de tendencia y exportación a Excel/CSV. |
| **Metas** | Cada asesor tiene metas de producción con semáforo de colores (verde/amarillo/naranja/rojo) según su avance. Metas por aseguradora, ramo o combinadas. |
| **Bitácora** | Registro de novedades e incidencias del equipo en un solo lugar, con estado y responsable. |
| **Leads** | Captura automática de clientes potenciales desde la web pública, con buscador, filtros por fecha y estado del embudo comercial. |

## ¿De dónde salen los datos?

- **Softseguros** → clientes, pólizas, pagos y comisiones (fuente principal)
- **Siigo Nube** → facturación y datos fiscales
- **La web pública** → leads y solicitudes de cotización
- **El sistema mismo** → metas, semáforos, bitácora y reportes propios

Los datos se **sincronizan automáticamente todos los días** y también se
pueden actualizar manualmente con un botón desde el panel.

## Seguridad y control de acceso

- Cada usuario entra con su correo y contraseña.
- **Los asesores solo ven su propia producción** — nadie ve datos ajenos.
- **Gerencia/administración** ven todo y configuran metas.
- El sistema funciona en **computador, portátil, tablet y celular**.

## ¿Qué falta para producción? (transparencia)

1. Conectar las **credenciales reales** de Softseguros y Siigo (hoy opera
   con datos de demostración).
2. Publicarlo en un **servidor con dominio propio** (~USD $6-12/mes).
3. Certificado de seguridad HTTPS (gratis).
4. Copias de seguridad automáticas de la base de datos.
5. Módulo de **análisis avanzado con Python** (proyecciones de ventas,
   alertas estadísticas, reportes predictivos) — ya está diseñado.

## Costos estimados de operación

| Concepto | Costo aprox. |
|---|---|
| Servidor (VPS) | USD $6-12/mes |
| Dominio | USD $10-25/año |
| Base de datos | Incluida en el servidor |
| **Total** | **~USD $8-15/mes** |

## Próximos pasos sugeridos

1. Revisar y aprobar el sistema en su estado actual (demo funcional).
2. Entregar credenciales de Softseguros/Siigo para conexión real.
3. Adquirir dominio y VPS (guía de despliegue ya preparada).
4. Definir reglas de negocio finales (comisiones, umbrales de semáforo).
5. Evaluar el módulo de análisis predictivo en Python.

---

*Documento técnico completo disponible en `docs/documento-tecnico.md`.
Para dudas funcionales, revisar `docs/estado-local.md`.*
