import { A } from '@solidjs/router';

export default function NoEncontrado() {
  return (
    <div class="mx-auto mt-16 max-w-md text-center">
      <p class="text-sm font-semibold text-marca-600">404</p>
      <h1 class="mt-2 text-2xl font-semibold tracking-tight">Página no encontrada</h1>
      <p class="mt-2 text-slate-500">La dirección no existe o cambió de lugar.</p>
      <A href="/" class="boton-secundario mt-6">Volver al inicio</A>
    </div>
  );
}
