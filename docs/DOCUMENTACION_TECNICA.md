# Documentación técnica · Micro ERP para Tienda de Reparación de Equipos Electrónicos

Versión 1.0 · Noviembre 2026
Equipo: José Manuel Teobal Cruz (Gestor del proyecto / Desarrollador / Tester) · Shari Leilani Melchi Chagala (Analista / Diseñadora / Desarrolladora)

---

## 1. Arquitectura

```
┌──────────────────────────┐     HTTPS / JSON      ┌───────────────────────────┐      SQL      ┌──────────────────────┐
│  Navegador (mostrador,   │  ───────────────────▶ │  API REST                 │ ────────────▶ │  MySQL 8             │
│  mesa técnica, gerencia) │  cookie httpOnly JWT  │  Node.js + Express 5 + TS │   mysql2      │  8 tablas · triggers │
│  SolidJS + Tailwind CSS  │ ◀─────────────────── │  zod · bcrypt · helmet    │ ◀──────────── │  vistas · bitácora   │
└──────────────────────────┘                       └───────────────────────────┘               └──────────────────────┘
```

| Capa | Tecnología | Responsabilidad |
|---|---|---|
| Presentación | SolidJS, @solidjs/router, Tailwind CSS v4, Vite | Pantallas por rol, formularios con validación, tickets imprimibles (80 mm y carta) |
| Aplicación | Node.js ≥ 20, Express 5, TypeScript, zod | Autenticación, permisos por rol (RBAC), validación de datos, orquestación de transacciones |
| Datos | MySQL 8.0.16+ | Integridad referencial, **reglas de negocio críticas en triggers**, auditoría automática, vistas de consulta |

**Decisión de diseño principal:** las reglas que no deben romperse nunca (flujo de estados, descuento de inventario, anti-duplicación de anticipos, bitácora) viven en la base de datos. Así se cumplen aunque alguien escriba directo en MySQL o aparezca un error en la API. La API las vuelve a validar para dar mensajes claros, y traduce cualquier rechazo de un trigger (`SQLSTATE 45000`) a una respuesta `422 REGLA_DE_NEGOCIO` con el mensaje listo para mostrarse.

### 1.1 Estructura del código

```
taller-erp/
├── database/schema.sql          Tablas, triggers, vistas y datos semilla
├── backend/src/
│   ├── server.ts · app.ts · rutas.ts
│   ├── config/env.ts            Variables de entorno validadas
│   ├── db/pool.ts               Pool MySQL + transaccion(usuarioId, …)
│   ├── auth/                    permisos.ts (RBAC) · tokens.ts (JWT) · password.ts (bcrypt)
│   ├── middleware/              autenticar · autorizar(permiso) · exigirJson · errores
│   └── modulos/                 auth, dashboard, clientes, equipos, tecnicos, recepcion,
│                                reparaciones, refacciones, caja, historial, reportes, usuarios
├── backend/scripts/             respaldo.ts · hash-password.ts
└── frontend/src/
    ├── modulos.ts               Registro único de rutas + menú por permisos
    ├── lib/                     api.ts · auth.tsx · formato.ts · tipos.ts
    ├── componentes/             AppLayout, Guardas, ui, FormCliente, FormEquipo, FormCobro, Impresion
    └── paginas/                 Inicio, recepcion, ordenes, clientes, caja, inventario,
                                 historial, reportes, usuarios, tickets
```

## 2. Seguridad

| Riesgo (registro R08) | Medida implementada |
|---|---|
| Robo de sesión por XSS | Token JWT en cookie `httpOnly` (JavaScript no puede leerlo), `SameSite=Lax`, `Secure` en producción |
| CSRF | Cookie `SameSite=Lax` + la API sólo acepta `application/json` en peticiones que modifican datos |
| Contraseñas | bcrypt (costo 10); nunca se guardan ni se registran en texto plano; mínimo 8 caracteres con letras y números |
| Fuerza bruta | Máximo 10 intentos fallidos por IP cada 15 minutos; comparación en tiempo constante (no revela si un usuario existe) |
| Cuentas desactivadas o cambio de rol | Se revisa el usuario en la BD en **cada** petición: el efecto es inmediato |
| Acceso a funciones no permitidas | Cada endpoint exige un permiso; el técnico sólo puede ver y modificar órdenes asignadas a él |
| Inyección SQL | Todas las consultas usan parámetros (`?`); los textos de búsqueda escapan `%` y `_` |
| Cabeceras HTTP | `helmet` (CSP, HSTS, X-Frame-Options, etc.) |
| Trazabilidad | Bitácora automática e inmutable de quién hizo qué y cuándo (incluye inicios de sesión con IP) |

