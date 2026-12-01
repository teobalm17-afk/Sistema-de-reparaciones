import { Router } from 'express';
import { z } from 'zod';
import { consultar, consultarUno, ejecutar, transaccion } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';
import { tienePermiso } from '../../auth/permisos.js';
import { bandera, esquemaId, esquemaListado, leerJson, paginar, patronLike } from '../../utils/consultas.js';

export const rutasRefacciones = Router();

const dinero = z.coerce
  .number()
  .min(0, 'No puede ser negativo')
  .max(999999)
  .transform((n) => Math.round(n * 100) / 100);

const esquemaRefaccion = z.object({
  sku: z.string().trim().toUpperCase().min(2, 'Escribe el SKU').max(40),
  nombre: z.string().trim().min(2, 'Escribe el nombre').max(120),
  compatibilidad: z.string().trim().max(255).optional().nullable().transform((v) => v || null),
  stock_minimo: z.coerce.number().int().min(0).max(99999),
  costo_compra: dinero,
  precio_publico: dinero,
});

/** GET /api/refacciones?buscar=&bajo_stock=1&inactivas=1 */
rutasRefacciones.get('/', autorizar('refacciones:leer'), async (req, res) => {
  const f = esquemaListado
    .extend({
      bajo_stock: bandera,
      inactivas: bandera,
      con_stock: bandera,
    })
    .parse(req.query);
  const { limit, offset } = paginar(f.pagina, f.limite);

  const cond: string[] = [f.inactivas ? 'activo = 0' : 'activo = 1'];
  const params: unknown[] = [];
  if (f.bajo_stock) cond.push('stock_actual <= stock_minimo');
  if (f.con_stock) cond.push('stock_actual > 0');
  if (f.buscar) {
    const p = patronLike(f.buscar);
    cond.push('(sku LIKE ? OR nombre LIKE ? OR compatibilidad LIKE ?)');
    params.push(patronLike(f.buscar.toUpperCase()), p, p);
  }
  const where = `WHERE ${cond.join(' AND ')}`;
  const verCosto = tienePermiso(req.usuario!.rol, 'refacciones:gestionar');

  const [total] = await consultar<{ total: number }>(`SELECT COUNT(*) AS total FROM refacciones ${where}`, params);
  const datos = await consultar(
    `SELECT id_refaccion, sku, nombre, compatibilidad, stock_actual, stock_minimo,
            ${verCosto ? 'costo_compra,' : ''} precio_publico, activo,
            (stock_actual <= stock_minimo) AS bajo_stock
       FROM refacciones ${where}
      ORDER BY (stock_actual <= stock_minimo) DESC, nombre
      LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const [alertas] = await consultar<{ total: number }>('SELECT COUNT(*) AS total FROM vw_refacciones_bajo_stock');
  res.json({ datos, total: total?.total ?? 0, pagina: f.pagina, limite: f.limite, bajo_stock: alertas?.total ?? 0 });
});

/**
 * GET /api/refacciones/:id → refacción + kardex (entradas, salidas por orden, ajustes),
 * reconstruido a partir de la bitácora de operaciones.
 */
rutasRefacciones.get('/:id', autorizar('refacciones:leer'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const verCosto = tienePermiso(req.usuario!.rol, 'refacciones:gestionar');
  const refaccion = await consultarUno<Record<string, unknown>>(
    `SELECT id_refaccion, sku, nombre, compatibilidad, stock_actual, stock_minimo,
            ${verCosto ? 'costo_compra,' : ''} precio_publico, activo, created_at
       FROM refacciones WHERE id_refaccion = ?`,
    [id],
  );
  if (!refaccion) throw ErrorApi.noEncontrado('La refacción');

  const filas = await consultar<Record<string, unknown>>(
    `SELECT h.id_historial_operacion, h.accion, h.detalle, h.fecha, u.nombre_completo AS usuario
       FROM historial_operaciones h
       LEFT JOIN usuarios u ON u.id_usuario = h.usuario_id
      WHERE (h.tabla_afectada = 'refacciones' AND h.registro_id = ?
             AND h.accion IN ('ALTA_REFACCION','ENTRADA_REFACCION','AJUSTE_STOCK'))
         OR (h.tabla_afectada = 'reparacion_refacciones'
             AND h.accion IN ('AGREGAR_REFACCION','QUITAR_REFACCION')
             AND JSON_EXTRACT(h.detalle, '$.refaccion_id') = ?)
      ORDER BY h.fecha DESC, h.id_historial_operacion DESC
      LIMIT 200`,
    [id, id],
  );

  // Folios de las órdenes involucradas
  const idsOrden = [
    ...new Set(
      filas
        .map((f) => leerJson<Record<string, unknown>>(f.detalle, {}).reparacion_id)
        .filter((v): v is number => typeof v === 'number'),
    ),
  ];
  const folios = idsOrden.length
    ? Object.fromEntries(
        (
          await consultar<{ id_reparacion: number; folio: string }>(
            'SELECT id_reparacion, folio FROM reparaciones WHERE id_reparacion IN (?)',
            [idsOrden],
          )
        ).map((r) => [r.id_reparacion, r.folio]),
      )
    : {};

  const kardex = filas.map((f) => {
    const d = leerJson<Record<string, unknown>>(f.detalle, {});
    let tipo: 'entrada' | 'salida' | 'ajuste' = 'ajuste';
    let cantidad = 0;
    let referencia = '';
    switch (f.accion) {
      case 'ALTA_REFACCION':
        tipo = 'entrada';
        cantidad = Number(d.stock_inicial ?? 0);
        referencia = 'Stock inicial';
        break;
      case 'ENTRADA_REFACCION':
        tipo = 'entrada';
        cantidad = Number(d.cantidad ?? 0);
        referencia = String(d.nota ?? 'Entrada de mercancía');
        break;
      case 'AJUSTE_STOCK':
        tipo = 'ajuste';
        cantidad = Number(d.a ?? 0) - Number(d.de ?? 0);
        referencia = String(d.motivo ?? 'Ajuste manual');
        break;
      case 'AGREGAR_REFACCION':
        tipo = 'salida';
        cantidad = -Number(d.cantidad ?? 0);
        referencia = `Orden ${folios[d.reparacion_id as number] ?? d.reparacion_id}`;
        break;
      case 'QUITAR_REFACCION':
        tipo = 'entrada';
        cantidad = Number(d.cantidad ?? 0);
        referencia = `Devuelta de orden ${folios[d.reparacion_id as number] ?? d.reparacion_id}`;
        break;
    }
    return { id: f.id_historial_operacion, fecha: f.fecha, usuario: f.usuario, tipo, cantidad, referencia };
  });

  res.json({ refaccion, kardex });
});

/** POST /api/refacciones */
rutasRefacciones.post('/', autorizar('refacciones:gestionar'), async (req, res) => {
  const d = esquemaRefaccion.extend({ stock_inicial: z.coerce.number().int().min(0).max(99999).default(0) }).parse(req.body);
  const r = await transaccion(req.usuario!.id, (cx) =>
    ejecutar(
      `INSERT INTO refacciones (sku, nombre, compatibilidad, stock_actual, stock_minimo, costo_compra, precio_publico)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [d.sku, d.nombre, d.compatibilidad, d.stock_inicial, d.stock_minimo, d.costo_compra, d.precio_publico],
      cx,
    ),
  );
  res.status(201).json({ id_refaccion: r.insertId });
});

