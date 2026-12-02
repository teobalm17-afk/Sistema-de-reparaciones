/** Utilidades de formato para pantallas y tickets (es-MX). */

const moneda = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export const dinero = (n: number | null | undefined) => moneda.format(Number(n ?? 0));

/** '2026-11-23 10:15:00' → '23/11/2026' */
export function fecha(valor: string | null | undefined): string {
  if (!valor) return '—';
  const [f] = valor.split(' ');
  const [a, m, d] = f.split('-');
  return d && m && a ? `${d}/${m}/${a}` : valor;
}

/** '2026-11-23 10:15:00' → '23/11/2026 10:15' */
export function fechaHora(valor: string | null | undefined): string {
  if (!valor) return '—';
  const [f, h = ''] = valor.split(' ');
  return `${fecha(f)} ${h.slice(0, 5)}`.trim();
}

/** '5512345678' → '55 1234 5678' */
export function telefono(valor: string | null | undefined): string {
  if (!valor) return '—';
  const d = valor.replace(/\D/g, '');
  if (d.length === 10) return `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}`;
  return valor;
}

/** Fecha local de hoy en formato YYYY-MM-DD (para inputs type=date). */
export function hoyISO(diasExtra = 0): string {
  const f = new Date();
  f.setDate(f.getDate() + diasExtra);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${f.getFullYear()}-${p(f.getMonth() + 1)}-${p(f.getDate())}`;
}

export const TIPOS_DISPOSITIVO = [
  { valor: 'celular', etiqueta: 'Celular' },
  { valor: 'tablet', etiqueta: 'Tablet' },
  { valor: 'laptop', etiqueta: 'Laptop' },
  { valor: 'computadora', etiqueta: 'Computadora' },
  { valor: 'consola', etiqueta: 'Consola / control' },
  { valor: 'television', etiqueta: 'Televisión' },
  { valor: 'audio', etiqueta: 'Audio' },
  { valor: 'smartwatch', etiqueta: 'Smartwatch' },
  { valor: 'otro', etiqueta: 'Otro' },
] as const;

/** Tipos de equipo que realmente traen IMEI (tienen módem celular). */
const TIPOS_CON_IMEI = ['celular', 'tablet'];

/** Etiqueta del identificador del equipo: IMEI solo donde aplica; en lo demás, número de serie. */
export function etiquetaSerie(tipo: string): string {
  if (tipo === 'celular') return 'IMEI';
  if (tipo === 'tablet') return 'Número de serie / IMEI';
  return 'Número de serie';
}

export const tieneImei = (tipo: string) => TIPOS_CON_IMEI.includes(tipo);

export const etiquetaTipo = (v: string) =>
  TIPOS_DISPOSITIVO.find((t) => t.valor === v)?.etiqueta ?? v;

export const ESTATUS: Record<string, { etiqueta: string; clase: string }> = {
  recibido: { etiqueta: 'Recibido', clase: 'bg-slate-100 text-slate-700' },
  en_diagnostico: { etiqueta: 'En diagnóstico', clase: 'bg-sky-100 text-sky-800' },
  en_espera_autorizacion: { etiqueta: 'Espera autorización', clase: 'bg-amber-100 text-amber-800' },
  en_reparacion: { etiqueta: 'En reparación', clase: 'bg-indigo-100 text-indigo-800' },
  reparado: { etiqueta: 'Reparado', clase: 'bg-emerald-100 text-emerald-800' },
  entregado: { etiqueta: 'Entregado', clase: 'bg-green-600 text-white' },
  cancelado: { etiqueta: 'Cancelado', clase: 'bg-red-100 text-red-700' },
};

export const METODOS_PAGO = [
  { valor: 'efectivo', etiqueta: 'Efectivo' },
  { valor: 'tarjeta', etiqueta: 'Tarjeta' },
  { valor: 'transferencia', etiqueta: 'Transferencia' },
] as const;

export const etiquetaMetodo = (v: string) =>
  METODOS_PAGO.find((m) => m.valor === v)?.etiqueta ?? v;

export const CONCEPTOS: Record<string, string> = {
  anticipo: 'Anticipo',
  abono: 'Abono',
  liquidacion: 'Liquidación',
  venta_mostrador: 'Venta de mostrador',
  otro_ingreso: 'Otro ingreso',
  gasto_operativo: 'Gasto operativo',
  compra_refacciones: 'Compra de refacciones',
  devolucion: 'Devolución al cliente',
  otro_egreso: 'Otro egreso',
};

export const etiquetaConcepto = (v: string) => CONCEPTOS[v] ?? v;

/** Primer y último día del mes de una fecha YYYY-MM-DD */
export function rangoMes(desplazamiento = 0): { desde: string; hasta: string } {
  const h = new Date();
  const ini = new Date(h.getFullYear(), h.getMonth() + desplazamiento, 1);
  const fin = new Date(h.getFullYear(), h.getMonth() + desplazamiento + 1, 0);
  const f = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { desde: f(ini), hasta: f(fin) };
}

export const NOMBRE_ROL_CORTO: Record<string, string> = {
  gerente: 'Gerente',
  cajero: 'Cajero',
  tecnico: 'Técnico',
};