### 2.1 Permisos por rol

| Permiso | Gerente | Cajero | Técnico |
|---|:-:|:-:|:-:|
| Usuarios y permisos | ✔ | | |
| Clientes y equipos (alta/edición) | ✔ | ✔ | |
| Equipos (consulta) | ✔ | ✔ | ✔ |
| Órdenes: ver todas | ✔ | ✔ | |
| Órdenes: ver sólo asignadas | ✔ | | ✔ |
| Recepción, asignar técnico, autorización del cliente, entregar, cancelar | ✔ | ✔ | |
| Diagnóstico, mano de obra, avanzar a "en espera de autorización" y "reparado" | ✔ | | ✔ |
| Inventario: consultar | ✔ | ✔ | ✔ |
| Inventario: altas, precios, entradas y ajustes | ✔ | | |
| Agregar / quitar refacciones de una orden | ✔ | | ✔ |
| Caja: cobros, egresos y corte | ✔ | ✔ | |
| Antecedentes de equipos | ✔ | ✔ | ✔ |
| Reportes operativos y financieros | ✔ | ✔ | |
| Bitácora de auditoría | ✔ | | |

## 3. Reglas de negocio

### 3.1 Flujo de estados de una orden

```
Recibido ─▶ En diagnóstico ─▶ En espera de autorización ─▶ En reparación ─▶ Reparado ─▶ Entregado
    │              │                     │                      │
    └──────────────┴─────────────────────┴──────────────────────┴──────▶ Cancelado
```

| Transición | Quién | Condición que valida la BD |
|---|---|---|
| Recibido → En diagnóstico | Técnico asignado / gerente | Debe haber técnico asignado |
| En diagnóstico → En espera de autorización | Técnico / gerente | El diagnóstico debe estar capturado |
| En espera → En reparación | Cajero / gerente (el cliente autoriza en mostrador) | — (se registra `fecha_autorizacion`) |
| En reparación → Reparado | Técnico / gerente | — (se registra `fecha_reparado`) |
| Reparado → Entregado | Cajero / gerente | **Saldo pendiente = 0** |
| Cualquiera (antes de Reparado) → Cancelado | Cajero / gerente | Motivo obligatorio |

Entregado y Cancelado son estados finales: la orden ya no se puede modificar. Un equipo no puede tener dos órdenes abiertas a la vez. El folio (`REP-AAAA-000001`) lo genera la BD.

### 3.2 Inventario (regla crítica)

Al agregar una refacción a una orden (`reparacion_refacciones`), en una sola operación atómica:
1. Se bloquea la fila de la refacción y se valida el stock (no permite sobreventa ni stock negativo).
2. Se descuenta `refacciones.stock_actual`.
3. Se suma `cantidad × precio_unitario` a `reparaciones.costo_refacciones` (el `total_estimado` se recalcula solo).
4. Se congelan el precio y el costo del momento (para reportes de margen).

Quitar la refacción revierte los tres efectos. Sólo se permite en órdenes en diagnóstico o en reparación. Las entradas de mercancía y los ajustes por conteo físico quedan en la bitácora y forman el **kardex** de cada refacción.

### 3.3 Caja y corte (DEV-01-2026)

* Cada movimiento es dinero **real** que entra o sale; no se edita ni se borra (se corrige con un movimiento inverso).
* **Anticipo:** si la orden aún no tiene total, se acepta cualquier monto; si ya lo tiene, no puede exceder el saldo.
* **Abono:** no puede exceder el saldo.
* **Liquidación:** debe ser **exactamente** el saldo pendiente (total − pagado). Si alguien intenta cobrar el total completo, la BD lo rechaza indicando el saldo correcto.
* **Devolución:** egreso ligado a la orden; no puede exceder lo pagado.
* El corte del día suma los movimientos con fecha de ese día: el anticipo cuenta el día en que entró y la liquidación sólo aporta el saldo restante. **Resultado: ningún anticipo se cuenta dos veces.**

### 3.4 Bitácora de auditoría

