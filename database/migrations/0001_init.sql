-- ============================================================
-- Sistema de Gestión Interna - Seguros
-- Migración 0001: esquema inicial (PostgreSQL 14+)
-- Núcleo ACID + JSONB para datos semiestructurados
-- ============================================================

BEGIN;

-- ── Extensiones ──────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "pgcrypto";   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS "pg_trgm";    -- búsqueda difusa en texto

-- ============================================================
-- 1. IDENTIDAD Y ACCESO
-- ============================================================

CREATE TABLE usuarios (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre        VARCHAR(120) NOT NULL,
    email         VARCHAR(160) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    rol           VARCHAR(20)  NOT NULL CHECK (rol IN ('asesor', 'gerencia', 'admin')),
    asesor_id     UUID,                          -- FK a asesores (si rol=asesor)
    activo        BOOLEAN NOT NULL DEFAULT TRUE,
    ultimo_login  TIMESTAMPTZ,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Catálogo de asesores comerciales (espejo de vendedores Softseguros)
CREATE TABLE asesores (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre           VARCHAR(160) NOT NULL,
    email            VARCHAR(160),
    softseguros_id   INTEGER UNIQUE,             -- id vendedor en Softseguros
    siigo_customer_id VARCHAR(40),               -- tercero en Siigo (opcional)
    activo           BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE usuarios
    ADD CONSTRAINT fk_usuarios_asesor FOREIGN KEY (asesor_id) REFERENCES asesores(id);

CREATE TABLE roles_permisos (
    id        SERIAL PRIMARY KEY,
    rol       VARCHAR(20) NOT NULL,
    modulo    VARCHAR(60) NOT NULL,              -- produccion, metas, bitacora, config...
    accion    VARCHAR(20) NOT NULL,              -- read, write, admin
    UNIQUE (rol, modulo, accion)
);

-- ============================================================
-- 2. CATÁLOGOS (sincronizados desde Softseguros)
-- ============================================================

CREATE TABLE catalogos (
    id          SERIAL PRIMARY KEY,
    tipo        VARCHAR(30) NOT NULL,            -- aseguradora | ramo | subramo | etapa | sede | vendedor | estado_poliza
    origen      VARCHAR(30) NOT NULL,            -- softseguros | siigo | local
    externo_id  VARCHAR(60) NOT NULL,            -- id en el sistema origen
    nombre      VARCHAR(200) NOT NULL,
    padre_id    INTEGER REFERENCES catalogos(id), -- ej. subramo -> ramo
    extra       JSONB NOT NULL DEFAULT '{}'::jsonb,
    activo      BOOLEAN NOT NULL DEFAULT TRUE,
    sincronizado_en TIMESTAMPTZ,
    UNIQUE (tipo, origen, externo_id)
);
CREATE INDEX idx_catalogos_tipo ON catalogos(tipo, activo);

-- ============================================================
-- 3. ESPEJO SOFTSEGUROS (SSOT remoto -> réplica local)
-- ============================================================

CREATE TABLE clientes (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tipo_doc           VARCHAR(10)  NOT NULL,     -- CC, NIT, CE, TI, PA...
    numero_doc         VARCHAR(30)  NOT NULL,
    nombres            VARCHAR(200),
    apellidos          VARCHAR(200),
    email              VARCHAR(200),
    telefono           VARCHAR(40),
    direccion          JSONB NOT NULL DEFAULT '{}'::jsonb,  -- direccion validada (bitácora)
    softseguros_id     INTEGER UNIQUE,           -- id en Softseguros
    siigo_customer_id  VARCHAR(40),
    raw_softseguros    JSONB,                     -- payload original (reprocesable)
    raw_siigo          JSONB,
    creado_en          TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tipo_doc, numero_doc)                 -- cero duplicados: clave natural
);
CREATE INDEX idx_clientes_doc ON clientes(numero_doc);
CREATE INDEX idx_clientes_email_trgm ON clientes USING gin (email gin_trgm_ops);

CREATE TABLE negocios (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    softseguros_id        INTEGER UNIQUE,
    cliente_id            UUID NOT NULL REFERENCES clientes(id),
    asesor_id             UUID REFERENCES asesores(id),
    etapa                 VARCHAR(60),
    estado                VARCHAR(40),
    canal                 VARCHAR(30) NOT NULL DEFAULT 'desconocido',
        -- link_asesor | web_directa | referido | oficina | desconocido (parametrizable)
    utm                   JSONB NOT NULL DEFAULT '{}'::jsonb,
    valor_estimado        NUMERIC(14,2),
    fecha_apertura        DATE,
    fecha_cierre          DATE,
    lead_id               UUID,                   -- FK a leads (trazabilidad web)
    raw_softseguros       JSONB,
    creado_en             TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_negocios_cliente ON negocios(cliente_id);
CREATE INDEX idx_negocios_asesor_fecha ON negocios(asesor_id, fecha_apertura);
CREATE INDEX idx_negocios_canal ON negocios(canal);

CREATE TABLE polizas (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    softseguros_id   INTEGER UNIQUE,
    cliente_id       UUID NOT NULL REFERENCES clientes(id),
    negocio_id       UUID REFERENCES negocios(id),
    aseguradora_id   INTEGER REFERENCES catalogos(id),
    ramo_id          INTEGER REFERENCES catalogos(id),
    subramo_id       INTEGER REFERENCES catalogos(id),
    tipo             VARCHAR(20) NOT NULL DEFAULT 'individual'
                     CHECK (tipo IN ('individual', 'colectiva')),
    estado           VARCHAR(40),
    numero_poliza    VARCHAR(60),
    prima_neta       NUMERIC(14,2),
    prima_total      NUMERIC(14,2),
    moneda           VARCHAR(5) NOT NULL DEFAULT 'COP',
    fecha_emision    DATE,
    fecha_vencimiento DATE,
    fecha_carga      DATE,                        -- inicio vigencia
    fecha_renovacion DATE,
    anexo_de         UUID REFERENCES polizas(id), -- jerarquía de anexos
    es_anexo         BOOLEAN NOT NULL DEFAULT FALSE,
    raw_softseguros  JSONB,
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_polizas_cliente ON polizas(cliente_id);
CREATE INDEX idx_polizas_aseguradora_fecha ON polizas(aseguradora_id, fecha_emision);
CREATE INDEX idx_polizas_ramo_fecha ON polizas(ramo_id, fecha_emision);
CREATE INDEX idx_polizas_estado ON polizas(estado);

CREATE TABLE poliza_historial (
    id           BIGSERIAL PRIMARY KEY,
    poliza_id    UUID NOT NULL REFERENCES polizas(id) ON DELETE CASCADE,
    campo        VARCHAR(60) NOT NULL,
    valor_anterior JSONB,
    valor_nuevo    JSONB,
    origen       VARCHAR(30) NOT NULL DEFAULT 'sync',  -- sync | webhook | manual
    creado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_poliza_historial_poliza ON poliza_historial(poliza_id, creado_en DESC);

CREATE TABLE pagos (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    softseguros_id  INTEGER UNIQUE,
    poliza_id       UUID NOT NULL REFERENCES polizas(id),
    cliente_id      UUID REFERENCES clientes(id),
    tipo            VARCHAR(20) NOT NULL DEFAULT 'desconocido'
                    CHECK (tipo IN ('oficina', 'aseguradora', 'link_web', 'desconocido')),
    valor           NUMERIC(14,2),
    moneda          VARCHAR(5) NOT NULL DEFAULT 'COP',
    fecha_pago      DATE,
    medio_pago      VARCHAR(40),
    comision        NUMERIC(14,2),
    retencion       NUMERIC(14,2),
    estado          VARCHAR(40),
    numero_recibo   VARCHAR(60),
    raw_softseguros JSONB,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pagos_poliza ON pagos(poliza_id);
CREATE INDEX idx_pagos_fecha ON pagos(fecha_pago);
CREATE INDEX idx_pagos_cliente ON pagos(cliente_id);

CREATE TABLE siniestros (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    softseguros_id  INTEGER UNIQUE,
    poliza_id       UUID NOT NULL REFERENCES polizas(id),
    cliente_id      UUID REFERENCES clientes(id),
    tipo_siniestro  VARCHAR(80),
    estado          VARCHAR(40),
    fecha_aviso     DATE,
    fecha_cierre    DATE,
    valor_reclamado NUMERIC(14,2),
    valor_pagado    NUMERIC(14,2),
    raw_softseguros JSONB,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_siniestros_poliza ON siniestros(poliza_id);
CREATE INDEX idx_siniestros_estado ON siniestros(estado);

-- ============================================================
-- 4. TRAZABILIDAD WEB PÚBLICA / ATRIBUCIÓN
-- ============================================================

CREATE TABLE leads (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    origen                VARCHAR(30) NOT NULL DEFAULT 'formulario',
                          -- formulario | link_pago | cotizador | referido
    asesor_id             UUID REFERENCES asesores(id),   -- del link/campaña
    canal                 VARCHAR(30) NOT NULL DEFAULT 'web_directa',
    nombre                VARCHAR(160),
    email                 VARCHAR(200),
    telefono              VARCHAR(40),
    tipo_doc              VARCHAR(10),
    numero_doc            VARCHAR(30),
    utm                   JSONB NOT NULL DEFAULT '{}'::jsonb,
                          -- {source, medium, campaign, term, content, link_token}
    estado                VARCHAR(30) NOT NULL DEFAULT 'nuevo',
                          -- nuevo | enviado_softseguros | convertido | descartado
    softseguros_negocio_id INTEGER,
    cliente_id            UUID REFERENCES clientes(id),
    notas                 TEXT,
    creado_en             TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_leads_asesor ON leads(asesor_id, creado_en DESC);
CREATE INDEX idx_leads_estado ON leads(estado);

-- FK diferida que no se pudo declarar arriba (orden de tablas)
ALTER TABLE negocios
    ADD CONSTRAINT fk_negocios_lead FOREIGN KEY (lead_id) REFERENCES leads(id);

CREATE TABLE links_pago (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token        VARCHAR(80) NOT NULL UNIQUE,      -- en la URL pública
    asesor_id    UUID REFERENCES asesores(id),
    campaña      VARCHAR(120),
    url_destino  TEXT,                             -- plantilla destino en web pública
    activo       BOOLEAN NOT NULL DEFAULT TRUE,
    usos         INTEGER NOT NULL DEFAULT 0,
    conversiones INTEGER NOT NULL DEFAULT 0,
    creado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_links_pago_token ON links_pago(token);

-- Eventos de tráfico web (volumen alto → JSONB; migrable a colección NoSQL)
CREATE TABLE eventos_web (
    id          BIGSERIAL PRIMARY KEY,
    tipo        VARCHAR(40) NOT NULL,   -- pageview | click_link | form_start | form_submit | payment_view
    sesion_id   VARCHAR(80),
    visitante_hash VARCHAR(80),         -- hash de IP+UA (privacidad)
    url         TEXT,
    asesor_id   UUID REFERENCES asesores(id),  -- atribución por link/campaña
    lead_id     UUID REFERENCES leads(id),
    link_token  VARCHAR(80),
    payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_eventos_web_fecha ON eventos_web(creado_en);
CREATE INDEX idx_eventos_web_sesion ON eventos_web(sesion_id);
CREATE INDEX idx_eventos_web_asesor ON eventos_web(asesor_id, creado_en);

-- ============================================================
-- 5. SIIGO NUBE (validación fiscal / contable)
-- ============================================================

CREATE TABLE siigo_terceros (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    siigo_id      VARCHAR(40) UNIQUE,
    tipo_doc      VARCHAR(10),
    numero_doc    VARCHAR(30),
    tipo_persona  VARCHAR(20),           -- natural | juridica
    regimen       VARCHAR(40),
    cliente_id    UUID REFERENCES clientes(id),
    raw           JSONB,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tipo_doc, numero_doc)
);

CREATE TABLE siigo_facturas (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    siigo_id      VARCHAR(40) UNIQUE,
    numero        VARCHAR(40),
    cliente_id    UUID REFERENCES clientes(id),
    fecha         DATE,
    subtotal      NUMERIC(14,2),
    impuestos     NUMERIC(14,2),
    total         NUMERIC(14,2),
    estado_dian   VARCHAR(40),           -- validada | pendiente | rechazada
    cufe          VARCHAR(120),
    raw           JSONB,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_siigo_facturas_cliente ON siigo_facturas(cliente_id);
CREATE INDEX idx_siigo_facturas_fecha ON siigo_facturas(fecha);

CREATE TABLE siigo_vouchers (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    siigo_id      VARCHAR(40) UNIQUE,
    numero        VARCHAR(40),
    cliente_id    UUID REFERENCES clientes(id),
    valor         NUMERIC(14,2),
    fecha         DATE,
    raw           JSONB,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_siigo_vouchers_fecha ON siigo_vouchers(fecha);

-- ============================================================
-- 6. BI: METAS Y SEMÁFOROS
-- ============================================================

CREATE TABLE metas (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    periodo          VARCHAR(7) NOT NULL,           -- '2026-01'
    tipo_periodo     VARCHAR(10) NOT NULL DEFAULT 'mensual',  -- mensual | anual
    tipo_base        VARCHAR(20) NOT NULL DEFAULT 'prima_neta',
                     -- prima_neta | recaudo | comision (PENDIENTE confirmar)
    alcance          VARCHAR(20) NOT NULL DEFAULT 'global',
                     -- global | ramo | aseguradora | asesor
    aseguradora_id   INTEGER REFERENCES catalogos(id),
    ramo_id          INTEGER REFERENCES catalogos(id),
    asesor_id        UUID REFERENCES asesores(id),
    monto_objetivo   NUMERIC(14,2) NOT NULL,
    umbral_verde     NUMERIC(5,2) NOT NULL DEFAULT 90,   -- % (PENDIENTE)
    umbral_amarillo  NUMERIC(5,2) NOT NULL DEFAULT 70,   -- % (PENDIENTE)
    prioridad        SMALLINT NOT NULL DEFAULT 1,        -- 1=alta (semaforiza en rojo)
    activo           BOOLEAN NOT NULL DEFAULT TRUE,
    creado_por       UUID REFERENCES usuarios(id),
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_metas_periodo ON metas(periodo, activo);

-- Configuración parametrizable (reglas de negocio pendientes)
CREATE TABLE configuracion (
    clave       VARCHAR(80) PRIMARY KEY,
    valor       JSONB NOT NULL,
    descripcion TEXT,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_por UUID REFERENCES usuarios(id)
);

-- ============================================================
-- 7. BITÁCORA DE INCIDENCIAS Y BASE DE CONOCIMIENTO
-- ============================================================

CREATE TABLE incidencias (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    categoria         VARCHAR(40) NOT NULL,
                      -- error_direccion | validacion_documento | sincronizacion |
                      -- pago_rechazado | poliza_anulada | otro
    titulo            VARCHAR(200) NOT NULL,
    descripcion       TEXT NOT NULL,
    causa_raiz        TEXT,
    solucion          TEXT,
    estado            VARCHAR(20) NOT NULL DEFAULT 'abierta'
                      CHECK (estado IN ('abierta', 'en_proceso', 'resuelta', 'cerrada')),
    severidad         VARCHAR(10) NOT NULL DEFAULT 'media'
                      CHECK (severidad IN ('baja', 'media', 'alta', 'critica')),
    tiempo_resolucion_min INTEGER,                  -- minutos (para métricas)
    reportada_por     UUID REFERENCES usuarios(id),
    origen            VARCHAR(20) NOT NULL DEFAULT 'panel',
                      -- panel | web_publica | sync | manual
    cliente_id        UUID REFERENCES clientes(id),
    poliza_id         UUID REFERENCES polizas(id),
    web_ticket_id     UUID,                          -- FK a web_tickets (abajo)
    etiquetas         TEXT[] DEFAULT '{}',
    resuelta_en       TIMESTAMPTZ,
    creado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_incidencias_estado ON incidencias(estado, creado_en DESC);
CREATE INDEX idx_incidencias_categoria ON incidencias(categoria);

CREATE TABLE web_tickets (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre       VARCHAR(160),
    email        VARCHAR(200),
    telefono     VARCHAR(40),
    asunto       VARCHAR(200) NOT NULL,
    mensaje      TEXT NOT NULL,
    estado       VARCHAR(20) NOT NULL DEFAULT 'nuevo',  -- nuevo | en_proceso | resuelto
    incidencia_id UUID REFERENCES incidencias(id),
    ip_hash      VARCHAR(80),
    payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
    creado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE incidencias
    ADD CONSTRAINT fk_incidencias_web_ticket FOREIGN KEY (web_ticket_id) REFERENCES web_tickets(id);

-- Base de conocimiento: soluciones documentadas derivadas de incidencias
CREATE TABLE base_conocimiento (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incidencia_id UUID REFERENCES incidencias(id) ON DELETE SET NULL,
    titulo        VARCHAR(200) NOT NULL,
    contenido     TEXT NOT NULL,
    categoria     VARCHAR(40),
    tags          TEXT[] DEFAULT '{}',
    pasos_solucion JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{paso, detalle}]
    vistas        INTEGER NOT NULL DEFAULT 0,
    utiles        INTEGER NOT NULL DEFAULT 0,
    publicado     BOOLEAN NOT NULL DEFAULT FALSE,
    creado_por    UUID REFERENCES usuarios(id),
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_bk_categoria ON base_conocimiento(categoria, publicado);

-- ============================================================
-- 8. IDEMPOTENCIA, WEBHOOKS Y AUDITORÍA
-- ============================================================

-- Todo evento entrante (webhook o poll) se registra ANTES de procesar.
-- idempotency_key UNIQUE => replay seguro, cero escrituras duplicadas.
CREATE TABLE webhook_events (
    id               BIGSERIAL PRIMARY KEY,
    source           VARCHAR(30) NOT NULL,   -- siigo | softseguros | web_publica | manual
    idempotency_key  VARCHAR(160) NOT NULL,
    event_type       VARCHAR(80),
    payload          JSONB NOT NULL,
    payload_hash     VARCHAR(80),            -- sha256 para detectar mismo contenido
    procesado        BOOLEAN NOT NULL DEFAULT FALSE,
    error            TEXT,
    intentos         SMALLINT NOT NULL DEFAULT 0,
    recibido_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    procesado_en     TIMESTAMPTZ,
    UNIQUE (source, idempotency_key)
);
CREATE INDEX idx_webhook_events_pendientes ON webhook_events(procesado, recibido_en)
    WHERE procesado = FALSE;

-- Log de auditoría de cada corrida ETL
CREATE TABLE sync_log (
    id           BIGSERIAL PRIMARY KEY,
    job          VARCHAR(60) NOT NULL,       -- sync_polizas | sync_pagos | sync_clientes | siigo_*
    origen       VARCHAR(30) NOT NULL,
    estado       VARCHAR(20) NOT NULL,       -- running | success | failed | partial
    registros_leidos   INTEGER DEFAULT 0,
    registros_upsert   INTEGER DEFAULT 0,
    registros_error    INTEGER DEFAULT 0,
    detalle      JSONB NOT NULL DEFAULT '{}'::jsonb,  -- errores por registro, páginas, etc.
    iniciado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
    terminado_en TIMESTAMPTZ
);
CREATE INDEX idx_sync_log_job_fecha ON sync_log(job, iniciado_en DESC);

-- Auditoría de cambios en entidades locales
CREATE TABLE audit_log (
    id          BIGSERIAL PRIMARY KEY,
    tabla       VARCHAR(60) NOT NULL,
    registro_id VARCHAR(60) NOT NULL,
    accion      VARCHAR(20) NOT NULL,        -- insert | update | delete
    usuario_id  UUID REFERENCES usuarios(id),
    cambios     JSONB,                       -- diff {campo: {antes, despues}}
    origen      VARCHAR(30) DEFAULT 'api',
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_log_tabla ON audit_log(tabla, registro_id);

-- ============================================================
-- 9. SEMILLAS INICIALES
-- ============================================================

-- Roles y permisos base
INSERT INTO roles_permisos (rol, modulo, accion) VALUES
    ('gerencia', 'produccion', 'read'),
    ('gerencia', 'produccion', 'write'),
    ('gerencia', 'metas', 'read'),
    ('gerencia', 'metas', 'write'),
    ('gerencia', 'metas', 'admin'),
    ('gerencia', 'bitacora', 'read'),
    ('gerencia', 'bitacora', 'write'),
    ('gerencia', 'base_conocimiento', 'read'),
    ('gerencia', 'base_conocimiento', 'write'),
    ('gerencia', 'configuracion', 'admin'),
    ('gerencia', 'usuarios', 'admin'),
    ('asesor',   'produccion', 'read'),
    ('asesor',   'bitacora', 'read'),
    ('asesor',   'bitacora', 'write'),
    ('asesor',   'base_conocimiento', 'read'),
    ('admin',    'produccion', 'admin'),
    ('admin',    'metas', 'admin'),
    ('admin',    'bitacora', 'admin'),
    ('admin',    'base_conocimiento', 'admin'),
    ('admin',    'configuracion', 'admin'),
    ('admin',    'usuarios', 'admin');

-- Reglas de negocio pendientes → configurables en caliente
INSERT INTO configuracion (clave, valor, descripcion) VALUES
    ('attribution_window_days', '30', 'Ventana en días para atribuir pago a link de asesor'),
    ('attribution_rule', '"first_touch"', 'first_touch | last_touch | assisted_window'),
    ('meta_base_default', '"prima_neta"', 'prima_neta | recaudo | comision'),
    ('semaforo_verde_pct', '90', 'Cumplimiento % mínimo para semáforo verde'),
    ('semaforo_amarillo_pct', '70', 'Cumplimiento % mínimo para amarillo; menor = rojo'),
    ('softseguros_page_size', '10', 'Tamaño de página de la API Softseguros'),
    ('poliza_estados_activos', '["vigente","emitida","renovada"]', 'Estados de póliza que cuentan como producción');

COMMIT;
