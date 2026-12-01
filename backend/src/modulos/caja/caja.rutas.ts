import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { consultar, consultarUno, ejecutar, transaccion } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';
import { tienePermiso } from '../../auth/permisos.js';
import { esquemaId } from '../../utils/consultas.js';

export const rutasCaja = Router();

const INGRESOS = ['anticipo', 'abono', 'liquidacion', 'venta_mostrador', 'otro_ingreso'] as const;
const EGRESOS = ['gasto_operativo', 'compra_refacciones', 'devolucion', 'otro_egreso'] as const;
const CONCEPTOS = [...INGRESOS, ...EGRESOS] as const;

const fechaISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

const esquemaMovimiento = z
  .object({
    concepto: z.enum(CONCEPTOS),
    reparacion_id: z.coerce.number().int().positive().optional().nullable(),
    monto: z.coerce
      .number()
      .positive('El monto debe ser mayor a 0')
      .max(999999)
      .transform((n) => Math.round(n * 100) / 100),
    metodo_pago: z.enum(['efectivo', 'tarjeta', 'transferencia']).default('efectivo'),
    referencia: z.string().trim().max(80).optional().nullable().transform((v) => v || null),
    descripcion: z.string().trim().max(255).optional().nullable().transform((v) => v || null),
  })
  .superRefine((d, ctx) => {
    const requiereOrden = ['anticipo', 'abono', 'liquidacion', 'devolucion'].includes(d.concepto);
    if (requiereOrden && !d.reparacion_id) {
      ctx.addIssue({ code: 'custom', path: ['reparacion_id'], message: 'Selecciona la orden de reparación' });
    }
    if ((EGRESOS as readonly string[]).includes(d.concepto) && !d.descripcion) {
      ctx.addIssue({ code: 'custom', path: ['descripcion'], message: 'Describe el egreso' });
    }
  });

/**
 * POST /api/caja/movimientos
 * Ingresos (anticipo, abono, liquidación…) requieren caja:cobrar; egresos requieren caja:egresos.
 * La BD valida que una liquidación sea EXACTAMENTE el saldo pendiente (DEV-01).
 */
