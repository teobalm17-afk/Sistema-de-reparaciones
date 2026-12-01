-- =====================================================================
--  MICRO ERP · TIENDA DE REPARACIÓN DE EQUIPOS ELECTRÓNICOS
--  Paso 1 · schema.sql  (MySQL 8.0.16 o superior)
-- ---------------------------------------------------------------------
--  Incluye:
--    · 8 tablas con convención id_[entidad] (PK) y [entidad]_id (FK)
--    · Reglas de negocio en la BD (triggers):
--        - Flujo de estados estricto de reparaciones
--        - Descuento automático de stock + suma al costo de la orden
--        - Anti-duplicación de anticipos en el corte de caja (DEV-01)
--        - Bitácora automática en historial_operaciones
--    · Campos IMEI/Serie y accesorios incluidos (SC-01)
--    · Vistas para saldos, corte de caja, bajo stock y listado de órdenes
--    · Datos semilla (usuarios, clientes, equipos, refacciones, órdenes)
--
--  Ejecutar con:   mysql -u root -p < schema.sql
--  (o abrir en MySQL Workbench y ejecutar todo el script)
--
--  ⚠ El script ELIMINA y recrea las tablas de la base `taller_erp`.
--
--  Usuarios de prueba (contraseña de todos: Taller2026!  · bcrypt costo 10)
--    gerente   → rol gerente
--    cajero    → rol cajero
--    tecnico1  → rol tecnico
--    tecnico2  → rol tecnico
--
--  IMPORTANTE PARA EL BACKEND (bitácora):
--    Antes de cada operación de escritura, en la MISMA conexión, ejecutar:
--        SET @usuario_actual_id = <id del usuario autenticado>;
--    Los triggers usan esa variable para registrar quién hizo cada acción.
-- =====================================================================

CREATE DATABASE IF NOT EXISTS taller_erp
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE taller_erp;

SET NAMES utf8mb4;
SET time_zone = '-06:00';          -- Hora del centro de México
SET FOREIGN_KEY_CHECKS = 0;

DROP VIEW  IF EXISTS vw_ordenes_detalle;
DROP VIEW  IF EXISTS vw_refacciones_bajo_stock;
DROP VIEW  IF EXISTS vw_corte_caja_diario;
DROP VIEW  IF EXISTS vw_saldos_reparaciones;

DROP TABLE IF EXISTS historial_operaciones;
DROP TABLE IF EXISTS movimientos;
DROP TABLE IF EXISTS reparacion_refacciones;
DROP TABLE IF EXISTS refacciones;
DROP TABLE IF EXISTS reparaciones;
DROP TABLE IF EXISTS equipos;
DROP TABLE IF EXISTS clientes;
DROP TABLE IF EXISTS usuarios;

DROP PROCEDURE IF EXISTS sp_registrar_historial;

SET FOREIGN_KEY_CHECKS = 1;


-- =====================================================================
--  1. TABLAS
-- =====================================================================

-- ---------------------------------------------------------------------
--  usuarios · Gerente, Cajero, Técnico (RBAC)
-- ---------------------------------------------------------------------
CREATE TABLE usuarios (
  id_usuario      INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  nombre_completo VARCHAR(120)     NOT NULL,
  usuario         VARCHAR(50)      NOT NULL,
  correo          VARCHAR(120)     NOT NULL,
  password_hash   VARCHAR(255)     NOT NULL,           -- bcrypt
  rol             ENUM('gerente','cajero','tecnico') NOT NULL,
  telefono        VARCHAR(20)      NULL,
  activo          TINYINT(1)       NOT NULL DEFAULT 1,
  ultimo_acceso   DATETIME         NULL,
  created_at      DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_usuario),
  UNIQUE KEY uq_usuarios_usuario (usuario),
  UNIQUE KEY uq_usuarios_correo  (correo),
  KEY idx_usuarios_rol_activo (rol, activo)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
--  clientes · 1:N con equipos
-- ---------------------------------------------------------------------
CREATE TABLE clientes (
  id_cliente  INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  nombre      VARCHAR(120)  NOT NULL,
  telefono    VARCHAR(20)   NOT NULL,
  correo      VARCHAR(120)  NULL,
  direccion   VARCHAR(255)  NULL,
  notas       TEXT          NULL,
  activo      TINYINT(1)    NOT NULL DEFAULT 1,
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_cliente),
  KEY idx_clientes_nombre   (nombre),
  KEY idx_clientes_telefono (telefono),
  KEY idx_clientes_correo   (correo)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
--  equipos · dispositivos de cada cliente (SC-01: IMEI/Serie + accesorios)
-- ---------------------------------------------------------------------
CREATE TABLE equipos (
  id_equipo             INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  cliente_id            INT UNSIGNED  NOT NULL,
  tipo_dispositivo      ENUM('celular','tablet','laptop','computadora','consola',
                             'television','audio','smartwatch','otro') NOT NULL,
  marca                 VARCHAR(60)   NOT NULL,
  modelo                VARCHAR(80)   NOT NULL,
  numero_serie_imei     VARCHAR(60)   NOT NULL,
  falla_reportada       TEXT          NOT NULL,
  -- Lista de accesorios entregados, p.ej. ["cargador","funda","cable USB-C"]
  accesorios_incluidos  JSON          NOT NULL DEFAULT (JSON_ARRAY()),
  estado_fisico_ingreso TEXT          NOT NULL,
  color                 VARCHAR(40)   NULL,
  created_at            DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_equipo),
  KEY idx_equipos_cliente (cliente_id),
  KEY idx_equipos_serie   (numero_serie_imei),
  KEY idx_equipos_marca_modelo (marca, modelo),
  CONSTRAINT fk_equipos_cliente
    FOREIGN KEY (cliente_id) REFERENCES clientes (id_cliente)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT chk_equipos_serie_no_vacia CHECK (CHAR_LENGTH(TRIM(numero_serie_imei)) > 0),
  CONSTRAINT chk_equipos_accesorios_array CHECK (JSON_TYPE(accesorios_incluidos) = 'ARRAY')
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
--  reparaciones · órdenes de reparación con folio único y flujo de estados
--    recibido → en_diagnostico → en_espera_autorizacion → en_reparacion
--             → reparado → entregado          (o → cancelado)
-- ---------------------------------------------------------------------
CREATE TABLE reparaciones (
  id_reparacion       INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  folio               VARCHAR(20)   NOT NULL DEFAULT '',  -- lo genera el trigger: REP-2026-000001
  equipo_id           INT UNSIGNED  NOT NULL,
  tecnico_id          INT UNSIGNED  NULL,                 -- técnico responsable
  cajero_id           INT UNSIGNED  NOT NULL,             -- quien recibió el equipo
  estatus             ENUM('recibido','en_diagnostico','en_espera_autorizacion',
                           'en_reparacion','reparado','entregado','cancelado')
                      NOT NULL DEFAULT 'recibido',
  diagnostico         TEXT          NULL,
  costo_mano_obra     DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  costo_refacciones   DECIMAL(10,2) NOT NULL DEFAULT 0.00, -- lo mantienen los triggers
  total_estimado      DECIMAL(10,2) GENERATED ALWAYS AS (costo_mano_obra + costo_refacciones) STORED,
  fecha_recepcion     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_compromiso    DATE          NULL,
  fecha_autorizacion  DATETIME      NULL,
  fecha_reparado      DATETIME      NULL,
  fecha_entrega       DATETIME      NULL,
  fecha_cancelacion   DATETIME      NULL,
  motivo_cancelacion  VARCHAR(255)  NULL,
  observaciones       TEXT          NULL,
  created_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_reparacion),
  UNIQUE KEY uq_reparaciones_folio (folio),
  KEY idx_reparaciones_equipo (equipo_id),
  KEY idx_reparaciones_tecnico_estatus (tecnico_id, estatus),
  KEY idx_reparaciones_cajero (cajero_id),
  KEY idx_reparaciones_estatus_fecha (estatus, fecha_recepcion),
  KEY idx_reparaciones_fecha_recepcion (fecha_recepcion),
  KEY idx_reparaciones_fecha_entrega (fecha_entrega),
  CONSTRAINT fk_reparaciones_equipo
    FOREIGN KEY (equipo_id)  REFERENCES equipos  (id_equipo)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_reparaciones_tecnico
    FOREIGN KEY (tecnico_id) REFERENCES usuarios (id_usuario)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_reparaciones_cajero
    FOREIGN KEY (cajero_id)  REFERENCES usuarios (id_usuario)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT chk_reparaciones_mano_obra   CHECK (costo_mano_obra   >= 0),
  CONSTRAINT chk_reparaciones_refacciones CHECK (costo_refacciones >= 0)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
