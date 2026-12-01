# Despliegue en Oracle Cloud (Always Free) con subdominio y HTTPS

Resultado: el sistema en `https://taller.tudominio.com`, con MySQL, respaldos diarios y reinicio automático.

## 0. Qué necesitas
- Cuenta de Oracle Cloud (pide tarjeta solo para verificar; no cobra en recursos Always Free).
- Un dominio con acceso a su DNS (para crear el subdominio). Sin dominio: usa DuckDNS (gratis) y pon ese nombre en el Caddyfile.
- En tu PC (Windows): PowerShell con `ssh` y `scp` (vienen con Windows 10/11).

## 1. Crear el servidor
1. Entra a cloud.oracle.com → **Compute → Instances → Create instance**.
2. **Imagen:** Ubuntu 22.04 o 24.04.
3. **Shape:**
   - Preferido: *Ampere* `VM.Standard.A1.Flex` con **2 OCPU y 8–12 GB de RAM** (gratis dentro del límite Always Free).
   - Si dice "Out of capacity": prueba otro dominio de disponibilidad, reintenta más tarde, o usa `VM.Standard.E2.1.Micro` (1 GB; funciona con el swap que crea el script).
4. **Llaves SSH:** elige *Generate a key pair* y **descarga la llave privada** (`.key`). Guárdala; sin ella no entras.
5. Crea la instancia y copia su **IP pública**.
6. **Abrir puertos en Oracle:** Networking → Virtual Cloud Networks → tu VCN → Security Lists → Default → *Add Ingress Rules*:
   - Source `0.0.0.0/0`, TCP, puerto destino `80`
   - Source `0.0.0.0/0`, TCP, puerto destino `443`
7. (Recomendado) En la instancia, pide una **IP pública reservada** para que no cambie.

## 2. Subdominio (DNS)
En el panel de tu dominio crea un registro:
- Tipo **A** · Nombre `taller` · Valor = IP pública del servidor.
(Si usas Cloudflare, déjalo en "solo DNS", nube gris, mientras se emite el certificado.)

## 3. Conectarte y preparar el servidor
En PowerShell (ajusta rutas):
```powershell
icacls "C:\ruta\llave.key" /inheritance:r /grant:r "$($env:USERNAME):R"
ssh -i C:\ruta\llave.key ubuntu@IP_PUBLICA
```
Ya dentro del servidor, y desde tu PC en otra ventana sube el proyecto (sin `node_modules`):
```powershell
scp -i C:\ruta\llave.key taller-erp-completo.zip ubuntu@IP_PUBLICA:~
```
En el servidor:
```bash
unzip -o ~/taller-erp-completo.zip -d ~
sudo mkdir -p /opt/taller-erp && sudo chown ubuntu:ubuntu /opt/taller-erp
cp -r ~/taller-erp/. /opt/taller-erp/
cd /opt/taller-erp
bash deploy/preparar-servidor.sh
```
(Tarda unos minutos: instala Node 20, MySQL 8, Caddy, abre el firewall y crea 2 GB de swap.)

## 4. Base de datos (sin datos de ejemplo)
```bash
cd /opt/taller-erp
bash deploy/crear-base.sh 'CLAVE_FUERTE_MYSQL' 'gerente' 'CLAVE_FUERTE_GERENTE' 'Nombre Apellido' 'correo@dominio.com'
```
- Crea la base con todos los triggers (SC-01, DEV-01), un usuario MySQL limitado `taller` y **solo** el gerente inicial. No carga las cuentas de prueba.
- Luego, ya dentro del sistema, el gerente crea al cajero y a los técnicos en **Usuarios**.

## 5. Configurar y compilar
```bash
cd /opt/taller-erp
cp deploy/env.produccion.example backend/.env
nano backend/.env
```
Cambia: `DB_PASSWORD` (la de MySQL del paso 4), `JWT_SECRET` (genera con `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) y los datos `TALLER_*`. Deja `COOKIE_SECURE=1` y `TRUST_PROXY=1`.
```bash
chmod 600 backend/.env
npm ci
npm run build
```

## 6. Arrancar como servicio
```bash
sudo cp deploy/taller-erp.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now taller-erp
systemctl status taller-erp        # debe decir active (running)
curl -s http://127.0.0.1:3000/api/salud || true
```

## 7. HTTPS con tu subdominio
```bash
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile      # cambia taller.tudominio.com por tu subdominio
sudo systemctl reload caddy
```
Abre `https://taller.tudominio.com`. El certificado se emite solo en ~1 minuto (si el DNS ya apunta al servidor).

## 8. Respaldos diarios
```bash
chmod +x /opt/taller-erp/deploy/respaldo-diario.sh
crontab -e
```
Agrega la línea (todos los días a las 11:30 pm):
```
30 23 * * * /opt/taller-erp/deploy/respaldo-diario.sh >> /opt/taller-erp/respaldos/log.txt 2>&1
```
Prueba una vez a mano: `bash deploy/respaldo-diario.sh`. **Descarga copias a tu PC** de vez en cuando:
```powershell
scp -i C:\ruta\llave.key "ubuntu@IP_PUBLICA:/opt/taller-erp/respaldos/*.sql.gz" .
```
Restaurar: `gunzip -c ARCHIVO.sql.gz | sudo mysql`

## 9. Actualizar el sistema después
Sube la versión nueva con `scp`, reemplaza archivos (sin tocar `backend/.env` ni `respaldos/`) y ejecuta:
```bash
bash /opt/taller-erp/deploy/actualizar.sh
```

## 10. Problemas comunes
| Síntoma | Causa / solución |
|---|---|
| El sitio no abre | Falta abrir 80/443 en la Security List de Oracle (paso 1.6) |
| Caddy no emite certificado | El registro A no apunta aún a la IP, o Cloudflare está en nube naranja |
| Login "no inicia sesión" | `COOKIE_SECURE=1` sin HTTPS, o falta `TRUST_PROXY=1` |
| `status` del servicio en error | `journalctl -u taller-erp -n 50` y revisa `backend/.env` |
| Error de MySQL al compilar/arrancar | Confirma `DB_USER=taller` y su clave; `sudo systemctl status mysql` |
| Servidor de 1 GB lento | Normal con MySQL + Node; usa el shape Ampere A1 si hay disponibilidad |

## 11. Seguridad mínima
- Entra solo con llave SSH (Oracle ya desactiva contraseña).
- No uses las cuentas semilla (`Taller2026!`) en producción: este despliegue no las crea.
- `sudo apt-get update && sudo apt-get upgrade -y` una vez al mes.
- Oracle puede **reclamar instancias Always Free inactivas** por mucho tiempo; entra al panel de vez en cuando y mantén respaldos fuera del servidor.
