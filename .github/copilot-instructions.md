# Instrucciones para Copilot — SGS Sistema de Gestión

> **Fuente única de verdad: `AGENTS.md` en la raíz del repo.**
> Léelo completo antes de proponer o escribir código. Este archivo solo
> adapta esas reglas al formato de Copilot; si hay conflicto, gana AGENTS.md.

## Resumen del proyecto

Sistema de gestión interna para agencia de seguros (Colombia). Monorepo npm
workspaces: `apps/api` (Express 4 + TypeScript) + `apps/panel` (React 18 + Vite).
PostgreSQL como SSOT local; Softseguros y Siigo Nube como fuentes externas.

## Antes de escribir código, verifica

- `npm run typecheck -w apps/api` pasa
- `npm run build -w apps/panel` pasa
- Todo SQL usa parámetros `$1,$2...` — nunca concatenar valores
- Endpoints de producción llevan `requireAuth` + `scopeAsesor`
- Reglas de negocio van a `configuracion`/`.env`, nunca hardcodeadas
- No se editan migraciones ya aplicadas (nueva migración `NNNN_nombre.sql`)
- No commitear `.env`, secretos ni datos reales de clientes

## Estilo

- TypeScript strict, ESM con imports `.js`
- Código compacto, sin comentarios obvios; comentar el "por qué", no el "qué"
- Panel: usar `api()` de `src/api.ts`, `fmtCOP`/`fmtPct`/`fmtFecha`
- Componentes nuevos en `apps/panel/src/components/`

## Comunicación entre agentes (multi-persona)

Este repo lo trabajan varias personas/agentes en paralelo (Devin CLI,
Copilot, otros). **Antes de trabajar**:

1. `git status` + `git pull`
2. Leer `docs/estado-local.md` → sección "Canal de comunicación"
3. Dejar mensaje de presentación en "Mensajes recientes" con tu nombre y
   la tarea que vas a tomar — evita duplicar trabajo
4. Al terminar: verificar (typecheck + build) + commit/push + mensaje en
   `estado-local.md` con lo hecho y lo pendiente

Reglas de convivencia en `docs/coworking.md`. Si hay conflicto entre este
archivo y `AGENTS.md`, gana `AGENTS.md`.

## Comandos útiles

```bash
npm run dev:api      # API en :4000
npm run dev:panel    # Panel en :5173 (proxy /api → :4000)
npm run db:migrate   # migraciones
npm run typecheck -w apps/api
npm run build -w apps/panel
```

Credenciales demo: `gerencia@seguros.local`/`admin123`, `asesor@seguros.local`/`asesor123`.
