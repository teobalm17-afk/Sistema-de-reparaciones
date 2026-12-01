import { createResource, For, Show } from 'solid-js';
import { A } from '@solidjs/router';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dinero, fecha } from '../lib/formato';
import { Cargando, InsigniaEstatus, Tarjeta } from '../componentes/ui';

interface Dashboard {
  ordenes: Record<string, number> | null;
  proximas: {
    id_reparacion: number;
    folio: string;
    estatus: string;
    fecha_compromiso: string | null;
    cliente_nombre: string;
    marca: string;
    modelo: string;
    tecnico_nombre: string | null;
    vencida: number | null;
  }[];
  caja: { ingresos: number; egresos: number; efectivo: number; por_cobrar_listas: number } | null;
  inventario: { bajo_stock: number; lista: { id_refaccion: number; sku: string; nombre: string; stock_actual: number; stock_minimo: number }[] } | null;
}

function Indicador(props: { titulo: string; valor: string | number; href?: string; tono?: 'alerta' | 'ok' | 'normal' }) {
  const contenido = (
    <>
      <p class="text-xs font-medium uppercase tracking-wide text-slate-500">{props.titulo}</p>
      <p
        class="mt-1 text-3xl font-semibold"
        classList={{
          'text-red-600': props.tono === 'alerta' && Number(props.valor) !== 0,
          'text-emerald-700': props.tono === 'ok',
        }}
      >
        {props.valor}
      </p>
    </>
  );
  return (
    <Show when={props.href} fallback={<div class="rounded-xl border border-slate-200 bg-white p-4">{contenido}</div>}>
      <A href={props.href!} class="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-marca-500 hover:shadow-sm">
        {contenido}
      </A>
    </Show>
  );
}

/** Dashboard: indicadores del día según el rol. */
export default function Inicio() {
  const auth = useAuth();
  const [d] = createResource(() => api.get<Dashboard>('/dashboard'));
  const saludo = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  };
  const esTecnico = () => !auth.puede('reparaciones:leer_todas');

  return (
    <div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">
            {saludo()}, {auth.usuario()?.nombre_completo.split(' ')[0]}
          </h1>
          <p class="text-sm text-slate-500">
            {new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <div class="flex gap-2">
          <Show when={auth.puede('reparaciones:crear')}>
            <A href="/recepcion" class="boton-primario">
              + Recibir equipo
            </A>
          </Show>
          <Show when={auth.puede('caja:cobrar')}>
            <A href="/caja" class="boton-secundario">
              Cobrar
            </A>
          </Show>
        </div>
      </div>

      <Show when={d.latest} fallback={<Cargando />}>
        {(x) => (
          <div class="mt-6 space-y-6">
            <Show when={x().ordenes}>
              {(o) => (
                <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Indicador titulo={esTecnico() ? 'Mis órdenes abiertas' : 'Órdenes abiertas'} valor={o().abiertas} href="/ordenes" />
                  <Indicador titulo="Vencidas" valor={o().vencidas} href="/ordenes?estatus=vencidas" tono="alerta" />
                  <Show
                    when={esTecnico()}
                    fallback={<Indicador titulo="Listas para entregar" valor={o().listas_entrega} href="/ordenes?estatus=reparado" tono="ok" />}
                  >
                    <Indicador titulo="Por diagnosticar" valor={o().recibidas + o().en_diagnostico} href="/ordenes?estatus=recibido" />
                  </Show>
                  <Show
                    when={esTecnico()}
                    fallback={<Indicador titulo="Sin técnico asignado" valor={o().sin_tecnico} href="/ordenes?estatus=recibido" tono="alerta" />}
                  >
                    <Indicador titulo="En reparación" valor={o().en_reparacion} href="/ordenes?estatus=en_reparacion" />
                  </Show>
                </div>
              )}
            </Show>

            <Show when={x().caja}>
              {(c) => (
                <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Indicador titulo="Ingresos de hoy" valor={dinero(c().ingresos)} href="/caja?tab=corte" tono="ok" />
                  <Indicador titulo="Egresos de hoy" valor={dinero(c().egresos)} href="/caja?tab=corte" />
                  <Indicador titulo="Efectivo esperado" valor={dinero(c().efectivo)} href="/caja?tab=corte" />
                  <Indicador titulo="Por cobrar en listas" valor={dinero(c().por_cobrar_listas)} href="/caja" />
                </div>
              )}
            </Show>

            <div class="grid gap-6 lg:grid-cols-3">
              <Show when={x().ordenes}>
                <Tarjeta
                  titulo="Próximos compromisos"
                  class="lg:col-span-2"
                  acciones={
                    <A href="/ordenes" class="text-sm font-medium text-marca-600 hover:underline">
                      Ver todas
                    </A>
                  }
                >
                  <div class="-m-5 divide-y divide-slate-100">
                    <For each={x().proximas} fallback={<p class="p-5 text-sm text-slate-500">No hay órdenes en curso. 🎉</p>}>
                      {(p) => (
                        <A href={`/ordenes/${p.id_reparacion}`} class="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                          <div class="min-w-0">
                            <p class="text-sm font-medium">
                              <span class="font-mono">{p.folio}</span> · {p.cliente_nombre}
                            </p>
                            <p class="truncate text-xs text-slate-500">
                              {p.marca} {p.modelo}
                              {!esTecnico() ? ` · ${p.tecnico_nombre ?? 'sin técnico'}` : ''}
                            </p>
                          </div>
                          <div class="flex shrink-0 items-center gap-3">
                            <span class="text-xs" classList={{ 'font-semibold text-red-600': !!p.vencida, 'text-slate-500': !p.vencida }}>
                              {fecha(p.fecha_compromiso)}
                            </span>
                            <InsigniaEstatus estatus={p.estatus} />
                          </div>
                        </A>
                      )}
                    </For>
                  </div>
                </Tarjeta>
              </Show>

              <Show when={x().inventario}>
                {(inv) => (
                  <Tarjeta
                    titulo={`Bajo stock (${inv().bajo_stock})`}
                    acciones={
                      <A href="/inventario" class="text-sm font-medium text-marca-600 hover:underline">
                        Inventario
                      </A>
                    }
                  >
                    <ul class="space-y-2 text-sm">
                      <For each={inv().lista} fallback={<li class="text-slate-500">Todo el inventario está sobre el mínimo.</li>}>
                        {(r) => (
                          <li class="flex justify-between gap-2">
                            <A href={`/inventario/${r.id_refaccion}`} class="truncate hover:underline">
                              {r.nombre}
                            </A>
                            <span class="whitespace-nowrap font-semibold text-red-600">
                              {r.stock_actual} / {r.stock_minimo}
                            </span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Tarjeta>
                )}
              </Show>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}
