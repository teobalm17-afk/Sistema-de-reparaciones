import { Router } from 'express';
import { consultar, consultarUno, ejecutar, transaccion } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';
import { esquemaId, esquemaListado, leerJson, paginar, patronLike } from '../../utils/consultas.js';
import { esquemaCliente } from './clientes.esquemas.js';

export const rutasClientes = Router();

/**
 * GET /api/clientes?buscar=&pagina=&limite=
 * Busca por nombre, teléfono, correo o por el Número de Serie / IMEI de alguno de sus equipos.
 */
rutasClientes.get('/', autorizar('clientes:leer'), async (req, res) => {
  const { buscar, pagina, limite } = esquemaListado.parse(req.query);
  const { limit, offset } = paginar(pagina, limite);

  const condiciones: string[] = ['c.activo = 1'];
  const params: unknown[] = [];
  if (buscar) {
    const patron = patronLike(buscar);
    const digitos = buscar.replace(/\D/g, '');
    condiciones.push(`(
        c.nombre LIKE ? OR c.correo LIKE ? ${digitos.length >= 3 ? 'OR c.telefono LIKE ?' : ''}
        OR EXISTS (SELECT 1 FROM equipos e
                    WHERE e.cliente_id = c.id_cliente AND e.numero_serie_imei LIKE ?)
      )`);
    params.push(patron, patron);
    if (digitos.length >= 3) params.push(patronLike(digitos));
    params.push(patronLike(buscar.toUpperCase()));
  }
  const where = `WHERE ${condiciones.join(' AND ')}`;

  const [total] = await consultar<{ total: number }>(
    `SELECT COUNT(*) AS total FROM clientes c ${where}`,
    params,
  );

  const datos = await consultar(
    `SELECT c.id_cliente, c.nombre, c.telefono, c.correo, c.direccion, c.created_at,
            (SELECT COUNT(*) FROM equipos e WHERE e.cliente_id = c.id_cliente) AS total_equipos,
            (SELECT COUNT(*) FROM reparaciones r
               JOIN equipos e ON e.id_equipo = r.equipo_id
              WHERE e.cliente_id = c.id_cliente
                AND r.estatus NOT IN ('entregado','cancelado'))                AS ordenes_abiertas
       FROM clientes c
       ${where}
      ORDER BY c.nombre
      LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  res.json({ datos, total: total?.total ?? 0, pagina, limite });
});

/** GET /api/clientes/:id → datos del cliente + sus equipos + antecedentes de órdenes */
rutasClientes.get('/:id', autorizar('clientes:leer'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);

  const cliente = await consultarUno(
    `SELECT id_cliente, nombre, telefono, correo, direccion, notas, activo, created_at, updated_at
       FROM clientes WHERE id_cliente = ?`,
    [id],
  );
  if (!cliente) throw ErrorApi.noEncontrado('El cliente');

  const equipos = (
    await consultar<Record<string, unknown>>(
      `SELECT e.id_equipo, e.tipo_dispositivo, e.marca, e.modelo, e.numero_serie_imei, e.color,
              e.falla_reportada, e.accesorios_incluidos, e.estado_fisico_ingreso, e.created_at,
              (SELECT r.id_reparacion FROM reparaciones r
                WHERE r.equipo_id = e.id_equipo AND r.estatus NOT IN ('entregado','cancelado')
                LIMIT 1) AS orden_abierta_id
         FROM equipos e
        WHERE e.cliente_id = ?
        ORDER BY e.created_at DESC`,
      [id],
    )
  ).map((e) => ({ ...e, accesorios_incluidos: leerJson<string[]>(e.accesorios_incluidos, []) }));

  const ordenes = await consultar(
    `SELECT id_reparacion, folio, estatus, fecha_recepcion, fecha_entrega, total_estimado,
            total_pagado, saldo_pendiente, id_equipo, marca, modelo, numero_serie_imei, tecnico_nombre
       FROM vw_ordenes_detalle
      WHERE id_cliente = ?
      ORDER BY fecha_recepcion DESC`,
    [id],
  );

  res.json({ cliente, equipos, ordenes });
});

/** POST /api/clientes */
rutasClientes.post('/', autorizar('clientes:escribir'), async (req, res) => {
  const d = esquemaCliente.parse(req.body);
  const r = await transaccion(req.usuario!.id, (cx) =>
    ejecutar(
      `INSERT INTO clientes (nombre, telefono, correo, direccion, notas) VALUES (?, ?, ?, ?, ?)`,
      [d.nombre, d.telefono, d.correo, d.direccion, d.notas],
      cx,
    ),
  );
  res.status(201).json({ id_cliente: r.insertId });
});

/** PUT /api/clientes/:id */
rutasClientes.put('/:id', autorizar('clientes:escribir'), async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaCliente.parse(req.body);
  const r = await transaccion(req.usuario!.id, (cx) =>
    ejecutar(
      `UPDATE clientes SET nombre = ?, telefono = ?, correo = ?, direccion = ?, notas = ?
        WHERE id_cliente = ?`,
      [d.nombre, d.telefono, d.correo, d.direccion, d.notas, id],
      cx,
    ),
  );
  if (r.affectedRows === 0) throw ErrorApi.noEncontrado('El cliente');
  res.json({ id_cliente: id });
});
