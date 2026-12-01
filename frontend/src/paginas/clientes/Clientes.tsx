import { createResource, createSignal, For, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { A, useNavigate } from '@solidjs/router';
import { api, ApiError, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { telefono } from '../../lib/formato';
import type { ClienteResumen, Listado } from '../../lib/tipos';
import { FormCliente, clienteVacio } from '../../componentes/FormCliente';
import { Aviso, Cargando, Modal } from '../../componentes/ui';

export default function Clientes() {
  const auth = useAuth();
  const navegar = useNavigate();

  const [texto, setTexto] = createSignal('');
  const [filtro, setFiltro] = createSignal({ buscar: '', pagina: 1 });
  let espera: number | undefined;
  const alEscribir = (v: string) => {
    setTexto(v);
    clearTimeout(espera);
    espera = window.setTimeout(() => setFiltro({ buscar: v.trim(), pagina: 1 }), 300);
  };

  const [lista] = createResource(filtro, (f) =>
    api.get<Listado<ClienteResumen>>(`/clientes${qs({ buscar: f.buscar, pagina: f.pagina, limite: 20 })}`),
  );
  const paginas = () => (lista.error ? 1 : Math.max(1, Math.ceil((lista.latest?.total ?? 0) / 20)));

  // --- Alta de cliente ---
  const [abierto, setAbierto] = createSignal(false);
  const [datos, setDatos] = createStore(clienteVacio());
  const [errores, setErrores] = createSignal<Record<string, string>>({});
  const [error, setError] = createSignal('');
  const [guardando, setGuardando] = createSignal(false);

  const abrir = () => {
    setDatos(clienteVacio());
    setErrores({});
    setError('');
    setAbierto(true);
  };

  const guardar = async (e: SubmitEvent) => {
    e.preventDefault();
    setGuardando(true);
    setErrores({});
    setError('');
    try {
      const r = await api.post<{ id_cliente: number }>('/clientes', datos);
      setAbierto(false);
      navegar(`/clientes/${r.id_cliente}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrores(err.erroresPorCampo);
        setError(err.message);
      }
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">Clientes y equipos</h1>
          <p class="text-sm text-slate-500">Busca por nombre, teléfono, correo o Número de Serie / IMEI.</p>
        </div>
        <div class="flex gap-2">
          <Show when={auth.puede('reparaciones:crear')}>
            <A href="/recepcion" class="boton-secundario">
              Recibir equipo
            </A>
          </Show>
          <Show when={auth.puede('clientes:escribir')}>
            <button type="button" class="boton-primario" onClick={abrir}>
              + Nuevo cliente
            </button>
          </Show>
        </div>
      </div>

      <input
        class="campo mt-5"
        type="search"
        placeholder="Buscar cliente…"
        value={texto()}
        onInput={(e) => alEscribir(e.currentTarget.value)}
        autofocus
      />

      <div class="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <Show when={!lista.error} fallback={<div class="p-5"><Aviso tipo="error">{(lista.error as unknown as Error)?.message}</Aviso></div>}>
          <Show when={lista.latest} fallback={<div class="px-5"><Cargando /></div>}>
            <table class="w-full text-left text-sm">
              <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th class="px-5 py-3 font-medium">Cliente</th>
                  <th class="px-5 py-3 font-medium">Teléfono</th>
                  <th class="hidden px-5 py-3 font-medium md:table-cell">Correo</th>
                  <th class="px-5 py-3 text-center font-medium">Equipos</th>
                  <th class="px-5 py-3 text-center font-medium">Órdenes abiertas</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <For
                  each={lista.latest?.datos}
                  fallback={
                    <tr>
                      <td colspan="5" class="px-5 py-10 text-center text-slate-500">
                        {filtro().buscar ? 'No se encontraron clientes con esa búsqueda.' : 'Aún no hay clientes registrados.'}
                      </td>
                    </tr>
                  }
                >
                  {(c) => (
                    <tr class="cursor-pointer hover:bg-slate-50" onClick={() => navegar(`/clientes/${c.id_cliente}`)}>
                      <td class="px-5 py-3 font-medium text-slate-900">{c.nombre}</td>
                      <td class="px-5 py-3 whitespace-nowrap">{telefono(c.telefono)}</td>
                      <td class="hidden px-5 py-3 text-slate-500 md:table-cell">{c.correo ?? '—'}</td>
                      <td class="px-5 py-3 text-center">{c.total_equipos}</td>
                      <td class="px-5 py-3 text-center">
                        <Show when={c.ordenes_abiertas > 0} fallback={<span class="text-slate-400">0</span>}>
                          <span class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                            {c.ordenes_abiertas}
                          </span>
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
            {lista.latest?.total} clientes · página {filtro().pagina} de {paginas()}
          </span>
          <div class="flex gap-2">
            <button
              class="boton-secundario py-1.5"
              disabled={filtro().pagina <= 1}
              onClick={() => setFiltro((f) => ({ ...f, pagina: f.pagina - 1 }))}
            >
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

      <Modal abierto={abierto()} titulo="Nuevo cliente" alCerrar={() => setAbierto(false)}>
        <form onSubmit={guardar} class="space-y-5">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <FormCliente datos={datos} set={setDatos} errores={errores()} />
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button type="submit" class="boton-primario" disabled={guardando()}>
              {guardando() ? 'Guardando…' : 'Guardar cliente'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
