import { createResource, createSignal, For, Show } from 'solid-js';
import { A, useNavigate, useSearchParams } from '@solidjs/router';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dinero, ESTATUS, fecha } from '../../lib/formato';
import type { Listado, OrdenLista, Tecnico } from '../../lib/tipos';
import { Aviso, Cargando, InsigniaEstatus } from '../../componentes/ui';

const PESTANAS: { clave: string; etiqueta: string }[] = [
  { clave: 'abiertas', etiqueta: 'Abiertas' },
  { clave: 'recibido', etiqueta: ESTATUS.recibido.etiqueta },
  { clave: 'en_diagnostico', etiqueta: ESTATUS.en_diagnostico.etiqueta },
  { clave: 'en_espera_autorizacion', etiqueta: ESTATUS.en_espera_autorizacion.etiqueta },
  { clave: 'en_reparacion', etiqueta: ESTATUS.en_reparacion.etiqueta },
  { clave: 'reparado', etiqueta: 'Listas para entregar' },
  { clave: 'vencidas', etiqueta: 'Vencidas' },
  { clave: 'entregado', etiqueta: ESTATUS.entregado.etiqueta },
  { clave: 'cancelado', etiqueta: ESTATUS.cancelado.etiqueta },
  { clave: 'todas', etiqueta: 'Todas' },
];

interface Resumen {
  porEstatus: Record<string, number>;
  abiertas: number;
  vencidas: number;
}

