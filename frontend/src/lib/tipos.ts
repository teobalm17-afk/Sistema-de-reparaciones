export type Rol = 'gerente' | 'cajero' | 'tecnico';

/** Debe coincidir con backend/src/auth/permisos.ts */
export type Permiso =
  | 'usuarios:gestionar'
  | 'clientes:leer'
  | 'clientes:escribir'
  | 'equipos:leer'
  | 'equipos:escribir'
  | 'reparaciones:leer_todas'
  | 'reparaciones:leer_asignadas'
  | 'reparaciones:crear'
  | 'reparaciones:asignar_tecnico'
  | 'reparaciones:diagnosticar'
  | 'reparaciones:autorizar'
  | 'reparaciones:entregar'
  | 'reparaciones:cancelar'
  | 'refacciones:leer'
  | 'refacciones:gestionar'
  | 'refacciones:consumir'
  | 'caja:cobrar'
  | 'caja:corte'
  | 'caja:egresos'
  | 'antecedentes:leer'
  | 'historial:leer'
  | 'reportes:operativos'
  | 'reportes:financieros';

export interface UsuarioSesion {
  id: number;
  nombre_completo: string;
  usuario: string;
  correo: string;
  rol: Rol;
}

export interface Sesion {
  usuario: UsuarioSesion;
  permisos: Permiso[];
}

export const NOMBRE_ROL: Record<Rol, string> = {
  gerente: 'Gerente',
  cajero: 'Cajero',
  tecnico: 'Técnico',
};

// ---------------------------------------------------------------- Catálogos

export interface Listado<T> {
  datos: T[];
  total: number;
  pagina: number;
  limite: number;
}

export interface DatosCliente {
  nombre: string;
  telefono: string;
  correo: string;
  direccion: string;
  notas: string;
}

export interface ClienteResumen {
  id_cliente: number;
  nombre: string;
  telefono: string;
  correo: string | null;
  direccion: string | null;
  total_equipos: number;
  ordenes_abiertas: number;
}

export interface Cliente {
  id_cliente: number;
  nombre: string;
  telefono: string;
  correo: string | null;
  direccion: string | null;
  notas: string | null;
  created_at: string;
}

export interface DatosEquipo {
  tipo_dispositivo: string;
  marca: string;
  modelo: string;
  numero_serie_imei: string;
  color: string;
  falla_reportada: string;
  accesorios_incluidos: string[];
  estado_fisico_ingreso: string;
}

export interface Equipo extends Omit<DatosEquipo, 'color'> {
  id_equipo: number;
  color: string | null;
  created_at: string;
  orden_abierta_id?: number | null;
}

export interface OrdenResumen {
  id_reparacion: number;
  folio: string;
  estatus: string;
  fecha_recepcion: string;
  fecha_entrega: string | null;
  total_estimado: number;
  total_pagado?: number;
  saldo_pendiente?: number;
  id_equipo?: number;
  marca?: string;
  modelo?: string;
  numero_serie_imei?: string;
  tecnico_nombre: string | null;
}

export interface DetalleCliente {
  cliente: Cliente;
  equipos: Equipo[];
  ordenes: OrdenResumen[];
}

export interface Tecnico {
  id_usuario: number;
  nombre_completo: string;
  ordenes_abiertas: number;
  ordenes_vencidas: number;
}

export interface TicketRecepcion {
  taller: { nombre: string; direccion: string; telefono: string; condiciones: string };
  orden: {
    id_reparacion: number;
    folio: string;
    estatus: string;
    fecha_recepcion: string;
    fecha_compromiso: string | null;
    cliente_nombre: string;
    cliente_telefono: string;
    cliente_correo: string | null;
    tipo_dispositivo: string;
    marca: string;
    modelo: string;
    numero_serie_imei: string;
    falla_reportada: string;
    accesorios_incluidos: string[];
    estado_fisico_ingreso: string;
    tecnico_nombre: string | null;
    cajero_nombre: string;
    total_estimado: number;
    total_pagado: number;
  };
  anticipos: { id_movimiento: number; monto: number; metodo_pago: string; referencia: string | null; fecha: string }[];
}

// ---------------------------------------------------------------- Órdenes y caja

export interface OrdenLista {
  id_reparacion: number;
  folio: string;
  estatus: string;
  fecha_recepcion: string;
  fecha_compromiso: string | null;
  fecha_entrega: string | null;
  total_estimado: number;
  total_pagado: number;
  saldo_pendiente: number;
  id_cliente: number;
  cliente_nombre: string;
  cliente_telefono: string;
  id_equipo: number;
  tipo_dispositivo: string;
  marca: string;
  modelo: string;
  numero_serie_imei: string;
  tecnico_id: number | null;
  tecnico_nombre: string | null;
  vencida: number;
}

export interface OrdenCompleta extends OrdenLista {
  diagnostico: string | null;
  costo_mano_obra: number;
  costo_refacciones: number;
  cliente_correo: string | null;
  cliente_direccion: string | null;
  falla_reportada: string;
  accesorios_incluidos: string[];
  estado_fisico_ingreso: string;
  cajero_nombre: string;
  observaciones: string | null;
  motivo_cancelacion: string | null;
  fecha_autorizacion: string | null;
  fecha_reparado: string | null;
  fecha_cancelacion: string | null;
}

export interface LineaRefaccion {
  id_reparacion_refaccion: number;
  refaccion_id: number;
  sku: string;
  nombre: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  fecha: string;
  registro: string;
}

export interface Pago {
  id_movimiento: number;
  tipo: 'ingreso' | 'egreso';
  concepto: string;
  monto: number;
  metodo_pago: string;
  referencia: string | null;
  fecha: string;
  usuario: string;
}

export interface EventoBitacora {
  id_historial_operacion: number;
  accion: string;
  detalle: Record<string, unknown>;
  fecha: string;
  usuario: string | null;
}

export interface Transicion {
  a: string;
  permiso: Permiso;
  etiqueta: string;
}

export interface DetalleOrden {
  orden: OrdenCompleta;
  refacciones: LineaRefaccion[];
  pagos: Pago[];
  bitacora: EventoBitacora[];
  transiciones: Transicion[];
  puedeEditarDiagnostico: boolean;
  puedeConsumir: boolean;
}

export interface Refaccion {
  id_refaccion: number;
  sku: string;
  nombre: string;
  compatibilidad: string | null;
  stock_actual: number;
  stock_minimo: number;
  costo_compra?: number;
  precio_publico: number;
  activo: number;
  bajo_stock?: number;
}

export interface Movimiento {
  id_movimiento: number;
  tipo: 'ingreso' | 'egreso';
  concepto: string;
  monto: number;
  metodo_pago: string;
  referencia: string | null;
  descripcion: string | null;
  fecha: string;
  reparacion_id: number | null;
  folio: string | null;
  usuario: string;
  cliente_nombre: string | null;
}
