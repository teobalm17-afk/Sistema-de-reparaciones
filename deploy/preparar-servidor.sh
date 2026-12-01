#!/usr/bin/env bash
# Ejecutar UNA VEZ en el servidor Ubuntu (Oracle Cloud) como: bash preparar-servidor.sh
set -euo pipefail

echo "==> Actualizando sistema"
sudo apt-get update -y
sudo apt-get upgrade -y

echo "==> Zona horaria México"
sudo timedatectl set-timezone America/Mexico_City

echo "==> Node.js 20"
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs build-essential git unzip

echo "==> MySQL 8"
sudo apt-get install -y mysql-server

echo "==> Caddy (HTTPS automático)"
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update -y
sudo apt-get install -y caddy

echo "==> Firewall del servidor (Oracle trae iptables cerrado)"
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80  -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo apt-get install -y iptables-persistent
sudo netfilter-persistent save

echo "==> Memoria extra (swap 2 GB) por si el servidor es de 1 GB"
if [ ! -f /swapfile ]; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

sudo mkdir -p /opt/taller-erp /opt/taller-erp/respaldos
sudo chown -R "$USER":"$USER" /opt/taller-erp
echo "✔ Servidor listo"
