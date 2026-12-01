import { Router } from 'express';
import { consultar } from '../../db/pool.js';
import { tienePermiso } from '../../auth/permisos.js';

export const rutasDashboard = Router();

/**
 * GET /api/dashboard → indicadores del día según el rol.
 * El técnico ve sólo sus órdenes; caja e inventario sólo si tiene permiso.
 */
rutasDashboard.get('/', async (req, res) => {
  const u = req.usuario!;
  const verTodas = tienePermiso(u.rol, 'reparaciones:leer_todas');
  const verOrdenes = verTodas || tienePermiso(u.rol, 'reparaciones:leer_asignadas');
  const filtro = verTodas ? '' : 'AND tecnico_id = ?';
  const pFiltro = verTodas ? [] : [u.id];

  let ordenes = null;
  let proximas: unknown[] = [];
  if (verOrdenes) {
    const [o] = await consultar<Record<string, number>>(
      `SELECT
          SUM(estatus NOT IN ('entregado','cancelado'))                                  AS abiertas,
          SUM(estatus = 'recibido')                                                      AS recibidas,
          SUM(estatus = 'en_diagnostico')                                                AS en_diagnostico,
          SUM(estatus = 'en_espera_autorizacion')                                        AS en_espera_autorizacion,
          SUM(estatus = 'en_reparacion')                                                 AS en_reparacion,
          SUM(estatus = 'reparado')                                                      AS listas_entrega,
          SUM(estatus NOT IN ('reparado','entregado','cancelado') AND fecha_compromiso < CURRENT_DATE) AS vencidas,
          SUM(DATE(fecha_recepcion) = CURRENT_DATE)                                      AS recibidas_hoy,
          SUM(DATE(fecha_entrega) = CURRENT_DATE)                                        AS entregadas_hoy,
          SUM(estatus NOT IN ('entregado','cancelado') AND tecnico_id IS NULL)            AS sin_tecnico
         FROM reparaciones WHERE 1 = 1 ${filtro}`,
      pFiltro,
    );
    ordenes = Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, Number(v ?? 0)]));

    proximas = await consultar(
      `SELECT id_reparacion, folio, estatus, fecha_compromiso, cliente_nombre, marca, modelo, tecnico_nombre,
              (fecha_compromiso < CURRENT_DATE) AS vencida
         FROM vw_ordenes_detalle
        WHERE estatus NOT IN ('reparado','entregado','cancelado') ${filtro}
        ORDER BY fecha_compromiso IS NULL, fecha_compromiso, fecha_recepcion
        LIMIT 8`,
      pFiltro,
    );
  }

  let caja = null;
  if (tienePermiso(u.rol, 'caja:corte')) {
    const [c] = await consultar<Record<string, number>>(
      `SELECT COALESCE(SUM(IF(tipo='ingreso', monto, 0)), 0) AS ingresos,
              COALESCE(SUM(IF(tipo='egreso',  monto, 0)), 0) AS egresos,
              COALESCE(SUM(IF(metodo_pago='efectivo', IF(tipo='ingreso', monto, -monto), 0)), 0) AS efectivo
         FROM movimientos WHERE fecha >= CURRENT_DATE AND fecha < CURRENT_DATE + INTERVAL 1 DAY`,
    );
    const [p] = await consultar<{ por_cobrar: number }>(
      `SELECT COALESCE(SUM(saldo_pendiente), 0) AS por_cobrar
         FROM vw_saldos_reparaciones WHERE estatus = 'reparado' AND saldo_pendiente > 0`,
    );
    caja = { ...c, por_cobrar_listas: p?.por_cobrar ?? 0 };
  }

  let inventario = null;
  if (tienePermiso(u.rol, 'refacciones:leer')) {
    const bajo = await consultar(
      'SELECT id_refaccion, sku, nombre, stock_actual, stock_minimo FROM vw_refacciones_bajo_stock ORDER BY faltante DESC LIMIT 6',
    );
    const [t] = await consultar<{ total: number }>('SELECT COUNT(*) AS total FROM vw_refacciones_bajo_stock');
    inventario = { bajo_stock: t?.total ?? 0, lista: bajo };
  }

  res.json({ ordenes, proximas, caja, inventario });
});
