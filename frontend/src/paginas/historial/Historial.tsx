import { createResource, createSignal, For, Show } from 'solid-js';
import { A, useSearchParams } from '@solidjs/router';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dinero, etiquetaTipo, fecha, fechaHora, hoyISO, NOMBRE_ROL_CORTO, telefono } from '../../lib/formato';
import type { Listado, OrdenResumen } from '../../lib/tipos';
import { Aviso, Campo, Cargando, InsigniaEstatus, Tarjeta } from '../../componentes/ui';

interface EquipoBusqueda {
  id_equipo: number;
  cliente_id: number;
  cliente_nombre: string;
  cliente_telefono: string;
  tipo_dispositivo: string;
  marca: string;
  modelo: string;
  numero_serie_imei: string;
}

interface Registro {
  id_historial_operacion: number;
  usuario: string | null;
  rol: string | null;
  accion: string;
  tabla_afectada: string;
  registro_id: number | null;
  detalle: unknown;
  ip: string | null;
  fecha: string;
}

export default function Historial() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const pestanas = () =>
    [
      auth.puede('antecedentes:leer') && { clave: 'antecedentes', etiqueta: 'Antecedentes de equipos' },
      auth.puede('historial:leer') && { clave: 'bitacora', etiqueta: 'Bitácora de operaciones' },
    ].filter(Boolean) as { clave: string; etiqueta: string }[];
  const pestana = () => (params.tab as string) || pestanas()[0]?.clave;

  return (
    <div>
      <h1 class="text-2xl font-semibold tracking-tight">Historial</h1>
      <div class="mt-4 flex gap-1.5 border-b border-slate-200">
        <For each={pestanas()}>
          {(p) => (
            <button
              type="button"
              class="-mb-px border-b-2 px-4 py-2.5 text-sm font-medium"
              classList={{
                'border-marca-600 text-marca-700': pestana() === p.clave,
                'border-transparent text-slate-500 hover:text-slate-800': pestana() !== p.clave,
              }}
              onClick={() => setParams({ tab: p.clave })}
            >
              {p.etiqueta}
            </button>
          )}
        </For>
      </div>
      <div class="mt-6">
        <Show when={pestana() === 'antecedentes'}>
          <Antecedentes />
        </Show>
        <Show when={pestana() === 'bitacora'}>
          <Bitacora />
        </Show>
      </div>
    </div>
  );
}

/* ====================================================================== Antecedentes */
function Antecedentes() {
  const [texto, setTexto] = createSignal('');
  const [termino, setTermino] = createSignal('');
  const [elegido, setElegido] = createSignal<number | null>(null);
  let espera: number | undefined;

  const [equipos] = createResource(termino, (t) => api.get<Listado<EquipoBusqueda>>(`/equipos${qs({ buscar: t, limite: 15 })}`));
  const [detalle] = createResource(elegido, (id) =>
    api.get<{ equipo: EquipoBusqueda & { falla_reportada: string }; ordenes: (OrdenResumen & { diagnostico: string | null })[] }>(
      `/equipos/${id}`,
    ),
  );

  return (
    <div class="grid gap-6 lg:grid-cols-5">
      <div class="lg:col-span-2">
        <input
          class="campo"
          type="search"
          placeholder="IMEI / serie, marca, modelo o cliente…"
          value={texto()}
          autofocus
          onInput={(e) => {
            const v = e.currentTarget.value;
            setTexto(v);
            clearTimeout(espera);
            espera = window.setTimeout(() => setTermino(v.trim()), 300);
          }}
        />
        <p class="mt-1.5 text-xs text-slate-500">Consulta si un equipo ya vino antes y qué se le hizo.</p>
        <div class="mt-3 space-y-2">
          <Show when={termino()}>
            <For each={equipos.latest?.datos} fallback={<p class="text-sm text-slate-500">Sin resultados.</p>}>
              {(e) => (
                <button
                  type="button"
                  onClick={() => setElegido(e.id_equipo)}
                  class="w-full rounded-lg border px-4 py-3 text-left text-sm"
                  classList={{
                    'border-marca-600 bg-marca-50': elegido() === e.id_equipo,
                    'border-slate-200 bg-white hover:border-marca-500': elegido() !== e.id_equipo,
                  }}
                >
                  <span class="font-medium">
                    {e.marca} {e.modelo}
                  </span>{' '}
                  <span class="text-slate-500">· {etiquetaTipo(e.tipo_dispositivo)}</span>
                  <span class="block font-mono text-xs text-slate-600">{e.numero_serie_imei}</span>
                  <span class="block text-xs text-slate-500">
                    {e.cliente_nombre} · {telefono(e.cliente_telefono)}
                  </span>
                </button>
              )}
            </For>
          </Show>
        </div>
      </div>

      <div class="lg:col-span-3">
        <Show when={elegido()} fallback={<div class="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">Elige un equipo para ver sus reparaciones.</div>}>
          <Show when={detalle.latest} fallback={<Cargando />}>
            {(d) => (
              <Tarjeta titulo={`${d().equipo.marca} ${d().equipo.modelo} · ${d().ordenes.length} reparación(es)`}>
                <p class="font-mono text-sm text-slate-600">{d().equipo.numero_serie_imei}</p>
                <ol class="mt-4 space-y-4">
                  <For each={d().ordenes} fallback={<p class="text-sm text-slate-500">Sin reparaciones registradas.</p>}>
                    {(o) => (
                      <li class="rounded-lg border border-slate-200 p-4 text-sm">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <A href={`/ordenes/${o.id_reparacion}`} class="font-mono font-semibold hover:underline">
                            {o.folio}
                          </A>
                          <InsigniaEstatus estatus={o.estatus} />
                        </div>
                        <p class="mt-1 text-slate-500">
                          Recibido {fecha(o.fecha_recepcion)}
                          {o.fecha_entrega ? ` · entregado ${fecha(o.fecha_entrega)}` : ''} · {o.tecnico_nombre ?? 'sin técnico'} ·{' '}
                          {dinero(o.total_estimado)}
                        </p>
                        <Show when={o.diagnostico}>
                          <p class="mt-2 whitespace-pre-line">{o.diagnostico}</p>
                        </Show>
                      </li>
                    )}
                  </For>
                </ol>
              </Tarjeta>
            )}
          </Show>
        </Show>
      </div>
    </div>
  );
}

