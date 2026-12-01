import { Router } from 'express';
import { z } from 'zod';
import { consultar, consultarUno, ejecutar, transaccion } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';
import { esquemaId, esquemaListado, leerJson, paginar, patronLike } from '../../utils/consultas.js';
import { esquemaEquipo } from '../clientes/clientes.esquemas.js';

export const rutasEquipos = Router();

const SELECT_EQUIPO = `
  SELECT e.id_equipo, e.cliente_id, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono,
         e.tipo_dispositivo, e.marca, e.modelo, e.numero_serie_imei, e.color,
         e.falla_reportada, e.accesorios_incluidos, e.estado_fisico_ingreso, e.created_at
    FROM equipos e
    JOIN clientes c ON c.id_cliente = e.cliente_id`;

function normalizar<T extends Record<string, unknown>>(fila: T) {
  return { ...fila, accesorios_incluidos: leerJson<string[]>(fila.accesorios_incluidos, []) };
}

/**
 * GET /api/equipos?buscar=  → búsqueda por IMEI/serie, marca, modelo o nombre del cliente.
 * Útil en mostrador para saber si un equipo ya vino antes.
 */
rutasEquipos.get('/', autorizar('equipos:leer'), async (req, res) => {
  const { buscar, pagina, limite } = esquemaListado.parse(req.query);
  const { limit, offset } = paginar(pagina, limite);

  let where = '';
  const params: unknown[] = [];
  if (buscar) {
    const patron = patronLike(buscar);
    where = `WHERE e.numero_serie_imei LIKE ? OR e.marca LIKE ? OR e.modelo LIKE ? OR c.nombre LIKE ?`;
    params.push(patronLike(buscar.toUpperCase()), patron, patron, patron);
  }

  const [total] = await consultar<{ total: number }>(
    `SELECT COUNT(*) AS total FROM equipos e JOIN clientes c ON c.id_cliente = e.cliente_id ${where}`,
    params,
  );
  const filas = await consultar<Record<string, unknown>>(
    `${SELECT_EQUIPO} ${where} ORDER BY e.created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  res.json({ datos: filas.map(normalizar), total: total?.total ?? 0, pagina, limite });
});

/** GET /api/equipos/:id → equipo + antecedentes de reparaciones de ese equipo */
rutasEquipos.get('/:id', autorizar('equipos:leer', 'antecedentes:leer'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const equipo = await consultarUno<Record<string, unknown>>(`${SELECT_EQUIPO} WHERE e.id_equipo = ?`, [id]);
  if (!equipo) throw ErrorApi.noEncontrado('El equipo');

  const ordenes = await consultar(
    `SELECT id_reparacion, folio, estatus, fecha_recepcion, fecha_entrega, diagnostico,
            total_estimado, tecnico_nombre
       FROM vw_ordenes_detalle
      WHERE id_equipo = ?
      ORDER BY fecha_recepcion DESC`,
    [id],
  );
  res.json({ equipo: normalizar(equipo), ordenes });
});

const esquemaNuevoEquipo = esquemaEquipo.extend({
  cliente_id: z.coerce.number().int().positive('Selecciona el cliente'),
});

/** POST /api/equipos  (alta de un equipo para un cliente existente) */
rutasEquipos.post('/', autorizar('equipos:escribir'), async (req, res) => {
  const d = esquemaNuevoEquipo.parse(req.body);
  const r = await transaccion(req.usuario!.id, (cx) => insertarEquipo(d.cliente_id, d, cx));
  res.status(201).json({ id_equipo: r });
});

/** PUT /api/equipos/:id */
rutasEquipos.put('/:id', autorizar('equipos:escribir'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaEquipo.parse(req.body);
  const r = await transaccion(req.usuario!.id, (cx) =>
    ejecutar(
      `UPDATE equipos
          SET tipo_dispositivo = ?, marca = ?, modelo = ?, numero_serie_imei = ?, color = ?,
              falla_reportada = ?, accesorios_incluidos = CAST(? AS JSON), estado_fisico_ingreso = ?
        WHERE id_equipo = ?`,
      [
        d.tipo_dispositivo, d.marca, d.modelo, d.numero_serie_imei, d.color,
        d.falla_reportada, JSON.stringify(d.accesorios_incluidos), d.estado_fisico_ingreso, id,
      ],
      cx,
    ),
  );
  if (r.affectedRows === 0) throw ErrorApi.noEncontrado('El equipo');
  res.json({ id_equipo: id });
});

/** Reutilizado por la recepción. Devuelve el id del equipo creado. */
export async function insertarEquipo(
  clienteId: number,
  d: z.infer<typeof esquemaEquipo>,
  cx: Parameters<typeof ejecutar>[2],
): Promise<number> {
  const r = await ejecutar(
    `INSERT INTO equipos (cliente_id, tipo_dispositivo, marca, modelo, numero_serie_imei, color,
                          falla_reportada, accesorios_incluidos, estado_fisico_ingreso)
     VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), ?)`,
    [
      clienteId, d.tipo_dispositivo, d.marca, d.modelo, d.numero_serie_imei, d.color,
      d.falla_reportada, JSON.stringify(d.accesorios_incluidos), d.estado_fisico_ingreso,
    ],
    cx,
  );
  return r.insertId;
}
