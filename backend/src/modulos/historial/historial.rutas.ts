import { Router } from 'express';
import { z } from 'zod';
import { consultar } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { esquemaListado, leerJson, paginar, patronLike } from '../../utils/consultas.js';

export const rutasHistorial = Router();

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

/** GET /api/historial?desde=&hasta=&usuario_id=&accion=&tabla=&buscar=&pagina= (bitácora de auditoría) */
rutasHistorial.get('/', autorizar('historial:leer'), async (req, res) => {
  const f = esquemaListado
    .extend({
      desde: fecha,
      hasta: fecha,
      usuario_id: z.coerce.number().int().positive().optional(),
      accion: z.string().trim().max(50).optional(),
      tabla: z.string().trim().max(50).optional(),
      limite: z.coerce.number().int().min(1).max(200).optional().default(50),
    })
    .parse(req.query);
  const { limit, offset } = paginar(f.pagina, f.limite);

  const cond: string[] = [];
  const params: unknown[] = [];
  if (f.desde) {
    cond.push('h.fecha >= ?');
    params.push(f.desde);
  }
  if (f.hasta) {
    cond.push('h.fecha < (? + INTERVAL 1 DAY)');
    params.push(f.hasta);
  }
  if (f.usuario_id) {
    cond.push('h.usuario_id = ?');
    params.push(f.usuario_id);
  }
  if (f.accion) {
    cond.push('h.accion = ?');
    params.push(f.accion);
  }
  if (f.tabla) {
    cond.push('h.tabla_afectada = ?');
    params.push(f.tabla);
  }
  if (f.buscar) {
    cond.push('CAST(h.detalle AS CHAR) LIKE ?');
    params.push(patronLike(f.buscar));
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';

  const [total] = await consultar<{ total: number }>(
    `SELECT COUNT(*) AS total FROM historial_operaciones h ${where}`,
    params,
  );
  const datos = (
    await consultar<Record<string, unknown>>(
      `SELECT h.id_historial_operacion, h.usuario_id, u.nombre_completo AS usuario, u.rol,
              h.accion, h.tabla_afectada, h.registro_id, h.detalle, h.ip, h.fecha
         FROM historial_operaciones h
         LEFT JOIN usuarios u ON u.id_usuario = h.usuario_id
         ${where}
        ORDER BY h.fecha DESC, h.id_historial_operacion DESC
        LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    )
  ).map((h) => ({ ...h, detalle: leerJson(h.detalle, null) }));

  const acciones = await consultar<{ accion: string }>(
    'SELECT DISTINCT accion FROM historial_operaciones ORDER BY accion',
  );

  res.json({
    datos,
    total: total?.total ?? 0,
    pagina: f.pagina,
    limite: f.limite,
    acciones: acciones.map((a) => a.accion),
  });
});
