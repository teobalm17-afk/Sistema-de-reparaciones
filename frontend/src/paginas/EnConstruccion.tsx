import type { Component } from 'solid-js';

/** Marcador para los módulos que se construyen en el Paso 3. */
export function enConstruccion(titulo: string): Component {
  return () => (
    <div>
      <h1 class="text-2xl font-semibold tracking-tight">{titulo}</h1>
      <div class="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
        Este módulo se implementa en el Paso 3.
      </div>
    </div>
  );
}
