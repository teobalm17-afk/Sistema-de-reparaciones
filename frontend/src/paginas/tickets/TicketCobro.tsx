import { createResource, For, Show } from 'solid-js';
import { A, useParams } from '@solidjs/router';
import { api } from '../../lib/api';
import { dinero, etiquetaConcepto, etiquetaMetodo, etiquetaSerie, etiquetaTipo, fechaHora, telefono } from '../../lib/formato';
import type { Movimiento } from '../../lib/tipos';
import { Aviso, Cargando } from '../../componentes/ui';
import { EstiloPagina, SelectorFormato, usarFormato } from '../../componentes/Impresion';

interface TicketCobroDatos {
  taller: { nombre: string; direccion: string; telefono: string };
  movimiento: Movimiento;
  orden: {
    folio: string;
    estatus: string;
    cliente_nombre: string;
    cliente_telefono: string;
    tipo_dispositivo: string;
    marca: string;
    modelo: string;
    numero_serie_imei: string;
    costo_mano_obra: number;
    costo_refacciones: number;
    total_estimado: number;
    pagado_a_la_fecha: number;
  } | null;
  refacciones: { nombre: string; cantidad: number; precio_unitario: number; subtotal: number }[];
}

/** Comprobante de pago (anticipo, abono, liquidación) o de egreso. */
export default function TicketCobro() {
  const params = useParams();
  const { formato, cambiar } = usarFormato();
  const [datos] = createResource(() => params.id, (id) => api.get<TicketCobroDatos>(`/caja/movimientos/${id}/ticket`));

  return (
    <div>
      <EstiloPagina formato={formato()} />
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Show when={datos.latest?.movimiento.reparacion_id} fallback={<A href="/caja" class="text-sm text-slate-500 hover:text-slate-800">← Caja</A>}>
          <A href={`/ordenes/${datos.latest?.movimiento.reparacion_id}`} class="boton-secundario">
            ← Volver a la orden
          </A>
        </Show>
        <div class="flex items-center gap-2">
          <SelectorFormato formato={formato()} cambiar={cambiar} />
          <button type="button" class="boton-primario" onClick={() => window.print()} disabled={!datos.latest}>
            Imprimir
          </button>
        </div>
      </div>

      <Show when={!datos.error} fallback={<Aviso tipo="error">{(datos.error as unknown as Error)?.message}</Aviso>}>
        <Show when={datos.latest} fallback={<Cargando />}>
          {(t) => {
            const m = () => t().movimiento;
            const o = () => t().orden;
            const saldo = () => (o() ? Number(o()!.total_estimado) - Number(o()!.pagado_a_la_fecha) : 0);
            return (
              <div class="rounded-xl border border-slate-200 bg-white p-6 print:border-0 print:p-0">
                <article
                  class="mx-auto text-slate-900"
                  classList={{
                    'w-[74mm] text-[11px] leading-snug': formato() === 'ticket',
                    'max-w-[150mm] text-[13px] leading-relaxed': formato() === 'carta',
                  }}
                >
                  <header class="border-b border-dashed border-slate-400 pb-2 text-center">
                    <p class="text-[1.25em] font-bold uppercase">{t().taller.nombre}</p>
                    <Show when={t().taller.direccion}>
                      <p>{t().taller.direccion}</p>
                    </Show>
                    <Show when={t().taller.telefono}>
                      <p>Tel. {t().taller.telefono}</p>
                    </Show>
                  </header>

                  <div class="border-b border-dashed border-slate-400 py-2 text-center">
                    <p class="font-semibold uppercase tracking-wide">
                      {m().tipo === 'ingreso' ? 'Comprobante de pago' : 'Comprobante de egreso'}
                    </p>
                    <p class="text-[0.9em] text-slate-600">
                      Mov. #{m().id_movimiento} · {fechaHora(m().fecha)}
                    </p>
                  </div>

                  <Show when={o()}>
                    {(ord) => (
                      <div class="border-b border-dashed border-slate-400 py-2">
                        <p>
                          <span class="text-slate-600">Orden: </span>
                          <span class="font-mono font-bold">{ord().folio}</span>
                        </p>
                        <p>
                          <span class="text-slate-600">Cliente: </span>
                          {ord().cliente_nombre} · {telefono(ord().cliente_telefono)}
                        </p>
                        <p>
                          <span class="text-slate-600">Equipo: </span>
                          {etiquetaTipo(ord().tipo_dispositivo)} {ord().marca} {ord().modelo}
                        </p>
                        <p>
                          <span class="text-slate-600">{etiquetaSerie(ord().tipo_dispositivo)}: </span>
                          <span class="font-mono">{ord().numero_serie_imei}</span>
                        </p>
                      </div>
                    )}
                  </Show>

                  <Show when={o()}>
                    {(ord) => (
                      <div class="border-b border-dashed border-slate-400 py-2">
                        <p class="flex justify-between">
                          <span>Mano de obra</span>
                          <span>{dinero(ord().costo_mano_obra)}</span>
                        </p>
                        <For each={t().refacciones}>
                          {(r) => (
                            <p class="flex justify-between gap-2">
                              <span>
                                {r.cantidad} × {r.nombre}
                              </span>
                              <span class="whitespace-nowrap">{dinero(r.subtotal)}</span>
                            </p>
                          )}
                        </For>
                        <p class="mt-1 flex justify-between font-semibold">
                          <span>Total del servicio</span>
                          <span>{dinero(ord().total_estimado)}</span>
                        </p>
                      </div>
                    )}
                  </Show>

                  <div class="border-b border-dashed border-slate-400 py-2">
                    <p class="flex justify-between text-[1.15em] font-bold">
                      <span>{etiquetaConcepto(m().concepto)}</span>
                      <span>{dinero(m().monto)}</span>
                    </p>
                    <p class="flex justify-between">
                      <span class="text-slate-600">Método</span>
                      <span>
                        {etiquetaMetodo(m().metodo_pago)}
                        {m().referencia ? ` · ${m().referencia}` : ''}
                      </span>
                    </p>
                    <Show when={m().descripcion}>
                      <p class="mt-1">{m().descripcion}</p>
                    </Show>
                    <Show when={o()}>
                      {(ord) => (
                        <>
                          <p class="mt-1 flex justify-between">
                            <span class="text-slate-600">Pagado a la fecha</span>
                            <span>{dinero(ord().pagado_a_la_fecha)}</span>
                          </p>
                          <p class="flex justify-between font-semibold">
                            <span>Saldo pendiente</span>
                            <span>{dinero(Math.max(0, saldo()))}</span>
                          </p>
                        </>
                      )}
                    </Show>
                  </div>

                  <div class="py-2 text-slate-600">
                    <p>Atendió: {m().usuario}</p>
                    <Show when={m().tipo === 'ingreso'}>
                      <p class="mt-2 text-center font-medium">¡Gracias por su preferencia!</p>
                    </Show>
                  </div>
                </article>
              </div>
            );
          }}
        </Show>
      </Show>
    </div>
  );
}