--  refacciones · inventario con SKU, stock mínimo, costo y precio
-- ---------------------------------------------------------------------
CREATE TABLE refacciones (
  id_refaccion    INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  sku             VARCHAR(40)   NOT NULL,
  nombre          VARCHAR(120)  NOT NULL,
  compatibilidad  VARCHAR(255)  NULL,       -- modelos compatibles
  stock_actual    INT           NOT NULL DEFAULT 0,
  stock_minimo    INT           NOT NULL DEFAULT 0,
  costo_compra    DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  precio_publico  DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  activo          TINYINT(1)    NOT NULL DEFAULT 1,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_refaccion),
  UNIQUE KEY uq_refacciones_sku (sku),
  KEY idx_refacciones_nombre (nombre),
  KEY idx_refacciones_stock  (activo, stock_actual, stock_minimo),
  CONSTRAINT chk_refacciones_stock        CHECK (stock_actual   >= 0),
  CONSTRAINT chk_refacciones_stock_minimo CHECK (stock_minimo   >= 0),
  CONSTRAINT chk_refacciones_costo        CHECK (costo_compra   >= 0),
  CONSTRAINT chk_refacciones_precio       CHECK (precio_publico >= 0)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
--  reparacion_refacciones · consumo de refacciones por orden (trazabilidad)
--    Al insertar: descuenta stock y suma al costo de la orden (triggers).
--    precio_unitario y costo_unitario se "congelan" al momento del consumo.
-- ---------------------------------------------------------------------
CREATE TABLE reparacion_refacciones (
  id_reparacion_refaccion INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  reparacion_id           INT UNSIGNED  NOT NULL,
  refaccion_id            INT UNSIGNED  NOT NULL,
  usuario_id              INT UNSIGNED  NOT NULL,     -- quién registró el consumo
  cantidad                INT           NOT NULL DEFAULT 1,
  precio_unitario         DECIMAL(10,2) NULL DEFAULT NULL,  -- si viene NULL, el trigger toma precio_publico
  costo_unitario          DECIMAL(10,2) NULL DEFAULT NULL,  -- lo llena el trigger (para margen)
  subtotal                DECIMAL(10,2) GENERATED ALWAYS AS (cantidad * precio_unitario) STORED,
  fecha                   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_reparacion_refaccion),
  KEY idx_rr_reparacion (reparacion_id),
  KEY idx_rr_refaccion_fecha (refaccion_id, fecha),
  KEY idx_rr_usuario (usuario_id),
  CONSTRAINT fk_rr_reparacion
    FOREIGN KEY (reparacion_id) REFERENCES reparaciones (id_reparacion)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_rr_refaccion
    FOREIGN KEY (refaccion_id)  REFERENCES refacciones (id_refaccion)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_rr_usuario
    FOREIGN KEY (usuario_id)    REFERENCES usuarios (id_usuario)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT chk_rr_cantidad CHECK (cantidad > 0)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
--  movimientos · ingresos y egresos de caja
--    Cada fila es dinero REAL que entra o sale. Una liquidación registra
--    sólo el saldo restante, nunca el total → el corte no duplica anticipos.
--    Los movimientos son inmutables: se corrigen con un movimiento inverso.
-- ---------------------------------------------------------------------
CREATE TABLE movimientos (
  id_movimiento  INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  tipo           ENUM('ingreso','egreso') NOT NULL,
  concepto       ENUM(
                   -- ingresos
                   'anticipo','abono','liquidacion','venta_mostrador','otro_ingreso',
                   -- egresos
                   'gasto_operativo','compra_refacciones','devolucion','otro_egreso'
                 ) NOT NULL,
  reparacion_id  INT UNSIGNED  NULL,
  usuario_id     INT UNSIGNED  NOT NULL,      -- quién cobró / pagó
  monto          DECIMAL(10,2) NOT NULL,
  metodo_pago    ENUM('efectivo','tarjeta','transferencia') NOT NULL DEFAULT 'efectivo',
  referencia     VARCHAR(80)   NULL,          -- núm. de autorización, factura, etc.
  descripcion    VARCHAR(255)  NULL,
  fecha          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_movimiento),
  KEY idx_movimientos_fecha (fecha),
  KEY idx_movimientos_tipo_fecha (tipo, fecha),
  KEY idx_movimientos_reparacion (reparacion_id),
  KEY idx_movimientos_usuario_fecha (usuario_id, fecha),
  CONSTRAINT fk_movimientos_reparacion
    FOREIGN KEY (reparacion_id) REFERENCES reparaciones (id_reparacion)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_movimientos_usuario
    FOREIGN KEY (usuario_id)    REFERENCES usuarios (id_usuario)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT chk_movimientos_monto CHECK (monto > 0),
  CONSTRAINT chk_movimientos_tipo_concepto CHECK (
       (tipo = 'ingreso' AND concepto IN ('anticipo','abono','liquidacion','venta_mostrador','otro_ingreso'))
    OR (tipo = 'egreso'  AND concepto IN ('gasto_operativo','compra_refacciones','devolucion','otro_egreso'))
  )
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
--  historial_operaciones · bitácora de auditoría (inmutable)
-- ---------------------------------------------------------------------
CREATE TABLE historial_operaciones (
  id_historial_operacion BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario_id             INT UNSIGNED    NULL,     -- NULL = sistema / sin sesión
  accion                 VARCHAR(50)     NOT NULL, -- p.ej. CAMBIO_ESTATUS, REGISTRAR_INGRESO
  tabla_afectada         VARCHAR(50)     NOT NULL,
  registro_id            INT UNSIGNED    NULL,
  detalle                JSON            NULL,
  ip                     VARCHAR(45)     NULL,     -- lo puede llenar el backend (login, etc.)
  fecha                  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_historial_operacion),
  KEY idx_historial_fecha (fecha),
  KEY idx_historial_usuario_fecha (usuario_id, fecha),
  KEY idx_historial_tabla_registro (tabla_afectada, registro_id),
  KEY idx_historial_accion (accion),
  CONSTRAINT fk_historial_usuario
    FOREIGN KEY (usuario_id) REFERENCES usuarios (id_usuario)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;


