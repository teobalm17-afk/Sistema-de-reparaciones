#!/usr/bin/env bash
# Respaldo diario con mysqldump. Se programa con cron (ver guía).
set -euo pipefail
cd /opt/taller-erp/backend
set -a; . ./.env; set +a
DIR="${RESPALDOS_DIR:-/opt/taller-erp/respaldos}"
mkdir -p "$DIR"
ARCH="$DIR/${DB_NAME}_$(date +%F_%H%M).sql.gz"
MYSQL_PWD="$DB_PASSWORD" mysqldump --user="$DB_USER" --single-transaction --routines --triggers --events \
  --set-gtid-purged=OFF --default-character-set=utf8mb4 --databases "$DB_NAME" | gzip > "$ARCH"
# Conserva solo los últimos N
ls -1t "$DIR"/*.sql.gz | tail -n +$(( ${RESPALDOS_CONSERVAR:-30} + 1 )) | xargs -r rm --
echo "✔ $ARCH"
