-- ============================================================
-- Migración 0002: metas jerárquicas (aseguradora+ramo),
-- semáforo de 4 niveles y metas cerradas
-- ============================================================

BEGIN;

-- Umbral intermedio para semáforo de 4 colores:
-- verde >= umbral_verde | amarillo >= umbral_amarillo |
-- naranja >= umbral_naranja | rojo < umbral_naranja
ALTER TABLE metas
    ADD COLUMN IF NOT EXISTS umbral_naranja NUMERIC(5,2) NOT NULL DEFAULT 50;

-- Metas de periodos pasados se "cierran" (congelan cumplimiento final)
ALTER TABLE metas
    ADD COLUMN IF NOT EXISTS cerrada BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS cerrada_en TIMESTAMPTZ;

-- Config global del umbral naranja
INSERT INTO configuracion (clave, valor, descripcion)
VALUES ('semaforo_naranja_pct', '50',
        'Cumplimiento % mínimo para semáforo naranja; menor = rojo')
ON CONFLICT (clave) DO NOTHING;

COMMIT;
