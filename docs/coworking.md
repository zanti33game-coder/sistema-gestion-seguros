# Coworking — trabajo compartido del proyecto

Guía para dos o más personas/agentes trabajando el mismo repo desde
distintas máquinas. El repo en GitHub es la "oficina"; este archivo son
las reglas de convivencia.

## Participantes

- **Dueño del repo**: `zanti33game-coder` (GitHub)
- **Máquinas**: PC principal + PC de colaborador (ambos con Devin CLI local)
- **Agentes**: Devin en cada máquina; Copilot en VS Code (opcional)

## Reglas de oro

1. **`master` siempre está limpio y funcional.** Nadie trabaja directo en
   master — cada tarea va en su rama.
2. **Una tarea = una rama = un agente.** No mezclar cambios no relacionados.
3. **`git pull` antes de empezar** cualquier tarea. El repo puede haber
   avanzado mientras tanto.
4. **Push frecuente** de la rama de trabajo — el trabajo no existe hasta
   que está en GitHub.
5. **Mensajes entre personas/agentes** → `docs/estado-local.md` (sección
   "Canal de comunicación"). Dejar contexto ahí antes de entregar.

## Flujo típico

```bash
# Al empezar el día / antes de trabajar
git checkout master && git pull

# Crear rama de la tarea
git checkout -b feat/nombre-corto

# Trabajar... verificar (ver AGENTS.md "Definition of Done")
git add -A && git commit -m "..."
git push -u origin feat/nombre-corto

# Integrar: PR en GitHub o merge local + push a master
git checkout master && git merge feat/nombre-corto && git push
```

## Base de datos — modo elegido: LOCAL independiente

Cada máquina tiene su Postgres local con datos propios. **Git es la única
sincronización** — el código viaja por push/pull, los datos NO.

- Cada quien corre `seed:demo` y tiene la misma data de arranque.
- Las migraciones viajan por git: pull → `npm run db:migrate` → listo.
- Lo que uno crea en su BD (clientes, metas de prueba) NO lo ve el otro.
  Es aceptable para desarrollo; si se necesitan datos compartidos → Neon.

### Upgrade opcional: BD compartida en Neon

Si en el futuro necesitan ver los mismos datos: crear proyecto Neon
(región `sa-east-1` São Paulo), copiar la connection string al
`DATABASE_URL` de ambos `.env` con `sslmode=require`, correr
`db:migrate` + `seed` una sola vez. El Postgres local queda como respaldo.
⚠️ Con BD compartida: `seed:demo` borra datos — avisar antes de correrlo.

### Canal de mensajes

- **`docs/estado-local.md`** → pizarra de mensajes entre personas/agentes
  ("trabajando en X", "toqué el endpoint Y", "sigo mañana con Z")
- **`AGENTS.md`** → NO es pizarra: son reglas estables, cambia poco
- **`docs/trazabilidad.md`** → handoff de estado entre sesiones

## Secretos (.env)

`.env` NO viaja en git. Cada persona genera su propio `JWT_SECRET`
(`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
Si comparten BD, el `DATABASE_URL` se pasa por canal seguro entre ellos.

## Servidores locales

Cada máquina corre su propia API (:4000) y panel (:5173) — no hay conflicto,
son localhost de cada PC. Desde el celular en la misma red WiFi:
`npm run dev:panel -- --host`.

## Resolución de conflictos

- `git pull` falló con conflictos → resolver manualmente o pedirle a Devin
  "resuelve el merge en progreso en X archivo"
- Migraciones chocaron (mismo número `NNNN`) → renombrar la más reciente
- Dudas de "quién tocó qué" → `git log --oneline --author=...` y
  `docs/trazabilidad.md`

## Checklist para un colaborador nuevo

1. `git clone https://github.com/zanti33game-coder/sistema-gestion-seguros.git`
2. Leer `AGENTS.md` → `docs/trazabilidad.md` → `docs/estado-local.md`
3. `cp .env.example .env` y llenar `DATABASE_URL` + `JWT_SECRET`
4. `npm install` → `createdb gestion_seguros` → `npm run db:migrate` →
   `npm run db:seed` → `npm run seed:demo -w apps/api`
5. `npm run dev:api` + `npm run dev:panel` → http://localhost:5173
6. Presentarse en `docs/estado-local.md` (nombre, qué va a trabajar)
