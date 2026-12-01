# Matriz de pruebas funcionales · Micro ERP

Base: datos semilla de `database/schema.sql` (usuarios `gerente`, `cajero`, `tecnico1`, `tecnico2`; contraseña `Taller2026!`).
Recomendación: volver a ejecutar `schema.sql` antes de cada ronda completa para partir de datos conocidos.

Columna **Resultado**: ☐ Cumple · ☐ No cumple (anotar observación).

## 1. Criterios de aceptación del contrato (cláusula séptima) y lista de cotejo

| # | Criterio | Cómo se prueba | Resultado esperado |
|---|---|---|---|
| A1 | Registrar clientes y asociar múltiples equipos | *Clientes* → Nuevo cliente → en su ficha, *Agregar equipo* dos veces | La ficha muestra ambos equipos |
| A2 | Folio de identificación | *Recepción* de un equipo | Se genera folio `REP-AAAA-NNNNNN` único |
| A3 | IMEI obligatorio y accesorios (SC-01) | En recepción dejar vacío el IMEI | Error "El Número de Serie / IMEI es obligatorio"; con IMEI y accesorios marcados, aparecen en el ticket |
| A4 | Ticket de recepción | Al registrar la recepción | Se abre el comprobante con folio, IMEI, falla, estado físico, accesorios, anticipo y firma |
| A5 | Asignar técnico | En la orden, elegir técnico | Queda asignado; aparece en *Mis órdenes* del técnico |
| A6 | Estados de reparación | Recorrer Recibido → … → Entregado | Cada paso se registra con fecha y usuario en el historial de la orden |
| A7 | Descuento de refacciones | Orden en diagnóstico → agregar 1 refacción | Stock baja 1; el costo de la orden sube el precio de la refacción; aparece en kardex |
| A8 | Entradas de inventario | *Inventario* → + Entrada (5 piezas) | Stock sube 5; kardex muestra la entrada |
| A9 | Ticket de cobro | Cobrar una orden | Se abre comprobante con desglose, pagado a la fecha y saldo |
| A10 | Ingresos, egresos y corte correctos | Ver sección 2 | Todos los casos cumplen |
| A11 | Sin errores críticos | Recorrido completo de las secciones 1–4 | Ninguna operación principal bloqueada |

## 2. Casos DEV-01-2026 · anticipos, abonos, liquidaciones y corte

Preparación: como *cajero*, recibir un equipo nuevo **con anticipo de $300 en efectivo**. Como *tecnico1* (asignado), diagnosticar con mano de obra **$450**, enviar a autorización; como *cajero*, marcar "Cliente autorizó"; como *tecnico1*, agregar la refacción **PAN-IP13 ($1,850)** y marcar reparado. Total de la orden = **$2,300**.

| # | Caso | Acción | Resultado esperado |
|---|---|---|---|
| C1 | Anticipo sin total | Recepción con anticipo $300 (total aún $0) | Se acepta; corte del día suma $300 |
| C2 | Liquidación por el total (error original DEV-01) | Intentar liquidación de $2,300 vía API o forzando el monto | **Rechazado**: "La liquidación … debe ser exactamente el saldo pendiente: $2,000.00" |
| C3 | Liquidación correcta | En *Cobrar*, elegir Liquidación | El monto se fija en $2,000 (saldo); se registra |
| C4 | Corte sin duplicar | *Caja → Corte* del día | Ingresos de esa orden = **$2,300** (300 + 2,000), no $2,600 |
| C5 | Abono parcial | Otra orden con total $430 y anticipo $150 → abono $100 | Se acepta; saldo queda $180 |
| C6 | Abono mayor al saldo | Abono de $500 sobre saldo $180 | **Rechazado**: "El abono excede el saldo pendiente" |
| C7 | Liquidación tras abono | Liquidación sobre la orden de C5 | Monto fijo $180; saldo queda $0 |
| C8 | Entregar con saldo | Intentar *Entregar* una orden reparada con saldo > 0 | Botón deshabilitado / BD rechaza: "No se puede entregar: saldo pendiente…" |
| C9 | Devolución de anticipo | Cancelar una orden con anticipo $200 → *Caja → Egresos → Devolución* $200 con su folio | Se registra egreso; corte: ingresos +200 (día del anticipo) y egresos +200 (día de la devolución); devolución > pagado se rechaza |
| C10 | Corte por método y efectivo esperado | Movimientos en efectivo, tarjeta y un gasto operativo en efectivo | "Efectivo esperado" = ingresos en efectivo − egresos en efectivo; tarjeta no suma al efectivo |

## 3. Permisos (riesgo R08)

| # | Caso | Resultado esperado |
|---|---|---|
| P1 | Login con contraseña incorrecta 11 veces | A partir del intento 11: "Demasiados intentos fallidos" |
| P2 | *tecnico1* abre `/usuarios` o `/caja` escribiendo la dirección | Pantalla "Sin acceso"; la API responde 403 |
| P3 | *tecnico1* abre una orden asignada a *tecnico2* (`/ordenes/ID`) | "Esta orden no está asignada a ti." |
| P4 | *gerente* desactiva a *cajero* con su sesión abierta | La siguiente acción del cajero lo regresa al login |
| P5 | *gerente* intenta desactivarse a sí mismo o quitar el último gerente | Rechazado con mensaje |
| P6 | Desactivar técnico con órdenes abiertas | "Reasigna primero sus N orden(es) abierta(s)…" |
| P7 | Bitácora | *Historial → Bitácora*: aparecen LOGIN, LOGIN_FALLIDO y cada operación con usuario y fecha |

## 4. Flujo de estados e inventario

| # | Caso | Resultado esperado |
|---|---|---|
| E1 | Iniciar diagnóstico sin técnico | "Asigna un técnico antes de iniciar el diagnóstico." |
| E2 | Enviar a autorización sin diagnóstico | "Registre el diagnóstico antes de solicitar autorización al cliente." |
| E3 | Cancelar sin motivo | El formulario exige motivo; la BD también lo valida |
| E4 | Modificar orden entregada o cancelada | "La orden … está cerrada y no puede modificarse." |
| E5 | Recibir equipo que ya tiene orden abierta | "Este equipo ya tiene una orden de reparación abierta." |
| E6 | Agregar más piezas que el stock | "Stock insuficiente de …: disponible N, solicitado M" |
| E7 | Quitar refacción de la orden | Stock regresa; costo de la orden baja; kardex muestra "Devuelta de orden" |
| E8 | Ajuste de inventario por conteo | Stock queda en el valor contado; kardex muestra ajuste con motivo |
| E9 | Alerta de bajo stock | Refacción con stock ≤ mínimo aparece en rojo, en *Inicio* y con el filtro "Sólo bajo stock" |

## 5. Respaldo (riesgo R05)

| # | Caso | Resultado esperado |
|---|---|---|
| R1 | `npm run respaldo` | Se crea `respaldos/taller_erp_….sql` |
| R2 | Restaurar en una base vacía | Se recrean tablas, triggers, vistas y datos; el sistema funciona igual |

## 6. Compatibilidad (riesgo R11)

Probar login, recepción, ticket (vista previa de impresión), cobro y corte en: ☐ Chrome · ☐ Edge · ☐ Firefox · ☐ pantalla de celular (menú lateral plegable).
