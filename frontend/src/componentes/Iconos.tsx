import type { Component } from 'solid-js';

/** Iconos de línea para el menú (trazos simples, heredan el color del texto). */
const FORMAS: Record<string, string> = {
  inicio: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
  recepcion: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  ordenes: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  historial: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  clientes: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/>',
  caja: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
  inventario: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
  reportes: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  usuarios: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6l8-3z"/>',
};

const Icono: Component<{ nombre: string; class?: string }> = (props) => (
  <svg
    class={props.class ?? 'h-5 w-5'}
    fill="none"
    viewBox="0 0 24 24"
    stroke-width="1.8"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    innerHTML={FORMAS[props.nombre] ?? FORMAS.inicio}
  />
);

export default Icono;
