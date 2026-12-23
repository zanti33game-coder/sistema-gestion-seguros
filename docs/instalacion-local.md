# Instalación local — SGS Sistema de Gestión

Guía completa para levantar el proyecto en tu PC y abrirlo en el navegador.
Probado en Windows 10/11.

## 1. Prerrequisitos

| Herramienta | Versión | Verificar |
|---|---|---|
| Node.js | 20+ (probado con 26) | `node --version` |
| npm | 10+ (viene con Node) | `npm --version` |
| PostgreSQL | 16/17/19 | `psql --version` |

Si Node no responde en terminal nueva: reinstalar o abrir terminal nueva
después de instalar (el PATH se actualiza al reiniciar sesión).

## 2. Base de datos

PostgreSQL debe estar corriendo como servicio (`postgresql-x64-17` en
esta máquina, arranca solo con Windows).

```powershell
# Crear la base (una sola vez)
$env:PGPASSWORD="postgres"
& "C:\Program Files\PostgreSQL\17\bin\createdb.exe" -h localhost -U postgres gestion_seguros
```

## 3. Variables de entorno

```bash
cd "ruta\al\proyecto"
copy .env.example .env
```

Editar `.env` — mínimo obligatorio:

```env
DATABASE_URL=postgresql://postgres:TUPASSWORD@localhost:5432/gestion_seguros
JWT_SECRET=<string-largo-aleatorio>     # generar: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
SOFTSEGUROS_MOCK=true                   # true mientras no haya credenciales reales
SIIGO_MOCK=true
ETL_ENABLED=false                       # true activa el cron diario 2am
```

## 4. Dependencias + base de datos

```bash
npm install
npm run db:migrate      # crea todas las tablas (migraciones 0001-0004)
npm run db:seed         # usuarios base
npm run seed:demo -w apps/api   # datos de prueba realistas (opcional)
```

## 5. Levantar los servidores

En **dos terminales** (o una con `npm run dev` si existe script):

```bash
# Terminal 1 — API en http://localhost:4000
npm run dev:api

# Terminal 2 — Panel en http://localhost:5173
npm run dev:panel
```

- `dev:api` usa `tsx watch`: recarga solo al guardar archivos `.ts`.
- `dev:panel` usa Vite: hot-reload instantáneo.

## 6. Abrir en el navegador

```
http://localhost:5173
```

Login con credenciales demo:

| Rol | Email | Password |
|---|---|---|
| Gerencia (acceso total) | `gerencia@seguros.local` | `admin123` |
| Asesor (solo ve lo suyo) | `asesor@seguros.local` | `asesor123` |

## 7. Verificación rápida

```bash
curl http://localhost:4000/health
# → {"status":"ok","db":"up","env":"development"}
```

Probar login:

```bash
curl -X POST http://localhost:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"gerencia@seguros.local","password":"admin123"}'
```

## 8. Móvil / otro dispositivo en la misma red

El panel de Vite solo escucha en localhost por defecto. Para probar desde
el celular en el mismo WiFi:

```bash
npm run dev:panel -- --host
```

Vite muestra `Network: http://192.168.x.x:5173` — abrir esa IP en el celular.

## 9. Problemas comunes

| Síntoma | Causa | Solución |
|---|---|---|
| `EADDRINUSE :4000` | Ya hay una API corriendo | Cerrar la otra o usar `netstat -ano \| findstr :4000` y matar el PID |
| `ECONNREFUSED` en `/health` | Postgres apagado | `Get-Service postgresql*` y arrancar el servicio |
| `password authentication failed` | Password de `.env` ≠ la del instalador | Corregir `DATABASE_URL` |
| `node`/`npm` no reconocido | PATH sin refrescar | Abrir terminal nueva o reinstalar Node |
| Panel en blanco | API caída o token viejo | `curl localhost:4000/health`; borrar localStorage y re-login |
| esbuild/Vite falla al instalar | postinstall bloqueado | `npm install-scripts approve esbuild && npm rebuild esbuild` |
| Puerto 5173 ocupado | Otra instancia de Vite | Vite usa 5174 automáticamente; o cerrar la otra |

## 10. Apagar / prender otro día

- Postgres arranca solo (servicio de Windows).
- Solo hay que levantar API + panel con los 2 comandos del paso 5.
- Los datos persisten en Postgres; `tsx watch`/`vite` recargan el código.

## Comandos útiles

```bash
npm run typecheck -w apps/api     # chequeo de tipos del backend
npm run build -w apps/panel       # build de producción del panel
npm run db:migrate                # aplicar migraciones nuevas
npm run seed:demo -w apps/api     # recargar datos demo (LIMPIA transaccionales)
```