-- =====================================================================
--  2. PROCEDIMIENTO AUXILIAR DE BITÁCORA
-- =====================================================================
DELIMITER $$

CREATE PROCEDURE sp_registrar_historial(
  IN p_accion   VARCHAR(50),
  IN p_tabla    VARCHAR(50),
  IN p_registro INT UNSIGNED,
  IN p_detalle  JSON
)
BEGIN
  INSERT INTO historial_operaciones (usuario_id, accion, tabla_afectada, registro_id, detalle)
  VALUES (@usuario_actual_id, p_accion, p_tabla, p_registro, p_detalle);
END$$


-- =====================================================================
--  3. TRIGGERS · USUARIOS
-- =====================================================================
CREATE TRIGGER trg_usuarios_ai AFTER INSERT ON usuarios
FOR EACH ROW
BEGIN
  CALL sp_registrar_historial('ALTA_USUARIO', 'usuarios', NEW.id_usuario,
       JSON_OBJECT('usuario', NEW.usuario, 'rol', NEW.rol));
END$$

CREATE TRIGGER trg_usuarios_au AFTER UPDATE ON usuarios
FOR EACH ROW
BEGIN
  IF NOT (OLD.rol <=> NEW.rol) THEN
    CALL sp_registrar_historial('CAMBIO_ROL', 'usuarios', NEW.id_usuario,
         JSON_OBJECT('de', OLD.rol, 'a', NEW.rol));
  END IF;
  IF NOT (OLD.activo <=> NEW.activo) THEN
    CALL sp_registrar_historial(IF(NEW.activo = 1, 'ACTIVAR_USUARIO', 'DESACTIVAR_USUARIO'),
         'usuarios', NEW.id_usuario, JSON_OBJECT('usuario', NEW.usuario));
  END IF;
  IF NOT (OLD.password_hash <=> NEW.password_hash) THEN
    -- Nunca se guarda el hash en la bitácora
    CALL sp_registrar_historial('CAMBIO_PASSWORD', 'usuarios', NEW.id_usuario, NULL);
  END IF;
END$$


-- =====================================================================
--  4. TRIGGERS · CLIENTES Y EQUIPOS
-- =====================================================================
CREATE TRIGGER trg_clientes_ai AFTER INSERT ON clientes
FOR EACH ROW
BEGIN
  CALL sp_registrar_historial('ALTA_CLIENTE', 'clientes', NEW.id_cliente,
       JSON_OBJECT('nombre', NEW.nombre, 'telefono', NEW.telefono));
END$$

CREATE TRIGGER trg_clientes_au AFTER UPDATE ON clientes
FOR EACH ROW
BEGIN
  CALL sp_registrar_historial('EDITAR_CLIENTE', 'clientes', NEW.id_cliente,
       JSON_OBJECT('antes', JSON_OBJECT('nombre', OLD.nombre, 'telefono', OLD.telefono,
                                        'correo', OLD.correo, 'direccion', OLD.direccion),
                   'despues', JSON_OBJECT('nombre', NEW.nombre, 'telefono', NEW.telefono,
                                          'correo', NEW.correo, 'direccion', NEW.direccion)));
END$$

CREATE TRIGGER trg_equipos_ai AFTER INSERT ON equipos
FOR EACH ROW
BEGIN
  CALL sp_registrar_historial('ALTA_EQUIPO', 'equipos', NEW.id_equipo,
       JSON_OBJECT('cliente_id', NEW.cliente_id, 'marca', NEW.marca, 'modelo', NEW.modelo,
                   'numero_serie_imei', NEW.numero_serie_imei,
                   'accesorios_incluidos', NEW.accesorios_incluidos));
END$$

CREATE TRIGGER trg_equipos_au AFTER UPDATE ON equipos
FOR EACH ROW
BEGIN
  CALL sp_registrar_historial('EDITAR_EQUIPO', 'equipos', NEW.id_equipo,
       JSON_OBJECT('antes', JSON_OBJECT('numero_serie_imei', OLD.numero_serie_imei,
                                        'accesorios_incluidos', OLD.accesorios_incluidos,
                                        'estado_fisico_ingreso', OLD.estado_fisico_ingreso),
                   'despues', JSON_OBJECT('numero_serie_imei', NEW.numero_serie_imei,
                                          'accesorios_incluidos', NEW.accesorios_incluidos,
                                          'estado_fisico_ingreso', NEW.estado_fisico_ingreso)));
END$$


-- =====================================================================
--  5. TRIGGERS · REPARACIONES (folio, técnico, flujo de estados)
-- =====================================================================
CREATE TRIGGER trg_reparaciones_bi BEFORE INSERT ON reparaciones
FOR EACH ROW
BEGIN
  DECLARE v_rol     VARCHAR(20);
  DECLARE v_activo  TINYINT;
  DECLARE v_abiertas INT DEFAULT 0;

  -- Toda orden nace en "recibido" y sin refacciones
  SET NEW.estatus           = 'recibido';
  SET NEW.costo_refacciones = 0.00;

  -- Folio único: REP-AAAA-000001
  IF NEW.folio IS NULL OR NEW.folio = '' THEN
    SET NEW.folio = CONCAT('REP-', DATE_FORMAT(NOW(), '%Y'), '-',
                    LPAD((SELECT COALESCE(MAX(id_reparacion), 0) + 1 FROM reparaciones), 6, '0'));
  END IF;

  -- Quien recibe debe ser cajero o gerente activo
  SELECT rol, activo INTO v_rol, v_activo FROM usuarios WHERE id_usuario = NEW.cajero_id;
  IF v_rol IS NULL OR v_rol NOT IN ('cajero','gerente') OR v_activo = 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'La orden debe ser recibida por un cajero o gerente activo.';
  END IF;

  -- El técnico asignado (si lo hay) debe tener rol tecnico y estar activo
  IF NEW.tecnico_id IS NOT NULL THEN
    SET v_rol = NULL;
    SELECT rol, activo INTO v_rol, v_activo FROM usuarios WHERE id_usuario = NEW.tecnico_id;
    IF v_rol IS NULL OR v_rol <> 'tecnico' OR v_activo = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'El responsable asignado debe ser un usuario con rol tecnico y activo.';
    END IF;
  END IF;

  -- Un equipo no puede tener dos órdenes abiertas al mismo tiempo
  SELECT COUNT(*) INTO v_abiertas
    FROM reparaciones
   WHERE equipo_id = NEW.equipo_id
     AND estatus NOT IN ('entregado','cancelado');
  IF v_abiertas > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Este equipo ya tiene una orden de reparacion abierta.';
  END IF;
END$$