Los triggers registran automáticamente en `historial_operaciones` el usuario, la acción, la tabla, el registro y el detalle (JSON). El backend indica el usuario en cada transacción con `SET @usuario_actual_id = ?` (función `transaccion()`). La bitácora es de sólo lectura.

Acciones registradas: `ALTA_USUARIO`, `CAMBIO_ROL`, `ACTIVAR_USUARIO`, `DESACTIVAR_USUARIO`, `CAMBIO_PASSWORD`, `LOGIN`, `LOGIN_FALLIDO`, `LOGOUT`, `ALTA_CLIENTE`, `EDITAR_CLIENTE`, `ALTA_EQUIPO`, `EDITAR_EQUIPO`, `CREAR_ORDEN`, `CAMBIO_ESTATUS`, `ASIGNAR_TECNICO`, `REGISTRAR_DIAGNOSTICO`, `CAMBIO_MANO_OBRA`, `CAMBIO_FECHA_COMPROMISO`, `AGREGAR_REFACCION`, `QUITAR_REFACCION`, `ALTA_REFACCION`, `ENTRADA_REFACCION`, `AJUSTE_STOCK`, `CAMBIO_PRECIO_REFACCION`, `REGISTRAR_INGRESO`, `REGISTRAR_EGRESO`.

## 4. Base de datos

Motor InnoDB, `utf8mb4`, zona horaria de sesión `-06:00`. Convenciones: tablas en plural y minúsculas; PK `id_[entidad]`; FK `[entidad]_id`.

### 4.1 Diagrama entidad-relación (resumen)

```
clientes 1───N equipos 1───N reparaciones N───1 usuarios (técnico)
                                  │   N───1 usuarios (cajero)
                                  │
                                  ├──1───N reparacion_refacciones N───1 refacciones
                                  └──1───N movimientos N───1 usuarios
usuarios 1───N historial_operaciones
```

### 4.2 Diccionario de datos

### `usuarios`

| Campo | Tipo | Nulo | Predeterminado | Descripción |
|---|---|:-:|---|---|
| `id_usuario` | INT UNSIGNED | No | AUTO_INCREMENT |  |
| `nombre_completo` | VARCHAR(120) | No |  |  |
| `usuario` | VARCHAR(50) | No |  |  |
| `correo` | VARCHAR(120) | No |  |  |
| `password_hash` | VARCHAR(255) | No |  | bcrypt |
| `rol` | ENUM('gerente','cajero','tecnico') | No |  |  |
| `telefono` | VARCHAR(20) | Sí |  |  |
| `activo` | TINYINT(1) | No | 1 |  |
| `ultimo_acceso` | DATETIME | Sí |  |  |
| `created_at` | DATETIME | No | CURRENT_TIMESTAMP |  |
| `updated_at` | DATETIME | No | CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP |  |

**PK:** `id_usuario` · **Únicos:** `usuario`, `correo`

### `clientes`

| Campo | Tipo | Nulo | Predeterminado | Descripción |
|---|---|:-:|---|---|
| `id_cliente` | INT UNSIGNED | No | AUTO_INCREMENT |  |
| `nombre` | VARCHAR(120) | No |  |  |
| `telefono` | VARCHAR(20) | No |  |  |
| `correo` | VARCHAR(120) | Sí |  |  |
| `direccion` | VARCHAR(255) | Sí |  |  |
| `notas` | TEXT | Sí |  |  |
| `activo` | TINYINT(1) | No | 1 |  |
| `created_at` | DATETIME | No | CURRENT_TIMESTAMP |  |
| `updated_at` | DATETIME | No | CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP |  |

**PK:** `id_cliente`

### `equipos`

| Campo | Tipo | Nulo | Predeterminado | Descripción |
|---|---|:-:|---|---|
| `id_equipo` | INT UNSIGNED | No | AUTO_INCREMENT |  |
| `cliente_id` | INT UNSIGNED | No |  |  |
| `tipo_dispositivo` | ENUM('celular','tablet','laptop','computadora','consola', 'television','audio','smartwatch','otro') | No |  |  |
| `marca` | VARCHAR(60) | No |  |  |
| `modelo` | VARCHAR(80) | No |  |  |
| `numero_serie_imei` | VARCHAR(60) | No |  |  |
| `falla_reportada` | TEXT | No |  |  |
| `accesorios_incluidos` | JSON | No | (JSON_ARRAY()) |  |
| `estado_fisico_ingreso` | TEXT | No |  |  |
| `color` | VARCHAR(40) | Sí |  |  |
| `created_at` | DATETIME | No | CURRENT_TIMESTAMP |  |
| `updated_at` | DATETIME | No | CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP |  |

