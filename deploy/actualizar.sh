#!/usr/bin/env bash
# Instala dependencias, compila y reinicia. Ejecutar desde /opt/taller-erp tras subir una versión nueva.
set -euo pipefail
cd /opt/taller-erp
npm ci
npm run build
sudo systemctl restart taller-erp
sleep 2
systemctl is-active taller-erp
