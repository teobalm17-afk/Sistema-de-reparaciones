import { Router } from 'express';
import { z } from 'zod';
import { consultar } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';

export const rutasReportes = Router();

const esquemaRango = z
  .object({
    desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inicial inválida'),
    hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha final inválida'),
  })
  .refine((r) => r.desde <= r.hasta, { message: 'La fecha inicial debe ser anterior a la final', path: ['desde'] });

function rango(query: unknown) {
  const r = esquemaRango.parse(query);
  const dias = (Date.parse(r.hasta) - Date.parse(r.desde)) / 86_400_000;
  if (dias > 366) throw ErrorApi.invalido('El rango máximo es de un año.');
  return r;
}

/** GET /api/reportes/operativos?desde=&hasta= */
rutasReportes.get('/operativos', autorizar('reportes:operativos'), async (req, res) => {
  const { desde, hasta } = rango(req.query);
  const R = (col: string) => `${col} >= ? AND ${col} < (? + INTERVAL 1 DAY)`;

  const porEstatus = await consultar(
    `SELECT estatus, COUNT(*) AS total FROM reparaciones WHERE ${R('fecha_recepcion')} GROUP BY estatus ORDER BY total DESC`,
    [desde, hasta],
  );

  const porTipo = await consultar(
    `SELECT e.tipo_dispositivo, COUNT(*) AS total
       FROM reparaciones r JOIN equipos e ON e.id_equipo = r.equipo_id
      WHERE ${R('r.fecha_recepcion')}
      GROUP BY e.tipo_dispositivo ORDER BY total DESC`,
    [desde, hasta],
  );

  const [resumen] = await consultar(
    `SELECT
        (SELECT COUNT(*) FROM reparaciones WHERE ${R('fecha_recepcion')}) AS recibidas,
        (SELECT COUNT(*) FROM reparaciones WHERE ${R('fecha_reparado')})  AS reparadas,
        (SELECT COUNT(*) FROM reparaciones WHERE ${R('fecha_entrega')})   AS entregadas,
        (SELECT COUNT(*) FROM reparaciones WHERE ${R('fecha_cancelacion')}) AS canceladas`,
    [desde, hasta, desde, hasta, desde, hasta, desde, hasta],
  );

  // Productividad por técnico
  const productividad = await consultar(
    `SELECT u.id_usuario, u.nombre_completo AS tecnico,
            SUM(${R('r.fecha_recepcion')})                                  AS asignadas,
            SUM(${R('r.fecha_reparado')})                                   AS reparadas,
            SUM(${R('r.fecha_entrega')})                                    AS entregadas,
            COALESCE(SUM(IF(${R('r.fecha_entrega')}, r.costo_mano_obra, 0)), 0) AS mano_obra_entregada,
            ROUND(AVG(IF(${R('r.fecha_reparado')},
                         TIMESTAMPDIFF(HOUR, r.fecha_recepcion, r.fecha_reparado), NULL)), 1) AS horas_promedio,
            SUM(r.estatus NOT IN ('reparado','entregado','cancelado'))       AS en_curso
       FROM usuarios u
       LEFT JOIN reparaciones r ON r.tecnico_id = u.id_usuario
      WHERE u.rol = 'tecnico'
      GROUP BY u.id_usuario, u.nombre_completo
      ORDER BY reparadas DESC, entregadas DESC`,
    [desde, hasta, desde, hasta, desde, hasta, desde, hasta, desde, hasta],
  );

  // Refacciones más usadas
  const refacciones = await consultar(
    `SELECT f.id_refaccion, f.sku, f.nombre,
            SUM(rr.cantidad) AS cantidad, SUM(rr.subtotal) AS importe, COUNT(DISTINCT rr.reparacion_id) AS ordenes
       FROM reparacion_refacciones rr JOIN refacciones f ON f.id_refaccion = rr.refaccion_id
      WHERE ${R('rr.fecha')}
      GROUP BY f.id_refaccion, f.sku, f.nombre
      ORDER BY cantidad DESC, importe DESC
      LIMIT 10`,
    [desde, hasta],
  );

  res.json({ desde, hasta, resumen, porEstatus, porTipo, productividad, refacciones });
});

/** GET /api/reportes/financieros?desde=&hasta= → ingresos vs egresos */
rutasReportes.get('/financieros', autorizar('reportes:financieros'), async (req, res) => {
  const { desde, hasta } = rango(req.query);
  const W = 'fecha >= ? AND fecha < (? + INTERVAL 1 DAY)';

  const porDia = await consultar(
    `SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS dia,
            SUM(IF(tipo='ingreso', monto, 0)) AS ingresos,
            SUM(IF(tipo='egreso',  monto, 0)) AS egresos,
            SUM(IF(tipo='ingreso', monto, -monto)) AS balance
       FROM movimientos WHERE ${W}
      GROUP BY dia ORDER BY dia`,
    [desde, hasta],
  );

  const [totales] = await consultar(
    `SELECT COALESCE(SUM(IF(tipo='ingreso', monto, 0)), 0) AS ingresos,
            COALESCE(SUM(IF(tipo='egreso',  monto, 0)), 0) AS egresos,
            COALESCE(SUM(IF(tipo='ingreso', monto, -monto)), 0) AS balance
       FROM movimientos WHERE ${W}`,
    [desde, hasta],
  );

  const porConcepto = await consultar(
    `SELECT tipo, concepto, COUNT(*) AS cantidad, SUM(monto) AS total
       FROM movimientos WHERE ${W}
      GROUP BY tipo, concepto ORDER BY tipo DESC, total DESC`,
    [desde, hasta],
  );

  const porMetodo = await consultar(
    `SELECT metodo_pago, SUM(IF(tipo='ingreso', monto, 0)) AS ingresos, SUM(IF(tipo='egreso', monto, 0)) AS egresos
       FROM movimientos WHERE ${W} GROUP BY metodo_pago`,
    [desde, hasta],
  );

  // Margen de refacciones usadas en el periodo (precio cobrado − costo)
  const [margen] = await consultar(
    `SELECT COALESCE(SUM(rr.cantidad * rr.precio_unitario), 0) AS venta_refacciones,
            COALESCE(SUM(rr.cantidad * COALESCE(rr.costo_unitario, 0)), 0) AS costo_refacciones
       FROM reparacion_refacciones rr WHERE rr.fecha >= ? AND rr.fecha < (? + INTERVAL 1 DAY)`,
    [desde, hasta],
  );

  const [porCobrar] = await consultar(
    `SELECT COALESCE(SUM(saldo_pendiente), 0) AS total, COUNT(*) AS ordenes
       FROM vw_saldos_reparaciones
      WHERE estatus NOT IN ('entregado','cancelado') AND saldo_pendiente > 0`,
  );

  res.json({ desde, hasta, totales, porDia, porConcepto, porMetodo, margen, porCobrar });
});
