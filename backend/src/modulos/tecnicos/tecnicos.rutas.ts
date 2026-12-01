import { Router } from 'express';
import { consultar } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';

export const rutasTecnicos = Router();

/**
 * GET /api/tecnicos → técnicos activos con su carga de trabajo actual,
 * para elegir a quién asignar una orden.
 */
rutasTecnicos.get('/', autorizar('reparaciones:asignar_tecnico', 'usuarios:gestionar'), async (_req, res) => {
  const datos = await consultar(
    `SELECT u.id_usuario, u.nombre_completo, u.telefono,
            COUNT(r.id_reparacion)                                         AS ordenes_abiertas,
            SUM(r.fecha_compromiso IS NOT NULL AND r.fecha_compromiso < CURRENT_DATE) AS ordenes_vencidas
       FROM usuarios u
       LEFT JOIN reparaciones r
              ON r.tecnico_id = u.id_usuario
             AND r.estatus NOT IN ('reparado','entregado','cancelado')
      WHERE u.rol = 'tecnico' AND u.activo = 1
      GROUP BY u.id_usuario, u.nombre_completo, u.telefono
      ORDER BY ordenes_abiertas, u.nombre_completo`,
  );
  res.json({ datos });
});