/** PUT /api/refacciones/:id  (el stock no se edita aquí: usar entradas o ajustes) */
rutasRefacciones.put('/:id', autorizar('refacciones:gestionar'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaRefaccion.parse(req.body);
  const r = await transaccion(req.usuario!.id, (cx) =>
    ejecutar(
      `UPDATE refacciones
          SET sku = ?, nombre = ?, compatibilidad = ?, stock_minimo = ?, costo_compra = ?, precio_publico = ?
        WHERE id_refaccion = ?`,
      [d.sku, d.nombre, d.compatibilidad, d.stock_minimo, d.costo_compra, d.precio_publico, id],
      cx,
    ),
  );
  if (r.affectedRows === 0) throw ErrorApi.noEncontrado('La refacción');
  res.json({ id_refaccion: id });
});

/** PATCH /api/refacciones/:id/activo  { activo } */
rutasRefacciones.patch('/:id/activo', autorizar('refacciones:gestionar'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const { activo } = z.object({ activo: z.boolean() }).parse(req.body);
  await transaccion(req.usuario!.id, (cx) =>
    ejecutar('UPDATE refacciones SET activo = ? WHERE id_refaccion = ?', [activo ? 1 : 0, id], cx),
  );
  res.json({ ok: true });
});

const esquemaEntrada = z.object({
  cantidad: z.coerce.number().int().min(1, 'Cantidad mínima: 1').max(99999),
  costo_unitario: dinero.optional().nullable(),
  actualizar_costo: z.boolean().default(true),
  registrar_egreso: z.boolean().default(false),
  metodo_pago: z.enum(['efectivo', 'tarjeta', 'transferencia']).default('efectivo'),
  nota: z.string().trim().max(200).optional().nullable().transform((v) => v || null),
});

