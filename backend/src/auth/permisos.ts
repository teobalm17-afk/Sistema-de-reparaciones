/**
 * Control de acceso por rol (RBAC).
 * Fuente única de verdad: el frontend recibe la lista de permisos del usuario
 * en GET /api/auth/me y la usa para mostrar u ocultar menús y botones.
 * La validación real siempre ocurre aquí, en el backend.
 */

export const ROLES = ['gerente', 'cajero', 'tecnico'] as const;
export type Rol = (typeof ROLES)[number];

export const PERMISOS = [
  // Usuarios
  'usuarios:gestionar',
  // Clientes y equipos
  'clientes:leer',
  'clientes:escribir',
  'equipos:leer',
  'equipos:escribir',
  // Órdenes de reparación
  'reparaciones:leer_todas',
  'reparaciones:leer_asignadas',
  'reparaciones:crear',
  'reparaciones:asignar_tecnico',
  'reparaciones:diagnosticar',      // diagnóstico + mano de obra + avanzar estados técnicos
  'reparaciones:autorizar',          // registrar autorización del cliente
  'reparaciones:entregar',
  'reparaciones:cancelar',
  // Inventario
  'refacciones:leer',
  'refacciones:gestionar',           // altas, precios, ajustes de stock
  'refacciones:consumir',            // agregar/quitar refacciones de una orden
  // Caja
  'caja:cobrar',                     // anticipos, abonos, liquidaciones
  'caja:corte',
  'caja:egresos',                    // gastos pagados desde caja, devoluciones
  // Antecedentes, auditoría y reportes
  'antecedentes:leer',               // historial de reparaciones por cliente/equipo
  'historial:leer',                  // bitácora de auditoría
  'reportes:operativos',             // órdenes por estado, productividad, refacciones usadas
  'reportes:financieros',            // ingresos vs egresos, balance por periodo
] as const;

export type Permiso = (typeof PERMISOS)[number];

export const PERMISOS_POR_ROL: Record<Rol, readonly Permiso[]> = {
  // Gerente: acceso total
  gerente: PERMISOS,

  // Cajero: mostrador, órdenes, cobros, egresos de caja y corte
  //         (ve la parte financiera que necesita para cuadrar la caja)
  cajero: [
    'clientes:leer',
    'clientes:escribir',
    'equipos:leer',
    'equipos:escribir',
    'reparaciones:leer_todas',
    'reparaciones:crear',
    'reparaciones:asignar_tecnico',
    'reparaciones:autorizar',
    'reparaciones:entregar',
    'reparaciones:cancelar',
    'refacciones:leer',
    'caja:cobrar',
    'caja:corte',
    'caja:egresos',
    'antecedentes:leer',
    'reportes:operativos',
    'reportes:financieros',
  ],

  // Técnico: sólo sus órdenes asignadas, diagnóstico y consumo de refacciones
  tecnico: [
    'equipos:leer',
    'reparaciones:leer_asignadas',
    'reparaciones:diagnosticar',
    'refacciones:leer',
    'refacciones:consumir',
    'antecedentes:leer',
  ],
};

export function permisosDe(rol: Rol): readonly Permiso[] {
  return PERMISOS_POR_ROL[rol] ?? [];
}

export function tienePermiso(rol: Rol, ...requeridos: Permiso[]): boolean {
  const propios = permisosDe(rol);
  return requeridos.some((p) => propios.includes(p));
}
