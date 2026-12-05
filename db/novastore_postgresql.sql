-- =============================================================================
--  NovaStore Perú S.A.C. — E-Commerce con IA
--  novastore_postgresql.sql · SCRIPT ÚNICO (esquema + datos iniciales + pruebas)
--
--  Compatible con PostgreSQL 16, 17 y 18 y con Azure Database for PostgreSQL –
--  Flexible Server.
--
--  ANTES DE EJECUTAR EN AZURE:
--    1. Servidor > Configuración > Parámetros del servidor > azure.extensions:
--       marcar CITEXT, PGCRYPTO, PG_TRGM, UNACCENT, VECTOR y Guardar.
--    2. Crear la base "novastore_db" y conectarse a ELLA (no a "postgres").
--
--  CÓMO EJECUTARLO (cualquiera de las dos):
--    · psql -v ON_ERROR_STOP=1 "host=<servidor>.postgres.database.azure.com port=5432
--           dbname=novastore_db user=<admin> sslmode=require" -f novastore_postgresql.sql
--    · pgAdmin / DBeaver: abrir el archivo en el Query Tool y ejecutarlo completo (F5).
--
--  Qué hace, en orden:
--    PARTE 1  Esquema: extensiones, tipos, 19 tablas, triggers, funciones y vistas
--    PARTE 2  Datos iniciales: taxonomía (21 clases), personal y clientes,
--             proveedores, 22 productos y 3 pedidos de ejemplo
--    PARTE 3  Pruebas automáticas (terminan en ROLLBACK: no cambian nada)
--    PARTE 4  (Opcional, comentada) usuarios de BD para el backend y el equipo ML
--
--  Modelo de negocio: e-commerce puro. NovaStore vende todo; su personal
--  (ADMIN y CATALOGO) carga los productos y los proveedores son solo datos.
--  Una base creada con la versión anterior (marketplace con vendedores) se
--  actualiza con db/migraciones/002_ecommerce_puro.sql, sin perder datos.
--
--  ⚠ Es re-ejecutable pero BORRA y recrea el esquema "novastore" (y sus datos).
--  Contraseña de todos los usuarios demo: NovaStore2026!  (solo desarrollo)
-- =============================================================================

-- ############################################################################
-- PARTE 1 — ESQUEMA
-- ############################################################################
SET client_min_messages = warning;

-- -----------------------------------------------------------------------------
-- 0. Extensiones (se instalan en "public" para que las vea cualquier esquema)
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS citext   WITH SCHEMA public;  -- emails sin distinguir mayúsculas
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;  -- gen_random_uuid(), crypt() para el seed
CREATE EXTENSION IF NOT EXISTS pg_trgm  WITH SCHEMA public;  -- búsqueda aproximada por nombre
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;  -- "audifonos" encuentra "audífonos"
CREATE EXTENSION IF NOT EXISTS vector   WITH SCHEMA public;  -- pgvector: embeddings para CU5

-- -----------------------------------------------------------------------------
-- 1. Esquema de la aplicación
-- -----------------------------------------------------------------------------
DROP SCHEMA IF EXISTS novastore CASCADE;
CREATE SCHEMA novastore;
SET search_path = novastore, public;

-- unaccent() no es IMMUTABLE; este envoltorio sí, para poder indexarlo.
CREATE FUNCTION f_unaccent(texto text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, texto) $$;

-- -----------------------------------------------------------------------------
-- 2. Tipos enumerados (coinciden con types/index.ts del frontend)
-- -----------------------------------------------------------------------------
CREATE TYPE rol_usuario        AS ENUM ('ADMIN', 'CATALOGO', 'CLIENT');
CREATE TYPE proveedor_auth     AS ENUM ('credentials', 'google');
CREATE TYPE estado_publicacion AS ENUM ('borrador', 'pendiente_revision', 'publicado', 'rechazado', 'pausado', 'archivado');
CREATE TYPE estado_pedido      AS ENUM ('pendiente', 'en_camino', 'entregado', 'cancelado');
CREATE TYPE metodo_pago        AS ENUM ('tarjeta', 'yape_plin', 'contraentrega');
CREATE TYPE estado_pago        AS ENUM ('pendiente', 'aprobado', 'rechazado', 'reembolsado');
CREATE TYPE tipo_modelo        AS ENUM ('imagen', 'texto', 'multimodal');
CREATE TYPE estado_modelo      AS ENUM ('planificado', 'entrenando', 'evaluado', 'en_produccion', 'retirado');
CREATE TYPE fuente_embedding   AS ENUM ('imagen', 'texto');
CREATE TYPE accion_revision    AS ENUM ('aceptada', 'corregida');
CREATE TYPE estado_duplicado   AS ENUM ('pendiente', 'confirmado', 'descartado');
CREATE TYPE modo_carga         AS ENUM ('manual', 'asistido');

-- -----------------------------------------------------------------------------
-- 3. Función genérica para mantener "actualizado_en"
-- -----------------------------------------------------------------------------
CREATE FUNCTION fn_set_actualizado_en()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.actualizado_en := now();
    RETURN NEW;
END $$;

-- =============================================================================
-- 4. USUARIOS Y PROVEEDORES
-- =============================================================================

-- Una sola tabla para los tres roles: ADMIN (todo el panel), CATALOGO
-- (personal que carga y mantiene productos) y CLIENT (comprador). El rol
-- SIEMPRE sale de aquí, nunca del formulario de login.
CREATE TABLE usuarios (
    id              uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre          varchar(120) NOT NULL CHECK (length(btrim(nombre)) >= 2),
    email           citext       NOT NULL UNIQUE
                                 CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    password_hash   text,                                   -- bcrypt; NULL si entra solo con Google
    proveedor       proveedor_auth NOT NULL DEFAULT 'credentials',
    google_sub      varchar(64)  UNIQUE,                    -- "sub" del id_token de Google
    rol             rol_usuario  NOT NULL DEFAULT 'CLIENT',
    telefono        varchar(20),
    activo          boolean      NOT NULL DEFAULT true,
    ultimo_acceso   timestamptz,
    creado_en       timestamptz  NOT NULL DEFAULT now(),
    actualizado_en  timestamptz  NOT NULL DEFAULT now(),
    debe_cambiar_password boolean NOT NULL DEFAULT false,
    -- Solo personal: cargar productos con la IA ('asistido') o sin ella
    -- ('manual', medición). NULL = valor por defecto del servidor. Lo elige
    -- un ADMIN en /admin/personal (ver migración 005).
    modo_carga      modo_carga,
    CONSTRAINT ck_usuarios_credenciales CHECK (
        (proveedor = 'credentials' AND password_hash IS NOT NULL) OR
        (proveedor = 'google'      AND google_sub    IS NOT NULL)
    )
);
COMMENT ON TABLE  usuarios IS 'Clientes y personal de NovaStore (ADMIN, CATALOGO). El rol se asigna en el backend, nunca desde el cliente.';
COMMENT ON COLUMN usuarios.password_hash IS 'Hash bcrypt ($2a$/$2b$). Nunca guardar contraseñas en texto plano.';
-- Las cuentas del personal las crea un ADMIN en /admin/personal con una
-- contraseña temporal que se debe cambiar al ingresar (debe_cambiar_password).
-- Se desactivan (activo = false) en vez de borrarse, para conservar el
-- historial de quién revisó o aprobó cada producto.
COMMENT ON COLUMN usuarios.debe_cambiar_password IS 'true = tiene una contraseña temporal y debe cambiarla al ingresar.';
COMMENT ON COLUMN usuarios.activo IS 'false = cuenta desactivada: no puede iniciar sesión (se conserva su historial).';

CREATE TRIGGER trg_usuarios_actualizado
    BEFORE UPDATE ON usuarios FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Nunca puede quedar el sistema sin un ADMIN activo (ni desactivándolo, ni
-- cambiándole el rol, ni borrándolo).
CREATE FUNCTION fn_usuarios_ultimo_admin()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.rol = 'ADMIN' AND OLD.activo
       AND (TG_OP = 'DELETE' OR NEW.rol <> 'ADMIN' OR NOT NEW.activo)
       AND NOT EXISTS (SELECT 1 FROM usuarios
                        WHERE rol = 'ADMIN' AND activo AND id <> OLD.id) THEN
        RAISE EXCEPTION 'Debe quedar al menos un administrador activo'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER trg_usuarios_ultimo_admin
    BEFORE UPDATE OF rol, activo OR DELETE ON usuarios
    FOR EACH ROW EXECUTE FUNCTION fn_usuarios_ultimo_admin();

-- Departamentos: nivel 1 de la taxonomía (Tabla 2 del informe).
CREATE TABLE departamentos (
    id      smallint    PRIMARY KEY,
    nombre  varchar(40) NOT NULL UNIQUE,
    slug    varchar(40) NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
    orden   smallint    NOT NULL DEFAULT 0
);

-- Proveedores: empresas a las que NovaStore compra la mercadería. Son solo
-- datos (contacto, RUC); no inician sesión ni publican nada.
CREATE TABLE proveedores (
    id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre          varchar(120)  NOT NULL UNIQUE CHECK (length(btrim(nombre)) >= 2),
    razon_social    varchar(160),
    ruc             char(11)      UNIQUE CHECK (ruc ~ '^(10|15|17|20)[0-9]{9}$'),
    email_contacto  citext,
    telefono        varchar(20),
    activo          boolean       NOT NULL DEFAULT true,
    creado_en       timestamptz   NOT NULL DEFAULT now(),
    actualizado_en  timestamptz   NOT NULL DEFAULT now()
);
COMMENT ON TABLE proveedores IS 'Empresas a las que NovaStore compra la mercadería. Son solo datos: no inician sesión.';
CREATE TRIGGER trg_proveedores_actualizado
    BEFORE UPDATE ON proveedores FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Direcciones de envío guardadas por el cliente (/perfil > Direcciones).