**PK:** `id_equipo` · **FK:** `cliente_id` → `clientes.id_cliente`

### `reparaciones`

| Campo | Tipo | Nulo | Predeterminado | Descripción |
|---|---|:-:|---|---|
| `id_reparacion` | INT UNSIGNED | No | AUTO_INCREMENT |  |
| `folio` | VARCHAR(20) | No | '' | lo genera el trigger: REP-2026-000001 |
| `equipo_id` | INT UNSIGNED | No |  |  |
| `tecnico_id` | INT UNSIGNED | Sí |  | técnico responsable |
| `cajero_id` | INT UNSIGNED | No |  | quien recibió el equipo |
| `estatus` | ENUM('recibido','en_diagnostico','en_espera_autorizacion', 'en_reparacion','reparado','entregado','cancelado') | No | 'recibido' |  |
| `diagnostico` | TEXT | Sí |  |  |
| `costo_mano_obra` | DECIMAL(10,2) | No | 0.00 |  |
| `costo_refacciones` | DECIMAL(10,2) | No | 0.00 | lo mantienen los triggers |
| `total_estimado` | DECIMAL(10,2) | Sí | Calculado: costo_mano_obra + costo_refacciones |  |
| `fecha_recepcion` | DATETIME | No | CURRENT_TIMESTAMP |  |
| `fecha_compromiso` | DATE | Sí |  |  |
| `fecha_autorizacion` | DATETIME | Sí |  |  |
| `fecha_reparado` | DATETIME | Sí |  |  |
| `fecha_entrega` | DATETIME | Sí |  |  |
| `fecha_cancelacion` | DATETIME | Sí |  |  |
| `motivo_cancelacion` | VARCHAR(255) | Sí |  |  |
| `observaciones` | TEXT | Sí |  |  |
| `created_at` | DATETIME | No | CURRENT_TIMESTAMP |  |
| `updated_at` | DATETIME | No | CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP |  |

**PK:** `id_reparacion` · **Únicos:** `folio` · **FK:** `equipo_id` → `equipos.id_equipo`, `tecnico_id` → `usuarios.id_usuario`, `cajero_id` → `usuarios.id_usuario`

### `refacciones`

| Campo | Tipo | Nulo | Predeterminado | Descripción |
|---|---|:-:|---|---|
| `id_refaccion` | INT UNSIGNED | No | AUTO_INCREMENT |  |
| `sku` | VARCHAR(40) | No |  |  |
| `nombre` | VARCHAR(120) | No |  |  |
| `compatibilidad` | VARCHAR(255) | Sí |  | modelos compatibles |
| `stock_actual` | INT | No | 0 |  |
| `stock_minimo` | INT | No | 0 |  |
| `costo_compra` | DECIMAL(10,2) | No | 0.00 |  |
| `precio_publico` | DECIMAL(10,2) | No | 0.00 |  |
| `activo` | TINYINT(1) | No | 1 |  |
| `created_at` | DATETIME | No | CURRENT_TIMESTAMP |  |
| `updated_at` | DATETIME | No | CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP |  |

**PK:** `id_refaccion` · **Únicos:** `sku`

### `reparacion_refacciones`

| Campo | Tipo | Nulo | Predeterminado | Descripción |
|---|---|:-:|---|---|
| `id_reparacion_refaccion` | INT UNSIGNED | No | AUTO_INCREMENT |  |
| `reparacion_id` | INT UNSIGNED | No |  |  |
| `refaccion_id` | INT UNSIGNED | No |  |  |
| `usuario_id` | INT UNSIGNED | No |  | quién registró el consumo |
| `cantidad` | INT | No | 1 |  |
| `precio_unitario` | DECIMAL(10,2) | Sí | NULL | si viene NULL, el trigger toma precio_publico |
| `costo_unitario` | DECIMAL(10,2) | Sí | NULL | lo llena el trigger (para margen) |
| `subtotal` | DECIMAL(10,2) | Sí | Calculado: cantidad * precio_unitario |  |
| `fecha` | DATETIME | No | CURRENT_TIMESTAMP |  |

