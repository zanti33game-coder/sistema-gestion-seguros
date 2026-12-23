# Despliegue a producción — SGS Sistema de Gestión

Guía técnica para llevar el sistema de desarrollo local a un servidor
público/privado con dominio propio. Pensada para un VPS único.

## Arquitectura objetivo

```
Internet ──HTTPS──▶ nginx (:443)
                      ├── /            → panel estático (apps/panel/dist)
                      ├── /api/        → Node API (:4000, localhost)
                      └── (futuro)     → Python analytics (:8000, localhost)
                                        
PostgreSQL (:5432, solo localhost) ◀── API + Analytics (read-only)
                                        
Softseguros/Siigo ◀── ETL cron (saliente)
```

Todo en un VPS Ubuntu 22.04/24.04. Costos estimados: VPS ~$6-12/mes +
dominio ~$10-25/año. Intranet opcional con Tailscale (gratis).

## Fase 0 — Antes de empezar

- [ ] Dominio comprado (Hostinger u otro) apuntando al VPS
- [ ] VPS provisionado con Ubuntu + acceso SSH
- [ ] Fixes de seguridad pendientes aplicados (ver `docs/estado-local.md`)
- [ ] Credenciales reales de Softseguros/Siigo (o aceptar mocks)
- [ ] Backup verificado del Postgres local (`pg_dump`)

## Fase 1 — Servidor base

```bash
# Actualizar y crear usuario de despliegue
sudo apt update && sudo apt upgrade -y
sudo adduser sgs
sudo usermod -aG sudo sgs

# Firewall: solo SSH, HTTP y HTTPS
sudo ufw allow OpenSSH
sudo ufw allow 80,443/tcp
sudo ufw enable

# Node.js 20 (vía NodeSource)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# PostgreSQL 16
sudo apt install -y postgresql postgresql-contrib
sudo -u postgres psql -c "CREATE USER sgs WITH PASSWORD 'CLAVE_FUERTE';"
sudo -u postgres createdb -O sgs gestion_seguros
```

## Fase 2 — Código y dependencias

```bash
sudo mkdir -p /opt/sgs && sudo chown sgs:sgs /opt/sgs
su - sgs
git clone <repo> /opt/sgs/sistema   # o rsync desde local
cd /opt/sgs/sistema
npm install
npm run build -w apps/panel        # genera apps/panel/dist
```

## Fase 3 — Base de datos

Opción A — migrar datos locales (si ya hay datos demo/reales):

```bash
# En el PC local:
pg_dump -h localhost -U postgres -d gestion_seguros -F c -f gestion_seguros.dump
scp gestion_seguros.dump sgs@IP_VPS:~/

# En el VPS:
pg_restore -h localhost -U sgs -d gestion_seguros --clean --if-exists ~/gestion_seguros.dump
rm ~/gestion_seguros.dump           # contiene PII — no dejarlo
```

Opción B — solo esquema (empezar limpio):

```bash
npm run db:migrate                  # crea tablas con las migraciones
npm run db:seed                     # usuarios base
```

Postgres queda escuchando solo en localhost — **nunca** abrir 5432 en ufw.

## Fase 4 — Variables de entorno

```bash
cp .env.example .env
nano .env
```

Valores de producción (diferentes a local):

```env
NODE_ENV=production
APP_URL=https://tudominio.com
APP_PORT=4000
JWT_SECRET=<64-hex-aleatorio NUEVO — no reutilizar el de dev>
JWT_EXPIRES_IN=8h
DATABASE_URL=postgresql://sgs:CLAVE_FUERTE@localhost:5432/gestion_seguros
SOFTSEGUROS_MOCK=false              # con credenciales reales
SOFTSEGUROS_TOKEN=...
SIIGO_MOCK=false
SIIGO_USERNAME=...
SIIGO_ACCESS_KEY=...
WEBHOOK_WEB_PUBLICA_SECRET=<generar>
SIIGO_WEBHOOK_SECRET=<generar>
ETL_ENABLED=true                    # activa cron diario 2am
APP_URL frontend: https://tudominio.com (para CORS)
```