CREATE TABLE direcciones (
    id                    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id            uuid         NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    alias                 varchar(40)  NOT NULL DEFAULT 'Casa',
    nombre_destinatario   varchar(120) NOT NULL,
    direccion             varchar(200) NOT NULL,
    distrito              varchar(80),
    ciudad                varchar(80)  NOT NULL,
    referencia            varchar(200),
    telefono              varchar(20)  NOT NULL,
    es_predeterminada     boolean      NOT NULL DEFAULT false,
    creado_en             timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX ix_direcciones_usuario ON direcciones (usuario_id);
-- Máximo una dirección predeterminada por usuario.
CREATE UNIQUE INDEX ux_direcciones_predeterminada
    ON direcciones (usuario_id) WHERE es_predeterminada;

-- =============================================================================
-- 5. CATÁLOGO
-- =============================================================================

-- Categorías: nivel 2 de la taxonomía = las 21 CLASES que predice el modelo.
-- "indice_clase" es la posición de la neurona de salida (0..20), así el
-- backend traduce la salida del modelo sin tablas intermedias.
CREATE TABLE categorias (
    id               smallint    PRIMARY KEY,
    departamento_id  smallint    NOT NULL REFERENCES departamentos(id),
    nombre           varchar(60) NOT NULL UNIQUE,
    slug             varchar(60) NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
    indice_clase     smallint    NOT NULL UNIQUE CHECK (indice_clase >= 0),
    activa           boolean     NOT NULL DEFAULT true,
    UNIQUE (id, departamento_id)   -- permite la FK compuesta desde productos
);
CREATE INDEX ix_categorias_departamento ON categorias (departamento_id);

CREATE TABLE marcas (
    id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre  citext  NOT NULL UNIQUE CHECK (length(btrim(nombre)) >= 2)
);

CREATE TABLE productos (
    id                     bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Proveedor al que se le compra (opcional): no decide si se vende.
    proveedor_id           uuid          REFERENCES proveedores(id) ON DELETE SET NULL,
    sku                    varchar(40),
    nombre                 varchar(200)  NOT NULL CHECK (length(btrim(nombre)) >= 2),
    descripcion            text,
    marca_id               integer       NOT NULL REFERENCES marcas(id),
    departamento_id        smallint      NOT NULL REFERENCES departamentos(id),
    -- Categoría que eligió a mano el personal al cargarlo (proceso actual,
    -- P1). Sirve de línea base: mide el ≈10 % de fichas mal categorizadas.
    categoria_manual_id    smallint      REFERENCES categorias(id),
    -- Categoría definitiva (sugerida por la IA y confirmada por el analista).
    -- Es la que usa la tienda en filtros y la etiqueta del dataset.
    categoria_id           smallint,
    precio                 numeric(10,2) NOT NULL CHECK (precio > 0),
    precio_original        numeric(10,2),
    stock                  integer       NOT NULL DEFAULT 0 CHECK (stock >= 0),
    envio_gratis           boolean       NOT NULL DEFAULT false,
    es_nuevo               boolean       NOT NULL DEFAULT false,
    estado                 estado_publicacion NOT NULL DEFAULT 'pendiente_revision',
    motivo_rechazo         text,
    rating_promedio        numeric(2,1)  NOT NULL DEFAULT 0 CHECK (rating_promedio BETWEEN 0 AND 5),
    num_resenas            integer       NOT NULL DEFAULT 0 CHECK (num_resenas >= 0),
    revisado_por           uuid          REFERENCES usuarios(id) ON DELETE SET NULL,
    -- Medición de la carga (ver db/migraciones/004_carga_asistida.sql):
    -- quién la cargó, si eligió la categoría sin ver a la IA ('manual',
    -- línea base) o con su sugerencia ('asistido'), cuánto tardó y si se
    -- quedó con la categoría propuesta. NULL = ficha anterior a la medición.
    creado_por             uuid          REFERENCES usuarios(id) ON DELETE SET NULL,
    modo_carga             modo_carga,
    tiempo_carga_seg       integer       CHECK (tiempo_carga_seg BETWEEN 1 AND 7200),
    sugerencia_aceptada    boolean,
    publicado_en           timestamptz,
    creado_en              timestamptz   NOT NULL DEFAULT now(),
    actualizado_en         timestamptz   NOT NULL DEFAULT now(),
    -- Texto para búsqueda de texto completo en español.
    busqueda               tsvector GENERATED ALWAYS AS (
                               setweight(to_tsvector('spanish', coalesce(nombre, '')), 'A') ||
                               setweight(to_tsvector('spanish', coalesce(descripcion, '')), 'B')
                           ) STORED,
    CONSTRAINT ck_productos_precio_original CHECK (precio_original IS NULL OR precio_original > precio),
    CONSTRAINT uq_productos_sku UNIQUE (sku),
    -- La categoría final debe pertenecer al departamento del producto.
    CONSTRAINT fk_productos_categoria_depto
        FOREIGN KEY (categoria_id, departamento_id) REFERENCES categorias (id, departamento_id),
    CONSTRAINT ck_productos_publicado_con_categoria
        CHECK (estado <> 'publicado' OR categoria_id IS NOT NULL),
    CONSTRAINT ck_productos_sugerencia_solo_asistido
        CHECK (sugerencia_aceptada IS NULL OR modo_carga = 'asistido')
);
CREATE INDEX ix_productos_creado_por ON productos (creado_por);
COMMENT ON COLUMN productos.proveedor_id IS 'Proveedor al que se le compra (opcional). No afecta si el producto se vende.';
COMMENT ON COLUMN productos.categoria_manual_id IS 'Categoría que eligió a mano el personal al cargar el producto (línea base frente a la IA).';
COMMENT ON COLUMN productos.categoria_id IS 'Categoría definitiva usada por la tienda; etiqueta del dataset de entrenamiento.';

CREATE INDEX ix_productos_proveedor     ON productos (proveedor_id);
CREATE INDEX ix_productos_departamento  ON productos (departamento_id) WHERE estado = 'publicado';
CREATE INDEX ix_productos_categoria     ON productos (categoria_id)    WHERE estado = 'publicado';
CREATE INDEX ix_productos_estado        ON productos (estado, creado_en DESC);
CREATE INDEX ix_productos_marca         ON productos (marca_id);
CREATE INDEX ix_productos_busqueda      ON productos USING gin (busqueda);
CREATE INDEX ix_productos_nombre_trgm   ON productos USING gin (f_unaccent(lower(nombre)) gin_trgm_ops);

CREATE TRIGGER trg_productos_actualizado
    BEFORE UPDATE ON productos FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- Estados de un producto:
--   pendiente_revision → (aprobado) publicado | (rechazado, con motivo) rechazado
--   publicado ⇄ pausado (sale de la tienda un tiempo y vuelve)
--   cualquiera → archivado (se retira del catálogo; se conserva por los pedidos)
-- Al publicar se registra la fecha; rechazar exige un motivo.
CREATE FUNCTION fn_productos_reglas_publicacion()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.estado = 'publicado' AND (TG_OP = 'INSERT' OR OLD.estado IS DISTINCT FROM 'publicado') THEN
        NEW.publicado_en := coalesce(NEW.publicado_en, now());
    END IF;
    IF NEW.estado = 'rechazado' AND NEW.motivo_rechazo IS NULL THEN
        RAISE EXCEPTION 'Indique motivo_rechazo al rechazar un producto'
            USING ERRCODE = 'check_violation';
    END IF;
    -- El motivo solo tiene sentido mientras está rechazado.
    IF NEW.estado <> 'rechazado' THEN
        NEW.motivo_rechazo := NULL;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_productos_reglas_publicacion
    BEFORE INSERT OR UPDATE OF estado ON productos
    FOR EACH ROW EXECUTE FUNCTION fn_productos_reglas_publicacion();

-- Imágenes (Azure Blob Storage). La principal es la que clasifica CU1.
CREATE TABLE producto_imagenes (
    id            bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_id   bigint        NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    -- https:// siempre (Azure Blob en producción); también http:// para el
    -- fallback de desarrollo local sin Azure configurado (lib/storage.ts)
    -- — ver db/migraciones/001_permitir_http_en_producto_imagenes.sql.
    url           varchar(500)  NOT NULL CHECK (url ~ '^https?://'),
    blob_path     varchar(300),                          -- ruta dentro del contenedor
    es_principal  boolean       NOT NULL DEFAULT false,
    orden         smallint      NOT NULL DEFAULT 0,
    ancho_px      integer       CHECK (ancho_px > 0),
    alto_px       integer       CHECK (alto_px > 0),
    sha256        char(64),                              -- detecta la misma foto subida dos veces
    creado_en     timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX ix_producto_imagenes_producto ON producto_imagenes (producto_id, orden);
CREATE UNIQUE INDEX ux_producto_imagen_principal
    ON producto_imagenes (producto_id) WHERE es_principal;
CREATE INDEX ix_producto_imagenes_sha256 ON producto_imagenes (sha256) WHERE sha256 IS NOT NULL;

-- Reseñas: mantienen rating_promedio y num_resenas del producto.
CREATE TABLE resenas (
    id            bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_id   bigint       NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    cliente_id    uuid         NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    calificacion  smallint     NOT NULL CHECK (calificacion BETWEEN 1 AND 5),
    comentario    text,
    creado_en     timestamptz  NOT NULL DEFAULT now(),
    UNIQUE (producto_id, cliente_id)
);

-- Actualización incremental: respeta los valores históricos ya cargados.
CREATE FUNCTION fn_resenas_rating()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE productos
           SET rating_promedio = round((rating_promedio * num_resenas + NEW.calificacion) / (num_resenas + 1), 1),
               num_resenas     = num_resenas + 1
         WHERE id = NEW.producto_id;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE productos
           SET rating_promedio = CASE WHEN num_resenas <= 1 THEN 0
                                      ELSE round((rating_promedio * num_resenas - OLD.calificacion) / (num_resenas - 1), 1) END,
               num_resenas     = greatest(num_resenas - 1, 0)
         WHERE id = OLD.producto_id;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_resenas_rating
    AFTER INSERT OR DELETE ON resenas
    FOR EACH ROW EXECUTE FUNCTION fn_resenas_rating();

-- =============================================================================
-- 6. MÓDULO DE IA (CU1 imagen, CU2 texto, CU5 duplicados)
-- =============================================================================

-- Registro de modelos entrenados (versionado simple tipo "model registry").
CREATE TABLE modelos_ia (
    id                   smallint     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo               varchar(60)  NOT NULL UNIQUE,     -- p. ej. 'cu1-resnet50-v1'
    caso_uso             varchar(4)   NOT NULL CHECK (caso_uso IN ('CU1', 'CU2', 'CU3', 'CU5')),
    tipo                 tipo_modelo  NOT NULL,
    arquitectura         varchar(80)  NOT NULL,            -- ResNet-50, EfficientNet-B0, BETO...
    version              varchar(20)  NOT NULL DEFAULT '1.0',
    dimension_embedding  smallint     CHECK (dimension_embedding > 0),
    num_clases           smallint     CHECK (num_clases > 0),
    ruta_artefacto       varchar(300),                     -- dónde está el .pt / carpeta HF
    hiperparametros      jsonb        NOT NULL DEFAULT '{}'::jsonb,
    metricas             jsonb        NOT NULL DEFAULT '{}'::jsonb,  -- {"accuracy":..,"f1_macro":..}
    estado               estado_modelo NOT NULL DEFAULT 'planificado',
    entrenado_en         timestamptz,
    creado_en            timestamptz  NOT NULL DEFAULT now()
);
-- Puede haber varios en producción: la fusión combina ResNet-50,
-- EfficientNet-B0 y BETO (ver db/migraciones/007_tres_modelos_en_produccion.sql).
COMMENT ON COLUMN modelos_ia.estado IS 'en_produccion = lo usa la tienda (pueden ser varios: la fusión combina ResNet-50, EfficientNet-B0 y BETO).';

-- Cada inferencia del modelo. Es la fuente de la respuesta AIResponse del
-- frontend y de las métricas en producción.
CREATE TABLE predicciones_ia (
    id                     bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_id            bigint       NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    modelo_id              smallint     NOT NULL REFERENCES modelos_ia(id),
    imagen_id              bigint       REFERENCES producto_imagenes(id) ON DELETE SET NULL,
    categoria_predicha_id  smallint     NOT NULL REFERENCES categorias(id),
    confianza              numeric(5,4) NOT NULL CHECK (confianza BETWEEN 0 AND 1),
    top_k                  jsonb        NOT NULL DEFAULT '[]'::jsonb,  -- [{"categoria_id":3,"prob":0.91},...]
    latencia_ms            integer      CHECK (latencia_ms >= 0),
    creado_en              timestamptz  NOT NULL DEFAULT now()
);
COMMENT ON COLUMN predicciones_ia.confianza IS 'Probabilidad softmax de la clase predicha (NO es la accuracy del modelo).';
CREATE INDEX ix_predicciones_producto ON predicciones_ia (producto_id, creado_en DESC);
CREATE INDEX ix_predicciones_modelo   ON predicciones_ia (modelo_id, creado_en DESC);

-- Decisión del analista de Catálogo sobre la sugerencia (acepta o corrige).
-- Permite medir el objetivo general: % mal categorizados y minutos por ficha.
CREATE TABLE revisiones_categoria (
    id                      bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_id             bigint      NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    prediccion_id           bigint      REFERENCES predicciones_ia(id) ON DELETE SET NULL,
    categoria_sugerida_id   smallint    REFERENCES categorias(id),
    categoria_final_id      smallint    NOT NULL REFERENCES categorias(id),
    accion                  accion_revision NOT NULL,
    revisado_por            uuid        NOT NULL REFERENCES usuarios(id),
    tiempo_revision_seg     integer     CHECK (tiempo_revision_seg >= 0),
    comentario              text,
    creado_en               timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_revision_coherente CHECK (
        categoria_sugerida_id IS NULL OR
        (accion = 'aceptada'  AND categoria_final_id =  categoria_sugerida_id) OR
        (accion = 'corregida' AND categoria_final_id <> categoria_sugerida_id)
    )
);
CREATE INDEX ix_revisiones_producto ON revisiones_categoria (producto_id, creado_en DESC);

-- Al registrar la revisión, la categoría final pasa al producto.
CREATE FUNCTION fn_revision_aplicar_categoria()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE productos
       SET categoria_id = NEW.categoria_final_id,
           revisado_por = NEW.revisado_por
     WHERE id = NEW.producto_id;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_revision_aplicar_categoria
    AFTER INSERT ON revisiones_categoria
    FOR EACH ROW EXECUTE FUNCTION fn_revision_aplicar_categoria();

-- Embeddings por producto (CU5). La dimensión depende del modelo:
-- ResNet-50 = 2048, EfficientNet-B0 = 1280, BETO = 768.
CREATE TABLE producto_embeddings (
    producto_id   bigint           NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    modelo_id     smallint         NOT NULL REFERENCES modelos_ia(id),
    fuente        fuente_embedding NOT NULL,
    embedding     vector           NOT NULL,
    creado_en     timestamptz      NOT NULL DEFAULT now(),
    PRIMARY KEY (producto_id, modelo_id)
);
CREATE INDEX ix_producto_embeddings_modelo ON producto_embeddings (modelo_id);
-- Con ≈8 000 productos la búsqueda exacta (sin índice) responde en ms.
-- Si el catálogo crece, crear un índice HNSW por modelo, por ejemplo para BETO (768):
--   CREATE INDEX ix_emb_beto_hnsw ON producto_embeddings
--     USING hnsw ((embedding::vector(768)) vector_cosine_ops) WHERE modelo_id = <id BETO>;
-- (HNSW admite hasta 2 000 dimensiones con "vector"; para 2 048 usar halfvec.)

-- Valida que el vector tenga la dimensión declarada por el modelo.
CREATE FUNCTION fn_embedding_valida_dimension()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_dim smallint;
BEGIN
    SELECT dimension_embedding INTO v_dim FROM modelos_ia WHERE id = NEW.modelo_id;
    IF v_dim IS NULL THEN
        RAISE EXCEPTION 'El modelo % no declara dimension_embedding', NEW.modelo_id;
    END IF;
    IF vector_dims(NEW.embedding) <> v_dim THEN
        RAISE EXCEPTION 'Dimensión incorrecta: el modelo % espera %, llegó %',
            NEW.modelo_id, v_dim, vector_dims(NEW.embedding);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_embedding_valida_dimension
    BEFORE INSERT OR UPDATE ON producto_embeddings
    FOR EACH ROW EXECUTE FUNCTION fn_embedding_valida_dimension();

-- Pares candidatos a duplicado y su verificación manual (métrica de OE3).
CREATE TABLE duplicados_detectados (
    id                   bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_a_id        bigint       NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    producto_b_id        bigint       NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    similitud_texto      numeric(5,4) CHECK (similitud_texto  BETWEEN -1 AND 1),
    similitud_imagen     numeric(5,4) CHECK (similitud_imagen BETWEEN -1 AND 1),
    similitud_combinada  numeric(5,4) NOT NULL CHECK (similitud_combinada BETWEEN -1 AND 1),
    umbral_usado         numeric(5,4) NOT NULL,
    estado               estado_duplicado NOT NULL DEFAULT 'pendiente',
    revisado_por         uuid         REFERENCES usuarios(id) ON DELETE SET NULL,
    revisado_en          timestamptz,
    creado_en            timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_duplicado_orden CHECK (producto_a_id < producto_b_id),  -- evita (A,B) y (B,A)
    CONSTRAINT uq_duplicado_par UNIQUE (producto_a_id, producto_b_id)
);
CREATE INDEX ix_duplicados_estado ON duplicados_detectados (estado);

-- =============================================================================
-- 7. CARRITO, PEDIDOS Y PAGOS
-- =============================================================================

-- Carrito persistente (el frontend hoy lo guarda en localStorage).
CREATE TABLE carrito_items (
    usuario_id    uuid        NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    producto_id   bigint      NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    cantidad      integer     NOT NULL CHECK (cantidad BETWEEN 1 AND 99),
    agregado_en   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (usuario_id, producto_id)
);

CREATE SEQUENCE seq_codigo_pedido START 10000001;

CREATE TABLE pedidos (
    id                 bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo             varchar(20)   NOT NULL UNIQUE
                                     DEFAULT 'PED-' || lpad(nextval('seq_codigo_pedido')::text, 8, '0'),
    cliente_id         uuid          NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    -- Copia de la dirección al momento de comprar (la dirección puede cambiar después).
    envio_nombre       varchar(120)  NOT NULL,
    envio_direccion    varchar(200)  NOT NULL,
    envio_ciudad       varchar(80)   NOT NULL,
    envio_telefono     varchar(20)   NOT NULL,
    metodo_pago        metodo_pago   NOT NULL,
    subtotal           numeric(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    costo_envio        numeric(10,2) NOT NULL DEFAULT 0 CHECK (costo_envio >= 0),
    total              numeric(12,2) GENERATED ALWAYS AS (subtotal + costo_envio) STORED,
    estado             estado_pedido NOT NULL DEFAULT 'pendiente',
    creado_en          timestamptz   NOT NULL DEFAULT now(),
    actualizado_en     timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX ix_pedidos_cliente ON pedidos (cliente_id, creado_en DESC);
CREATE INDEX ix_pedidos_estado  ON pedidos (estado, creado_en DESC);
CREATE TRIGGER trg_pedidos_actualizado
    BEFORE UPDATE ON pedidos FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

CREATE TABLE pedido_items (
    id                bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_id         bigint        NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    producto_id       bigint        NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
    nombre_producto   varchar(200)  NOT NULL,     -- copia histórica
    imagen_url        varchar(500),
    precio_unitario   numeric(10,2) NOT NULL CHECK (precio_unitario > 0),
    cantidad          integer       NOT NULL CHECK (cantidad > 0),
    subtotal          numeric(12,2) GENERATED ALWAYS AS (precio_unitario * cantidad) STORED,
    UNIQUE (pedido_id, producto_id)
);
CREATE INDEX ix_pedido_items_producto ON pedido_items (producto_id);

-- Descuenta stock al vender (el CHECK stock >= 0 impide sobreventa) y
-- recalcula el subtotal del pedido. El precio lo pone la BD, no el cliente.
CREATE FUNCTION fn_pedido_items_antes()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    p productos%ROWTYPE;
BEGIN
    SELECT * INTO p FROM productos WHERE id = NEW.producto_id FOR UPDATE;
    IF NOT FOUND OR p.estado <> 'publicado' THEN
        RAISE EXCEPTION 'El producto % no está disponible', NEW.producto_id
            USING ERRCODE = 'check_violation';
    END IF;
    IF p.stock < NEW.cantidad THEN
        RAISE EXCEPTION 'Stock insuficiente para "%": quedan %, se pidieron %',
            p.nombre, p.stock, NEW.cantidad
            USING ERRCODE = 'check_violation';
    END IF;
    NEW.nombre_producto := p.nombre;
    NEW.precio_unitario := p.precio;
    NEW.imagen_url      := coalesce(NEW.imagen_url,
                           (SELECT url FROM producto_imagenes
                             WHERE producto_id = p.id AND es_principal LIMIT 1));
    UPDATE productos SET stock = stock - NEW.cantidad WHERE id = p.id;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_pedido_items_antes
    BEFORE INSERT ON pedido_items
    FOR EACH ROW EXECUTE FUNCTION fn_pedido_items_antes();

CREATE FUNCTION fn_pedido_recalcular_subtotal()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_pedido bigint := coalesce(NEW.pedido_id, OLD.pedido_id);
BEGIN
    UPDATE pedidos
       SET subtotal = (SELECT coalesce(sum(subtotal), 0) FROM pedido_items WHERE pedido_id = v_pedido)
     WHERE id = v_pedido;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_pedido_items_subtotal
    AFTER INSERT OR DELETE ON pedido_items
    FOR EACH ROW EXECUTE FUNCTION fn_pedido_recalcular_subtotal();

-- Historial de estados del pedido (auditoría para /admin/pedidos).
CREATE TABLE pedido_estados_historial (
    id               bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_id        bigint        NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    estado_anterior  estado_pedido,
    estado_nuevo     estado_pedido NOT NULL,
    cambiado_por     uuid          REFERENCES usuarios(id) ON DELETE SET NULL,
    creado_en        timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX ix_pedido_historial ON pedido_estados_historial (pedido_id, creado_en);

-- Registra cambios de estado y devuelve el stock si se cancela.
-- El backend puede indicar quién hizo el cambio con:
--   SET LOCAL novastore.usuario_id = '<uuid>';
CREATE FUNCTION fn_pedidos_cambio_estado()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_usuario uuid := nullif(current_setting('novastore.usuario_id', true), '')::uuid;
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO pedido_estados_historial (pedido_id, estado_anterior, estado_nuevo, cambiado_por)
        VALUES (NEW.id, NULL, NEW.estado, coalesce(v_usuario, NEW.cliente_id));
        RETURN NULL;
    END IF;

    IF NEW.estado IS DISTINCT FROM OLD.estado THEN
        IF OLD.estado IN ('entregado', 'cancelado') THEN
            RAISE EXCEPTION 'El pedido % ya está % y no puede cambiar de estado', OLD.codigo, OLD.estado
                USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.estado = 'cancelado' THEN
            UPDATE productos pr
               SET stock = pr.stock + pi.cantidad
              FROM pedido_items pi
             WHERE pi.pedido_id = NEW.id AND pi.producto_id = pr.id;
        END IF;
        INSERT INTO pedido_estados_historial (pedido_id, estado_anterior, estado_nuevo, cambiado_por)
        VALUES (NEW.id, OLD.estado, NEW.estado, v_usuario);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_pedidos_cambio_estado
    AFTER INSERT OR UPDATE OF estado ON pedidos
    FOR EACH ROW EXECUTE FUNCTION fn_pedidos_cambio_estado();

CREATE TABLE pagos (
    id                  bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_id           bigint        NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    metodo              metodo_pago   NOT NULL,
    monto               numeric(12,2) NOT NULL CHECK (monto > 0),
    estado              estado_pago   NOT NULL DEFAULT 'pendiente',
    referencia_externa  varchar(120),   -- id de la pasarela (Culqi, Niubiz, Yape...)
    creado_en           timestamptz   NOT NULL DEFAULT now(),
    actualizado_en      timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX ix_pagos_pedido ON pagos (pedido_id);
CREATE TRIGGER trg_pagos_actualizado
    BEFORE UPDATE ON pagos FOR EACH ROW EXECUTE FUNCTION fn_set_actualizado_en();

-- =============================================================================
-- 8. FUNCIONES DE APLICACIÓN
-- =============================================================================

-- Crea un pedido completo en una sola transacción a partir de un JSON de
-- items: [{"producto_id": 1, "cantidad": 2}, ...]. Precio y stock se validan
-- en la BD. Envío gratis a partir de S/ 199 (APP_CONFIG.freeShippingThreshold).
CREATE FUNCTION fn_crear_pedido(
    p_cliente_id   uuid,
    p_items        jsonb,
    p_metodo_pago  metodo_pago,
    p_nombre       varchar,
    p_direccion    varchar,
    p_ciudad       varchar,
    p_telefono     varchar,
    p_umbral_envio_gratis numeric DEFAULT 199,
    p_costo_envio  numeric DEFAULT 15
) RETURNS pedidos
LANGUAGE plpgsql AS $$
DECLARE
    v_pedido pedidos%ROWTYPE;
    v_item   jsonb;
BEGIN
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'El pedido no tiene items' USING ERRCODE = 'check_violation';
    END IF;

    INSERT INTO pedidos (cliente_id, envio_nombre, envio_direccion, envio_ciudad, envio_telefono, metodo_pago)
    VALUES (p_cliente_id, p_nombre, p_direccion, p_ciudad, p_telefono, p_metodo_pago)
    RETURNING * INTO v_pedido;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
        -- nombre, precio e imagen los completa trg_pedido_items_antes
        INSERT INTO pedido_items (pedido_id, producto_id, cantidad)
        VALUES (v_pedido.id, (v_item->>'producto_id')::bigint, (v_item->>'cantidad')::int);
    END LOOP;

    UPDATE pedidos
       SET costo_envio = CASE WHEN subtotal >= p_umbral_envio_gratis THEN 0 ELSE p_costo_envio END
     WHERE id = v_pedido.id
    RETURNING * INTO v_pedido;

    INSERT INTO pagos (pedido_id, metodo, monto) VALUES (v_pedido.id, p_metodo_pago, v_pedido.total);

    DELETE FROM carrito_items WHERE usuario_id = p_cliente_id;
    RETURN v_pedido;
END $$;
COMMENT ON FUNCTION fn_crear_pedido IS 'Checkout transaccional: valida stock, fija precios desde la BD, calcula envío y registra el pago pendiente.';

-- Busca candidatos a duplicado de un producto usando similitud coseno.
-- Devuelve los k vecinos más cercanos por encima del umbral.
CREATE FUNCTION fn_buscar_duplicados(
    p_producto_id bigint,
    p_modelo_id   smallint,
    p_umbral      numeric DEFAULT 0.90,
    p_k           integer DEFAULT 5
) RETURNS TABLE (producto_id bigint, nombre varchar, similitud numeric)
LANGUAGE sql STABLE AS $$
    SELECT e2.producto_id,
           pr.nombre,
           round((1 - (e1.embedding <=> e2.embedding))::numeric, 4) AS similitud
      FROM producto_embeddings e1
      JOIN producto_embeddings e2
        ON e2.modelo_id = e1.modelo_id AND e2.producto_id <> e1.producto_id
      JOIN productos pr ON pr.id = e2.producto_id
     WHERE e1.producto_id = p_producto_id
       AND e1.modelo_id   = p_modelo_id
       AND 1 - (e1.embedding <=> e2.embedding) >= p_umbral
     ORDER BY e1.embedding <=> e2.embedding
     LIMIT p_k
$$;

-- Tiempo de carga y error de categoría por modo (manual vs asistido por la
-- IA). p_usuario NULL = todo el personal. "Error" compara la categoría que
-- dejó quien cargó con la categoría final confirmada.
CREATE FUNCTION fn_metricas_carga(p_usuario uuid DEFAULT NULL)
RETURNS TABLE (
    modo                      modo_carga,
    fichas                    integer,
    seg_promedio              numeric,
    seg_mediana               numeric,
    con_categoria_final       integer,
    mal_categorizadas         integer,
    pct_error                 numeric,
    pct_sugerencias_aceptadas numeric
)
LANGUAGE sql STABLE
SET search_path = novastore, public
AS $$
    SELECT p.modo_carga,
           count(*)::int,
           round(avg(p.tiempo_carga_seg), 1),
           round((percentile_cont(0.5) WITHIN GROUP (ORDER BY p.tiempo_carga_seg))::numeric, 1),
           count(*) FILTER (WHERE p.categoria_id IS NOT NULL)::int,
           count(*) FILTER (WHERE p.categoria_manual_id <> p.categoria_id)::int,
           round(100.0 * count(*) FILTER (WHERE p.categoria_manual_id <> p.categoria_id)
                 / nullif(count(*) FILTER (WHERE p.categoria_id IS NOT NULL), 0), 2),
           round(100.0 * count(*) FILTER (WHERE p.sugerencia_aceptada)
                 / nullif(count(*) FILTER (WHERE p.sugerencia_aceptada IS NOT NULL), 0), 2)
      FROM productos p
     WHERE p.modo_carga IS NOT NULL
       AND (p_usuario IS NULL OR p.creado_por = p_usuario)
     GROUP BY p.modo_carga
     ORDER BY p.modo_carga
$$;

-- =============================================================================
-- 9. VISTAS (con los mismos nombres de campo que usa el frontend)
-- =============================================================================

-- Tienda: devuelve exactamente la forma de "Product" de types/index.ts.
CREATE VIEW v_productos_tienda AS
SELECT p.id::text                    AS id,
       p.nombre,
       p.precio::float8              AS precio,
       p.stock,
       m.nombre::text                AS marca,
       d.nombre                      AS departamento,
       img.url                       AS imagen_url,
       c.nombre                      AS categoria_ia,
       p.precio_original::float8     AS "precioOriginal",
       p.rating_promedio::float8     AS rating,
       p.num_resenas                 AS "numResenas",
       p.envio_gratis                AS "envioGratis",
       p.es_nuevo                    AS "esNuevo",
       p.descripcion,
       -- columnas extra para filtrar/ordenar en el backend
       p.departamento_id,
       p.categoria_id,
       p.busqueda,
       p.publicado_en
  FROM productos p
  JOIN marcas m          ON m.id = p.marca_id
  JOIN departamentos d   ON d.id = p.departamento_id
  JOIN categorias c      ON c.id = p.categoria_id
  LEFT JOIN producto_imagenes img ON img.producto_id = p.id AND img.es_principal
 WHERE p.estado = 'publicado';

-- /admin/clientes  (AdminClientRow)
CREATE VIEW v_admin_clientes AS
SELECT u.id::text                                  AS id,
       u.nombre,
       u.email::text                               AS email,
       u.creado_en                                 AS "fechaRegistro",
       count(pe.id) FILTER (WHERE pe.estado <> 'cancelado')                 AS pedidos,
       coalesce(sum(pe.total) FILTER (WHERE pe.estado <> 'cancelado'), 0)::float8 AS "totalGastado"
  FROM usuarios u
  LEFT JOIN pedidos pe ON pe.cliente_id = u.id
 WHERE u.rol = 'CLIENT'
 GROUP BY u.id;

-- /admin/proveedores
CREATE VIEW v_admin_proveedores AS
SELECT pr.id::text               AS id,
       pr.nombre,
       pr.razon_social           AS "razonSocial",
       pr.ruc,
       pr.email_contacto::text   AS email,
       pr.telefono,
       pr.activo,
       (SELECT count(*) FROM productos p
         WHERE p.proveedor_id = pr.id AND p.estado = 'publicado')::int AS productos
  FROM proveedores pr;

-- /admin/dashboard  (tarjetas de KPIs)
CREATE VIEW v_dashboard_kpis AS
SELECT (SELECT count(*) FROM productos WHERE estado = 'publicado')                    AS productos_activos,
       (SELECT coalesce(sum(stock), 0) FROM productos WHERE estado = 'publicado')     AS stock_total,
       (SELECT count(*) FROM proveedores WHERE activo)                                AS proveedores_activos,
       (SELECT coalesce(sum(total), 0) FROM pedidos
         WHERE estado <> 'cancelado'
           AND creado_en >= date_trunc('month', now()))::float8                       AS ventas_mes,
       (SELECT count(*) FROM productos WHERE estado = 'pendiente_revision')           AS fichas_por_revisar;

-- Métricas del objetivo general (Tabla 10 del informe) a partir de lo que ocurre
-- en producción: % de sugerencias corregidas y tiempo de revisión por ficha.
CREATE VIEW v_metricas_clasificacion AS
SELECT m.codigo                                              AS modelo,
       m.caso_uso,
       count(r.id)                                           AS fichas_revisadas,
       count(r.id) FILTER (WHERE r.accion = 'aceptada')      AS aceptadas,
       count(r.id) FILTER (WHERE r.accion = 'corregida')     AS corregidas,
       round(100.0 * count(r.id) FILTER (WHERE r.accion = 'aceptada') / nullif(count(r.id), 0), 2) AS pct_acierto,
       round(100.0 * count(r.id) FILTER (WHERE r.accion = 'corregida') / nullif(count(r.id), 0), 2) AS pct_corregidas,
       round(avg(r.tiempo_revision_seg) / 60.0, 2)            AS minutos_promedio_revision,
       round(avg(pi.confianza), 4)                            AS confianza_promedio
  FROM modelos_ia m
  LEFT JOIN predicciones_ia pi       ON pi.modelo_id = m.id
  LEFT JOIN revisiones_categoria r   ON r.prediccion_id = pi.id
 GROUP BY m.id, m.codigo, m.caso_uso;

-- Línea base: ¿cuántas fichas tenían mal la categoría elegida a mano?
CREATE VIEW v_linea_base_categorizacion AS
SELECT count(*)                                                                AS productos_con_categoria_final,
       count(*) FILTER (WHERE categoria_manual_id IS NOT NULL)                 AS con_categoria_manual,
       count(*) FILTER (WHERE categoria_manual_id <> categoria_id)             AS mal_categorizados_manual,
       round(100.0 * count(*) FILTER (WHERE categoria_manual_id <> categoria_id)
             / nullif(count(*) FILTER (WHERE categoria_manual_id IS NOT NULL), 0), 2) AS pct_error_manual
  FROM productos
 WHERE categoria_id IS NOT NULL
   -- Solo vale si la persona eligió sin ver la sugerencia de la IA.
   AND modo_carga IS DISTINCT FROM 'asistido';

-- Precisión de CU5 sobre pares verificados manualmente (meta OE3 ≥ 90 %).
CREATE VIEW v_metricas_duplicados AS
SELECT count(*) FILTER (WHERE estado = 'confirmado')  AS verdaderos_positivos,
       count(*) FILTER (WHERE estado = 'descartado')  AS falsos_positivos,
       count(*) FILTER (WHERE estado = 'pendiente')   AS pendientes,
       round(100.0 * count(*) FILTER (WHERE estado = 'confirmado')
             / nullif(count(*) FILTER (WHERE estado IN ('confirmado', 'descartado')), 0), 2) AS precision_pct
  FROM duplicados_detectados;

-- Dataset etiquetado para entrenar CU1 y CU2: toda ficha que llegó a
-- publicarse con su categoría confirmada (publicada, pausada o archivada).
CREATE VIEW v_dataset_entrenamiento AS
SELECT p.id                AS producto_id,
       img.url             AS imagen_url,
       p.nombre            AS titulo,
       p.descripcion,
       m.nombre::text      AS marca,
       d.nombre            AS departamento,
       c.nombre            AS categoria,
       c.indice_clase      AS etiqueta
  FROM productos p
  JOIN categorias c    ON c.id = p.categoria_id
  JOIN departamentos d ON d.id = p.departamento_id
  JOIN marcas m        ON m.id = p.marca_id
  LEFT JOIN producto_imagenes img ON img.producto_id = p.id AND img.es_principal
 WHERE p.estado NOT IN ('borrador', 'pendiente_revision', 'rechazado');

-- =============================================================================
-- 10. search_path por defecto de la base (así el backend no necesita
--     anteponer "novastore." a cada tabla)
-- =============================================================================
DO $$
BEGIN
    EXECUTE format('ALTER DATABASE %I SET search_path = novastore, public', current_database());
    EXECUTE format('ALTER DATABASE %I SET timezone = %L', current_database(), 'America/Lima');
EXCEPTION WHEN insufficient_privilege THEN
    RAISE WARNING 'No se pudo fijar search_path de la base; agrega options=-csearch_path=novastore,public a la cadena de conexión.';
END $$;

-- =============================================================================
-- 9. PROCESO SIN IA vs CON IA (ver db/migraciones/006_proceso_sin_ia_vs_con_ia.sql)
-- =============================================================================
CREATE TYPE origen_sugerencia AS ENUM ('ia', 'persona');

ALTER TABLE productos
    ADD COLUMN categoria_ia_id   smallint     REFERENCES categorias(id),
    ADD COLUMN confianza_ia      numeric(5,4) CHECK (confianza_ia BETWEEN 0 AND 1),
    ADD COLUMN ia_no_disponible  boolean      NOT NULL DEFAULT false,
    ADD COLUMN auto_publicado    boolean      NOT NULL DEFAULT false;
COMMENT ON COLUMN productos.categoria_ia_id IS 'Sugerencia de la IA (fusión imagen + texto). En fichas sin IA se guarda pero no se muestra.';
COMMENT ON COLUMN productos.ia_no_disponible IS 'Modo con IA pero no vio la sugerencia (la IA no respondió o guardó antes de que llegara): fuera de la medición.';
COMMENT ON COLUMN productos.auto_publicado IS 'La IA la publicó sola al cargarla, sin revisión humana.';

ALTER TABLE revisiones_categoria
    ADD COLUMN origen_sugerencia origen_sugerencia NOT NULL DEFAULT 'ia',
    ADD COLUMN modo_carga        modo_carga;
COMMENT ON COLUMN revisiones_categoria.origen_sugerencia IS 'ia = el revisor vio la categoría de la IA; persona = vio la que eligió quien cargó (ficha sin IA).';

CREATE TABLE rechazos_revision (
    id                   bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    producto_id          bigint      NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    revisado_por         uuid        NOT NULL REFERENCES usuarios(id),
    motivo               text        NOT NULL CHECK (length(btrim(motivo)) >= 5),
    tiempo_revision_seg  integer     CHECK (tiempo_revision_seg >= 0),
    modo_carga           modo_carga,
    creado_en            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_rechazos_producto ON rechazos_revision (producto_id, creado_en);

-- Lista del experimento: fichas del conjunto de PRUEBA del dataset (no se
-- usaron para entrenar) con su categoría correcta. La llena
-- ml/experimento/preparar_experimento.py.
CREATE TABLE experimento_fichas (
    codigo                   varchar(12)  PRIMARY KEY,                -- EXP-001
    grupo                    char(1)      NOT NULL CHECK (grupo IN ('A', 'B')),
    nombre                   varchar(200) NOT NULL CHECK (length(btrim(nombre)) >= 2),
    categoria_referencia_id  smallint     NOT NULL REFERENCES categorias(id),
    fuente                   varchar(60)  NOT NULL,                   -- p. ej. 'test.csv#4515'
    producto_id              bigint       UNIQUE REFERENCES productos(id) ON DELETE SET NULL,
    creado_en                timestamptz  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_experimento_nombre ON experimento_fichas (lower(btrim(nombre)));
COMMENT ON TABLE experimento_fichas IS 'Categoría correcta conocida para medir el error. No se muestra en la carga ni en la revisión.';

-- Qué ve el revisor como propuesta. Ficha sin IA → la categoría que eligió
-- la persona (sin pista de la IA). Con IA → la sugerencia fusionada; las
-- fichas anteriores a la 006 usan la predicción más segura de un modelo.
CREATE VIEW v_sugerencia_revision AS
SELECT p.id AS producto_id,
       s.origen,
       CASE s.origen WHEN 'persona' THEN p.categoria_manual_id
                     ELSE coalesce(p.categoria_ia_id, pred.categoria_predicha_id) END AS categoria_sugerida_id,
       CASE s.origen WHEN 'ia' THEN coalesce(p.confianza_ia, pred.confianza) END    AS confianza,
       CASE s.origen WHEN 'ia' THEN pred.id END                                       AS prediccion_id
  FROM productos p
  LEFT JOIN LATERAL (
      SELECT * FROM predicciones_ia WHERE producto_id = p.id ORDER BY confianza DESC NULLS LAST, id LIMIT 1
  ) pred ON true
  CROSS JOIN LATERAL (
      SELECT CASE
                 WHEN p.modo_carga = 'manual' AND p.categoria_manual_id IS NOT NULL THEN 'persona'
                 WHEN coalesce(p.categoria_ia_id, pred.categoria_predicha_id) IS NOT NULL THEN 'ia'
                 WHEN p.categoria_manual_id IS NOT NULL THEN 'persona'
             END::origen_sugerencia AS origen
  ) s;

-- Primera decisión del revisor sobre cada ficha (aprobó o rechazó).
CREATE VIEW v_primera_decision AS
SELECT DISTINCT ON (producto_id)
       producto_id, tipo, accion, tiempo_revision_seg, revisado_por, origen_sugerencia, creado_en
  FROM (
      SELECT r.producto_id, 'revision'::text AS tipo, r.accion::text AS accion, r.tiempo_revision_seg,
             r.revisado_por, r.origen_sugerencia, r.creado_en, r.id
        FROM revisiones_categoria r
      UNION ALL
      SELECT x.producto_id, 'rechazo', 'rechazada', x.tiempo_revision_seg,
             x.revisado_por, NULL, x.creado_en, x.id
        FROM rechazos_revision x
  ) d
 ORDER BY producto_id, creado_en, id;

-- Proceso completo por modo. Cuenta solo la carga original (no ediciones
-- posteriores), deja fuera las fichas con la IA caída y las que revisó la
-- misma persona que las cargó. p_solo_experimento = solo las fichas
-- enlazadas a experimento_fichas.
CREATE FUNCTION fn_metricas_proceso(p_solo_experimento boolean DEFAULT false)
RETURNS TABLE (
    modo                     modo_carga,
    fichas                   integer,
    seg_carga_mediana        numeric,
    pct_a_revision           numeric,
    revisadas                integer,
    seg_revision_mediana     numeric,
    seg_proceso_mediana      numeric,
    pct_correcciones         numeric,
    con_referencia           integer,
    pct_error_carga          numeric,
    pct_error_ia             numeric,
    pct_error_publicado      numeric
)
LANGUAGE sql STABLE
SET search_path = novastore, public
AS $$
    WITH f AS (
        SELECT p.modo_carga, p.tiempo_carga_seg, p.auto_publicado, p.estado,
               p.categoria_manual_id, p.categoria_id, p.categoria_ia_id,
               d.tipo, d.accion, d.tiempo_revision_seg,
               coalesce(d.revisado_por = p.creado_por, false) AS autorrevision,
               e.categoria_referencia_id AS ref
          FROM productos p
          LEFT JOIN v_primera_decision d ON d.producto_id = p.id AND NOT p.auto_publicado
          LEFT JOIN experimento_fichas e ON e.producto_id = p.id
         WHERE p.modo_carga IS NOT NULL
           AND NOT p.ia_no_disponible
           AND (NOT p_solo_experimento OR e.producto_id IS NOT NULL)
    ), g AS (
        SELECT f.*,
               (f.tipo IS NOT NULL AND NOT f.autorrevision) AS decision_valida,
               CASE WHEN f.auto_publicado THEN f.tiempo_carga_seg
                    WHEN f.tipo IS NOT NULL AND NOT f.autorrevision
                        THEN f.tiempo_carga_seg + f.tiempo_revision_seg
               END AS seg_proceso
          FROM f
    )
    SELECT g.modo_carga,
           count(*)::int,
           round((percentile_cont(0.5) WITHIN GROUP (ORDER BY g.tiempo_carga_seg))::numeric, 1),
           round(100.0 * count(*) FILTER (WHERE NOT g.auto_publicado) / count(*), 2),
           count(*) FILTER (WHERE g.decision_valida)::int,
           round((percentile_cont(0.5) WITHIN GROUP (ORDER BY g.tiempo_revision_seg)
                  FILTER (WHERE g.decision_valida))::numeric, 1),
           round((percentile_cont(0.5) WITHIN GROUP (ORDER BY g.seg_proceso))::numeric, 1),
           round(100.0 * count(*) FILTER (WHERE g.decision_valida AND g.accion = 'corregida')
                 / nullif(count(*) FILTER (WHERE g.decision_valida AND g.tipo = 'revision'), 0), 2),
           count(*) FILTER (WHERE g.ref IS NOT NULL)::int,
           round(100.0 * count(*) FILTER (WHERE g.ref IS NOT NULL AND g.categoria_manual_id IS DISTINCT FROM g.ref)
                 / nullif(count(*) FILTER (WHERE g.ref IS NOT NULL), 0), 2),
           round(100.0 * count(*) FILTER (WHERE g.ref IS NOT NULL AND g.categoria_ia_id <> g.ref)
                 / nullif(count(*) FILTER (WHERE g.ref IS NOT NULL AND g.categoria_ia_id IS NOT NULL), 0), 2),
           round(100.0 * count(*) FILTER (WHERE g.ref IS NOT NULL AND g.estado = 'publicado' AND g.categoria_id <> g.ref)
                 / nullif(count(*) FILTER (WHERE g.ref IS NOT NULL AND g.estado = 'publicado' AND g.categoria_id IS NOT NULL), 0), 2)
      FROM g
     GROUP BY g.modo_carga
     ORDER BY g.modo_carga
$$;

-- La IA caída no cuenta como "sin IA" ni como "con IA".
CREATE OR REPLACE FUNCTION fn_metricas_carga(p_usuario uuid DEFAULT NULL)
RETURNS TABLE (
    modo                      modo_carga,
    fichas                    integer,
    seg_promedio              numeric,
    seg_mediana               numeric,
    con_categoria_final       integer,
    mal_categorizadas         integer,
    pct_error                 numeric,
    pct_sugerencias_aceptadas numeric
)
LANGUAGE sql STABLE
SET search_path = novastore, public
AS $$
    SELECT p.modo_carga,
           count(*)::int,
           round(avg(p.tiempo_carga_seg), 1),
           round((percentile_cont(0.5) WITHIN GROUP (ORDER BY p.tiempo_carga_seg))::numeric, 1),
           count(*) FILTER (WHERE p.categoria_id IS NOT NULL)::int,
           count(*) FILTER (WHERE p.categoria_manual_id <> p.categoria_id)::int,
           round(100.0 * count(*) FILTER (WHERE p.categoria_manual_id <> p.categoria_id)
                 / nullif(count(*) FILTER (WHERE p.categoria_id IS NOT NULL), 0), 2),
           round(100.0 * count(*) FILTER (WHERE p.sugerencia_aceptada)
                 / nullif(count(*) FILTER (WHERE p.sugerencia_aceptada IS NOT NULL), 0), 2)
      FROM productos p
     WHERE p.modo_carga IS NOT NULL
       AND NOT p.ia_no_disponible
       AND (p_usuario IS NULL OR p.creado_por = p_usuario)
     GROUP BY p.modo_carga
     ORDER BY p.modo_carga
$$;

-- Fin del esquema.
SELECT 'Esquema novastore creado correctamente.' AS resultado;

-- ############################################################################
-- PARTE 2 — DATOS INICIALES
-- ############################################################################
SET search_path = novastore, public;

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Taxonomía (Tabla 2 del informe): 7 departamentos × 3 categorías = 21 clases
-- -----------------------------------------------------------------------------
INSERT INTO departamentos (id, nombre, slug, orden) VALUES
    (1, 'Electrónica',  'electronica',  1),
    (2, 'Hogar',        'hogar',        2),
    (3, 'Moda',         'moda',         3),
    (4, 'Deportes',     'deportes',     4),
    (5, 'Belleza',      'belleza',      5),
    (6, 'Juguetes',     'juguetes',     6),
    (7, 'Supermercado', 'supermercado', 7);

-- indice_clase = índice de salida del modelo (0..20). No cambiarlo una vez
-- entrenado el modelo, o las predicciones quedarán desalineadas.
INSERT INTO categorias (id, departamento_id, nombre, slug, indice_clase) VALUES
    ( 1, 1, 'Audio y audífonos',                'audio-y-audifonos',                 0),
    ( 2, 1, 'Laptops y computadoras',           'laptops-y-computadoras',            1),
    ( 3, 1, 'Relojes inteligentes y wearables', 'relojes-inteligentes-y-wearables',  2),
    ( 4, 2, 'Electrodomésticos de cocina',      'electrodomesticos-de-cocina',       3),
    ( 5, 2, 'Muebles',                          'muebles',                           4),
    ( 6, 2, 'Decoración y menaje',              'decoracion-y-menaje',               5),
    ( 7, 3, 'Casacas y abrigos',                'casacas-y-abrigos',                 6),
    ( 8, 3, 'Zapatillas y calzado',             'zapatillas-y-calzado',              7),
    ( 9, 3, 'Polos y camisas',                  'polos-y-camisas',                   8),
    (10, 4, 'Balones',                          'balones',                           9),
    (11, 4, 'Ropa deportiva',                   'ropa-deportiva',                   10),
    (12, 4, 'Equipos de fitness',               'equipos-de-fitness',               11),
    (13, 5, 'Fragancias',                       'fragancias',                       12),
    (14, 5, 'Maquillaje',                       'maquillaje',                       13),
    (15, 5, 'Herramientas de belleza',          'herramientas-de-belleza',          14),
    (16, 6, 'Bloques de construcción',          'bloques-de-construccion',          15),
    (17, 6, 'Peluches',                         'peluches',                         16),
    (18, 6, 'Vehículos de juguete',             'vehiculos-de-juguete',             17),
    (19, 7, 'Bebidas',                          'bebidas',                          18),
    (20, 7, 'Abarrotes y snacks',               'abarrotes-y-snacks',               19),
    (21, 7, 'Limpieza del hogar',               'limpieza-del-hogar',               20);

-- -----------------------------------------------------------------------------
-- 2. Usuarios demo
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE _usuarios_demo (nombre text, email text, rol rol_usuario, creado date) ON COMMIT DROP;
INSERT INTO _usuarios_demo VALUES
    -- Personal de NovaStore
    ('Administrador NovaStore', 'admin@novastore.pe',          'ADMIN',    '2026-01-05'),
    ('Analista de Catálogo',    'catalogo@novastore.pe',       'CATALOGO', '2026-01-05'),
    -- Clientes (lib/mock-clients.ts)
    ('María Fernández',         'maria.fernandez@gmail.com',   'CLIENT', '2026-03-12'),
    ('Jorge Salazar',           'jorge.salazar@gmail.com',     'CLIENT', '2026-04-03'),
    ('Lucía Torres',            'lucia.torres@hotmail.com',    'CLIENT', '2026-05-21'),
    ('Diego Huamán',            'diego.huaman@gmail.com',      'CLIENT', '2026-06-09'),
    ('Valeria Rojas',           'valeria.rojas@outlook.com',   'CLIENT', '2026-06-30'),
    ('Renato Vega',             'renato.vega@gmail.com',       'CLIENT', '2026-07-14');

INSERT INTO usuarios (nombre, email, password_hash, proveedor, rol, creado_en)
SELECT nombre, email, crypt('NovaStore2026!', gen_salt('bf', 10)), 'credentials', rol, creado::timestamptz
  FROM _usuarios_demo;

-- -----------------------------------------------------------------------------
-- 3. Proveedores (a quién le compra NovaStore cada marca)
-- -----------------------------------------------------------------------------
INSERT INTO proveedores (nombre, razon_social, email_contacto) VALUES
    ('SoundMax Perú', 'SoundMax Perú S.A.C.', 'contacto@soundmax.pe'),
    ('HogarPlus',     'HogarPlus E.I.R.L.',   'ventas@hogarplus.pe'),
    ('UrbanWear',     'UrbanWear S.A.C.',     'hola@urbanwear.pe'),
    ('ProSport',      'ProSport Perú S.A.C.', 'hola@prosport.pe'),
    ('GlowBeauty',    'GlowBeauty S.A.C.',    'contacto@glowbeauty.pe'),
    ('KidsWorld',     'KidsWorld E.I.R.L.',   'ventas@kidsworld.pe'),
    ('MercaFresh',    'MercaFresh S.A.C.',    'pedidos@mercafresh.pe');

-- -----------------------------------------------------------------------------
-- 4. Marcas
-- -----------------------------------------------------------------------------
INSERT INTO marcas (nombre) VALUES
    ('SoundMax'), ('HogarPlus'), ('UrbanWear'), ('ProSport'),
    ('GlowBeauty'), ('KidsWorld'), ('MercaFresh');

-- -----------------------------------------------------------------------------
-- 5. Productos (los 22 de lib/mock-products.ts, mismo orden → ids 1..22)
--    categoria_manual_id queda NULL: el mock no registra qué categoría se
--    eligió a mano, y no se inventa ese dato.
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE _productos_demo (
    n int, nombre text, precio numeric, precio_original numeric, stock int, marca text,
    proveedor text, categoria text, rating numeric, resenas int, envio_gratis bool, es_nuevo bool,
    imagen text, descripcion text
) ON COMMIT DROP;

INSERT INTO _productos_demo VALUES
( 1,'Audífonos Inalámbricos Pro',289.90,349.90,24,'SoundMax','SoundMax Perú','Audio y audífonos',4.6,328,true,false,
  'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?q=80&w=800&auto=format&fit=crop',
  'Audífonos inalámbricos con cancelación activa de ruido, hasta 30 horas de batería con el estuche de carga y sonido de alta fidelidad ajustado para graves profundos. Ideales para música, llamadas y uso diario en la calle o la oficina.'),
( 2,'Licuadora de Alta Potencia',179.50,NULL,12,'HogarPlus','HogarPlus','Electrodomésticos de cocina',4.3,94,false,false,
  'https://images.unsplash.com/photo-1570222094114-d054a817e56b?q=80&w=800&auto=format&fit=crop',
  'Licuadora de 1200W con vaso de vidrio resistente de 1.8L, 3 velocidades más función pulso y cuchillas de acero inoxidable. Pensada para batidos, jugos y preparaciones espesas sin esfuerzo.'),
( 3,'Chaqueta Impermeable Urbana',249.00,329.00,8,'UrbanWear','UrbanWear','Casacas y abrigos',4.8,156,true,true,
  'https://images.unsplash.com/photo-1551028719-00167b16eac5?q=80&w=800&auto=format&fit=crop',
  'Chaqueta impermeable con costuras selladas, forro térmico ligero y capucha ajustable. Diseñada para uso urbano todo el año, resiste lluvia y viento sin perder estilo.'),
( 4,'Balón de Fútbol Profesional',89.90,NULL,40,'ProSport','ProSport','Balones',4.5,210,false,false,
  'https://images.unsplash.com/photo-1614632537197-38a17061c2bd?q=80&w=800&auto=format&fit=crop',
  'Balón de fútbol de competición, costura termosellada y cámara de látex de alta retención de aire. Aprobado para uso en césped natural y sintético.'),
( 5,'Set de Brochas de Maquillaje',69.90,99.90,60,'GlowBeauty','GlowBeauty','Herramientas de belleza',4.7,412,true,false,
  'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?q=80&w=800&auto=format&fit=crop',
  'Set de 12 brochas profesionales con cerdas suaves sintéticas, libres de crueldad animal, y estuche de viaje incluido. Cubre rostro y ojos para un maquillaje de acabado uniforme.'),
( 6,'Smartwatch Deportivo',549.00,NULL,15,'SoundMax','SoundMax Perú','Relojes inteligentes y wearables',4.4,87,false,true,
  'https://images.unsplash.com/photo-1523275335684-37898b6baf30?q=80&w=800&auto=format&fit=crop',
  'Smartwatch con GPS integrado, monitoreo de ritmo cardíaco 24/7, más de 20 modos deportivos y resistencia al agua 5ATM. Batería de hasta 7 días con notificaciones inteligentes.'),
( 7,'Cafetera Automática',289.00,359.00,18,'HogarPlus','HogarPlus','Electrodomésticos de cocina',4.2,63,false,false,
  'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?q=80&w=800&auto=format&fit=crop',
  'Cafetera automática programable con depósito de 1.5L, filtro permanente reutilizable y placa térmica que mantiene la temperatura. Prepara hasta 12 tazas por ciclo.'),
( 8,'Tenis Running Ligeros',259.90,NULL,30,'ProSport','ProSport','Zapatillas y calzado',4.6,275,true,false,
  'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=800&auto=format&fit=crop',
  'Zapatillas running con entresuela de espuma ligera y malla transpirable. Diseñadas para amortiguar el impacto en trotes diarios y entrenamientos largos.'),
( 9,'Perfume Eau de Parfum 100ml',199.90,259.90,22,'GlowBeauty','GlowBeauty','Fragancias',4.9,501,true,false,
  'https://images.unsplash.com/photo-1541643600914-78b084683601?q=80&w=800&auto=format&fit=crop',
  'Eau de parfum de larga duración con notas florales y amaderadas. Frasco de 100ml, ideal para uso diario o en ocasiones especiales.'),
(10,'Set de Bloques de Construcción',119.90,NULL,45,'KidsWorld','KidsWorld','Bloques de construcción',4.7,132,false,true,
  'https://images.unsplash.com/photo-1587654780291-39c9404d746b?q=80&w=800&auto=format&fit=crop',
  'Set de 350 piezas de bloques de construcción compatibles con las principales marcas del mercado. Estimula la creatividad y motricidad fina, para niños desde 6 años.'),
(11,'Laptop Ultradelgada 14''''',2799.00,3199.00,9,'SoundMax','SoundMax Perú','Laptops y computadoras',4.5,58,true,false,
  'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?q=80&w=800&auto=format&fit=crop',
  'Laptop ultradelgada de 14'''' con procesador de última generación, 16GB de RAM y SSD de 512GB. Pantalla de bordes reducidos y batería de todo el día para trabajo y estudio.'),
(12,'Canasta Familiar de Abarrotes',149.90,NULL,100,'MercaFresh','MercaFresh','Abarrotes y snacks',4.3,76,true,false,
  'https://images.unsplash.com/photo-1542838132-92c53300491e?q=80&w=800&auto=format&fit=crop',
  'Canasta con productos básicos de abarrotes para el hogar: arroz, aceite, azúcar, fideos y más. Pensada para abastecer a una familia durante la semana.'),
(13,'Sofá Modular 3 Cuerpos',1899.00,2299.00,6,'HogarPlus','HogarPlus','Muebles',4.5,41,true,false,
  'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?q=80&w=800&auto=format&fit=crop',
  'Sofá modular de 3 cuerpos tapizado en tela antimanchas, estructura de madera reforzada y cojines de espuma de alta densidad. Se adapta a espacios pequeños o grandes gracias a su diseño modular.'),
(14,'Set de Velas Aromáticas',59.90,NULL,50,'HogarPlus','HogarPlus','Decoración y menaje',4.6,88,false,false,
  'https://images.unsplash.com/photo-1602874801007-bd458bb1b8b6?q=80&w=800&auto=format&fit=crop',
  'Set de 3 velas aromáticas en cera de soja, aromas a vainilla, lavanda y madera de cedro. Hasta 30 horas de combustión cada una, ideales para decorar y ambientar cualquier espacio.'),
(15,'Polo Básico Algodón Pima',49.90,NULL,80,'UrbanWear','UrbanWear','Polos y camisas',4.4,203,true,false,
  'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?q=80&w=800&auto=format&fit=crop',
  'Polo de algodón pima 100%, corte regular y cuello redondo. Suave al tacto, transpirable y resistente a los lavados frecuentes. Disponible en varios colores.'),
(16,'Conjunto Deportivo Training',129.90,169.90,35,'ProSport','ProSport','Ropa deportiva',4.5,97,false,true,
  'https://images.unsplash.com/photo-1483721310020-03333e577078?q=80&w=800&auto=format&fit=crop',
  'Conjunto deportivo de polera y short en tela dry-fit que absorbe el sudor y se seca rápido. Ideal para entrenar en el gimnasio o al aire libre.'),
(17,'Set de Mancuernas Ajustables',349.90,NULL,14,'ProSport','ProSport','Equipos de fitness',4.7,65,true,false,
  'https://images.unsplash.com/photo-1584735175315-9d5df23860e6?q=80&w=800&auto=format&fit=crop',
  'Par de mancuernas ajustables de 2 a 20 kg cada una, con sistema de cambio rápido de peso. Reemplazan hasta 10 pares de mancuernas fijas.'),
(18,'Paleta de Sombras Profesional',89.90,119.90,40,'GlowBeauty','GlowBeauty','Maquillaje',4.8,176,false,true,
  'https://images.unsplash.com/photo-1512496015851-a90fb38ba796?q=80&w=800&auto=format&fit=crop',
  'Paleta con 18 tonos mate y shimmer, alta pigmentación y larga duración. Incluye tonos neutros y vibrantes para looks de día y de noche.'),
(19,'Oso de Peluche Gigante',79.90,NULL,25,'KidsWorld','KidsWorld','Peluches',4.9,58,true,false,
  'https://images.unsplash.com/photo-1559454403-b8fb88521f11?q=80&w=800&auto=format&fit=crop',
  'Oso de peluche de 80cm, relleno hipoalergénico y tela ultra suave. Un regalo clásico para bebés y niños de cualquier edad.'),
(20,'Auto de Juguete a Control Remoto',99.90,139.90,30,'KidsWorld','KidsWorld','Vehículos de juguete',4.5,84,false,false,
  'https://images.unsplash.com/photo-1594787318286-3d835c1d207f?q=80&w=800&auto=format&fit=crop',
  'Auto a control remoto con batería recargable, velocidad de hasta 15 km/h y neumáticos todo terreno. Incluye control remoto de 2.4GHz.'),
(21,'Pack de Bebidas Rehidratantes',39.90,NULL,120,'MercaFresh','MercaFresh','Bebidas',4.3,47,true,false,
  'https://images.unsplash.com/photo-1544145945-f90425340c7e?q=80&w=800&auto=format&fit=crop',
  'Pack de 12 unidades de bebida rehidratante en sabores surtidos. Repone electrolitos y aporta energía para el día a día o después del ejercicio.'),
(22,'Kit de Limpieza del Hogar',69.90,NULL,55,'MercaFresh','MercaFresh','Limpieza del hogar',4.4,39,false,false,
  'https://images.unsplash.com/photo-1585421514738-01798e348b17?q=80&w=800&auto=format&fit=crop',
  'Kit con desinfectante multiusos, limpiavidrios, paños de microfibra y guantes. Todo lo necesario para una limpieza profunda del hogar.');

INSERT INTO productos (proveedor_id, sku, nombre, descripcion, marca_id, departamento_id, categoria_id,
                       precio, precio_original, stock, envio_gratis, es_nuevo, estado,
                       rating_promedio, num_resenas, revisado_por, creado_en)
SELECT pr.id, 'NS-' || lpad(d.n::text, 5, '0'), d.nombre, d.descripcion, m.id, c.departamento_id, c.id,
       d.precio, d.precio_original, d.stock, d.envio_gratis, d.es_nuevo, 'publicado',
       d.rating, d.resenas, (SELECT id FROM usuarios WHERE email = 'catalogo@novastore.pe'),
       timestamptz '2026-02-01' + (d.n || ' days')::interval
  FROM _productos_demo d
  JOIN marcas m      ON m.nombre = d.marca
  JOIN proveedores pr ON pr.nombre = d.proveedor
  JOIN categorias c  ON c.nombre = d.categoria
 ORDER BY d.n;

INSERT INTO producto_imagenes (producto_id, url, es_principal, orden)
SELECT p.id, d.imagen, true, 0
  FROM _productos_demo d
  JOIN productos p ON p.sku = 'NS-' || lpad(d.n::text, 5, '0');

-- -----------------------------------------------------------------------------
-- 6. Modelos de IA planificados al inicio del proyecto (sin métricas: se llenan al entrenar)
-- -----------------------------------------------------------------------------
INSERT INTO modelos_ia (codigo, caso_uso, tipo, arquitectura, dimension_embedding, num_clases, hiperparametros, estado) VALUES
    ('cu1-resnet50-v1',        'CU1', 'imagen', 'ResNet-50 (ImageNet) + fine-tuning',        2048, 21,
        '{"pesos_base": "torchvision IMAGENET1K_V2", "tamano_imagen": 224}', 'planificado'),
    ('cu1-efficientnet-b0-v1', 'CU1', 'imagen', 'EfficientNet-B0 (ImageNet) + fine-tuning',  1280, 21,
        '{"pesos_base": "torchvision IMAGENET1K_V1", "tamano_imagen": 224}', 'planificado'),
    ('cu2-tfidf-logreg-v1',    'CU2', 'texto',  'TF-IDF + Regresión logística (baseline)',   NULL, 21,
        '{"ngram_range": [1, 2]}', 'planificado'),
    ('cu2-beto-v1',            'CU2', 'texto',  'BETO (BERT en español) + fine-tuning',       768, 21,
        '{"modelo_base": "dccuchile/bert-base-spanish-wwm-cased", "max_length": 128}', 'planificado');

-- -----------------------------------------------------------------------------
-- 7. Direcciones y pedidos de ejemplo (usan fn_crear_pedido, así se prueban
--    stock, precios y envío). Son datos de demostración.
-- -----------------------------------------------------------------------------
INSERT INTO direcciones (usuario_id, alias, nombre_destinatario, direccion, distrito, ciudad, telefono, es_predeterminada)
SELECT id, 'Casa', nombre, x.dir, x.distrito, 'Lima', x.tel, true
  FROM usuarios u
  JOIN (VALUES ('maria.fernandez@gmail.com', 'Av. Arequipa 1450, Dpto. 302', 'Lince',       '987654321'),
               ('jorge.salazar@gmail.com',   'Jr. Las Begonias 220',         'San Isidro',  '912345678'),
               ('lucia.torres@hotmail.com',  'Calle Los Pinos 85',           'Miraflores',  '998877665'))
       AS x(email, dir, distrito, tel) ON x.email = u.email;

DO $$
DECLARE
    v_maria uuid := (SELECT id FROM novastore.usuarios WHERE email = 'maria.fernandez@gmail.com');
    v_jorge uuid := (SELECT id FROM novastore.usuarios WHERE email = 'jorge.salazar@gmail.com');
    v_lucia uuid := (SELECT id FROM novastore.usuarios WHERE email = 'lucia.torres@hotmail.com');
    v_p     novastore.pedidos;
BEGIN
    v_p := novastore.fn_crear_pedido(v_maria, '[{"producto_id":1,"cantidad":1},{"producto_id":9,"cantidad":1}]',
                                     'tarjeta', 'María Fernández', 'Av. Arequipa 1450, Dpto. 302', 'Lima', '987654321');
    UPDATE novastore.pedidos SET estado = 'en_camino' WHERE id = v_p.id;
    UPDATE novastore.pedidos SET estado = 'entregado' WHERE id = v_p.id;
    UPDATE novastore.pagos   SET estado = 'aprobado'  WHERE pedido_id = v_p.id;

    v_p := novastore.fn_crear_pedido(v_jorge, '[{"producto_id":15,"cantidad":2}]',
                                     'yape_plin', 'Jorge Salazar', 'Jr. Las Begonias 220', 'Lima', '912345678');
    UPDATE novastore.pagos SET estado = 'aprobado' WHERE pedido_id = v_p.id;

    v_p := novastore.fn_crear_pedido(v_lucia, '[{"producto_id":13,"cantidad":1},{"producto_id":14,"cantidad":2}]',
                                     'contraentrega', 'Lucía Torres', 'Calle Los Pinos 85', 'Lima', '998877665');
    UPDATE novastore.pedidos SET estado = 'en_camino' WHERE id = v_p.id;
END $$;

COMMIT;

SELECT 'Datos iniciales cargados.' AS resultado;
SELECT 'departamentos' AS tabla, count(*) FROM departamentos
UNION ALL SELECT 'categorias', count(*) FROM categorias
UNION ALL SELECT 'usuarios',   count(*) FROM usuarios
UNION ALL SELECT 'proveedores', count(*) FROM proveedores
UNION ALL SELECT 'productos',  count(*) FROM productos
UNION ALL SELECT 'pedidos',    count(*) FROM pedidos
UNION ALL SELECT 'modelos_ia', count(*) FROM modelos_ia;

-- ############################################################################
-- PARTE 3 — PRUEBAS AUTOMÁTICAS (todo se revierte con ROLLBACK)
--   Los mensajes 'OK 1' … 'OK 14' aparecen en la salida (pgAdmin: pestaña Messages).
-- ############################################################################
SET search_path = novastore, public;
SET client_min_messages = notice;

BEGIN;

-- 1. La vista de la tienda devuelve la forma del tipo Product del frontend
DO $$
DECLARE r record;
BEGIN
    SELECT * INTO r FROM v_productos_tienda WHERE id = '1';
    ASSERT r.nombre = 'Audífonos Inalámbricos Pro', 'nombre incorrecto';
    ASSERT r.categoria_ia = 'Audio y audífonos', 'categoria_ia incorrecta';
    ASSERT r.imagen_url LIKE 'https://%', 'falta imagen principal';
    ASSERT (SELECT count(*) FROM v_productos_tienda) = 22, 'se esperaban 22 productos publicados';
    RAISE NOTICE 'OK 1  vista v_productos_tienda';
END $$;

-- 2. Checkout: precio desde la BD, descuento de stock y envío gratis >= S/199
DO $$
DECLARE
    v_cliente uuid := (SELECT id FROM usuarios WHERE email = 'diego.huaman@gmail.com');
    v_stock_antes int := (SELECT stock FROM productos WHERE id = 4);
    v_p pedidos;
BEGIN
    v_p := fn_crear_pedido(v_cliente, '[{"producto_id":4,"cantidad":3}]', 'tarjeta',
                           'Diego Huamán', 'Av. Test 123', 'Lima', '900000000');
    ASSERT v_p.subtotal = 269.70, format('subtotal esperado 269.70, obtenido %s', v_p.subtotal);
    ASSERT v_p.costo_envio = 0,   'debería tener envío gratis';
    ASSERT v_p.codigo LIKE 'PED-%', 'código de pedido inválido';
    ASSERT (SELECT stock FROM productos WHERE id = 4) = v_stock_antes - 3, 'no descontó stock';
    ASSERT (SELECT count(*) FROM pagos WHERE pedido_id = v_p.id AND estado = 'pendiente') = 1, 'no registró el pago';

    v_p := fn_crear_pedido(v_cliente, '[{"producto_id":21,"cantidad":1}]', 'yape_plin',
                           'Diego Huamán', 'Av. Test 123', 'Lima', '900000000');
    ASSERT v_p.costo_envio = 15 AND v_p.total = 54.90, 'debería cobrar envío (S/ 15)';
    RAISE NOTICE 'OK 2  checkout, stock y envío';
END $$;

-- 3. No se puede vender más de lo que hay en stock
DO $$
DECLARE v_cliente uuid := (SELECT id FROM usuarios WHERE email = 'diego.huaman@gmail.com');
BEGIN
    PERFORM fn_crear_pedido(v_cliente, '[{"producto_id":13,"cantidad":999}]', 'tarjeta',
                            'Diego', 'Av. Test 123', 'Lima', '900000000');
    RAISE EXCEPTION 'FALLO: permitió sobreventa';
EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'OK 3  bloqueo de sobreventa (%)', SQLERRM;
END $$;

-- 4. Cancelar un pedido devuelve el stock y queda en el historial
DO $$
DECLARE
    v_pedido bigint := (SELECT id FROM pedidos WHERE codigo = 'PED-10000002');
    v_stock_antes int := (SELECT stock FROM productos WHERE id = 15);
BEGIN
    UPDATE pedidos SET estado = 'cancelado' WHERE id = v_pedido;
    ASSERT (SELECT stock FROM productos WHERE id = 15) = v_stock_antes + 2, 'no devolvió stock';
    ASSERT (SELECT count(*) FROM pedido_estados_historial
             WHERE pedido_id = v_pedido AND estado_nuevo = 'cancelado') = 1, 'no guardó historial';
    RAISE NOTICE 'OK 4  cancelación devuelve stock';
END $$;

-- 5. Un pedido entregado ya no cambia de estado
DO $$
BEGIN
    UPDATE pedidos SET estado = 'pendiente' WHERE codigo = 'PED-10000001';
    RAISE EXCEPTION 'FALLO: permitió reabrir un pedido entregado';
EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'OK 5  pedido entregado es final';
END $$;

-- 6. Un producto pausado sale de la tienda y no se puede comprar
DO $$
DECLARE v_cliente uuid := (SELECT id FROM usuarios WHERE email = 'diego.huaman@gmail.com');
BEGIN
    UPDATE productos SET estado = 'pausado' WHERE id = 20;
    ASSERT NOT EXISTS (SELECT 1 FROM v_productos_tienda WHERE id = '20'), 'un pausado sigue en la tienda';
    PERFORM fn_crear_pedido(v_cliente, '[{"producto_id":20,"cantidad":1}]', 'tarjeta',
                            'Diego', 'Av. Test 123', 'Lima', '900000000');
    RAISE EXCEPTION 'FALLO: vendió un producto pausado';
EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'OK 6  producto pausado no se vende';
END $$;

-- 7. La categoría debe pertenecer al departamento (Moda + "Balones" no vale)
DO $$
BEGIN
    INSERT INTO productos (nombre, marca_id, departamento_id, categoria_id, precio)
    VALUES ('Producto incoherente', 3, 3, 10, 50);
    RAISE EXCEPTION 'FALLO: aceptó categoría de otro departamento';
EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'OK 7  categoría coherente con departamento';
END $$;

-- 8. Flujo IA completo: alta → predicción → revisión del analista → publicado
DO $$
DECLARE
    v_analista uuid     := (SELECT id FROM usuarios WHERE email = 'catalogo@novastore.pe');
    v_modelo   smallint := (SELECT id FROM modelos_ia WHERE codigo = 'cu1-resnet50-v1');
    v_prod     bigint;
    v_img      bigint;
    v_pred     bigint;
BEGIN
    -- El personal eligió "Polos y camisas" (9) pero en realidad es una casaca.
    INSERT INTO productos (nombre, descripcion, marca_id, departamento_id,
                           categoria_manual_id, precio, stock)
    VALUES ('Casaca Rompevientos Negra', 'Casaca ligera con capucha', 3, 3, 9, 159.90, 10)
    RETURNING id INTO v_prod;

    INSERT INTO producto_imagenes (producto_id, url, es_principal)
    VALUES (v_prod, 'https://novastore.blob.core.windows.net/productos/test.jpg', true)
    RETURNING id INTO v_img;

    INSERT INTO predicciones_ia (producto_id, modelo_id, imagen_id, categoria_predicha_id, confianza, top_k, latencia_ms)
    VALUES (v_prod, v_modelo, v_img, 7, 0.9312,
            '[{"categoria_id":7,"prob":0.9312},{"categoria_id":9,"prob":0.0420}]', 180)
    RETURNING id INTO v_pred;

    INSERT INTO revisiones_categoria (producto_id, prediccion_id, categoria_sugerida_id,
                                      categoria_final_id, accion, revisado_por, tiempo_revision_seg)
    VALUES (v_prod, v_pred, 7, 7, 'aceptada', v_analista, 45);

    ASSERT (SELECT categoria_id FROM productos WHERE id = v_prod) = 7, 'la revisión no fijó la categoría';

    UPDATE productos SET estado = 'publicado' WHERE id = v_prod;
    ASSERT (SELECT publicado_en IS NOT NULL FROM productos WHERE id = v_prod), 'falta publicado_en';

    ASSERT (SELECT fichas_revisadas FROM v_metricas_clasificacion WHERE modelo = 'cu1-resnet50-v1') = 1;
    ASSERT (SELECT pct_error_manual FROM v_linea_base_categorizacion) = 100.00;
    RAISE NOTICE 'OK 8  flujo de clasificación y métricas';
END $$;

-- 9. Revisión incoherente: "aceptada" con categoría distinta a la sugerida
DO $$
DECLARE v_analista uuid := (SELECT id FROM usuarios WHERE email = 'catalogo@novastore.pe');
BEGIN
    INSERT INTO revisiones_categoria (producto_id, categoria_sugerida_id, categoria_final_id, accion, revisado_por)
    VALUES (1, 1, 2, 'aceptada', v_analista);
    RAISE EXCEPTION 'FALLO: aceptó revisión incoherente';
EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'OK 9  revisión coherente';
END $$;

-- 10. Embeddings: valida dimensión y encuentra duplicados por similitud coseno
DO $$
DECLARE
    v_beto smallint := (SELECT id FROM modelos_ia WHERE codigo = 'cu2-beto-v1');
    v_base float4[];
    v_top  record;
BEGIN
    SELECT array_agg(random()::float4) INTO v_base FROM generate_series(1, 768);
    INSERT INTO producto_embeddings (producto_id, modelo_id, fuente, embedding)
    VALUES (1, v_beto, 'texto', v_base::vector),
           -- producto 6: casi igual al 1 (pequeño ruido) → candidato a duplicado
           (6, v_beto, 'texto', (SELECT array_agg(x + (random()::float4 - 0.5) * 0.01) FROM unnest(v_base) x)::vector),
           -- producto 11: vector no relacionado
           (11, v_beto, 'texto', (SELECT array_agg(random()::float4 - 0.5) FROM generate_series(1, 768))::vector);

    SELECT * INTO v_top FROM fn_buscar_duplicados(1, v_beto, 0.90, 5) LIMIT 1;
    ASSERT v_top.producto_id = 6, 'no encontró el duplicado esperado';
    ASSERT (SELECT count(*) FROM fn_buscar_duplicados(1, v_beto, 0.90, 5)) = 1, 'devolvió falsos positivos';

    BEGIN
        INSERT INTO producto_embeddings (producto_id, modelo_id, fuente, embedding)
        VALUES (2, v_beto, 'texto', '[1,2,3]');
        RAISE EXCEPTION 'FALLO: aceptó un vector de 3 dimensiones para BETO';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE 'FALLO%' THEN RAISE; END IF;
    END;

    INSERT INTO duplicados_detectados (producto_a_id, producto_b_id, similitud_texto, similitud_combinada, umbral_usado, estado)
    VALUES (1, 6, v_top.similitud, v_top.similitud, 0.90, 'confirmado');
    ASSERT (SELECT precision_pct FROM v_metricas_duplicados) = 100.00;
    RAISE NOTICE 'OK 10 embeddings y detección de duplicados (similitud %)', v_top.similitud;
END $$;

-- 11. Rechazar exige motivo, y el motivo se borra al volver a revisión
DO $$
BEGIN
    BEGIN
        UPDATE productos SET estado = 'rechazado' WHERE id = 2;
        RAISE EXCEPTION 'FALLO: rechazó sin motivo';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE productos SET estado = 'rechazado', motivo_rechazo = 'Foto borrosa' WHERE id = 2;
    UPDATE productos SET estado = 'pendiente_revision' WHERE id = 2;
    ASSERT (SELECT motivo_rechazo IS NULL FROM productos WHERE id = 2), 'no limpió el motivo';
    RAISE NOTICE 'OK 11 rechazo con motivo';
END $$;

-- 11b. Nunca queda el sistema sin un ADMIN activo
DO $$
BEGIN
    UPDATE usuarios SET activo = false WHERE email = 'admin@novastore.pe';
    RAISE EXCEPTION 'FALLO: desactivó al único administrador';
EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'OK 11b siempre queda un administrador activo';
END $$;

-- 12. Reseñas actualizan el rating de forma incremental
DO $$
DECLARE v_cliente uuid := (SELECT id FROM usuarios WHERE email = 'renato.vega@gmail.com');
BEGIN
    INSERT INTO resenas (producto_id, cliente_id, calificacion) VALUES (19, v_cliente, 1);
    ASSERT (SELECT num_resenas FROM productos WHERE id = 19) = 59, 'no sumó la reseña';
    ASSERT (SELECT rating_promedio FROM productos WHERE id = 19) = 4.8, 'rating mal calculado';
    RAISE NOTICE 'OK 12 reseñas y rating';
END $$;

-- 13. Contraseñas demo verificables (bcrypt)
DO $$
BEGIN
    ASSERT (SELECT password_hash = crypt('NovaStore2026!', password_hash)
              FROM usuarios WHERE email = 'admin@novastore.pe'), 'hash bcrypt inválido';
    ASSERT (SELECT password_hash LIKE '$2a$%' FROM usuarios WHERE email = 'admin@novastore.pe');
    RAISE NOTICE 'OK 13 contraseñas bcrypt';
END $$;

-- 14. Búsqueda: texto completo en español y sin tildes
DO $$
BEGIN
    ASSERT EXISTS (SELECT 1 FROM v_productos_tienda
                    WHERE busqueda @@ websearch_to_tsquery('spanish', 'audífonos inalámbricos')), 'FTS falló';
    ASSERT EXISTS (SELECT 1 FROM productos
                    WHERE f_unaccent(lower(nombre)) LIKE '%' || f_unaccent(lower('audifonos')) || '%'), 'búsqueda sin tildes falló';
    RAISE NOTICE 'OK 14 búsqueda';
END $$;

-- 15. Carga asistida: la línea base ignora las fichas asistidas y se mide el tiempo
DO $$
DECLARE
    v_cat  uuid    := (SELECT id FROM usuarios WHERE email = 'catalogo@novastore.pe');
    v_base integer := (SELECT con_categoria_manual FROM v_linea_base_categorizacion);
    v_m    record;
BEGIN
    INSERT INTO productos (nombre, marca_id, departamento_id, categoria_manual_id, categoria_id, precio,
                           creado_por, modo_carga, tiempo_carga_seg, sugerencia_aceptada)
    VALUES ('Ficha asistida de prueba', 1, 1, 1, 1, 10, v_cat, 'asistido',  60, true),
           ('Ficha manual de prueba',   1, 1, 2, 1, 10, v_cat, 'manual',   180, NULL);

    ASSERT (SELECT con_categoria_manual FROM v_linea_base_categorizacion) = v_base + 1,
        'la línea base contó una ficha asistida';
    SELECT * INTO v_m FROM fn_metricas_carga(v_cat) WHERE modo = 'asistido';
    ASSERT v_m.fichas = 1 AND v_m.seg_mediana = 60 AND v_m.pct_sugerencias_aceptadas = 100, 'métricas asistidas';
    SELECT * INTO v_m FROM fn_metricas_carga(v_cat) WHERE modo = 'manual';
    ASSERT v_m.fichas = 1 AND v_m.seg_mediana = 180 AND v_m.pct_error = 100, 'métricas manuales';

    BEGIN
        INSERT INTO productos (nombre, marca_id, departamento_id, precio, modo_carga, sugerencia_aceptada)
        VALUES ('Incoherente', 1, 1, 10, 'manual', true);
        RAISE EXCEPTION 'FALLO: aceptó una sugerencia en modo manual';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RAISE NOTICE 'OK 15 carga asistida y tiempo de carga';
END $$;

-- 16. El modo de carga se elige por empleado (NULL = valor por defecto)
DO $$
BEGIN
    UPDATE usuarios SET modo_carga = 'manual' WHERE email = 'catalogo@novastore.pe';
    ASSERT (SELECT modo_carga FROM usuarios WHERE email = 'catalogo@novastore.pe') = 'manual';
    ASSERT (SELECT modo_carga FROM usuarios WHERE email = 'admin@novastore.pe') IS NULL;
    RAISE NOTICE 'OK 16 modo de carga por empleado';
END $$;

-- 17. Proceso sin IA vs con IA, contra la categoría de referencia
DO $$
DECLARE
    v_cat   uuid := (SELECT id FROM usuarios WHERE email = 'catalogo@novastore.pe');
    v_admin uuid := (SELECT id FROM usuarios WHERE email = 'admin@novastore.pe');
    v_sin   bigint;
    v_con   bigint;
    v_auto  bigint;
    v_m     record;
    v_s     record;
BEGIN
    -- Sin IA: eligió 2 (mal; la correcta es 1). La IA, oculta, dijo 1.
    INSERT INTO productos (nombre, marca_id, departamento_id, categoria_manual_id, precio, creado_por,
                           modo_carga, tiempo_carga_seg, categoria_ia_id, confianza_ia)
    VALUES ('Ficha exp sin IA', 1, 1, 2, 10, v_cat, 'manual', 200, 1, 0.9) RETURNING id INTO v_sin;
    -- Con IA: la IA dijo 1, la persona aceptó; fue a revisión.
    INSERT INTO productos (nombre, marca_id, departamento_id, categoria_manual_id, precio, creado_por,
                           modo_carga, tiempo_carga_seg, sugerencia_aceptada, categoria_ia_id, confianza_ia)
    VALUES ('Ficha exp con IA', 1, 1, 1, 10, v_cat, 'asistido', 60, true, 1, 0.6) RETURNING id INTO v_con;
    -- Con IA: publicada sola.
    INSERT INTO productos (nombre, marca_id, departamento_id, categoria_manual_id, categoria_id, precio, creado_por,
                           modo_carga, tiempo_carga_seg, sugerencia_aceptada, categoria_ia_id, confianza_ia,
                           auto_publicado, estado)
    VALUES ('Ficha exp auto', 1, 1, 1, 1, 10, v_cat, 'asistido', 40, true, 1, 0.95, true, 'publicado')
    RETURNING id INTO v_auto;
    -- Con IA pero la IA caída: fuera de la medición.
    INSERT INTO productos (nombre, marca_id, departamento_id, categoria_manual_id, precio, creado_por,
                           modo_carga, tiempo_carga_seg, ia_no_disponible)
    VALUES ('Ficha exp caida', 1, 1, 1, 10, v_cat, 'asistido', 500, true);

    INSERT INTO experimento_fichas (codigo, grupo, nombre, categoria_referencia_id, fuente, producto_id)
    VALUES ('T-1', 'A', 'Ficha exp sin IA', 1, 'prueba', v_sin),
           ('T-2', 'B', 'Ficha exp con IA', 1, 'prueba', v_con),
           ('T-3', 'B', 'Ficha exp auto',   1, 'prueba', v_auto);

    -- El revisor de la ficha sin IA ve la categoría de la persona, no la de la IA.
    SELECT * INTO v_s FROM v_sugerencia_revision WHERE producto_id = v_sin;
    ASSERT v_s.origen = 'persona' AND v_s.categoria_sugerida_id = 2 AND v_s.confianza IS NULL, 'sugerencia sin IA';
    SELECT * INTO v_s FROM v_sugerencia_revision WHERE producto_id = v_con;
    ASSERT v_s.origen = 'ia' AND v_s.categoria_sugerida_id = 1, 'sugerencia con IA';

    -- Primero se rechaza (30 s), luego se corrige y aprueba: cuenta el rechazo.
    INSERT INTO rechazos_revision (producto_id, revisado_por, motivo, tiempo_revision_seg, modo_carga)
    VALUES (v_sin, v_admin, 'Foto borrosa', 30, 'manual');
    INSERT INTO revisiones_categoria (producto_id, categoria_sugerida_id, categoria_final_id, accion, revisado_por,
                                      tiempo_revision_seg, origen_sugerencia, modo_carga)
    VALUES (v_sin, 2, 1, 'corregida', v_admin, 50, 'persona', 'manual'),
           (v_con, 1, 1, 'aceptada', v_admin, 10, 'ia', 'asistido');
    UPDATE productos SET estado = 'publicado' WHERE id IN (v_sin, v_con);

    SELECT * INTO v_m FROM fn_metricas_proceso(true) WHERE modo = 'manual';
    ASSERT v_m.fichas = 1 AND v_m.pct_a_revision = 100 AND v_m.seg_revision_mediana = 30
       AND v_m.seg_proceso_mediana = 230, 'proceso sin IA';
    ASSERT v_m.pct_error_carga = 100 AND v_m.pct_error_ia = 0 AND v_m.pct_error_publicado = 0, 'error sin IA';
    SELECT * INTO v_m FROM fn_metricas_proceso(true) WHERE modo = 'asistido';
    ASSERT v_m.fichas = 2 AND v_m.pct_a_revision = 50 AND v_m.revisadas = 1
       AND v_m.seg_proceso_mediana = 55 AND v_m.pct_error_carga = 0, 'proceso con IA (sin contar la IA caída)';
    ASSERT (SELECT count(*) FROM productos WHERE ia_no_disponible) = 1;
    RAISE NOTICE 'OK 17 proceso sin IA vs con IA';
END $$;

ROLLBACK;
SELECT 'Todas las pruebas pasaron. (Se hizo ROLLBACK: la base quedó igual que antes.)' AS resultado;

-- ############################################################################
-- PARTE 4 — (OPCIONAL) USUARIOS DE BASE DE DATOS CON PERMISOS MÍNIMOS
--   · novastore_app      → backend FastAPI (lee/escribe datos, no cambia el esquema)
--   · novastore_lectura  → equipo de ML / reportes (solo lectura, sin tabla usuarios)
--   Para usarla: reemplaza las dos contraseñas, quita los "--" de las líneas
--   de abajo y ejecuta SOLO este bloque. No dejes las contraseñas de ejemplo.
-- ############################################################################
-- CREATE ROLE novastore_app     LOGIN PASSWORD 'CAMBIAR-clave-backend'  CONNECTION LIMIT 20;
-- CREATE ROLE novastore_lectura LOGIN PASSWORD 'CAMBIAR-clave-lectura'  CONNECTION LIMIT 5;
-- ALTER ROLE novastore_app     SET search_path = novastore, public;
-- ALTER ROLE novastore_lectura SET search_path = novastore, public;
-- GRANT CONNECT ON DATABASE novastore_db TO novastore_app, novastore_lectura;
-- GRANT USAGE ON SCHEMA novastore TO novastore_app, novastore_lectura;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA novastore TO novastore_app;
-- GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA novastore TO novastore_app;
-- GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA novastore TO novastore_app;
-- GRANT SELECT ON ALL TABLES IN SCHEMA novastore TO novastore_lectura;
-- REVOKE SELECT ON novastore.usuarios FROM novastore_lectura;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA novastore GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO novastore_app;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA novastore GRANT USAGE, SELECT ON SEQUENCES TO novastore_app;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA novastore GRANT EXECUTE ON FUNCTIONS TO novastore_app;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA novastore GRANT SELECT ON TABLES TO novastore_lectura;

-- =============================================================================
-- 10. SEGURIDAD DE SESIONES, CONSENTIMIENTO Y LIBRO DE RECLAMACIONES
--     (ver db/migraciones/008_seguridad_y_libro_de_reclamaciones.sql)
-- =============================================================================
SET search_path = novastore, public;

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

-- =============================================================================
-- 11. DOBLE FACTOR (2FA) DEL PERSONAL Y REGISTRO DE AUDITORÍA
--     (ver db/migraciones/009_doble_factor_y_auditoria.sql)
-- =============================================================================
SET search_path = novastore, public;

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

-- Fin del script.
