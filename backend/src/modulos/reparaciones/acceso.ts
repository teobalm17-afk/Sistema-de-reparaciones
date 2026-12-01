import { consultarUno, type Ejecutor } from '../../db/pool.js';
import { ErrorApi } from '../../middleware/errores.js';
import { tienePermiso, type Permiso } from '../../auth/permisos.js';
import type { UsuarioSesion } from '../../tipos/sesion.js';

export type Estatus =
  | 'recibido'
  | 'en_diagnostico'
  | 'en_espera_autorizacion'
  | 'en_reparacion'
  | 'reparado'
  | 'entregado'
  | 'cancelado';

export interface FilaOrden {
  id_reparacion: number;
  folio: string;
  estatus: Estatus;
  tecnico_id: number | null;
  equipo_id: number;
  costo_mano_obra: number;
  costo_refacciones: number;
}

/**
 * Carga una orden y verifica que el usuario pueda verla:
 * quien tiene reparaciones:leer_todas ve todas; el técnico sólo las asignadas a él.
 */
export async function ordenAutorizada(id: number, u: UsuarioSesion, cx?: Ejecutor): Promise<FilaOrden> {
  const orden = await consultarUno<FilaOrden>(
    `SELECT id_reparacion, folio, estatus, tecnico_id, equipo_id, costo_mano_obra, costo_refacciones
       FROM reparaciones WHERE id_reparacion = ?`,
    [id],
    cx,
  );
  if (!orden) throw ErrorApi.noEncontrado('La orden');
  if (!tienePermiso(u.rol, 'reparaciones:leer_todas') && orden.tecnico_id !== u.id) {
    throw ErrorApi.prohibido('Esta orden no está asignada a ti.');
  }
  return orden;
}

/** Flujo de estados y permiso requerido para cada paso (la BD vuelve a validar la transición). */
export const TRANSICIONES: Record<Estatus, { a: Estatus; permiso: Permiso; etiqueta: string }[]> = {
  recibido: [
    { a: 'en_diagnostico', permiso: 'reparaciones:diagnosticar', etiqueta: 'Iniciar diagnóstico' },
    { a: 'cancelado', permiso: 'reparaciones:cancelar', etiqueta: 'Cancelar orden' },
  ],
  en_diagnostico: [
    { a: 'en_espera_autorizacion', permiso: 'reparaciones:diagnosticar', etiqueta: 'Enviar a autorización del cliente' },
    { a: 'cancelado', permiso: 'reparaciones:cancelar', etiqueta: 'Cancelar orden' },
  ],
  en_espera_autorizacion: [
    { a: 'en_reparacion', permiso: 'reparaciones:autorizar', etiqueta: 'Cliente autorizó · iniciar reparación' },
    { a: 'cancelado', permiso: 'reparaciones:cancelar', etiqueta: 'Cliente no autorizó · cancelar' },
  ],
  en_reparacion: [
    { a: 'reparado', permiso: 'reparaciones:diagnosticar', etiqueta: 'Marcar como reparado' },
    { a: 'cancelado', permiso: 'reparaciones:cancelar', etiqueta: 'Cancelar orden' },
  ],
  reparado: [{ a: 'entregado', permiso: 'reparaciones:entregar', etiqueta: 'Entregar al cliente' }],
  entregado: [],
  cancelado: [],
};

export function transicionesPara(estatus: Estatus, u: UsuarioSesion) {
  return TRANSICIONES[estatus].filter((t) => tienePermiso(u.rol, t.permiso));
}
