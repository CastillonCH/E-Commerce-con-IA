-- =============================================================================
--  009_doble_factor_y_auditoria.sql
--
--  Qué cambia:
--    • Doble factor (2FA, TOTP de 6 dígitos tipo Google Authenticator) para
--      el personal:
--        - usuarios.totp_secreto: secreto CIFRADO (AES-256-GCM con una clave
--          derivada de AUTH_SECRET); nunca en texto plano.
--        - usuarios.totp_activado_en: NULL = todavía no lo configuró.
--        - usuarios.totp_ultimo_paso: último intervalo de 30 s usado, para que
--          un mismo código no sirva dos veces (anti-repetición).
--        - usuarios.totp_codigos_respaldo: resúmenes SHA-256 de los códigos
--          de respaldo de un solo uso (por si pierde el celular).
--    • eventos_seguridad: registro de auditoría de los accesos (quién, cuándo,
--      desde qué IP, con qué resultado). Solo se agrega: no se edita.
--
--  Para quién: bases que ya tienen aplicada la 008. Una base creada desde
--  cero con db/novastore_postgresql.sql ya viene así.
--
--  Cómo ejecutarla:
--    psql -v ON_ERROR_STOP=1 -d <tu_base> -f db/migraciones/009_doble_factor_y_auditoria.sql
--  Si ya se aplicó, se detiene sin tocar nada.
-- =============================================================================

SET search_path = novastore, public;

BEGIN;

DO $$
BEGIN
    IF to_regclass('novastore.reclamaciones') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 008. Aplícala primero.';
    END IF;
    IF to_regclass('novastore.eventos_seguridad') IS NOT NULL THEN
        RAISE EXCEPTION 'La migración 009 ya está aplicada. No se cambió nada.';
    END IF;
END $$;

ALTER TABLE usuarios
    ADD COLUMN totp_secreto          text,
    ADD COLUMN totp_activado_en      timestamptz,
    ADD COLUMN totp_ultimo_paso      bigint,
    ADD COLUMN totp_codigos_respaldo text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN usuarios.totp_secreto IS 'Secreto TOTP cifrado con AES-256-GCM (clave derivada de AUTH_SECRET). Nunca en texto plano.';
COMMENT ON COLUMN usuarios.totp_activado_en IS 'Cuándo confirmó el doble factor. NULL = no configurado.';
COMMENT ON COLUMN usuarios.totp_ultimo_paso IS 'Último intervalo TOTP (30 s) aceptado: evita reutilizar un código.';
COMMENT ON COLUMN usuarios.totp_codigos_respaldo IS 'SHA-256 de los códigos de respaldo de un solo uso que quedan.';

CREATE TABLE eventos_seguridad (
    id          bigserial    PRIMARY KEY,
    creado_en   timestamptz  NOT NULL DEFAULT now(),
    tipo        varchar(40)  NOT NULL,
    resultado   varchar(10)  NOT NULL CHECK (resultado IN ('exito', 'fallo', 'bloqueo', 'info')),
    portal      varchar(10)  NOT NULL CHECK (portal IN ('tienda', 'panel')),
    email       citext,
    -- Sin FK a propósito: el registro es inmutable y debe sobrevivir aunque
    -- se borre la cuenta (un ON DELETE SET NULL sería una modificación).
    usuario_id  uuid,
    ip          varchar(64),
    user_agent  varchar(300),
    detalle     jsonb        NOT NULL DEFAULT '{}'
);

CREATE INDEX ix_eventos_seguridad_fecha ON eventos_seguridad (creado_en DESC);
CREATE INDEX ix_eventos_seguridad_fallos ON eventos_seguridad (resultado, creado_en DESC) WHERE resultado IN ('fallo', 'bloqueo');

COMMENT ON TABLE eventos_seguridad IS 'Auditoría de accesos: logins, doble factor, CAPTCHA, bloqueos y cambios de credenciales. Solo inserción.';

-- Registro de solo inserción: nadie (ni la app) puede editar o borrar un evento.
CREATE OR REPLACE FUNCTION fn_eventos_seguridad_inmutables() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'El registro de auditoría no se puede modificar ni borrar'
        USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER trg_eventos_seguridad_inmutables
    BEFORE UPDATE OR DELETE ON eventos_seguridad
    FOR EACH ROW EXECUTE FUNCTION fn_eventos_seguridad_inmutables();

COMMIT;

SELECT 'Migración 009 aplicada: doble factor y registro de auditoría.' AS resultado;
