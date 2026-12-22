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
- No se encontró un clúster iniciado ni un servicio PostgreSQL registrado en esta sesión.
- Puerto 5432 cerrado antes del reinicio.
- Puerto Docker 5433 cerrado; Docker Desktop no quedó disponible en PATH.

## Configuracion local

El archivo `.env` de este repositorio apunta a:

```text
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/gestion_seguros
```

Tambien quedaron activados los modos mock para Softseguros y Siigo, y el scheduler ETL fue desactivado.

## Pendiente despues del reinicio

1. Verificar si PostgreSQL inicia automaticamente como servicio.
2. Confirmar `5432` con `Test-NetConnection 127.0.0.1 -Port 5432`.
3. Crear la base `gestion_seguros` si no existe.
4. Ejecutar `npm run db:migrate`.
5. Ejecutar `npm run db:seed`.
6. Opcional: `npm run seed:demo -w apps/api`.
7. Reiniciar API y panel y validar `/health`.

## Nota

No se modifico codigo de negocio ni se aplicaron migraciones. No se debe reiniciar ni sobrescribir cambios paralelos realizados por otro agente.
