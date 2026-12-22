-- Ampliar metas.alcance: los nuevos alcances combinados con asesor
-- ('asesor_aseguradora_ramo' = 24 chars) exceden VARCHAR(20) y el INSERT falla.
ALTER TABLE metas ALTER COLUMN alcance TYPE VARCHAR(30);
