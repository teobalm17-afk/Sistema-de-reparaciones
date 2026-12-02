import { createResource, createSignal, For, Show } from 'solid-js';
import { A, useParams, useSearchParams } from '@solidjs/router';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dinero, etiquetaMetodo, etiquetaSerie, etiquetaTipo, fecha, fechaHora, telefono } from '../../lib/formato';
import type { TicketRecepcion as Ticket } from '../../lib/tipos';
import { Aviso, Cargando } from '../../componentes/ui';

type Formato = 'ticket' | 'carta';

const ESTILO_PAGINA: Record<Formato, string> = {
  // Impresora térmica de 80 mm
  ticket: '@page { size: 80mm 297mm; margin: 3mm; }',
  // Hoja carta: copia para el cliente y copia para el taller
  carta: '@page { size: letter; margin: 12mm; }',
};

/** Comprobante de recepción imprimible (incluye IMEI y accesorios · SC-01-2026). */
export default function TicketRecepcion() {
  const params = useParams();
  const [query] = useSearchParams();
  const auth = useAuth();
  const [datos] = createResource(() => params.id, (id) => api.get<Ticket>(`/recepciones/${id}/ticket`));

  const guardado = (() => {
    try {
      return (localStorage.getItem('formato_ticket') as Formato) || 'ticket';
    } catch {
      return 'ticket' as Formato;
    }
  })();
  const [formato, setFormato] = createSignal<Formato>(guardado);
  const cambiarFormato = (f: Formato) => {
    setFormato(f);
    try {
      localStorage.setItem('formato_ticket', f);
    } catch {
      /* sin almacenamiento disponible */
    }
  };

  const totalAnticipo = () => (datos.latest?.anticipos ?? []).reduce((s, a) => s + Number(a.monto), 0);

  const Copia = (props: { t: Ticket; leyenda?: string }) => {
    const o = props.t.orden;
    const compacto = () => formato() === 'ticket';
    return (
      <article
        class="mx-auto bg-white text-slate-900"
        classList={{
          'w-[74mm] text-[11px] leading-snug': compacto(),
          'max-w-[190mm] text-[13px] leading-relaxed': !compacto(),
        }}
      >
        <header class="border-b border-dashed border-slate-400 pb-2 text-center">
          <p class="text-[1.25em] font-bold uppercase">{props.t.taller.nombre}</p>
          <Show when={props.t.taller.direccion}>
            <p>{props.t.taller.direccion}</p>
          </Show>
          <Show when={props.t.taller.telefono}>
            <p>Tel. {props.t.taller.telefono}</p>
          </Show>
        </header>

        <div class="border-b border-dashed border-slate-400 py-2 text-center">
          <p class="font-semibold uppercase tracking-wide">Comprobante de recepción</p>
          <p class="font-mono text-[1.6em] font-bold">{o.folio}</p>
          <Show when={props.leyenda}>
            <p class="text-[0.9em] uppercase text-slate-600">{props.leyenda}</p>
          </Show>
        </div>

        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-b border-dashed border-slate-400 py-2">
          <dt class="text-slate-600">Recepción:</dt>
          <dd>{fechaHora(o.fecha_recepcion)}</dd>
          <dt class="text-slate-600">Compromiso:</dt>
          <dd class="font-semibold">{o.fecha_compromiso ? fecha(o.fecha_compromiso) : 'Por confirmar'}</dd>
          <dt class="text-slate-600">Cliente:</dt>
          <dd class="font-semibold">{o.cliente_nombre}</dd>
          <dt class="text-slate-600">Teléfono:</dt>
          <dd>{telefono(o.cliente_telefono)}</dd>
        </dl>

        <div class="border-b border-dashed border-slate-400 py-2">
          <p class="font-semibold">
            {etiquetaTipo(o.tipo_dispositivo)} · {o.marca} {o.modelo}
          </p>
          <p>
            <span class="text-slate-600">{etiquetaSerie(o.tipo_dispositivo)}: </span>
            <span class="font-mono font-semibold">{o.numero_serie_imei}</span>
          </p>
          <p class="mt-1.5 text-slate-600">Falla reportada:</p>
          <p class="whitespace-pre-line">{o.falla_reportada}</p>
          <p class="mt-1.5 text-slate-600">Estado físico al ingreso:</p>
          <p class="whitespace-pre-line">{o.estado_fisico_ingreso}</p>
          <p class="mt-1.5 text-slate-600">Accesorios entregados:</p>
          <Show when={o.accesorios_incluidos.length} fallback={<p>Ninguno — el equipo se recibe sin accesorios.</p>}>
            <ul class="list-inside list-disc">
              <For each={o.accesorios_incluidos}>{(a) => <li>{a}</li>}</For>
            </ul>
          </Show>
        </div>

        <div class="border-b border-dashed border-slate-400 py-2">
          <Show when={props.t.anticipos.length} fallback={<p>Anticipo: {dinero(0)}</p>}>
            <For each={props.t.anticipos}>
              {(a) => (
                <p class="flex justify-between">
                  <span>
                    Anticipo ({etiquetaMetodo(a.metodo_pago)}
                    {a.referencia ? ` · ${a.referencia}` : ''})
                  </span>
                  <span class="font-semibold">{dinero(a.monto)}</span>
                </p>
              )}
            </For>
          </Show>
          <p class="mt-1 text-slate-600">
            El costo total se informará al cliente después del diagnóstico para su autorización.
          </p>
        </div>

        <div class="py-2 text-slate-600">
          <p>Recibió: {o.cajero_nombre}</p>
          <Show when={o.tecnico_nombre}>
            <p>Técnico asignado: {o.tecnico_nombre}</p>
          </Show>
          <p class="mt-2 text-[0.9em]">{props.t.taller.condiciones}</p>
        </div>

        <div class="pt-8 text-center">
          <div class="mx-auto w-3/4 border-t border-slate-500" />
          <p class="mt-1 text-[0.9em]">Firma de conformidad del cliente</p>
        </div>
      </article>
    );
  };

  return (
    <div>
      <style>{ESTILO_PAGINA[formato()]}</style>

      <div class="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <Show when={query.nuevo}>
            <Aviso tipo="exito">
              Orden <span class="font-mono font-semibold">{datos.latest?.orden.folio}</span> registrada
              {totalAnticipo() > 0 ? ` con anticipo de ${dinero(totalAnticipo())}` : ''}.
            </Aviso>
          </Show>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex rounded-lg bg-slate-100 p-1 text-sm">
            <button
              type="button"
              class="rounded-md px-3 py-1"
              classList={{ 'bg-white font-medium shadow-sm': formato() === 'ticket' }}
              onClick={() => cambiarFormato('ticket')}
            >
              Ticket 80 mm
            </button>
            <button
              type="button"
              class="rounded-md px-3 py-1"
              classList={{ 'bg-white font-medium shadow-sm': formato() === 'carta' }}
              onClick={() => cambiarFormato('carta')}
            >
              Hoja carta
            </button>
          </div>
          <Show when={auth.puede('reparaciones:crear')}>
            <A href="/recepcion" class="boton-secundario">
              Nueva recepción
            </A>
          </Show>
          <button type="button" class="boton-primario" onClick={() => window.print()} disabled={!datos.latest}>
            Imprimir
          </button>
        </div>
      </div>

      <Show when={!datos.error} fallback={<Aviso tipo="error">{(datos.error as unknown as Error)?.message}</Aviso>}>
        <Show when={datos.latest} fallback={<Cargando />}>
          {(t) => (
            <div class="rounded-xl border border-slate-200 bg-white p-6 print:border-0 print:p-0">
              <Show when={formato() === 'carta'} fallback={<Copia t={t()} />}>
                <Copia t={t()} leyenda="Copia del cliente" />
                <div class="my-6 border-t-2 border-dashed border-slate-300 text-center text-[11px] text-slate-400 print:my-4">
                  ✂ recortar
                </div>
                <Copia t={t()} leyenda="Copia del taller" />
              </Show>
            </div>
          )}
        </Show>
      </Show>
    </div>
  );
}
