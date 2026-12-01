import { createResource, For, Show } from 'solid-js';
import { A, useParams } from '@solidjs/router';
import { api } from '../../lib/api';
import { dinero, fechaHora } from '../../lib/formato';
import type { Refaccion } from '../../lib/tipos';
import { Aviso, Cargando, Tarjeta } from '../../componentes/ui';

interface Kardex {
  refaccion: Refaccion;
  kardex: { id: number; fecha: string; usuario: string | null; tipo: 'entrada' | 'salida' | 'ajuste'; cantidad: number; referencia: string }[];
}

/** Kardex de una refacción: entradas, salidas por orden y ajustes. */
export default function DetalleRefaccion() {
  const params = useParams();
  const [datos] = createResource(() => params.id, (id) => api.get<Kardex>(`/refacciones/${id}`));

  return (
    <div>
      <A href="/inventario" class="text-sm text-slate-500 hover:text-slate-800">
        ← Inventario
      </A>
      <Show when={!datos.error} fallback={<div class="mt-4"><Aviso tipo="error">{(datos.error as unknown as Error)?.message}</Aviso></div>}>
        <Show when={datos.latest} fallback={<Cargando />}>
          {(d) => (
            <>
              <div class="mt-2">
                <p class="font-mono text-sm text-slate-500">{d().refaccion.sku}</p>
                <h1 class="text-2xl font-semibold tracking-tight">{d().refaccion.nombre}</h1>
                <Show when={d().refaccion.compatibilidad}>
                  <p class="text-sm text-slate-500">Compatible con: {d().refaccion.compatibilidad}</p>
                </Show>
              </div>

              <div class="mt-5 grid gap-3 sm:grid-cols-4">
                <div class="rounded-xl border border-slate-200 bg-white p-4">
                  <p class="text-xs uppercase tracking-wide text-slate-500">Stock actual</p>
                  <p
                    class="mt-1 text-2xl font-semibold"
                    classList={{ 'text-red-600': d().refaccion.stock_actual <= d().refaccion.stock_minimo }}
                  >
                    {d().refaccion.stock_actual}
                  </p>
                </div>
                <div class="rounded-xl border border-slate-200 bg-white p-4">
                  <p class="text-xs uppercase tracking-wide text-slate-500">Stock mínimo</p>
                  <p class="mt-1 text-2xl font-semibold">{d().refaccion.stock_minimo}</p>
                </div>
                <Show when={d().refaccion.costo_compra !== undefined}>
                  <div class="rounded-xl border border-slate-200 bg-white p-4">
                    <p class="text-xs uppercase tracking-wide text-slate-500">Costo</p>
                    <p class="mt-1 text-2xl font-semibold">{dinero(d().refaccion.costo_compra)}</p>
                  </div>
                </Show>
                <div class="rounded-xl border border-slate-200 bg-white p-4">
                  <p class="text-xs uppercase tracking-wide text-slate-500">Precio al público</p>
                  <p class="mt-1 text-2xl font-semibold">{dinero(d().refaccion.precio_publico)}</p>
                </div>
              </div>

              <Tarjeta titulo="Kardex (movimientos de inventario)" class="mt-6">
                <div class="-m-5 overflow-x-auto">
                  <table class="w-full text-left text-sm">
                    <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th class="px-5 py-2.5 font-medium">Fecha</th>
                        <th class="px-5 py-2.5 font-medium">Tipo</th>
                        <th class="px-5 py-2.5 font-medium">Referencia</th>
                        <th class="px-5 py-2.5 font-medium">Usuario</th>
                        <th class="px-5 py-2.5 text-right font-medium">Cantidad</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      <For each={d().kardex} fallback={<tr><td colspan="5" class="px-5 py-8 text-center text-slate-500">Sin movimientos.</td></tr>}>
                        {(k) => (
                          <tr>
                            <td class="px-5 py-2.5 whitespace-nowrap">{fechaHora(k.fecha)}</td>
                            <td class="px-5 py-2.5 capitalize">{k.tipo}</td>
                            <td class="px-5 py-2.5">{k.referencia}</td>
                            <td class="px-5 py-2.5">{k.usuario ?? 'Sistema'}</td>
                            <td
                              class="px-5 py-2.5 text-right font-semibold"
                              classList={{ 'text-emerald-700': k.cantidad > 0, 'text-red-600': k.cantidad < 0 }}
                            >
                              {k.cantidad > 0 ? '+' : ''}
                              {k.cantidad}
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </Tarjeta>
            </>
          )}
        </Show>
      </Show>
    </div>
  );
}
