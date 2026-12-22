# Skill: verify — verificación SGS

Ejecuta la verificación estándar del proyecto antes de dar por terminada
cualquier tarea de código. Sigue el "Definition of Done" de `AGENTS.md`.

## Pasos

1. `npm run typecheck -w apps/api`
   - Si falla: corregir errores de tipos antes de continuar.
2. `npm run build -w apps/panel`
   - Si falla: corregir errores de build del frontend.
3. Si se tocaron rutas/endpoints:
   - Probar con `curl` o `Invoke-RestMethod` contra `localhost:4000`
     (requiere API corriendo: `npm run dev:api`)
   - Verificar auth: sin token debe dar 401; con token de asesor no debe
     ver datos de otros asesores (scopeAsesor).
4. Si se tocó esquema: confirmar que existe migración nueva en
   `database/migrations/` y que `npm run db:migrate` la aplica limpio.
5. `git status` — confirmar que `.env` y archivos con datos reales NO
   están en el diff.

## Notas

- Node en esta máquina: `C:\Program Files\nodejs` (agregar al PATH si
  `node`/`npm` no responden en shells nuevos).
- Postgres local: puerto 5432, `DATABASE_URL` en `.env` raíz.
- Credenciales demo: `gerencia@seguros.local`/`admin123`,
  `asesor@seguros.local`/`asesor123`.
