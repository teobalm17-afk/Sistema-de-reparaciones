#!/usr/bin/env bash
# Crea la base, el usuario de MySQL y el gerente inicial. Ejecutar desde /opt/taller-erp
# Uso: bash deploy/crear-base.sh 'ClaveMySQL' 'usuario_gerente' 'ClaveGerente' 'Nombre Completo' 'correo@dominio.com'
set -euo pipefail
CLAVE_DB="$1"; USR="$2"; CLAVE_G="$3"; NOMBRE="$4"; CORREO="$5"

sudo mysql <<SQL
CREATE USER IF NOT EXISTS 'taller'@'localhost' IDENTIFIED BY '${CLAVE_DB}';
ALTER USER 'taller'@'localhost' IDENTIFIED BY '${CLAVE_DB}';
SQL

# Estructura sin datos de ejemplo (el esquema crea la base y los triggers)
sudo mysql --default-character-set=utf8mb4 < database/schema-produccion.sql

sudo mysql <<SQL
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON taller_erp.* TO 'taller'@'localhost';
GRANT LOCK TABLES, SHOW VIEW, TRIGGER, EVENT, PROCESS ON *.* TO 'taller'@'localhost';
FLUSH PRIVILEGES;
SQL

HASH=$(cd backend && node --input-type=module -e "import b from 'bcryptjs'; console.log(await b.hash(process.argv[1],10))" "$CLAVE_G")

sudo mysql taller_erp <<SQL
SET @usuario_actual_id = NULL;
INSERT INTO usuarios (nombre_completo, usuario, correo, password_hash, rol)
VALUES ('${NOMBRE}', '${USR}', '${CORREO}', '${HASH}', 'gerente');
SQL
echo "✔ Base creada y gerente '${USR}' registrado"
