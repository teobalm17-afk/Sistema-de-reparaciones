import { Router } from 'express';
import { z } from 'zod';
import { consultar, consultarUno, ejecutar, transaccion } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';
import { tienePermiso } from '../../auth/permisos.js';
import { esquemaId, esquemaListado, leerJson, paginar, patronLike } from '../../utils/consultas.js';
import { ordenAutorizada, transicionesPara, TRANSICIONES, type Estatus } from './acceso.js';

export const rutasReparaciones = Router();

const LEER = ['reparaciones:leer_todas', 'reparaciones:leer_asignadas'] as const;

const ESTATUS = [
  'recibido',
  'en_diagnostico',
  'en_espera_autorizacion',
  'en_reparacion',
  'reparado',
  'entregado',
  'cancelado',
] as const;

const esquemaFiltro = esquemaListado.extend({
  // estatus concreto, 'abiertas' (no entregadas ni canceladas) o 'vencidas'
  estatus: z.enum([...ESTATUS, 'abiertas', 'vencidas', 'todas'] as const).optional().default('abiertas'),
  tecnico_id: z.coerce.number().int().positive().optional(),
});

/** GET /api/reparaciones?estatus=&buscar=&tecnico_id=&pagina= */
rutasReparaciones.get('/', autorizar(...LEER), async (req, res) => {
  const f = esquemaFiltro.parse(req.query);
  const u = req.usuario!;
  const { limit, offset } = paginar(f.pagina, f.limite);

  const cond: string[] = [];
  const params: unknown[] = [];

  // El técnico sólo ve sus órdenes
  if (!tienePermiso(u.rol, 'reparaciones:leer_todas')) {
    cond.push('tecnico_id = ?');
    params.push(u.id);
  } else if (f.tecnico_id) {
    cond.push('tecnico_id = ?');
    params.push(f.tecnico_id);
  }

  if (f.estatus === 'abiertas') cond.push(`estatus NOT IN ('entregado','cancelado')`);
  else if (f.estatus === 'vencidas')
    cond.push(`estatus NOT IN ('reparado','entregado','cancelado') AND fecha_compromiso < CURRENT_DATE`);
  else if (f.estatus !== 'todas') {
    cond.push('estatus = ?');
    params.push(f.estatus);
  }

  if (f.buscar) {
    const p = patronLike(f.buscar);
    cond.push(`(folio LIKE ? OR cliente_nombre LIKE ? OR numero_serie_imei LIKE ? OR marca LIKE ? OR modelo LIKE ?)`);
    params.push(patronLike(f.buscar.toUpperCase()), p, patronLike(f.buscar.toUpperCase()), p, p);
  }

  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  const [total] = await consultar<{ total: number }>(`SELECT COUNT(*) AS total FROM vw_ordenes_detalle ${where}`, params);
  const datos = await consultar(
    `SELECT id_reparacion, folio, estatus, fecha_recepcion, fecha_compromiso, fecha_entrega,
            total_estimado, total_pagado, saldo_pendiente,
            id_cliente, cliente_nombre, cliente_telefono,
            id_equipo, tipo_dispositivo, marca, modelo, numero_serie_imei,
            tecnico_id, tecnico_nombre,
            (fecha_compromiso < CURRENT_DATE AND estatus NOT IN ('reparado','entregado','cancelado')) AS vencida
       FROM vw_ordenes_detalle
       ${where}
      ORDER BY (estatus IN ('entregado','cancelado')), fecha_compromiso IS NULL, fecha_compromiso, fecha_recepcion DESC
      LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  res.json({ datos, total: total?.total ?? 0, pagina: f.pagina, limite: f.limite });
});

/** GET /api/reparaciones/resumen → conteo por estatus (para las pestañas) */
rutasReparaciones.get('/resumen', autorizar(...LEER), async (req, res) => {
  const u = req.usuario!;
  const soloMias = !tienePermiso(u.rol, 'reparaciones:leer_todas');
  const filas = await consultar<{ estatus: string; total: number }>(
    `SELECT estatus, COUNT(*) AS total FROM reparaciones ${soloMias ? 'WHERE tecnico_id = ?' : ''} GROUP BY estatus`,
    soloMias ? [u.id] : [],
  );
  const [vencidas] = await consultar<{ total: number }>(
    `SELECT COUNT(*) AS total FROM reparaciones
      WHERE estatus NOT IN ('reparado','entregado','cancelado') AND fecha_compromiso < CURRENT_DATE
      ${soloMias ? 'AND tecnico_id = ?' : ''}`,
    soloMias ? [u.id] : [],
  );
  const porEstatus = Object.fromEntries(filas.map((f) => [f.estatus, f.total]));
  const abiertas = filas
    .filter((f) => !['entregado', 'cancelado'].includes(f.estatus))
    .reduce((s, f) => s + f.total, 0);
  res.json({ porEstatus, abiertas, vencidas: vencidas?.total ?? 0 });
});

/** GET /api/reparaciones/:id → todo lo de la orden en una sola respuesta */
rutasReparaciones.get('/:id', autorizar(...LEER), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const u = req.usuario!;
  const base = await ordenAutorizada(id, u);

  const orden = await consultarUno<Record<string, unknown>>(
    `SELECT v.*, r.observaciones, r.motivo_cancelacion, r.fecha_autorizacion, r.fecha_reparado,
            r.fecha_cancelacion, c.direccion AS cliente_direccion
       FROM vw_ordenes_detalle v
       JOIN reparaciones r ON r.id_reparacion = v.id_reparacion
       JOIN clientes c ON c.id_cliente = v.id_cliente
      WHERE v.id_reparacion = ?`,
    [id],
  );

  const refacciones = await consultar(
    `SELECT rr.id_reparacion_refaccion, rr.refaccion_id, f.sku, f.nombre, rr.cantidad,
            rr.precio_unitario, rr.subtotal, rr.fecha, u.nombre_completo AS registro
       FROM reparacion_refacciones rr
       JOIN refacciones f ON f.id_refaccion = rr.refaccion_id
       JOIN usuarios u ON u.id_usuario = rr.usuario_id
      WHERE rr.reparacion_id = ?
      ORDER BY rr.fecha`,
    [id],
  );

  const pagos = tienePermiso(u.rol, 'caja:cobrar', 'caja:corte')
    ? await consultar(
        `SELECT m.id_movimiento, m.tipo, m.concepto, m.monto, m.metodo_pago, m.referencia, m.fecha,
                u.nombre_completo AS usuario
           FROM movimientos m JOIN usuarios u ON u.id_usuario = m.usuario_id
          WHERE m.reparacion_id = ?
          ORDER BY m.fecha, m.id_movimiento`,
        [id],
      )
    : [];

  const bitacora = (
    await consultar<Record<string, unknown>>(
      `SELECT h.id_historial_operacion, h.accion, h.detalle, h.fecha, u.nombre_completo AS usuario
         FROM historial_operaciones h
         LEFT JOIN usuarios u ON u.id_usuario = h.usuario_id
        WHERE (h.tabla_afectada = 'reparaciones' AND h.registro_id = ?)
           OR (h.tabla_afectada IN ('reparacion_refacciones','movimientos')
               AND JSON_EXTRACT(h.detalle, '$.reparacion_id') = ?)
        ORDER BY h.fecha, h.id_historial_operacion`,
      [id, id],
    )
  ).map((h) => ({ ...h, detalle: leerJson(h.detalle, {}) }));

  res.json({
    orden: { ...orden, accesorios_incluidos: leerJson<string[]>(orden?.accesorios_incluidos, []) },
    refacciones,
    pagos,
    bitacora,
    transiciones: transicionesPara(base.estatus, u),
    puedeEditarDiagnostico:
      tienePermiso(u.rol, 'reparaciones:diagnosticar') &&
      ['recibido', 'en_diagnostico', 'en_espera_autorizacion', 'en_reparacion'].includes(base.estatus),
    puedeConsumir:
      tienePermiso(u.rol, 'refacciones:consumir') && ['en_diagnostico', 'en_reparacion'].includes(base.estatus),
  });
});

/** PATCH /api/reparaciones/:id/tecnico  { tecnico_id } */
rutasReparaciones.patch('/:id/tecnico', autorizar('reparaciones:asignar_tecnico'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const { tecnico_id } = z
    .object({ tecnico_id: z.coerce.number().int().positive().nullable() })
    .parse(req.body);
  await transaccion(req.usuario!.id, async (cx) => {
    const o = await ordenAutorizada(id, req.usuario!, cx);
    if (tecnico_id === null && o.estatus !== 'recibido') {
      throw ErrorApi.invalido('Sólo se puede quitar el técnico de órdenes que aún no inician diagnóstico.');
    }
    await ejecutar('UPDATE reparaciones SET tecnico_id = ? WHERE id_reparacion = ?', [tecnico_id, id], cx);
  });
  res.json({ ok: true });
});

const esquemaDiagnostico = z.object({
  diagnostico: z.string().trim().max(4000).nullable().optional().transform((v) => v || null),
  costo_mano_obra: z.coerce
    .number()
    .min(0, 'No puede ser negativo')
    .max(999999)
    .transform((n) => Math.round(n * 100) / 100),
});

/** PATCH /api/reparaciones/:id/diagnostico  { diagnostico, costo_mano_obra } */
rutasReparaciones.patch('/:id/diagnostico', autorizar('reparaciones:diagnosticar'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaDiagnostico.parse(req.body);
  await transaccion(req.usuario!.id, async (cx) => {
    const o = await ordenAutorizada(id, req.usuario!, cx);
    if (!['recibido', 'en_diagnostico', 'en_espera_autorizacion', 'en_reparacion'].includes(o.estatus)) {
      throw ErrorApi.invalido('El diagnóstico ya no puede modificarse en este estado.');
    }
    await ejecutar(
      'UPDATE reparaciones SET diagnostico = ?, costo_mano_obra = ? WHERE id_reparacion = ?',
      [d.diagnostico, d.costo_mano_obra, id],
      cx,
    );
  });
  res.json({ ok: true });
});

const esquemaDatos = z.object({
  fecha_compromiso: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .transform((v) => v || null),
  observaciones: z.string().trim().max(2000).nullable().optional().transform((v) => v || null),
});

/** PATCH /api/reparaciones/:id/datos  { fecha_compromiso, observaciones }  (mostrador) */
rutasReparaciones.patch('/:id/datos', autorizar('reparaciones:crear'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaDatos.parse(req.body);
  await transaccion(req.usuario!.id, async (cx) => {
    await ordenAutorizada(id, req.usuario!, cx);
    await ejecutar(
      'UPDATE reparaciones SET fecha_compromiso = ?, observaciones = ? WHERE id_reparacion = ?',
      [d.fecha_compromiso, d.observaciones, id],
      cx,
    );
  });
  res.json({ ok: true });
});

const esquemaEstatus = z.object({
  estatus: z.enum(ESTATUS),
  motivo_cancelacion: z.string().trim().max(255).optional().nullable().transform((v) => v || null),
});

/** POST /api/reparaciones/:id/estatus  { estatus, motivo_cancelacion? } */
rutasReparaciones.post('/:id/estatus', autorizar(...LEER), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaEstatus.parse(req.body);
  const u = req.usuario!;

  await transaccion(u.id, async (cx) => {
    const o = await ordenAutorizada(id, u, cx);
    const paso = TRANSICIONES[o.estatus as Estatus].find((t) => t.a === d.estatus);
    if (!paso) throw ErrorApi.invalido(`No se puede pasar de "${o.estatus}" a "${d.estatus}".`);
    if (!tienePermiso(u.rol, paso.permiso)) throw ErrorApi.prohibido('Tu rol no puede realizar este cambio de estado.');

    // Los triggers validan: técnico asignado, diagnóstico capturado, motivo de cancelación y saldo en cero al entregar
    await ejecutar(
      `UPDATE reparaciones
          SET estatus = ?, motivo_cancelacion = COALESCE(?, motivo_cancelacion)
        WHERE id_reparacion = ?`,
      [d.estatus, d.estatus === 'cancelado' ? d.motivo_cancelacion : null, id],
      cx,
    );
  });
  res.json({ ok: true });
});

const esquemaConsumo = z.object({
  refaccion_id: z.coerce.number().int().positive('Selecciona la refacción'),
  cantidad: z.coerce.number().int().min(1, 'Cantidad mínima: 1').max(999),
});

/** POST /api/reparaciones/:id/refacciones  { refaccion_id, cantidad }  → descuenta stock y suma al costo */
rutasReparaciones.post('/:id/refacciones', autorizar('refacciones:consumir'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaConsumo.parse(req.body);
  const r = await transaccion(req.usuario!.id, async (cx) => {
    await ordenAutorizada(id, req.usuario!, cx);
    return ejecutar(
      `INSERT INTO reparacion_refacciones (reparacion_id, refaccion_id, usuario_id, cantidad) VALUES (?, ?, ?, ?)`,
      [id, d.refaccion_id, req.usuario!.id, d.cantidad],
      cx,
    );
  });
  res.status(201).json({ id_reparacion_refaccion: r.insertId });
});

/** DELETE /api/reparaciones/:id/refacciones/:linea → regresa stock y resta del costo */
rutasReparaciones.delete('/:id/refacciones/:linea', autorizar('refacciones:consumir'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const linea = z.coerce.number().int().positive().parse(req.params.linea);
  await transaccion(req.usuario!.id, async (cx) => {
    await ordenAutorizada(id, req.usuario!, cx);
    const r = await ejecutar(
      'DELETE FROM reparacion_refacciones WHERE id_reparacion_refaccion = ? AND reparacion_id = ?',
      [linea, id],
      cx,
    );
    if (r.affectedRows === 0) throw ErrorApi.noEncontrado('La refacción de la orden');
  });
  res.status(204).end();
});