Generar secretos: `openssl rand -hex 32`.

## Fase 5 — Servicios systemd

```bash
sudo tee /etc/systemd/system/sgs-api.service <<'EOF'
[Unit]
Description=SGS API
After=network.target postgresql.service

[Service]
User=sgs
WorkingDirectory=/opt/sgs/sistema
ExecStart=/usr/bin/npm run start -w apps/api
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF
```

```bash
# Build de la API primero (corre con node dist/, no tsx)
npm run build -w apps/api
sudo systemctl daemon-reload
sudo systemctl enable --now sgs-api
sudo systemctl status sgs-api
curl localhost:4000/health
```

## Fase 6 — Panel estático + nginx

```bash
sudo apt install -y nginx
sudo tee /etc/nginx/sites-available/sgs <<'EOF'
server {
    listen 80;
    server_name tudominio.com www.tudominio.com;

    root /opt/sgs/sistema/apps/panel/dist;
    index index.html;

    # SPA: cualquier ruta que no sea /api va al index.html
    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 1m;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
EOF
sudo ln -s /etc/nginx/sites-available/sgs /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

## Fase 7 — HTTPS (gratis con Let's Encrypt)

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d tudominio.com -d www.tudominio.com
# Renueva automático — certbot instala el timer solo
```

Verificar: `https://tudominio.com` carga el panel y login funciona.

## Fase 8 — Backups de Postgres (OBLIGATORIO)

```bash
sudo -u postgres crontab -e
# Diario 3am, conserva 14 días
0 3 * * * pg_dump -U sgs gestion_seguros | gzip > /var/backups/sgs/$(date +\%F).sql.gz
```

```bash
sudo mkdir -p /var/backups/sgs && sudo chown postgres /var/backups/sgs
# Copiar fuera del VPS periódicamente (rsync a otro server, o subir a S3)
```

Probar restauración una vez — un backup no probado no es backup.

## Fase 9 — Intranet (opcional, acceso solo oficina)

**Opción simple — Tailscale (recomendada):**

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
# El VPS queda en tu tailnet; en nginx/nginx.conf cambiar listen a la IP tailscale
# o mejor: ufw allow only tailscale + IP oficina en 443
```

**Opción firewall — IP fija de oficina:**

```bash
# En nginx server block:
allow 203.0.113.50;   # IP pública fija de la oficina
deny all;
```

O combinación: app pública con login (JWT) + VPN para administración.

## Fase 10 — Endurecimiento

- [ ] `ufw`: solo 22/80/443 (5432 y 8000 jamás)
- [ ] `fail2ban` para SSH
- [ ] SSH solo por llave (`PasswordAuthentication no`)
- [ ] `npm audit` en CI/local antes de cada deploy
- [ ] Rotar `JWT_SECRET` si se expuso alguna vez
- [ ] `ETL_ENABLED=true` y verificar `sync_log` tras el primer cron
- [ ] Monitoreo: `systemctl status sgs-api`, logs en `journalctl -u sgs-api -f`
- [ ] Alertas: uptime robot (UptimeRobot gratis) sobre `/health`

## Rollback

```bash
cd /opt/sgs/sistema && git checkout <commit-anterior>
npm install && npm run build -w apps/api && npm run build -w apps/panel
sudo systemctl restart sgs-api && sudo systemctl reload nginx
```

## Checklist final pre-lanzamiento

- [ ] `/health` responde ok en producción
- [ ] Login gerencia + asesor funcionan
- [ ] Dashboard carga con datos reales (sync manual desde el panel)
- [ ] HTTPS válido (candado en navegador)
- [ ] Webhooks de Softseguros/Siigo apuntan a `https://tudominio.com/api/webhooks/...`
- [ ] Backup restaurado en prueba al menos una vez
- [ ] `docs/estado-local.md` actualizado con el nuevo entorno
