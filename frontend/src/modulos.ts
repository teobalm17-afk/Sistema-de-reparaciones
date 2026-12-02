import type { Component } from 'solid-js';
import type { Permiso } from './lib/tipos';
import Inicio from './paginas/Inicio';
import Clientes from './paginas/clientes/Clientes';
import DetalleCliente from './paginas/clientes/DetalleCliente';
import Recepcion from './paginas/recepcion/Recepcion';
import Ordenes from './paginas/ordenes/Ordenes';
import DetalleOrden from './paginas/ordenes/DetalleOrden';
import Caja from './paginas/caja/Caja';
import Inventario from './paginas/inventario/Inventario';
import DetalleRefaccion from './paginas/inventario/DetalleRefaccion';
import Historial from './paginas/historial/Historial';
import Reportes from './paginas/reportes/Reportes';
import Usuarios from './paginas/usuarios/Usuarios';
import TicketRecepcion from './paginas/tickets/TicketRecepcion';
import TicketCobro from './paginas/tickets/TicketCobro';

/**
 * Registro único de módulos: de aquí salen las rutas Y el menú lateral.
 * Un módulo se muestra/abre si el usuario tiene AL MENOS UNO de sus permisos
 * (lista vacía = visible para cualquier usuario autenticado).
 * enMenu: false → ruta accesible pero sin entrada en el menú (detalles, tickets).
 */
export interface Modulo {
  ruta: string;
  etiqueta: string;
  descripcion: string;
  permisos: Permiso[];
  componente: Component;
  enMenu?: boolean;
}

const LEER_ORDENES: Permiso[] = ['reparaciones:leer_todas', 'reparaciones:leer_asignadas'];

export const MODULOS: Modulo[] = [
  { ruta: '/', etiqueta: 'Inicio', descripcion: 'Indicadores del día', permisos: [], componente: Inicio },
  {
    ruta: '/recepcion',
    etiqueta: 'Recepción',
    descripcion: 'Recibir un equipo y generar su comprobante',
    permisos: ['reparaciones:crear'],
    componente: Recepcion,
  },
  {
    ruta: '/ordenes',
    etiqueta: 'Órdenes de reparación',
    descripcion: 'Seguimiento, diagnóstico, refacciones y entrega',
    permisos: LEER_ORDENES,
    componente: Ordenes,
  },
  { ruta: '/ordenes/:id', etiqueta: 'Orden', descripcion: '', permisos: LEER_ORDENES, componente: DetalleOrden, enMenu: false },
  {
    ruta: '/ordenes/:id/ticket-recepcion',
    etiqueta: 'Comprobante de recepción',
    descripcion: '',
    permisos: LEER_ORDENES,
    componente: TicketRecepcion,
    enMenu: false,
  },
  {
    ruta: '/clientes',
    etiqueta: 'Clientes y equipos',
    descripcion: 'Catálogo de clientes, sus dispositivos y antecedentes',
    permisos: ['clientes:leer'],
    componente: Clientes,
  },
  { ruta: '/clientes/:id', etiqueta: 'Cliente', descripcion: '', permisos: ['clientes:leer'], componente: DetalleCliente, enMenu: false },
  {
    ruta: '/caja',
    etiqueta: 'Caja',
    descripcion: 'Cobros, egresos y corte del día',
    permisos: ['caja:cobrar', 'caja:egresos', 'caja:corte'],
    componente: Caja,
  },
  {
    ruta: '/caja/ticket/:id',
    etiqueta: 'Comprobante de pago',
    descripcion: '',
    permisos: ['caja:cobrar', 'caja:egresos', 'caja:corte'],
    componente: TicketCobro,
    enMenu: false,
  },
  {
    ruta: '/inventario',
    etiqueta: 'Inventario',
    descripcion: 'Refacciones, entradas, stock y alertas',
    permisos: ['refacciones:leer'],
    componente: Inventario,
  },
  {
    ruta: '/inventario/:id',
    etiqueta: 'Refacción',
    descripcion: '',
    permisos: ['refacciones:leer'],
    componente: DetalleRefaccion,
    enMenu: false,
  },
  {
    ruta: '/historial',
    etiqueta: 'Historial',
    descripcion: 'Antecedentes de equipos y bitácora de operaciones',
    permisos: ['antecedentes:leer', 'historial:leer'],
    componente: Historial,
  },
  {
    ruta: '/reportes',
    etiqueta: 'Reportes',
    descripcion: 'Productividad, refacciones e ingresos vs. egresos',
    permisos: ['reportes:operativos', 'reportes:financieros'],
    componente: Reportes,
  },
  {
    ruta: '/usuarios',
    etiqueta: 'Usuarios',
    descripcion: 'Cuentas, roles y accesos',
    permisos: ['usuarios:gestionar'],
    componente: Usuarios,
  },
];

/**
 * Cómo se agrupan los módulos en el menú superior (el orden de aquí es el orden del menú).
 * Un grupo con un solo módulo visible se muestra como enlace directo, sin desplegable.
 */
export const ORDEN_GRUPOS = ['Inicio', 'Servicio', 'Clientes', 'Caja e inventario', 'Reportes', 'Administración'] as const;

export const MENU_META: Record<string, { grupo: (typeof ORDEN_GRUPOS)[number]; icono: string }> = {
  '/': { grupo: 'Inicio', icono: 'inicio' },
  '/recepcion': { grupo: 'Servicio', icono: 'recepcion' },
  '/ordenes': { grupo: 'Servicio', icono: 'ordenes' },
  '/historial': { grupo: 'Servicio', icono: 'historial' },
  '/clientes': { grupo: 'Clientes', icono: 'clientes' },
  '/caja': { grupo: 'Caja e inventario', icono: 'caja' },
  '/inventario': { grupo: 'Caja e inventario', icono: 'inventario' },
  '/reportes': { grupo: 'Reportes', icono: 'reportes' },
  '/usuarios': { grupo: 'Administración', icono: 'usuarios' },
};
