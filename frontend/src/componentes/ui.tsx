import { Show, onCleanup, onMount, type JSX, type ParentComponent } from 'solid-js';
import { Portal } from 'solid-js/web';
import { ESTATUS } from '../lib/formato';

/** Etiqueta + control + mensaje de error. */
export const Campo: ParentComponent<{ etiqueta: string; error?: string; requerido?: boolean; class?: string; ayuda?: string }> = (
  props,
) => (
  <label class={`block ${props.class ?? ''}`}>
    <span class="etiqueta">
      {props.etiqueta}
      <Show when={props.requerido}>
        <span class="text-red-600"> *</span>
      </Show>
    </span>
    {props.children}
    <Show when={props.error} fallback={<Show when={props.ayuda}><span class="mt-1 block text-xs text-slate-500">{props.ayuda}</span></Show>}>
      <span class="mt-1 block text-xs font-medium text-red-600">{props.error}</span>
    </Show>
  </label>
);

/** Tarjeta blanca con título opcional. */
export const Tarjeta: ParentComponent<{ titulo?: string; acciones?: JSX.Element; class?: string }> = (props) => (
  <section class={`rounded-xl border border-slate-200 bg-white ${props.class ?? ''}`}>
    <Show when={props.titulo || props.acciones}>
      <header class="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <h2 class="font-semibold">{props.titulo}</h2>
        {props.acciones}
      </header>
    </Show>
    <div class="p-5">{props.children}</div>
  </section>
);

export function Aviso(props: { tipo?: 'error' | 'exito' | 'info'; children: JSX.Element }) {
  const clases = {
    error: 'bg-red-50 text-red-700 ring-red-200',
    exito: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    info: 'bg-sky-50 text-sky-800 ring-sky-200',
  };
  return (
    <div role="alert" class={`rounded-lg px-4 py-3 text-sm ring-1 ${clases[props.tipo ?? 'info']}`}>
      {props.children}
    </div>
  );
}

export function InsigniaEstatus(props: { estatus: string }) {
  const e = () => ESTATUS[props.estatus] ?? { etiqueta: props.estatus, clase: 'bg-slate-100' };
  return (
    <span class={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${e().clase}`}>
      {e().etiqueta}
    </span>
  );
}

export function Cargando(props: { texto?: string }) {
  return (
    <div class="flex items-center gap-3 py-8 text-sm text-slate-500">
      <div class="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-marca-600" />
      {props.texto ?? 'Cargando…'}
    </div>
  );
}

/** Ventana modal sencilla; se cierra con Esc o clic fuera. */
export const Modal: ParentComponent<{ abierto: boolean; titulo: string; alCerrar: () => void; ancho?: string }> = (props) => {
  const alTeclear = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && props.abierto) props.alCerrar();
  };
  onMount(() => document.addEventListener('keydown', alTeclear));
  onCleanup(() => document.removeEventListener('keydown', alTeclear));

  return (
    <Show when={props.abierto}>
      <Portal>
        <div class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 sm:p-8">
          <div class="absolute inset-0" onClick={() => props.alCerrar()} />
          <div class={`relative w-full ${props.ancho ?? 'max-w-2xl'} rounded-2xl bg-white shadow-2xl`}>
            <header class="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 class="text-lg font-semibold">{props.titulo}</h2>
              <button
                type="button"
                class="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar"
                onClick={() => props.alCerrar()}
              >
                <svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </header>
            <div class="p-6">{props.children}</div>
          </div>
        </div>
      </Portal>
    </Show>
  );
};
