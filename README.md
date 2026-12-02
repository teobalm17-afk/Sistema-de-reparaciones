# MEWTREE · Micro ERP Web para Tienda de Reparación de Equipos Electrónicos

Stack: **MySQL 8** · **Node.js + Express 5 + TypeScript** · **SolidJS + @solidjs/router + Tailwind CSS v4** (Vite).

- Documentación técnica (arquitectura, seguridad, reglas, diccionario de datos, API, instalación): [`docs/DOCUMENTACION_TECNICA.md`](docs/DOCUMENTACION_TECNICA.md)
- Matriz de pruebas (criterios de aceptación, 10 casos DEV-01, permisos, inventario): [`docs/PRUEBAS.md`](docs/PRUEBAS.md)

## Módulos

| Módulo | Qué hace |
|---|---|
| **Inicio** | Indicadores del día según el rol: órdenes abiertas, vencidas, listas para entregar, caja de hoy, bajo stock y próximos compromisos |
| **Recepción** | Cliente (nuevo o existente) + equipo (IMEI obligatorio, accesorios) + orden + anticipo en un solo paso; genera el **comprobante de recepción** (80 mm o carta) |
| **Órdenes** | Pestañas por estatus, búsqueda, filtro por técnico; detalle con diagnóstico, mano de obra, refacciones (descuento automático de stock), flujo de estados por rol, cobro, cuenta e historial de la orden. El técnico sólo ve las suyas |
| **Clientes y equipos** | Catálogo con búsqueda por nombre/teléfono/IMEI; ficha con equipos y antecedentes de reparaciones |
| **Caja** | Cobro de anticipos, abonos y liquidaciones (la liquidación siempre es el saldo exacto · DEV-01), egresos y devoluciones, **ticket de cobro** y **corte de caja** imprimible por día |
| **Inventario** | Refacciones con alertas de bajo stock, entradas (con egreso opcional), ajustes por conteo, baja/reactivación y **kardex** por refacción |
| **Historial** | Antecedentes por equipo/IMEI y bitácora de operaciones filtrable (gerente) |
| **Reportes** | Por rango de fechas: órdenes por estatus y tipo, productividad por técnico, refacciones más usadas, ingresos vs. egresos por día, margen de refacciones, cuentas por cobrar |
| **Usuarios** | Alta, edición, rol, activación y restablecimiento de contraseña (con protecciones: no quitar el último gerente, reasignar órdenes antes de desactivar técnicos) |

## Puesta en marcha (Windows · PowerShell)

Requisitos: Node.js 20+ y MySQL 8.0.16+.

```powershell
# 1. Base de datos (si root no tiene contraseña, presiona Enter)
mysql -u root -p --default-character-set=utf8mb4 -e "source database/schema.sql"

# 2. Dependencias (desde la raíz)
npm install

# 3. Configuración
Copy-Item backend\.env.example backend\.env
notepad backend\.env          # DB_PASSWORD, JWT_SECRET y datos del taller

# 4. Desarrollo: backend + frontend juntos
npm run dev                   # http://localhost:5173
```

Usuarios de prueba (contraseña `Taller2026!`): `gerente`, `cajero`, `tecnico1`, `tecnico2`.

## Scripts

| Comando (desde la raíz) | Uso |
|---|---|
| `npm run dev` | Desarrollo (API en :3000, web en :5173) |
| `npm run build` · `npm start` | Producción: Express sirve la API y el frontend en :3000 |
| `npm run respaldo` | Respaldo completo de la BD en `respaldos/` (conserva 30) |
| `npm run typecheck` | Verificación de tipos de backend y frontend |
| `npm run hash -w backend -- "Clave123"` | Genera un hash bcrypt |

## Reglas que garantiza la base de datos

- Flujo de estados estricto; entregar exige saldo en cero; órdenes cerradas no se modifican.
- Agregar una refacción descuenta stock y suma al costo de la orden (quitarla lo revierte).
- La liquidación debe ser exactamente el saldo: el corte nunca cuenta dos veces un anticipo.
- Movimientos de caja y bitácora inmutables; cada operación queda registrada con su usuario.

Toda escritura del backend pasa por `transaccion(usuarioId, …)` para que los triggers sepan quién la hizo. Si un trigger rechaza algo, la API responde `422 REGLA_DE_NEGOCIO` con el mensaje listo para mostrar.
