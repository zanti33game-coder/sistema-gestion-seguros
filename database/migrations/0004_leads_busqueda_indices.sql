BEGIN;

CREATE INDEX IF NOT EXISTS idx_leads_creado_en ON leads (creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_leads_nombre_trgm ON leads USING gin (lower(nombre) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_leads_email_trgm ON leads USING gin (lower(email) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_leads_telefono_trgm ON leads USING gin (lower(telefono) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_leads_numero_doc_trgm ON leads USING gin (lower(numero_doc) gin_trgm_ops);

COMMIT;