**PK:** `id_reparacion_refaccion` · **FK:** `reparacion_id` → `reparaciones.id_reparacion`, `refaccion_id` → `refacciones.id_refaccion`, `usuario_id` → `usuarios.id_usuario`

### `movimientos`

| Campo | Tipo | Nulo | Predeterminado | Descripción |
|---|---|:-:|---|---|
| `id_movimiento` | INT UNSIGNED | No | AUTO_INCREMENT |  |
| `tipo` | ENUM('ingreso','egreso') | No |  |  |
| `concepto` | ENUM( 'anticipo','abono','liquidacion','venta_mostrador','otro_ingreso', 'gasto_operativo','compra_refacciones','devolucion','otro_egreso' ) | No |  |  |
| `reparacion_id` | INT UNSIGNED | Sí |  |  |
| `usuario_id` | INT UNSIGNED | No |  | quién cobró / pagó |
| `monto` | DECIMAL(10,2) | No |  |  |
| `metodo_pago` | ENUM('efectivo','tarjeta','transferencia') | No | 'efectivo' |  |
| `referencia` | VARCHAR(80) | Sí |  | núm. de autorización, factura, etc. |
| `descripcion` | VARCHAR(255) | Sí |  |  |
| `fecha` | DATETIME | No | CURRENT_TIMESTAMP |  |

**PK:** `id_movimiento` · **FK:** `reparacion_id` → `reparaciones.id_reparacion`, `usuario_id` → `usuarios.id_usuario`

### `historial_operaciones`

| Campo | Tipo | Nulo | Predeterminado | Descripción |
|---|---|:-:|---|---|
| `id_historial_operacion` | BIGINT UNSIGNED | No | AUTO_INCREMENT |  |
| `usuario_id` | INT UNSIGNED | Sí |  | NULL = sistema / sin sesión |
| `accion` | VARCHAR(50) | No |  | p.ej. CAMBIO_ESTATUS, REGISTRAR_INGRESO |
| `tabla_afectada` | VARCHAR(50) | No |  |  |
| `registro_id` | INT UNSIGNED | Sí |  |  |
| `detalle` | JSON | Sí |  |  |
| `ip` | VARCHAR(45) | Sí |  | lo puede llenar el backend (login, etc.) |
| `fecha` | DATETIME | No | CURRENT_TIMESTAMP |  |

**PK:** `id_historial_operacion` · **FK:** `usuario_id` → `usuarios.id_usuario`

### 4.3 Vistas

| Vista | Uso |
|---|---|
| `vw_saldos_reparaciones` | Total, pagado real (ingresos − devoluciones) y saldo pendiente de cada orden |
| `vw_corte_caja_diario` | Ingresos, egresos, balance y efectivo esperado por día |
| `vw_refacciones_bajo_stock` | Refacciones activas en o por debajo del stock mínimo |
| `vw_ordenes_detalle` | Orden + cliente + equipo + técnico + cajero + saldos (listados, tickets) |

### 4.4 Triggers

| Tabla | Trigger | Función |
|---|---|---|
| `reparaciones` | `trg_reparaciones_bi` | Folio, estatus inicial, valida cajero/técnico, una orden abierta por equipo |
| `reparaciones` | `trg_reparaciones_bu` | Flujo de estados, requisitos por estado, saldo cero al entregar, sellos de fecha, bloqueo de órdenes cerradas |
| `reparaciones` | `trg_reparaciones_ai / _au` | Bitácora |
| `reparacion_refacciones` | `trg_rr_bi / _ai` | Valida y descuenta stock, suma al costo de la orden |
| `reparacion_refacciones` | `trg_rr_bd / _ad` | Regresa stock y resta del costo |
| `reparacion_refacciones` | `trg_rr_bu` | Impide editar líneas (se elimina y se registra de nuevo) |
| `movimientos` | `trg_movimientos_bi` | Reglas de anticipo, abono, liquidación y devolución |
| `movimientos` | `trg_movimientos_bu / _bd` | Movimientos inmutables |
| `historial_operaciones` | `trg_historial_bu / _bd` | Bitácora inmutable |
| `usuarios`, `clientes`, `equipos`, `refacciones` | `*_ai / *_au` | Bitácora |

## 5. API REST

