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

## Comandos útiles

```bash
npm run dev:api      # API en :4000
npm run dev:panel    # Panel en :5173 (proxy /api → :4000)
npm run db:migrate   # migraciones
npm run typecheck -w apps/api
npm run build -w apps/panel
```

Credenciales demo: `gerencia@seguros.local`/`admin123`, `asesor@seguros.local`/`asesor123`.
