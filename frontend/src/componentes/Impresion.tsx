import { createSignal } from 'solid-js';

export type Formato = 'ticket' | 'carta';

const ESTILO: Record<Formato, string> = {
  ticket: '@page { size: 80mm 297mm; margin: 3mm; }',
  carta: '@page { size: letter; margin: 12mm; }',
};

function leer(): Formato {
  try {
    return (localStorage.getItem('formato_ticket') as Formato) || 'ticket';
  } catch {
    return 'ticket';
  }
}

/** Formato de impresión compartido por todos los comprobantes (se recuerda en este navegador). */
export function usarFormato() {
  const [formato, setFormato] = createSignal<Formato>(leer());
  const cambiar = (f: Formato) => {
    setFormato(f);
    try {
      localStorage.setItem('formato_ticket', f);
    } catch {
      /* sin almacenamiento */
    }
  };
  return { formato, cambiar };
}

export function EstiloPagina(props: { formato: Formato }) {
  return <style>{ESTILO[props.formato]}</style>;
}

export function SelectorFormato(props: { formato: Formato; cambiar: (f: Formato) => void }) {
  return (
    <div class="flex rounded-lg bg-slate-100 p-1 text-sm">
      <button
        type="button"
        class="rounded-md px-3 py-1"
        classList={{ 'bg-white font-medium shadow-sm': props.formato === 'ticket' }}
        onClick={() => props.cambiar('ticket')}
      >
        Ticket 80 mm
      </button>
      <button
        type="button"
        class="rounded-md px-3 py-1"
        classList={{ 'bg-white font-medium shadow-sm': props.formato === 'carta' }}
        onClick={() => props.cambiar('carta')}
      >
        Hoja carta
      </button>
    </div>
  );
}