/* ====================================================================== Bitácora */
function Bitacora() {
  const [filtro, setFiltro] = createSignal({ desde: hoyISO(-7), hasta: hoyISO(), accion: '', buscar: '', pagina: 1 });
  const [datos] = createResource(filtro, (f) =>
    api.get<Listado<Registro> & { acciones: string[] }>(`/historial${qs({ ...f, limite: 50 })}`),
  );
  const paginas = () => (datos.error ? 1 : Math.max(1, Math.ceil((datos.latest?.total ?? 0) / 50)));
  const poner = (k: string, v: string) => setFiltro((f) => ({ ...f, [k]: v, pagina: 1 }));

  const resumen = (d: unknown) => {
    if (!d || typeof d !== 'object') return '';
    return Object.entries(d as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join(' · ');
  };

  return (
    <div>
      <div class="grid gap-3 sm:grid-cols-4">
        <Campo etiqueta="Desde">
          <input class="campo" type="date" value={filtro().desde} onInput={(e) => poner('desde', e.currentTarget.value)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <input class="campo" type="date" value={filtro().hasta} onInput={(e) => poner('hasta', e.currentTarget.value)} />
        </Campo>
        <Campo etiqueta="Acción">
          <select class="campo" value={filtro().accion} onChange={(e) => poner('accion', e.currentTarget.value)}>
            <option value="">Todas</option>
            <For each={datos.latest?.acciones}>
              {(a) => (
                <option value={a} selected={a === filtro().accion}>
                  {a}
                </option>
              )}
            </For>
          </select>
        </Campo>
        <Campo etiqueta="Contiene">
          <input class="campo" placeholder="folio, SKU, usuario…" value={filtro().buscar} onChange={(e) => poner('buscar', e.currentTarget.value)} />
        </Campo>
      </div>

      <div class="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <Show when={!datos.error} fallback={<div class="p-5"><Aviso tipo="error">{(datos.error as unknown as Error)?.message}</Aviso></div>}>
          <Show when={datos.latest} fallback={<div class="px-5"><Cargando /></div>}>
            <table class="w-full text-left text-sm">
              <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th class="px-4 py-3 font-medium">Fecha</th>
                  <th class="px-4 py-3 font-medium">Usuario</th>
                  <th class="px-4 py-3 font-medium">Acción</th>
                  <th class="px-4 py-3 font-medium">Registro</th>
                  <th class="px-4 py-3 font-medium">Detalle</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <For each={datos.latest?.datos} fallback={<tr><td colspan="5" class="px-4 py-8 text-center text-slate-500">Sin registros.</td></tr>}>
                  {(r) => (
                    <tr class="align-top">
                      <td class="px-4 py-2.5 whitespace-nowrap">{fechaHora(r.fecha)}</td>
                      <td class="px-4 py-2.5">
                        {r.usuario ?? 'Sistema'}
                        <Show when={r.rol}>
                          <span class="block text-xs text-slate-500">{NOMBRE_ROL_CORTO[r.rol!] ?? r.rol}</span>
                        </Show>
                      </td>
                      <td class="px-4 py-2.5">
                        <span class="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">{r.accion}</span>
                      </td>
                      <td class="px-4 py-2.5 whitespace-nowrap text-slate-500">
                        {r.tabla_afectada}
                        {r.registro_id ? ` #${r.registro_id}` : ''}
                      </td>
                      <td class="max-w-md px-4 py-2.5 text-xs break-words text-slate-600">
                        {resumen(r.detalle)}
                        <Show when={r.ip}>
                          <span class="block text-slate-400">IP {r.ip}</span>
                        </Show>
                      </td>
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
            {datos.latest?.total} registros · página {filtro().pagina} de {paginas()}
          </span>
          <div class="flex gap-2">
            <button class="boton-secundario py-1.5" disabled={filtro().pagina <= 1} onClick={() => setFiltro((f) => ({ ...f, pagina: f.pagina - 1 }))}>
              Anterior
            </button>
            <button
              class="boton-secundario py-1.5"
              disabled={filtro().pagina >= paginas()}
              onClick={() => setFiltro((f) => ({ ...f, pagina: f.pagina + 1 }))}
            >
              Siguiente
            </button>
          </div>
        </div>
      </Show>
    </div>
  );
}