/**
 * POST /api/refacciones/:id/entradas
 * Entrada de mercancía: suma al stock, opcionalmente actualiza el costo y registra el egreso de la compra.
 */
rutasRefacciones.post('/:id/entradas', autorizar('refacciones:gestionar'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaEntrada.parse(req.body);
  const u = req.usuario!;
  if (d.registrar_egreso && !d.costo_unitario) {
    throw ErrorApi.invalido('Indica el costo unitario para registrar el egreso de la compra.', [
      { campo: 'costo_unitario', mensaje: 'Requerido para registrar el egreso' },
    ]);
  }
  if (d.registrar_egreso && !tienePermiso(u.rol, 'caja:egresos')) throw ErrorApi.prohibido();

  await transaccion(u.id, async (cx) => {
    const ref = await consultarUno<{ sku: string; nombre: string; stock_actual: number }>(
      'SELECT sku, nombre, stock_actual FROM refacciones WHERE id_refaccion = ? FOR UPDATE',
      [id],
      cx,
    );
    if (!ref) throw ErrorApi.noEncontrado('La refacción');

    // La entrada se registra con su propio detalle; se evita el registro genérico AJUSTE_STOCK
    await cx.query('SET @_consumo_refaccion = 1');
    await ejecutar(
      `UPDATE refacciones
          SET stock_actual = stock_actual + ?,
              costo_compra = IF(? AND ? IS NOT NULL, ?, costo_compra)
        WHERE id_refaccion = ?`,
      [d.cantidad, d.actualizar_costo, d.costo_unitario ?? null, d.costo_unitario ?? null, id],
      cx,
    );
    await cx.query('SET @_consumo_refaccion = 0');

    await ejecutar(
      `INSERT INTO historial_operaciones (usuario_id, accion, tabla_afectada, registro_id, detalle)
       VALUES (?, 'ENTRADA_REFACCION', 'refacciones', ?, ?)`,
      [
        u.id,
        id,
        JSON.stringify({
          sku: ref.sku,
          cantidad: d.cantidad,
          costo_unitario: d.costo_unitario ?? null,
          stock_anterior: ref.stock_actual,
          stock_nuevo: ref.stock_actual + d.cantidad,
          nota: d.nota,
        }),
      ],
      cx,
    );

    if (d.registrar_egreso && d.costo_unitario) {
      await ejecutar(
        `INSERT INTO movimientos (tipo, concepto, usuario_id, monto, metodo_pago, descripcion)
         VALUES ('egreso', 'compra_refacciones', ?, ?, ?, ?)`,
        [
          u.id,
          Math.round(d.cantidad * d.costo_unitario * 100) / 100,
          d.metodo_pago,
          `Compra: ${d.cantidad} × ${ref.sku} ${ref.nombre}`.slice(0, 255),
        ],
        cx,
      );
    }
  });
  res.status(201).json({ ok: true });
});

/** POST /api/refacciones/:id/ajustes  { stock_nuevo, motivo }  (conteo físico, merma, etc.) */
rutasRefacciones.post('/:id/ajustes', autorizar('refacciones:gestionar'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = z
    .object({
      stock_nuevo: z.coerce.number().int().min(0).max(99999),
      motivo: z.string().trim().min(3, 'Indica el motivo del ajuste').max(200),
    })
    .parse(req.body);
  const u = req.usuario!;

  await transaccion(u.id, async (cx) => {
    const ref = await consultarUno<{ sku: string; stock_actual: number }>(
      'SELECT sku, stock_actual FROM refacciones WHERE id_refaccion = ? FOR UPDATE',
      [id],
      cx,
    );
    if (!ref) throw ErrorApi.noEncontrado('La refacción');
    if (ref.stock_actual === d.stock_nuevo) throw ErrorApi.invalido('El stock nuevo es igual al actual.');

    await cx.query('SET @_consumo_refaccion = 1');
    await ejecutar('UPDATE refacciones SET stock_actual = ? WHERE id_refaccion = ?', [d.stock_nuevo, id], cx);
    await cx.query('SET @_consumo_refaccion = 0');
    await ejecutar(
      `INSERT INTO historial_operaciones (usuario_id, accion, tabla_afectada, registro_id, detalle)
       VALUES (?, 'AJUSTE_STOCK', 'refacciones', ?, ?)`,
      [u.id, id, JSON.stringify({ sku: ref.sku, de: ref.stock_actual, a: d.stock_nuevo, motivo: d.motivo })],
      cx,
    );
  });
  res.status(201).json({ ok: true });
});
