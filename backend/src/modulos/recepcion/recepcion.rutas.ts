import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { consultar, consultarUno, ejecutar, transaccion } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';
import { tienePermiso } from '../../auth/permisos.js';
import { esquemaId, leerJson } from '../../utils/consultas.js';
import { esquemaCliente, esquemaEquipo } from '../clientes/clientes.esquemas.js';
import { insertarEquipo } from '../equipos/equipos.rutas.js';

export const rutasRecepcion = Router();

const esquemaRecepcion = z
  .object({
    // Cliente existente (cliente_id) o nuevo (cliente)
    cliente_id: z.coerce.number().int().positive().optional().nullable(),
    cliente: esquemaCliente.optional().nullable(),

    // Equipo: si viene equipo_id se reutiliza y se actualizan los datos de este ingreso
    equipo_id: z.coerce.number().int().positive().optional().nullable(),
    equipo: esquemaEquipo,

    // Orden
    tecnico_id: z.coerce.number().int().positive().optional().nullable(),
    fecha_compromiso: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha compromiso inválida')
      .optional()
      .nullable()
      .transform((v) => v || null),
    observaciones: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .nullable()
      .transform((v) => v || null),

    // Anticipo opcional
    anticipo: z
      .object({
        monto: z.coerce.number().positive('El anticipo debe ser mayor a 0').max(999999),
        metodo_pago: z.enum(['efectivo', 'tarjeta', 'transferencia']).default('efectivo'),
        referencia: z
          .string()
          .trim()
          .max(80)
          .optional()
          .nullable()
          .transform((v) => v || null),
      })
      .optional()
      .nullable(),
  })
  .refine((d) => d.cliente_id || d.cliente, {
    message: 'Selecciona un cliente o captura uno nuevo',
    path: ['cliente_id'],
  });

/**
 * POST /api/recepciones
 * Recepción en mostrador en UNA transacción:
 *   cliente (nuevo o existente) → equipo (nuevo o existente) → orden de reparación → anticipo.
 * Si algo falla, no queda nada a medias.
 */
rutasRecepcion.post('/', autorizar('reparaciones:crear'), async (req, res) => {
  const d = esquemaRecepcion.parse(req.body);
  const usuarioId = req.usuario!.id;

  if (d.fecha_compromiso) {
    const hoy = await consultarUno<{ hoy: string }>('SELECT CURRENT_DATE AS hoy');
    if (hoy && d.fecha_compromiso < hoy.hoy) {
      throw ErrorApi.invalido('La fecha compromiso no puede ser anterior a hoy.', [
        { campo: 'fecha_compromiso', mensaje: 'No puede ser anterior a hoy' },
      ]);
    }
  }

  const resultado = await transaccion(usuarioId, async (cx) => {
    // 1) Cliente
    let clienteId: number;
    if (d.cliente_id) {
      const c = await consultarUno<{ activo: number }>(
        'SELECT activo FROM clientes WHERE id_cliente = ?',
        [d.cliente_id],
        cx,
      );
      if (!c) throw ErrorApi.noEncontrado('El cliente');
      clienteId = d.cliente_id;
    } else {
      const c = d.cliente!;
      const r = await ejecutar(
        'INSERT INTO clientes (nombre, telefono, correo, direccion, notas) VALUES (?, ?, ?, ?, ?)',
        [c.nombre, c.telefono, c.correo, c.direccion, c.notas],
        cx,
      );
      clienteId = r.insertId;
    }

    // 2) Equipo
    const e = d.equipo;
    let equipoId: number;
    if (d.equipo_id) {
      const existente = await consultarUno<{ cliente_id: number }>(
        'SELECT cliente_id FROM equipos WHERE id_equipo = ?',
        [d.equipo_id],
        cx,
      );
      if (!existente) throw ErrorApi.noEncontrado('El equipo');
      if (existente.cliente_id !== clienteId) {
        throw ErrorApi.invalido('El equipo seleccionado no pertenece a este cliente.');
      }
      // Datos de este nuevo ingreso (la versión anterior queda en el historial de operaciones)
      await ejecutar(
        `UPDATE equipos
            SET tipo_dispositivo = ?, marca = ?, modelo = ?, numero_serie_imei = ?, color = ?,
                falla_reportada = ?, accesorios_incluidos = CAST(? AS JSON), estado_fisico_ingreso = ?
          WHERE id_equipo = ?`,
        [
          e.tipo_dispositivo, e.marca, e.modelo, e.numero_serie_imei, e.color,
          e.falla_reportada, JSON.stringify(e.accesorios_incluidos), e.estado_fisico_ingreso, d.equipo_id,
        ],
        cx,
      );
      equipoId = d.equipo_id;
    } else {
      equipoId = await insertarEquipo(clienteId, e, cx);
    }

    // 3) Orden de reparación (el trigger genera el folio y valida técnico / orden abierta)
    const orden = await ejecutar(
      `INSERT INTO reparaciones (equipo_id, tecnico_id, cajero_id, fecha_compromiso, observaciones)
       VALUES (?, ?, ?, ?, ?)`,
      [equipoId, d.tecnico_id ?? null, usuarioId, d.fecha_compromiso, d.observaciones],
      cx,
    );
    const idReparacion = orden.insertId;

    // 4) Anticipo
    if (d.anticipo) {
      await ejecutar(
        `INSERT INTO movimientos (tipo, concepto, reparacion_id, usuario_id, monto, metodo_pago, referencia, descripcion)
         VALUES ('ingreso', 'anticipo', ?, ?, ?, ?, ?, 'Anticipo en recepción')`,
        [idReparacion, usuarioId, d.anticipo.monto, d.anticipo.metodo_pago, d.anticipo.referencia],
        cx,
      );
    }

    const f = await consultarUno<{ folio: string }>(
      'SELECT folio FROM reparaciones WHERE id_reparacion = ?',
      [idReparacion],
      cx,
    );
    return { id_reparacion: idReparacion, folio: f!.folio, id_cliente: clienteId, id_equipo: equipoId };
  });

  res.status(201).json(resultado);
});

/**
 * GET /api/recepciones/:id/ticket → datos para imprimir el comprobante de recepción.
 * Incluye Número de Serie / IMEI y accesorios (SC-01-2026).
 */
rutasRecepcion.get(
  '/:id/ticket',
  autorizar('reparaciones:leer_todas', 'reparaciones:leer_asignadas'),
  async (req, res) => {
    const { id } = esquemaId.parse(req.params);
    const orden = await consultarUno<Record<string, unknown>>(
      'SELECT * FROM vw_ordenes_detalle WHERE id_reparacion = ?',
      [id],
    );
    if (!orden) throw ErrorApi.noEncontrado('La orden');

    // El técnico sólo puede ver órdenes asignadas a él
    const u = req.usuario!;
    if (!tienePermiso(u.rol, 'reparaciones:leer_todas') && orden.tecnico_id !== u.id) {
      throw ErrorApi.prohibido();
    }

    const anticipos = await consultar(
      `SELECT id_movimiento, monto, metodo_pago, referencia, fecha
         FROM movimientos
        WHERE reparacion_id = ? AND concepto = 'anticipo'
        ORDER BY fecha`,
      [id],
    );

    res.json({
      taller: {
        nombre: env.TALLER_NOMBRE,
        direccion: env.TALLER_DIRECCION,
        telefono: env.TALLER_TELEFONO,
        condiciones: env.TALLER_CONDICIONES,
      },
      orden: { ...orden, accesorios_incluidos: leerJson<string[]>(orden.accesorios_incluidos, []) },
      anticipos,
    });
  },
);
