-- =============================================================================
--  008_seguridad_y_libro_de_reclamaciones.sql
--
--  Qué cambia:
--    • usuarios.sesiones_invalidadas_en: las sesiones emitidas ANTES de esta
--      fecha dejan de valer (al cambiar la contraseña o al vincular Google
--      a una cuenta creada con contraseña).
--    • usuarios.acepto_terminos_en y usuarios.consentimiento_publicidad:
--      registro de la aceptación de Términos/Política de Privacidad y del
--      consentimiento EXPRESO y opcional para publicidad (Ley 29733 y su
--      reglamento, DS 016-2024-JUS).
--    • reclamaciones: Libro de Reclamaciones virtual (Código de Protección y
--      Defensa del Consumidor, arts. 150-151, modificados por la Ley 32495;
--      reglamento DS 011-2011-PCM y modificatorias). Respuesta en un plazo
--      no mayor a 15 días hábiles improrrogables.
--
--  Para quién: bases que ya tienen aplicada la 007. Una base creada desde
--  cero con db/novastore_postgresql.sql ya viene así.
--
--  Cómo ejecutarla:
--    psql -v ON_ERROR_STOP=1 -d <tu_base> -f db/migraciones/008_seguridad_y_libro_de_reclamaciones.sql
--  Si ya se aplicó, se detiene sin tocar nada.
-- =============================================================================

SET search_path = novastore, public;

BEGIN;

DO $$
BEGIN
    IF to_regclass('novastore.reclamaciones') IS NOT NULL THEN
        RAISE EXCEPTION 'La migración 008 ya está aplicada. No se cambió nada.';
    END IF;
END $$;

ALTER TABLE usuarios
    ADD COLUMN sesiones_invalidadas_en   timestamptz,
    ADD COLUMN acepto_terminos_en        timestamptz,
    ADD COLUMN consentimiento_publicidad boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN usuarios.sesiones_invalidadas_en IS 'Las sesiones (JWT) emitidas antes de esta fecha ya no valen.';
COMMENT ON COLUMN usuarios.acepto_terminos_en IS 'Cuándo aceptó los Términos y la Política de Privacidad.';
COMMENT ON COLUMN usuarios.consentimiento_publicidad IS 'Consentimiento expreso y opcional para recibir publicidad (Ley 29733).';

CREATE SEQUENCE reclamaciones_correlativo_seq;

CREATE TABLE reclamaciones (
    id                 bigserial    PRIMARY KEY,
    codigo             varchar(20)  NOT NULL UNIQUE
                       DEFAULT ('LR-' || to_char(now() AT TIME ZONE 'America/Lima', 'YYYY') || '-'
                                || lpad(nextval('reclamaciones_correlativo_seq')::text, 6, '0')),
    creado_en          timestamptz  NOT NULL DEFAULT now(),
    fecha_limite       date         NOT NULL,
    usuario_id         uuid         REFERENCES usuarios(id) ON DELETE SET NULL,
    -- 1. Identificación del consumidor reclamante
    nombre             varchar(120) NOT NULL CHECK (length(btrim(nombre)) >= 3),
    tipo_documento     varchar(10)  NOT NULL CHECK (tipo_documento IN ('DNI', 'CE', 'PASAPORTE', 'RUC')),
    numero_documento   varchar(20)  NOT NULL,
    domicilio          varchar(200) NOT NULL,
    telefono           varchar(20),
    email              citext       NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    menor_de_edad      boolean      NOT NULL DEFAULT false,
    apoderado_nombre   varchar(120),
    -- 2. Identificación del bien contratado
    tipo_bien          varchar(10)  NOT NULL CHECK (tipo_bien IN ('producto', 'servicio')),
    pedido_codigo      varchar(20),
    monto_reclamado    numeric(10,2) CHECK (monto_reclamado IS NULL OR monto_reclamado >= 0),
    descripcion_bien   varchar(300) NOT NULL,
    -- 3. Detalle de la reclamación y pedido del consumidor
    tipo               varchar(10)  NOT NULL CHECK (tipo IN ('reclamo', 'queja')),
    detalle            text         NOT NULL CHECK (length(detalle) BETWEEN 10 AND 3000),
    pedido_consumidor  text         NOT NULL CHECK (length(pedido_consumidor) BETWEEN 5 AND 1500),
    -- 4. Observaciones y acciones adoptadas por el proveedor
    estado             varchar(12)  NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'respondido')),
    respuesta          text         CHECK (respuesta IS NULL OR length(respuesta) BETWEEN 10 AND 3000),
    respondido_en      timestamptz,
    respondido_por     uuid         REFERENCES usuarios(id),
    CONSTRAINT ck_reclamaciones_apoderado CHECK (NOT menor_de_edad OR apoderado_nombre IS NOT NULL),
    CONSTRAINT ck_reclamaciones_respuesta CHECK (
        (estado = 'pendiente'  AND respuesta IS NULL     AND respondido_en IS NULL) OR
        (estado = 'respondido' AND respuesta IS NOT NULL AND respondido_en IS NOT NULL)
    )
);

CREATE INDEX ix_reclamaciones_estado ON reclamaciones (estado, fecha_limite);

COMMENT ON TABLE reclamaciones IS 'Libro de Reclamaciones virtual. Reclamo: disconformidad con el producto o servicio. Queja: malestar por la atención, sin relación con el producto o servicio.';
COMMENT ON COLUMN reclamaciones.fecha_limite IS 'Fecha máxima de respuesta: 15 días hábiles improrrogables desde la presentación.';

COMMIT;

SELECT 'Migración 008 aplicada: sesiones invalidables, consentimiento y Libro de Reclamaciones.' AS resultado;