Base: `/api`. Formato JSON. Errores: `{ "error": { "codigo", "mensaje", "detalles" } }`.

| Método | Ruta | Permiso | Descripción |
|---|---|---|---|
| GET | `/salud` | público | Estado del servidor y la BD |
| POST | `/auth/login` · `/auth/logout` | público / sesión | Iniciar / cerrar sesión |
| GET | `/auth/me` | sesión | Usuario y permisos |
| POST | `/auth/cambiar-password` | sesión | Cambio de contraseña propia |
| GET | `/dashboard` | sesión | Indicadores según rol |
| GET/POST/PUT | `/clientes`, `/clientes/:id` | clientes:leer / escribir | Catálogo, ficha con equipos y antecedentes |
| GET/POST/PUT | `/equipos`, `/equipos/:id` | equipos:leer / escribir | Búsqueda por IMEI y antecedentes del equipo |
| GET | `/tecnicos` | reparaciones:asignar_tecnico | Técnicos activos con carga de trabajo |
| POST | `/recepciones` | reparaciones:crear | Cliente + equipo + orden + anticipo en una transacción |
| GET | `/recepciones/:id/ticket` | leer órdenes | Datos del comprobante de recepción |
| GET | `/reparaciones`, `/reparaciones/resumen`, `/reparaciones/:id` | leer órdenes | Listado con filtros, conteos, detalle completo |
| PATCH | `/reparaciones/:id/tecnico` | asignar_tecnico | Asignar o reasignar técnico |
| PATCH | `/reparaciones/:id/diagnostico` | diagnosticar | Diagnóstico y mano de obra |
| PATCH | `/reparaciones/:id/datos` | reparaciones:crear | Fecha compromiso y observaciones |
| POST | `/reparaciones/:id/estatus` | según transición | Cambio de estado |
| POST/DELETE | `/reparaciones/:id/refacciones[/:linea]` | refacciones:consumir | Agregar / quitar refacción |
| GET/POST/PUT/PATCH | `/refacciones…` | refacciones:leer / gestionar | Catálogo, kardex, entradas, ajustes, baja |
| POST | `/caja/movimientos` | caja:cobrar / caja:egresos | Cobros y egresos |
| GET | `/caja/corte?fecha=` | caja:corte | Corte de caja del día |
| GET | `/caja/movimientos/:id/ticket` | caja | Comprobante de pago o egreso |
| GET | `/historial` | historial:leer | Bitácora filtrable |
| GET | `/reportes/operativos`, `/reportes/financieros` | reportes:* | Reportes por rango de fechas |
| GET/POST/PUT/PATCH | `/usuarios…` | usuarios:gestionar | Administración de cuentas |

## 6. Respaldo y recuperación (riesgo R05)

```bash
npm run respaldo        # crea respaldos/taller_erp_AAAA-MM-DD_HHMM.sql (conserva los últimos 30)
```

Restaurar (recrea la base completa con triggers y vistas):

```bash
mysql -u root -p --default-character-set=utf8mb4 -e "source respaldos/ARCHIVO.sql"
```

Recomendación: programar el respaldo diario con el Programador de tareas de Windows y copiar la carpeta `respaldos` a una ubicación externa (USB o nube) al menos una vez por semana.

## 7. Instalación en el equipo del taller (Windows)

1. Instalar **MySQL Server 8.0** y **Node.js 20 o superior** (LTS).
2. Copiar la carpeta del proyecto (sin `node_modules`).
3. En PowerShell, dentro de la carpeta:
   ```powershell
   mysql -u root -p --default-character-set=utf8mb4 -e "source database/schema.sql"
   npm install
   Copy-Item backend\.env.example backend\.env
   notepad backend\.env      # DB_PASSWORD, JWT_SECRET, NODE_ENV=production, datos del taller
   npm run build
   npm start                 # http://localhost:3000
   ```
4. En el `.env` del equipo del taller usar `NODE_ENV=production`, `FRONTEND_DIST=../frontend/dist` y, si se accede por la red local sin HTTPS (`http://IP:3000`), `COOKIE_SECURE=0`.
5. Desde otras computadoras de la red local: `http://IP-DEL-EQUIPO:3000` (permitir el puerto 3000 en el Firewall de Windows).
6. **Cambiar las contraseñas de los usuarios de prueba** y crear las cuentas reales desde *Usuarios*.
