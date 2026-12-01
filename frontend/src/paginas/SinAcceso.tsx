import { A } from '@solidjs/router';

export default function SinAcceso() {
  return (
    <div class="mx-auto mt-16 max-w-md text-center">
      <p class="text-sm font-semibold text-red-600">403</p>
      <h1 class="mt-2 text-2xl font-semibold tracking-tight">Sin acceso</h1>
      <p class="mt-2 text-slate-500">Tu rol no tiene permiso para abrir este módulo.</p>
      <A href="/" class="boton-secundario mt-6">Volver al inicio</A>
    </div>
  );
}