rutasCaja.post('/movimientos', autorizar('caja:cobrar', 'caja:egresos'), async (req, res) => {
  const d = esquemaMovimiento.parse(req.body);
  const u = req.usuario!;
  const tipo = (INGRESOS as readonly string[]).includes(d.concepto) ? 'ingreso' : 'egreso';
  if (!tienePermiso(u.rol, tipo === 'ingreso' ? 'caja:cobrar' : 'caja:egresos')) {
    throw ErrorApi.prohibido(`Tu rol no puede registrar ${tipo}s.`);
  }

  const r = await transaccion(u.id, (cx) =>
    ejecutar(
      `INSERT INTO movimientos (tipo, concepto, reparacion_id, usuario_id, monto, metodo_pago, referencia, descripcion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [tipo, d.concepto, d.reparacion_id ?? null, u.id, d.monto, d.metodo_pago, d.referencia, d.descripcion],
      cx,
    ),
  );
  res.status(201).json({ id_movimiento: r.insertId });
});

const SELECT_MOV = `
  SELECT m.id_movimiento, m.tipo, m.concepto, m.monto, m.metodo_pago, m.referencia, m.descripcion, m.fecha,
         m.reparacion_id, r.folio, u.id_usuario AS usuario_id, u.nombre_completo AS usuario,
         c.nombre AS cliente_nombre
    FROM movimientos m
    JOIN usuarios u ON u.id_usuario = m.usuario_id
    LEFT JOIN reparaciones r ON r.id_reparacion = m.reparacion_id
    LEFT JOIN equipos e ON e.id_equipo = r.equipo_id
    LEFT JOIN clientes c ON c.id_cliente = e.cliente_id`;

/**
 * GET /api/caja/corte?fecha=AAAA-MM-DD
 * Corte del día: suma sólo dinero real recibido/pagado ese día.
 * Un anticipo cuenta el día que entró y la liquidación sólo aporta el saldo restante.
 */
rutasCaja.get('/corte', autorizar('caja:corte'), async (req, res) => {
  const { fecha } = z.object({ fecha: fechaISO.optional() }).parse(req.query);
  const dia = fecha ?? (await consultarUno<{ hoy: string }>('SELECT CURRENT_DATE AS hoy'))!.hoy;
  const rango = [dia, dia];
  const WHERE = 'm.fecha >= ? AND m.fecha < (? + INTERVAL 1 DAY)';

  const [totales] = await consultar<Record<string, number>>(
    `SELECT COALESCE(SUM(IF(m.tipo='ingreso', m.monto, 0)), 0)                         AS ingresos,
            COALESCE(SUM(IF(m.tipo='egreso',  m.monto, 0)), 0)                         AS egresos,
            COALESCE(SUM(IF(m.tipo='ingreso', m.monto, -m.monto)), 0)                  AS balance,
            COALESCE(SUM(IF(m.metodo_pago='efectivo', IF(m.tipo='ingreso', m.monto, -m.monto), 0)), 0) AS efectivo_esperado,
            COUNT(*)                                                                   AS movimientos
       FROM movimientos m WHERE ${WHERE}`,
    rango,
  );

  const porConcepto = await consultar(
    `SELECT m.tipo, m.concepto, COUNT(*) AS cantidad, SUM(m.monto) AS total
       FROM movimientos m WHERE ${WHERE}
      GROUP BY m.tipo, m.concepto ORDER BY m.tipo DESC, total DESC`,
    rango,
  );

  const porMetodo = await consultar(
    `SELECT m.metodo_pago,
            SUM(IF(m.tipo='ingreso', m.monto, 0)) AS ingresos,
            SUM(IF(m.tipo='egreso',  m.monto, 0)) AS egresos,
            SUM(IF(m.tipo='ingreso', m.monto, -m.monto)) AS neto
       FROM movimientos m WHERE ${WHERE}
      GROUP BY m.metodo_pago ORDER BY m.metodo_pago`,
    rango,
  );

  const porUsuario = await consultar(
    `SELECT u.nombre_completo AS usuario,
            SUM(IF(m.tipo='ingreso', m.monto, 0)) AS ingresos,
            SUM(IF(m.tipo='egreso',  m.monto, 0)) AS egresos,
            COUNT(*) AS movimientos
       FROM movimientos m JOIN usuarios u ON u.id_usuario = m.usuario_id
      WHERE ${WHERE}
      GROUP BY u.id_usuario, u.nombre_completo ORDER BY ingresos DESC`,
    rango,
  );

  const movimientos = await consultar(`${SELECT_MOV} WHERE ${WHERE} ORDER BY m.fecha, m.id_movimiento`, rango);

  res.json({
    fecha: dia,
    taller: { nombre: env.TALLER_NOMBRE, direccion: env.TALLER_DIRECCION, telefono: env.TALLER_TELEFONO },
    generado_por: req.usuario!.nombre_completo,
    totales,
    porConcepto,
    porMetodo,
    porUsuario,
    movimientos,
  });
});

/** GET /api/caja/movimientos/:id/ticket → comprobante de cobro (o de egreso) */
rutasCaja.get('/movimientos/:id/ticket', autorizar('caja:cobrar', 'caja:egresos', 'caja:corte'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const mov = await consultarUno<Record<string, unknown> & { reparacion_id: number | null }>(
    `${SELECT_MOV} WHERE m.id_movimiento = ?`,
    [id],
  );
  if (!mov) throw ErrorApi.noEncontrado('El movimiento');

  let orden: Record<string, unknown> | null = null;
  if (mov.reparacion_id) {
    orden = await consultarUno(
      `SELECT v.folio, v.estatus, v.cliente_nombre, v.cliente_telefono, v.tipo_dispositivo, v.marca, v.modelo,
              v.numero_serie_imei, v.costo_mano_obra, v.costo_refacciones, v.total_estimado,
              (SELECT COALESCE(SUM(CASE WHEN m2.tipo='ingreso' THEN m2.monto
                                        WHEN m2.concepto='devolucion' THEN -m2.monto ELSE 0 END), 0)
                 FROM movimientos m2
                WHERE m2.reparacion_id = v.id_reparacion AND m2.id_movimiento <= ?) AS pagado_a_la_fecha
         FROM vw_ordenes_detalle v WHERE v.id_reparacion = ?`,
      [id, mov.reparacion_id],
    );
  }

  const refacciones = mov.reparacion_id
    ? await consultar(
        `SELECT f.nombre, rr.cantidad, rr.precio_unitario, rr.subtotal
           FROM reparacion_refacciones rr JOIN refacciones f ON f.id_refaccion = rr.refaccion_id
          WHERE rr.reparacion_id = ? ORDER BY rr.fecha`,
        [mov.reparacion_id],
      )
    : [];

  res.json({
    taller: { nombre: env.TALLER_NOMBRE, direccion: env.TALLER_DIRECCION, telefono: env.TALLER_TELEFONO },
    movimiento: mov,
    orden,
    refacciones,
  });
});