export default function Ordenes() {
  const auth = useAuth();
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const verTodas = () => auth.puede('reparaciones:leer_todas');

  const estatus = () => (params.estatus as string) || 'abiertas';
  const [texto, setTexto] = createSignal((params.buscar as string) ?? '');
  let espera: number | undefined;

  const filtro = () => ({
    estatus: estatus(),
    buscar: (params.buscar as string) ?? '',
    tecnico_id: (params.tecnico as string) ?? '',
    pagina: Number(params.pagina ?? 1),
  });

  const [lista] = createResource(filtro, (f) =>
    api.get<Listado<OrdenLista>>(
      `/reparaciones${qs({ estatus: f.estatus, buscar: f.buscar, tecnico_id: f.tecnico_id, pagina: f.pagina, limite: 25 })}`,
    ),
  );
  const [resumen] = createResource(() => api.get<Resumen>('/reparaciones/resumen'));
  const [tecnicos] = createResource(
    () => verTodas() && auth.puede('reparaciones:asignar_tecnico'),
    () => api.get<{ datos: Tecnico[] }>('/tecnicos'),
  );

  const conteo = (clave: string) => {
    const r = resumen.latest;
    if (!r) return null;
    if (clave === 'abiertas') return r.abiertas;
    if (clave === 'vencidas') return r.vencidas;
    if (clave === 'todas') return null;
    return r.porEstatus[clave] ?? 0;
  };

  const buscar = (v: string) => {
    setTexto(v);
    clearTimeout(espera);
    espera = window.setTimeout(() => setParams({ buscar: v.trim() || undefined, pagina: undefined }), 300);
  };
  const paginas = () => (lista.error ? 1 : Math.max(1, Math.ceil((lista.latest?.total ?? 0) / 25)));

  return (
    <div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">{verTodas() ? 'Órdenes de reparación' : 'Mis órdenes asignadas'}</h1>
          <p class="text-sm text-slate-500">Ordenadas por fecha compromiso: lo más urgente primero.</p>
        </div>
        <Show when={auth.puede('reparaciones:crear')}>
          <A href="/recepcion" class="boton-primario">
            + Recibir equipo
          </A>
        </Show>
      </div>

      <div class="mt-5 -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div class="flex gap-1.5 whitespace-nowrap">
          <For each={PESTANAS}>
            {(p) => (
              <button
                type="button"
                onClick={() => setParams({ estatus: p.clave, pagina: undefined })}
                class="rounded-full px-3.5 py-1.5 text-sm transition"
                classList={{
                  'bg-slate-900 text-white': estatus() === p.clave,
                  'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50': estatus() !== p.clave,
                }}
              >
                {p.etiqueta}
                <Show when={conteo(p.clave) !== null}>
                  <span
                    class="ml-1.5 rounded-full px-1.5 text-xs"
                    classList={{
                      'bg-white/20': estatus() === p.clave,
                      'bg-slate-100': estatus() !== p.clave,
                      'bg-red-100 text-red-700': p.clave === 'vencidas' && (conteo(p.clave) ?? 0) > 0 && estatus() !== p.clave,
                    }}
                  >
                    {conteo(p.clave)}
                  </span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap gap-3">
        <input
          class="campo max-w-md flex-1"
          type="search"
          placeholder="Folio, cliente, IMEI, marca o modelo…"
          value={texto()}
          onInput={(e) => buscar(e.currentTarget.value)}
        />
        <Show when={tecnicos.latest}>
          <select
            class="campo w-auto"
            value={(params.tecnico as string) ?? ''}
            onChange={(e) => setParams({ tecnico: e.currentTarget.value || undefined, pagina: undefined })}
          >
            <option value="">Todos los técnicos</option>
            <For each={tecnicos.latest?.datos}>
              {(t) => (
                <option value={t.id_usuario} selected={String(t.id_usuario) === params.tecnico}>
                  {t.nombre_completo}
                </option>
              )}
            </For>
          </select>
        </Show>
      </div>

      <div class="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <Show when={!lista.error} fallback={<div class="p-5"><Aviso tipo="error">{(lista.error as unknown as Error)?.message}</Aviso></div>}>
          <Show when={lista.latest} fallback={<div class="px-5"><Cargando /></div>}>
            <table class="w-full text-left text-sm">
              <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th class="px-4 py-3 font-medium">Folio</th>
                  <th class="px-4 py-3 font-medium">Cliente</th>
                  <th class="px-4 py-3 font-medium">Equipo</th>
                  <th class="px-4 py-3 font-medium">Estatus</th>
                  <th class="px-4 py-3 font-medium">Compromiso</th>
                  <Show when={verTodas()}>
                    <th class="px-4 py-3 font-medium">Técnico</th>
                  </Show>
                  <th class="px-4 py-3 text-right font-medium">Total</th>
                  <Show when={verTodas()}>
                    <th class="px-4 py-3 text-right font-medium">Saldo</th>
                  </Show>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <For
                  each={lista.latest?.datos}
                  fallback={
                    <tr>
                      <td colspan="8" class="px-4 py-10 text-center text-slate-500">
                        No hay órdenes en esta vista.
                      </td>
                    </tr>
                  }
                >
                  {(o) => (
                    <tr class="cursor-pointer hover:bg-slate-50" onClick={() => navegar(`/ordenes/${o.id_reparacion}`)}>
                      <td class="px-4 py-3 font-mono font-medium whitespace-nowrap">{o.folio}</td>
                      <td class="px-4 py-3">{o.cliente_nombre}</td>
                      <td class="px-4 py-3">
                        {o.marca} {o.modelo}
                        <span class="block font-mono text-xs text-slate-500">{o.numero_serie_imei}</span>
                      </td>
                      <td class="px-4 py-3">
                        <InsigniaEstatus estatus={o.estatus} />
                      </td>
                      <td class="px-4 py-3 whitespace-nowrap" classList={{ 'font-semibold text-red-600': !!o.vencida }}>
                        {fecha(o.fecha_compromiso)}
                        {o.vencida ? ' · vencida' : ''}
                      </td>
                      <Show when={verTodas()}>
                        <td class="px-4 py-3">{o.tecnico_nombre ?? <span class="text-amber-700">Sin asignar</span>}</td>
                      </Show>
                      <td class="px-4 py-3 text-right whitespace-nowrap">{dinero(o.total_estimado)}</td>
                      <Show when={verTodas()}>
                        <td class="px-4 py-3 text-right whitespace-nowrap" classList={{ 'font-semibold text-amber-700': o.saldo_pendiente > 0 }}>
                          {dinero(o.saldo_pendiente)}
                        </td>
                      </Show>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </Show>
        </Show>
      </div>

      <Show when={paginas() > 1}>
        <div class="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            {lista.latest?.total} órdenes · página {filtro().pagina} de {paginas()}
          </span>
          <div class="flex gap-2">
            <button
              class="boton-secundario py-1.5"
              disabled={filtro().pagina <= 1}
              onClick={() => setParams({ pagina: String(filtro().pagina - 1) })}
            >
              Anterior
            </button>
            <button
              class="boton-secundario py-1.5"
              disabled={filtro().pagina >= paginas()}
              onClick={() => setParams({ pagina: String(filtro().pagina + 1) })}
            >
              Siguiente
            </button>
          </div>
        </div>
      </Show>
    </div>
  );
}
