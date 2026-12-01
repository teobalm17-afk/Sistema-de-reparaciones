# Despliegue en Render (demo)

Render **no ofrece MySQL gratis**, así que se usan dos servicios de pago (se cobran por segundo):
- `taller-mysql`: MySQL 8 como servicio privado con disco de 1 GB (plan Starter).
- `taller-erp`: la app Node, que sirve API y frontend (plan Starter).
Costo aproximado: ~14 USD/mes; si los eliminas después de la expo, centavos.

La primera vez que arranca MySQL carga `database/schema.sql` **con datos de ejemplo** (usuarios `gerente`, `cajero`, `tecnico1`, `tecnico2`, clave `Taller2026!`). Es para demo; para producción real usa `schema-produccion.sql` y crea tu propio gerente.

## Pasos
1. Sube el proyecto a GitHub (repositorio privado). El `.gitignore` ya excluye `.env`, `node_modules` y `respaldos`.
   ```powershell
   cd taller-erp
   git init
   git add .
   git commit -m "Micro ERP taller"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/taller-erp.git
   git push -u origin main
   ```
2. En render.com crea cuenta, agrega tarjeta (Billing) y conecta GitHub.
3. **New → Blueprint** → elige el repositorio. Render lee `render.yaml` y propone los dos servicios. Pulsa *Apply*.
4. Espera: primero se construye MySQL (carga el esquema en el primer arranque) y luego la app. Tarda 5–10 minutos.
5. Abre la URL `https://taller-erp-xxxx.onrender.com` del servicio `taller-erp` e inicia sesión.
6. (Opcional) Subdominio propio: servicio `taller-erp` → *Settings → Custom Domains → Add*, y crea el CNAME que te indique.

## Después de la expo
Para no seguir pagando: en Render, entra a cada servicio → *Settings → Delete Service* (o *Suspend*). Suspender conserva el disco con costo mínimo.

## Problemas comunes
| Síntoma | Solución |
|---|---|
| La app reinicia en bucle | MySQL aún está iniciando; espera 2–3 min y revisa *Logs* de `taller-mysql` |
| Error 1419 al crear triggers | Debe estar `log_bin_trust_function_creators=1` en `taller.cnf` (ya incluido) |
| Quiero recargar el esquema | Borra y recrea el disco de `taller-mysql` (los scripts solo corren con disco vacío) |
| Login no inicia sesión | Verifica `COOKIE_SECURE=1` y `TRUST_PROXY=1` en el servicio `taller-erp` |