CREATE TRIGGER trg_reparaciones_bu BEFORE UPDATE ON reparaciones
FOR EACH ROW
BEGIN
  DECLARE v_rol     VARCHAR(20);
  DECLARE v_activo  TINYINT;
  DECLARE v_valida  BOOLEAN DEFAULT FALSE;
  DECLARE v_pagado  DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_msg     VARCHAR(255);

  -- Las órdenes cerradas no se modifican
  IF OLD.estatus IN ('entregado','cancelado') THEN
    SET v_msg = CONCAT('La orden ', OLD.folio, ' esta cerrada (', OLD.estatus, ') y no puede modificarse.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  -- El folio y la fecha de recepción son inmutables
  SET NEW.folio           = OLD.folio;
  SET NEW.fecha_recepcion = OLD.fecha_recepcion;

  -- Validar técnico si cambió
  IF NEW.tecnico_id IS NOT NULL AND NOT (NEW.tecnico_id <=> OLD.tecnico_id) THEN
    SELECT rol, activo INTO v_rol, v_activo FROM usuarios WHERE id_usuario = NEW.tecnico_id;
    IF v_rol IS NULL OR v_rol <> 'tecnico' OR v_activo = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'El responsable asignado debe ser un usuario con rol tecnico y activo.';
    END IF;
  END IF;

  -- Flujo de estados estricto
  IF NEW.estatus <> OLD.estatus THEN
    SET v_valida = CASE OLD.estatus
      WHEN 'recibido'               THEN NEW.estatus IN ('en_diagnostico','cancelado')
      WHEN 'en_diagnostico'         THEN NEW.estatus IN ('en_espera_autorizacion','cancelado')
      WHEN 'en_espera_autorizacion' THEN NEW.estatus IN ('en_reparacion','cancelado')
      WHEN 'en_reparacion'          THEN NEW.estatus IN ('reparado','cancelado')
      WHEN 'reparado'               THEN NEW.estatus IN ('entregado')
      ELSE FALSE
    END;

    IF NOT v_valida THEN
      SET v_msg = CONCAT('Transicion no permitida: ', OLD.estatus, ' -> ', NEW.estatus, '.');
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
    END IF;

    -- Para pasar a diagnóstico debe haber técnico asignado
    IF NEW.estatus = 'en_diagnostico' AND NEW.tecnico_id IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Asigne un tecnico antes de iniciar el diagnostico.';
    END IF;

    -- Para pedir autorización debe existir diagnóstico
    IF NEW.estatus = 'en_espera_autorizacion'
       AND (NEW.diagnostico IS NULL OR CHAR_LENGTH(TRIM(NEW.diagnostico)) = 0) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Registre el diagnostico antes de solicitar autorizacion al cliente.';
    END IF;

    -- Cancelar exige motivo
    IF NEW.estatus = 'cancelado'
       AND (NEW.motivo_cancelacion IS NULL OR CHAR_LENGTH(TRIM(NEW.motivo_cancelacion)) = 0) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Indique el motivo de cancelacion.';
    END IF;

    -- Entregar exige saldo en cero
    IF NEW.estatus = 'entregado' THEN
      SELECT COALESCE(SUM(CASE WHEN tipo = 'ingreso'      THEN monto
                               WHEN concepto = 'devolucion' THEN -monto
                               ELSE 0 END), 0)
        INTO v_pagado
        FROM movimientos
       WHERE reparacion_id = OLD.id_reparacion;
      IF v_pagado < (NEW.costo_mano_obra + NEW.costo_refacciones) THEN
        SET v_msg = CONCAT('No se puede entregar: saldo pendiente de $',
                           FORMAT((NEW.costo_mano_obra + NEW.costo_refacciones) - v_pagado, 2), '.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;
    END IF;

    -- Sellos de tiempo automáticos
    CASE NEW.estatus
      WHEN 'en_reparacion' THEN SET NEW.fecha_autorizacion = NOW();
      WHEN 'reparado'      THEN SET NEW.fecha_reparado     = NOW();
      WHEN 'entregado'     THEN SET NEW.fecha_entrega      = NOW();
      WHEN 'cancelado'     THEN SET NEW.fecha_cancelacion  = NOW();
      ELSE BEGIN END;
    END CASE;
  END IF;
END$$

CREATE TRIGGER trg_reparaciones_ai AFTER INSERT ON reparaciones
FOR EACH ROW
BEGIN
  CALL sp_registrar_historial('CREAR_ORDEN', 'reparaciones', NEW.id_reparacion,
       JSON_OBJECT('folio', NEW.folio, 'equipo_id', NEW.equipo_id,
                   'tecnico_id', NEW.tecnico_id, 'fecha_compromiso', NEW.fecha_compromiso));
END$$

CREATE TRIGGER trg_reparaciones_au AFTER UPDATE ON reparaciones
FOR EACH ROW
BEGIN
  IF NEW.estatus <> OLD.estatus THEN
    CALL sp_registrar_historial('CAMBIO_ESTATUS', 'reparaciones', NEW.id_reparacion,
         JSON_OBJECT('folio', NEW.folio, 'de', OLD.estatus, 'a', NEW.estatus,
                     'motivo', NEW.motivo_cancelacion));
  END IF;
  IF NOT (NEW.tecnico_id <=> OLD.tecnico_id) THEN
    CALL sp_registrar_historial('ASIGNAR_TECNICO', 'reparaciones', NEW.id_reparacion,
         JSON_OBJECT('folio', NEW.folio, 'de', OLD.tecnico_id, 'a', NEW.tecnico_id));
  END IF;
  IF NOT (NEW.diagnostico <=> OLD.diagnostico) THEN
    CALL sp_registrar_historial('REGISTRAR_DIAGNOSTICO', 'reparaciones', NEW.id_reparacion,
         JSON_OBJECT('folio', NEW.folio, 'diagnostico', NEW.diagnostico));
  END IF;
  IF NEW.costo_mano_obra <> OLD.costo_mano_obra THEN
    CALL sp_registrar_historial('CAMBIO_MANO_OBRA', 'reparaciones', NEW.id_reparacion,
         JSON_OBJECT('folio', NEW.folio, 'de', OLD.costo_mano_obra, 'a', NEW.costo_mano_obra));
  END IF;
  IF NOT (NEW.fecha_compromiso <=> OLD.fecha_compromiso) THEN
    CALL sp_registrar_historial('CAMBIO_FECHA_COMPROMISO', 'reparaciones', NEW.id_reparacion,
         JSON_OBJECT('folio', NEW.folio, 'de', OLD.fecha_compromiso, 'a', NEW.fecha_compromiso));
  END IF;
END$$


-- =====================================================================
--  6. TRIGGERS · REFACCIONES (auditoría de ajustes manuales)
-- =====================================================================
CREATE TRIGGER trg_refacciones_ai AFTER INSERT ON refacciones
FOR EACH ROW
BEGIN
  CALL sp_registrar_historial('ALTA_REFACCION', 'refacciones', NEW.id_refaccion,
       JSON_OBJECT('sku', NEW.sku, 'nombre', NEW.nombre, 'stock_inicial', NEW.stock_actual));
END$$

CREATE TRIGGER trg_refacciones_au AFTER UPDATE ON refacciones
FOR EACH ROW
BEGIN
  -- Los consumos por orden ya se registran en reparacion_refacciones;
  -- aquí sólo se registran entradas/ajustes manuales de inventario.
  IF NEW.stock_actual <> OLD.stock_actual AND COALESCE(@_consumo_refaccion, 0) = 0 THEN
    CALL sp_registrar_historial('AJUSTE_STOCK', 'refacciones', NEW.id_refaccion,
         JSON_OBJECT('sku', NEW.sku, 'de', OLD.stock_actual, 'a', NEW.stock_actual));
  END IF;
  IF NEW.precio_publico <> OLD.precio_publico OR NEW.costo_compra <> OLD.costo_compra THEN
    CALL sp_registrar_historial('CAMBIO_PRECIO_REFACCION', 'refacciones', NEW.id_refaccion,
         JSON_OBJECT('sku', NEW.sku,
                     'precio_de', OLD.precio_publico, 'precio_a', NEW.precio_publico,
                     'costo_de',  OLD.costo_compra,   'costo_a',  NEW.costo_compra));
  END IF;
END$$


-- =====================================================================
--  7. TRIGGERS · REPARACION_REFACCIONES  (REGLA CRÍTICA DE INVENTARIO)
--     Agregar refacción  → valida stock, descuenta stock y suma al costo
--     Quitar refacción   → regresa stock y resta del costo
-- =====================================================================
CREATE TRIGGER trg_rr_bi BEFORE INSERT ON reparacion_refacciones
FOR EACH ROW
BEGIN
  DECLARE v_estatus VARCHAR(30);
  DECLARE v_folio   VARCHAR(20);
  DECLARE v_stock   INT;
  DECLARE v_precio  DECIMAL(10,2);
  DECLARE v_costo   DECIMAL(10,2);
  DECLARE v_activo  TINYINT;
  DECLARE v_nombre  VARCHAR(120);
  DECLARE v_msg     VARCHAR(255);

  SELECT estatus, folio INTO v_estatus, v_folio
    FROM reparaciones WHERE id_reparacion = NEW.reparacion_id
     FOR UPDATE;

  IF v_estatus IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La orden de reparacion no existe.';
  END IF;

  IF v_estatus NOT IN ('en_diagnostico','en_reparacion') THEN
    SET v_msg = CONCAT('Solo se pueden agregar refacciones a ordenes en diagnostico o en reparacion (',
                       v_folio, ' esta en ', v_estatus, ').');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  -- Bloquea la fila de la refacción para evitar sobreventa concurrente
  SELECT stock_actual, precio_publico, costo_compra, activo, nombre
    INTO v_stock, v_precio, v_costo, v_activo, v_nombre
    FROM refacciones WHERE id_refaccion = NEW.refaccion_id
     FOR UPDATE;

  IF v_stock IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La refaccion no existe.';
  END IF;

  IF v_activo = 0 THEN
    SET v_msg = CONCAT('La refaccion "', v_nombre, '" esta dada de baja.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  IF v_stock < NEW.cantidad THEN
    SET v_msg = CONCAT('Stock insuficiente de "', v_nombre, '": disponible ', v_stock,
                       ', solicitado ', NEW.cantidad, '.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  IF NEW.precio_unitario IS NULL THEN
    SET NEW.precio_unitario = v_precio;
  END IF;
  SET NEW.costo_unitario = v_costo;
  SET NEW.fecha = NOW();
END$$

CREATE TRIGGER trg_rr_ai AFTER INSERT ON reparacion_refacciones
FOR EACH ROW
BEGIN
  -- 1) Descontar del inventario (bandera para no duplicar en la bitácora)
  SET @_consumo_refaccion = 1;
  UPDATE refacciones
     SET stock_actual = stock_actual - NEW.cantidad
   WHERE id_refaccion = NEW.refaccion_id;
  SET @_consumo_refaccion = 0;

  -- 2) Sumar al costo de la orden (total_estimado se recalcula solo)
  UPDATE reparaciones
     SET costo_refacciones = costo_refacciones + (NEW.cantidad * NEW.precio_unitario)
   WHERE id_reparacion = NEW.reparacion_id;

  CALL sp_registrar_historial('AGREGAR_REFACCION', 'reparacion_refacciones', NEW.id_reparacion_refaccion,
       JSON_OBJECT('reparacion_id', NEW.reparacion_id, 'refaccion_id', NEW.refaccion_id,
                   'cantidad', NEW.cantidad, 'precio_unitario', NEW.precio_unitario));
END$$

CREATE TRIGGER trg_rr_bu BEFORE UPDATE ON reparacion_refacciones
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Los consumos de refacciones no se editan: elimine la linea y registrela de nuevo.';
END$$

CREATE TRIGGER trg_rr_bd BEFORE DELETE ON reparacion_refacciones
FOR EACH ROW
BEGIN
  DECLARE v_estatus VARCHAR(30);
  SELECT estatus INTO v_estatus
    FROM reparaciones WHERE id_reparacion = OLD.reparacion_id
     FOR UPDATE;
  IF v_estatus NOT IN ('en_diagnostico','en_reparacion') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Solo se pueden quitar refacciones de ordenes en diagnostico o en reparacion.';
  END IF;
END$$

CREATE TRIGGER trg_rr_ad AFTER DELETE ON reparacion_refacciones
FOR EACH ROW
BEGIN
  SET @_consumo_refaccion = 1;
  UPDATE refacciones
     SET stock_actual = stock_actual + OLD.cantidad
   WHERE id_refaccion = OLD.refaccion_id;
  SET @_consumo_refaccion = 0;

  UPDATE reparaciones
     SET costo_refacciones = costo_refacciones - (OLD.cantidad * OLD.precio_unitario)
   WHERE id_reparacion = OLD.reparacion_id;

  CALL sp_registrar_historial('QUITAR_REFACCION', 'reparacion_refacciones', OLD.id_reparacion_refaccion,
       JSON_OBJECT('reparacion_id', OLD.reparacion_id, 'refaccion_id', OLD.refaccion_id,
                   'cantidad', OLD.cantidad, 'precio_unitario', OLD.precio_unitario));
END$$


-- =====================================================================
--  8. TRIGGERS · MOVIMIENTOS  (REGLA CRÍTICA DE CORTE DE CAJA · DEV-01)
--     · anticipo     → si la orden ya tiene total, no puede exceder el saldo
--     · abono        → no puede exceder el saldo pendiente
--     · liquidacion  → debe ser EXACTAMENTE el saldo pendiente
--                      (nunca el total: así el anticipo no se cuenta dos veces)
--     · devolucion   → no puede exceder lo pagado
--     · Los movimientos son inmutables (sin UPDATE ni DELETE)
-- =====================================================================
CREATE TRIGGER trg_movimientos_bi BEFORE INSERT ON movimientos
FOR EACH ROW
BEGIN
  DECLARE v_estatus VARCHAR(30);
  DECLARE v_folio   VARCHAR(20);
  DECLARE v_total   DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_pagado  DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_saldo   DECIMAL(10,2) DEFAULT 0.00;
  DECLARE v_msg     VARCHAR(255);

  IF NEW.concepto IN ('anticipo','abono','liquidacion','devolucion') AND NEW.reparacion_id IS NULL THEN
    SET v_msg = CONCAT('El concepto "', NEW.concepto, '" requiere una orden de reparacion.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  IF NEW.reparacion_id IS NOT NULL THEN
    -- Bloquea la orden: dos cobros simultáneos no pueden ver el mismo saldo
    SELECT estatus, folio, costo_mano_obra + costo_refacciones
      INTO v_estatus, v_folio, v_total
      FROM reparaciones WHERE id_reparacion = NEW.reparacion_id
       FOR UPDATE;

    IF v_estatus IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La orden de reparacion no existe.';
    END IF;

    SELECT COALESCE(SUM(CASE WHEN tipo = 'ingreso'        THEN monto
                             WHEN concepto = 'devolucion' THEN -monto
                             ELSE 0 END), 0)
      INTO v_pagado
      FROM movimientos
     WHERE reparacion_id = NEW.reparacion_id;

    SET v_saldo = v_total - v_pagado;

    IF NEW.tipo = 'ingreso' THEN
      IF v_estatus IN ('entregado','cancelado') THEN
        SET v_msg = CONCAT('La orden ', v_folio, ' esta ', v_estatus, ' y no admite cobros.');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;

      IF NEW.concepto = 'anticipo' AND v_total > 0 AND NEW.monto > v_saldo THEN
        SET v_msg = CONCAT('El anticipo excede el saldo pendiente de ', v_folio, ' ($', FORMAT(v_saldo, 2), ').');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;

      IF NEW.concepto = 'abono' AND NEW.monto > v_saldo THEN
        SET v_msg = CONCAT('El abono excede el saldo pendiente de ', v_folio, ' ($', FORMAT(v_saldo, 2), ').');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;

      IF NEW.concepto = 'liquidacion' AND NEW.monto <> v_saldo THEN
        SET v_msg = CONCAT('La liquidacion de ', v_folio, ' debe ser exactamente el saldo pendiente: $',
                           FORMAT(v_saldo, 2), ' (total $', FORMAT(v_total, 2),
                           ' - pagado $', FORMAT(v_pagado, 2), ').');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;
    END IF;

    IF NEW.concepto = 'devolucion' AND NEW.monto > v_pagado THEN
      SET v_msg = CONCAT('La devolucion excede lo pagado en ', v_folio, ' ($', FORMAT(v_pagado, 2), ').');
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
    END IF;
  END IF;

  SET NEW.fecha = NOW();
END$$

CREATE TRIGGER trg_movimientos_ai AFTER INSERT ON movimientos
FOR EACH ROW
BEGIN
  CALL sp_registrar_historial(IF(NEW.tipo = 'ingreso', 'REGISTRAR_INGRESO', 'REGISTRAR_EGRESO'),
       'movimientos', NEW.id_movimiento,
       JSON_OBJECT('concepto', NEW.concepto, 'monto', NEW.monto,
                   'metodo_pago', NEW.metodo_pago, 'reparacion_id', NEW.reparacion_id));
END$$

CREATE TRIGGER trg_movimientos_bu BEFORE UPDATE ON movimientos
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Los movimientos de caja no se modifican: registre un movimiento de correccion.';
END$$

CREATE TRIGGER trg_movimientos_bd BEFORE DELETE ON movimientos
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Los movimientos de caja no se eliminan: registre un movimiento de correccion.';
END$$


-- =====================================================================
--  9. TRIGGERS · HISTORIAL (inmutable)
-- =====================================================================
CREATE TRIGGER trg_historial_bu BEFORE UPDATE ON historial_operaciones
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La bitacora de operaciones es de solo lectura.';
END$$

CREATE TRIGGER trg_historial_bd BEFORE DELETE ON historial_operaciones
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'La bitacora de operaciones es de solo lectura.';
END$$

DELIMITER ;


-- =====================================================================
--  10. VISTAS
-- =====================================================================

-- Saldo de cada orden: total, pagado real y saldo pendiente
CREATE VIEW vw_saldos_reparaciones AS
SELECT r.id_reparacion,
       r.folio,
       r.estatus,
       r.costo_mano_obra,
       r.costo_refacciones,
       r.total_estimado,
       COALESCE(SUM(CASE WHEN m.tipo = 'ingreso'        THEN m.monto
                         WHEN m.concepto = 'devolucion' THEN -m.monto
                         ELSE 0 END), 0)                          AS total_pagado,
       r.total_estimado
         - COALESCE(SUM(CASE WHEN m.tipo = 'ingreso'        THEN m.monto
                             WHEN m.concepto = 'devolucion' THEN -m.monto
                             ELSE 0 END), 0)                      AS saldo_pendiente
  FROM reparaciones r
  LEFT JOIN movimientos m ON m.reparacion_id = r.id_reparacion
 GROUP BY r.id_reparacion, r.folio, r.estatus, r.costo_mano_obra,
          r.costo_refacciones, r.total_estimado;

-- Corte de caja diario: suma únicamente dinero real recibido/pagado ese día.
-- Un anticipo cuenta el día que entró; la liquidación sólo aporta el saldo restante.
CREATE VIEW vw_corte_caja_diario AS
SELECT DATE(m.fecha)                                                         AS fecha,
       SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto ELSE 0 END)            AS total_ingresos,
       SUM(CASE WHEN m.tipo = 'egreso'  THEN m.monto ELSE 0 END)            AS total_egresos,
       SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto ELSE -m.monto END)     AS balance,
       SUM(CASE WHEN m.metodo_pago = 'efectivo'
                THEN IF(m.tipo = 'ingreso', m.monto, -m.monto) ELSE 0 END)  AS efectivo_esperado_en_caja,
       SUM(CASE WHEN m.tipo = 'ingreso' AND m.metodo_pago = 'tarjeta'       THEN m.monto ELSE 0 END) AS ingresos_tarjeta,
       SUM(CASE WHEN m.tipo = 'ingreso' AND m.metodo_pago = 'transferencia' THEN m.monto ELSE 0 END) AS ingresos_transferencia,
       SUM(CASE WHEN m.concepto = 'anticipo'    THEN m.monto ELSE 0 END)    AS anticipos,
       SUM(CASE WHEN m.concepto = 'abono'       THEN m.monto ELSE 0 END)    AS abonos,
       SUM(CASE WHEN m.concepto = 'liquidacion' THEN m.monto ELSE 0 END)    AS liquidaciones,
       COUNT(*)                                                              AS num_movimientos
  FROM movimientos m
 GROUP BY DATE(m.fecha);

-- Refacciones en o por debajo del stock mínimo
CREATE VIEW vw_refacciones_bajo_stock AS
SELECT id_refaccion, sku, nombre, compatibilidad,
       stock_actual, stock_minimo,
       (stock_minimo - stock_actual) AS faltante
  FROM refacciones
 WHERE activo = 1
   AND stock_actual <= stock_minimo;

-- Listado de órdenes con cliente, equipo y técnico (pantallas y tickets)
CREATE VIEW vw_ordenes_detalle AS
SELECT r.id_reparacion,
       r.folio,
       r.estatus,
       r.fecha_recepcion,
       r.fecha_compromiso,
       r.fecha_entrega,
       r.diagnostico,
       r.costo_mano_obra,
       r.costo_refacciones,
       r.total_estimado,
       s.total_pagado,
       s.saldo_pendiente,
       c.id_cliente, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono, c.correo AS cliente_correo,
       e.id_equipo, e.tipo_dispositivo, e.marca, e.modelo, e.numero_serie_imei,
       e.falla_reportada, e.accesorios_incluidos, e.estado_fisico_ingreso,
       t.id_usuario AS tecnico_id, t.nombre_completo AS tecnico_nombre,
       u.id_usuario AS cajero_id,  u.nombre_completo AS cajero_nombre
  FROM reparaciones r
  JOIN equipos  e ON e.id_equipo  = r.equipo_id
  JOIN clientes c ON c.id_cliente = e.cliente_id
  JOIN usuarios u ON u.id_usuario = r.cajero_id
  LEFT JOIN usuarios t ON t.id_usuario = r.tecnico_id
  JOIN vw_saldos_reparaciones s ON s.id_reparacion = r.id_reparacion;


-- =====================================================================
--  11. DATOS SEMILLA
-- =====================================================================
START TRANSACTION;

SET @usuario_actual_id = NULL;   -- alta inicial hecha por el "sistema"

-- Usuarios (contraseña de todos: Taller2026!)
INSERT INTO usuarios (nombre_completo, usuario, correo, password_hash, rol, telefono) VALUES
('Laura Mendoza Ríos',   'gerente',  'gerente@taller.local',
 '$2b$10$VzcHoM1M0Cg3lhxrstwoWuqdoP0Eb0kLlTCcudReiMiZDUv8czbaG', 'gerente', '5550000001');
SET @id_gerente = LAST_INSERT_ID();

INSERT INTO usuarios (nombre_completo, usuario, correo, password_hash, rol, telefono) VALUES
('Carlos Pérez Soto',    'cajero',   'cajero@taller.local',
 '$2b$10$0kx9BbEWj.IL.ACl0YV2yuDKyZ1oVYvFWshwthnlFYcf6G/N.KrZa', 'cajero',  '5550000002');
SET @id_cajero = LAST_INSERT_ID();

INSERT INTO usuarios (nombre_completo, usuario, correo, password_hash, rol, telefono) VALUES
('Miguel Ángel Torres',  'tecnico1', 'tecnico1@taller.local',
 '$2b$10$JKf8vX0JeAv.kVRTJckTZ.MwHxLzSOlefPfkZMeK3gl3iuUOuxkUq', 'tecnico', '5550000003');
SET @id_tec1 = LAST_INSERT_ID();

INSERT INTO usuarios (nombre_completo, usuario, correo, password_hash, rol, telefono) VALUES
('Daniela Cruz Herrera', 'tecnico2', 'tecnico2@taller.local',
 '$2b$10$Xr/ghD8RZdTPHb9j.ffzCewNyxJrtLCfXEVDjzWdkUKUR3iO8iMbq', 'tecnico', '5550000004');
SET @id_tec2 = LAST_INSERT_ID();

-- Inventario (alta por el gerente)
SET @usuario_actual_id = @id_gerente;

INSERT INTO refacciones (sku, nombre, compatibilidad, stock_actual, stock_minimo, costo_compra, precio_publico) VALUES
('PAN-IP13',   'Pantalla OLED iPhone 13',              'iPhone 13',                     4, 2, 1200.00, 1850.00),
('BAT-IP11',   'Batería iPhone 11',                    'iPhone 11',                     6, 3,  280.00,  550.00),
('PAN-SA54',   'Pantalla Super AMOLED Galaxy A54',     'Samsung Galaxy A54',            1, 2,  950.00, 1600.00),
('CON-USBC',   'Centro de carga USB-C genérico',       'Samsung A/M series, Motorola',  15, 5,   45.00,  180.00),
('TEC-HP15',   'Teclado laptop HP 15-dy/15-ef',        'HP 15-dy, HP 15-ef',            3, 2,  320.00,  650.00),
('SSD-512',    'SSD NVMe 512 GB',                      'Laptops con M.2 2280',          5, 2,  610.00,  990.00),
('PAS-TERM',   'Pasta térmica 4 g',                    'Universal',                    20, 5,   35.00,  120.00),
('JOY-PS5',    'Joystick analógico DualSense',         'Control PS5 DualSense',         0, 3,   60.00,  250.00);

-- Clientes y equipos (alta por el cajero)
SET @usuario_actual_id = @id_cajero;

INSERT INTO clientes (nombre, telefono, correo, direccion) VALUES
('Ana Sofía Ramírez', '5512345678', 'ana.ramirez@correo.com', 'Av. Juárez 120, Col. Centro');
SET @cli1 = LAST_INSERT_ID();
INSERT INTO clientes (nombre, telefono, correo, direccion) VALUES
('Jorge Luis Martínez', '5523456789', 'jorge.mtz@correo.com', 'Calle Pino 45, Col. Las Flores');
SET @cli2 = LAST_INSERT_ID();
INSERT INTO clientes (nombre, telefono, correo, direccion) VALUES
('Comercializadora Delta S.A. de C.V.', '5534567890', 'compras@delta.mx', 'Blvd. Industrial 800');
SET @cli3 = LAST_INSERT_ID();

INSERT INTO equipos (cliente_id, tipo_dispositivo, marca, modelo, numero_serie_imei, falla_reportada,
                     accesorios_incluidos, estado_fisico_ingreso, color) VALUES
(@cli1, 'celular', 'Apple', 'iPhone 13', '356789104523871',
 'Pantalla estrellada, el táctil no responde en la parte inferior.',
 JSON_ARRAY('funda'), 'Pantalla rota; marco con rayones leves en esquina superior.', 'Azul');
SET @eq1 = LAST_INSERT_ID();

INSERT INTO equipos (cliente_id, tipo_dispositivo, marca, modelo, numero_serie_imei, falla_reportada,
                     accesorios_incluidos, estado_fisico_ingreso, color) VALUES
(@cli2, 'celular', 'Samsung', 'Galaxy A54', '352187093456120',
 'No carga; el cable sólo conecta en cierta posición.',
 JSON_ARRAY('cargador', 'cable USB-C'), 'Buen estado general, mica estrellada.', 'Negro');
SET @eq2 = LAST_INSERT_ID();

INSERT INTO equipos (cliente_id, tipo_dispositivo, marca, modelo, numero_serie_imei, falla_reportada,
                     accesorios_incluidos, estado_fisico_ingreso, color) VALUES
(@cli3, 'laptop', 'HP', '15-dy2021la', '5CD1234XYZ',
 'Muy lenta y se calienta; varias teclas no funcionan.',
 JSON_ARRAY('cargador', 'funda'), 'Tapa con golpe leve; falta una goma inferior.', 'Plata');
SET @eq3 = LAST_INSERT_ID();

INSERT INTO equipos (cliente_id, tipo_dispositivo, marca, modelo, numero_serie_imei, falla_reportada,
                     accesorios_incluidos, estado_fisico_ingreso, color) VALUES
(@cli1, 'consola', 'Sony', 'Control DualSense', 'DS5-88231-MX',
 'Drift en joystick izquierdo.',
 JSON_ARRAY(), 'Desgaste normal de uso.', 'Blanco');
SET @eq4 = LAST_INSERT_ID();

-- ---------------------------------------------------------------------
--  Orden 1 · ciclo completo con anticipo + liquidación (caso DEV-01)
--    Total = 450 (mano de obra) + 1,850 (pantalla) = 2,300
--    Anticipo 300  → liquidación 2,000  → corte del día suma 2,300 (no 2,600)
-- ---------------------------------------------------------------------
SET @usuario_actual_id = @id_cajero;
INSERT INTO reparaciones (equipo_id, tecnico_id, cajero_id, fecha_compromiso, observaciones)
VALUES (@eq1, @id_tec1, @id_cajero, CURRENT_DATE + INTERVAL 2 DAY, 'Cliente pide respaldo de fotos si es posible.');
SET @rep1 = LAST_INSERT_ID();

INSERT INTO movimientos (tipo, concepto, reparacion_id, usuario_id, monto, metodo_pago, descripcion)
VALUES ('ingreso', 'anticipo', @rep1, @id_cajero, 300.00, 'efectivo', 'Anticipo al recibir equipo');

SET @usuario_actual_id = @id_tec1;
UPDATE reparaciones SET estatus = 'en_diagnostico' WHERE id_reparacion = @rep1;
UPDATE reparaciones
   SET diagnostico = 'Display OLED dañado. Se requiere reemplazo de pantalla completa.',
       costo_mano_obra = 450.00,
       estatus = 'en_espera_autorizacion'
 WHERE id_reparacion = @rep1;

SET @usuario_actual_id = @id_cajero;   -- el cliente autoriza en mostrador
UPDATE reparaciones SET estatus = 'en_reparacion' WHERE id_reparacion = @rep1;

SET @usuario_actual_id = @id_tec1;
-- Nota: no usar INSERT ... SELECT FROM refacciones (MySQL error 1442: el trigger
-- actualiza esa misma tabla). Primero se obtiene el id y luego se inserta.
SET @ref_pantalla = (SELECT id_refaccion FROM refacciones WHERE sku = 'PAN-IP13');
INSERT INTO reparacion_refacciones (reparacion_id, refaccion_id, usuario_id, cantidad)
VALUES (@rep1, @ref_pantalla, @id_tec1, 1);
UPDATE reparaciones SET estatus = 'reparado' WHERE id_reparacion = @rep1;

SET @usuario_actual_id = @id_cajero;
INSERT INTO movimientos (tipo, concepto, reparacion_id, usuario_id, monto, metodo_pago, descripcion)
VALUES ('ingreso', 'liquidacion', @rep1, @id_cajero, 2000.00, 'tarjeta', 'Liquidación de saldo al entregar');
UPDATE reparaciones SET estatus = 'entregado' WHERE id_reparacion = @rep1;

-- ---------------------------------------------------------------------
--  Orden 2 · en reparación (con centro de carga consumido)
-- ---------------------------------------------------------------------
SET @usuario_actual_id = @id_cajero;
INSERT INTO reparaciones (equipo_id, tecnico_id, cajero_id, fecha_compromiso)
VALUES (@eq2, @id_tec2, @id_cajero, CURRENT_DATE + INTERVAL 1 DAY);
SET @rep2 = LAST_INSERT_ID();

INSERT INTO movimientos (tipo, concepto, reparacion_id, usuario_id, monto, metodo_pago)
VALUES ('ingreso', 'anticipo', @rep2, @id_cajero, 150.00, 'efectivo');

SET @usuario_actual_id = @id_tec2;
UPDATE reparaciones SET estatus = 'en_diagnostico' WHERE id_reparacion = @rep2;
UPDATE reparaciones
   SET diagnostico = 'Puerto de carga con pines dañados. Cambio de centro de carga.',
       costo_mano_obra = 250.00,
       estatus = 'en_espera_autorizacion'
 WHERE id_reparacion = @rep2;

SET @usuario_actual_id = @id_cajero;
UPDATE reparaciones SET estatus = 'en_reparacion' WHERE id_reparacion = @rep2;

SET @usuario_actual_id = @id_tec2;
SET @ref_centro = (SELECT id_refaccion FROM refacciones WHERE sku = 'CON-USBC');
INSERT INTO reparacion_refacciones (reparacion_id, refaccion_id, usuario_id, cantidad)
VALUES (@rep2, @ref_centro, @id_tec2, 1);

-- ---------------------------------------------------------------------
--  Orden 3 · en espera de autorización (laptop)
-- ---------------------------------------------------------------------
SET @usuario_actual_id = @id_cajero;
INSERT INTO reparaciones (equipo_id, tecnico_id, cajero_id, fecha_compromiso)
VALUES (@eq3, @id_tec1, @id_cajero, CURRENT_DATE + INTERVAL 4 DAY);
SET @rep3 = LAST_INSERT_ID();

SET @usuario_actual_id = @id_tec1;
UPDATE reparaciones SET estatus = 'en_diagnostico' WHERE id_reparacion = @rep3;
UPDATE reparaciones
   SET diagnostico = 'Disco mecánico degradado y teclado con fallas. Propuesta: SSD 512 GB + teclado + mantenimiento.',
       costo_mano_obra = 600.00,
       estatus = 'en_espera_autorizacion'
 WHERE id_reparacion = @rep3;

-- ---------------------------------------------------------------------
--  Orden 4 · recién recibida, sin técnico asignado
-- ---------------------------------------------------------------------
SET @usuario_actual_id = @id_cajero;
INSERT INTO reparaciones (equipo_id, cajero_id, fecha_compromiso)
VALUES (@eq4, @id_cajero, CURRENT_DATE + INTERVAL 3 DAY);

-- Gasto operativo del día
SET @usuario_actual_id = @id_gerente;
INSERT INTO movimientos (tipo, concepto, usuario_id, monto, metodo_pago, descripcion)
VALUES ('egreso', 'gasto_operativo', @id_gerente, 180.00, 'efectivo', 'Artículos de limpieza y alcohol isopropílico');

COMMIT;

SET @usuario_actual_id = NULL;


-- =====================================================================
--  12. CONSULTAS DE VERIFICACIÓN (opcionales)
-- =====================================================================
-- SELECT * FROM vw_ordenes_detalle;
-- SELECT * FROM vw_saldos_reparaciones;
-- SELECT * FROM vw_corte_caja_diario;        -- ingresos de hoy: 300 + 2000 + 150 = 2,450
-- SELECT * FROM vw_refacciones_bajo_stock;   -- PAN-SA54 y JOY-PS5
-- SELECT * FROM historial_operaciones ORDER BY id_historial_operacion;
--
-- Prueba de la regla DEV-01 (debe FALLAR: intenta cobrar el total en lugar del saldo):
--   SET @usuario_actual_id = 2;
--   INSERT INTO movimientos (tipo, concepto, reparacion_id, usuario_id, monto)
--   VALUES ('ingreso','liquidacion', 2, 2, 430.00);
--   → Error: La liquidacion de REP-2026-000002 debe ser exactamente el saldo pendiente: $280.00 ...
