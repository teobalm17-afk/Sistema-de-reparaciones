import { createResource, createSignal, For, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { A, useParams } from '@solidjs/router';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dinero, etiquetaTipo, fecha, telefono } from '../../lib/formato';
import type { DetalleCliente as Detalle, Equipo } from '../../lib/tipos';
import { FormCliente, clienteVacio } from '../../componentes/FormCliente';
import { FormEquipo, equipoVacio } from '../../componentes/FormEquipo';
import { Aviso, Cargando, InsigniaEstatus, Modal, Tarjeta } from '../../componentes/ui';

export default function DetalleCliente() {
  const params = useParams();
  const auth = useAuth();
  const [detalle, { refetch }] = createResource(() => params.id, (id) => api.get<Detalle>(`/clientes/${id}`));

  // ------------------------------------------------ Editar cliente
  const [editando, setEditando] = createSignal(false);
  const [cliente, setCliente] = createStore(clienteVacio());
  // ------------------------------------------------ Alta / edición de equipo
  const [equipoAbierto, setEquipoAbierto] = createSignal(false);
  const [equipoId, setEquipoId] = createSignal<number | null>(null);
  const [equipo, setEquipo] = createStore(equipoVacio());

  const [errores, setErrores] = createSignal<Record<string, string>>({});
  const [error, setError] = createSignal('');
  const [guardando, setGuardando] = createSignal(false);

  const limpiar = () => {
    setErrores({});
    setError('');
  };

  const abrirEdicion = () => {
    const c = detalle()!.cliente;
    setCliente({
      nombre: c.nombre,
      telefono: c.telefono,
      correo: c.correo ?? '',
      direccion: c.direccion ?? '',
      notas: c.notas ?? '',
    });
    limpiar();
    setEditando(true);
  };

  const abrirEquipo = (e?: Equipo) => {
    setEquipoId(e?.id_equipo ?? null);
    setEquipo(
      e
        ? {
            tipo_dispositivo: e.tipo_dispositivo,
            marca: e.marca,
            modelo: e.modelo,
            numero_serie_imei: e.numero_serie_imei,
            color: e.color ?? '',
            falla_reportada: e.falla_reportada,
            accesorios_incluidos: [...e.accesorios_incluidos],
            estado_fisico_ingreso: e.estado_fisico_ingreso,
          }
        : equipoVacio(),
    );
    limpiar();
    setEquipoAbierto(true);
  };

  const ejecutar = async (accion: () => Promise<unknown>, cerrar: () => void) => {
    setGuardando(true);
    limpiar();
    try {
      await accion();
      cerrar();
      refetch();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrores(err.erroresPorCampo);
        setError(err.message);
      }
    } finally {
      setGuardando(false);
    }
  };

  const guardarCliente = (e: SubmitEvent) => {
    e.preventDefault();
    ejecutar(() => api.put(`/clientes/${params.id}`, cliente), () => setEditando(false));
  };

  const guardarEquipo = (e: SubmitEvent) => {
    e.preventDefault();
    const id = equipoId();
    ejecutar(
      () =>
        id
          ? api.put(`/equipos/${id}`, equipo)
          : api.post('/equipos', { ...equipo, cliente_id: Number(params.id) }),
      () => setEquipoAbierto(false),
    );
  };

  return (
    <div>
      <A href="/clientes" class="text-sm text-slate-500 hover:text-slate-800">
        ← Clientes
      </A>

      <Show when={!detalle.error} fallback={<div class="mt-4"><Aviso tipo="error">{(detalle.error as unknown as Error)?.message}</Aviso></div>}>
        <Show when={detalle.latest} fallback={<Cargando />}>
          {(d) => (
            <>
              <div class="mt-2 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 class="text-2xl font-semibold tracking-tight">{d().cliente.nombre}</h1>
                  <p class="text-sm text-slate-500">
                    Cliente desde {fecha(d().cliente.created_at)} · {d().equipos.length} equipo(s) ·{' '}
                    {d().ordenes.length} orden(es)
                  </p>
                </div>
                <div class="flex gap-2">
                  <Show when={auth.puede('clientes:escribir')}>
                    <button type="button" class="boton-secundario" onClick={abrirEdicion}>
                      Editar datos
                    </button>
                  </Show>
                  <Show when={auth.puede('reparaciones:crear')}>
                    <A href={`/recepcion?cliente=${d().cliente.id_cliente}`} class="boton-primario">
                      Recibir equipo
                    </A>
                  </Show>
                </div>
              </div>

              <div class="mt-6 grid gap-6 lg:grid-cols-3">
                <Tarjeta titulo="Contacto">
                  <dl class="space-y-3 text-sm">
                    <div>
                      <dt class="text-slate-500">Teléfono</dt>
                      <dd class="font-medium">{telefono(d().cliente.telefono)}</dd>
                    </div>
                    <div>
                      <dt class="text-slate-500">Correo</dt>
                      <dd class="font-medium break-all">{d().cliente.correo ?? '—'}</dd>
                    </div>
                    <div>
                      <dt class="text-slate-500">Dirección</dt>
                      <dd class="font-medium">{d().cliente.direccion ?? '—'}</dd>
                    </div>
                    <Show when={d().cliente.notas}>
                      <div>
                        <dt class="text-slate-500">Notas</dt>
                        <dd class="whitespace-pre-line">{d().cliente.notas}</dd>
                      </div>
                    </Show>
                  </dl>
                </Tarjeta>

                <Tarjeta
                  titulo="Equipos"
                  class="lg:col-span-2"
                  acciones={
                    <Show when={auth.puede('equipos:escribir')}>
                      <button type="button" class="boton-secundario py-1.5" onClick={() => abrirEquipo()}>
                        + Agregar equipo
                      </button>
                    </Show>
                  }
                >
                  <div class="space-y-3">
                    <For each={d().equipos} fallback={<p class="text-sm text-slate-500">Sin equipos registrados.</p>}>
                      {(e) => (
                        <div class="rounded-lg border border-slate-200 p-4">
                          <div class="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p class="font-semibold">
                                {e.marca} {e.modelo}
                                <span class="ml-2 text-xs font-normal text-slate-500">
                                  {etiquetaTipo(e.tipo_dispositivo)}
                                  {e.color ? ` · ${e.color}` : ''}
                                </span>
                              </p>
                              <p class="font-mono text-sm text-slate-600">{e.numero_serie_imei}</p>
                            </div>
                            <div class="flex gap-2">
                              <Show when={auth.puede('equipos:escribir')}>
                                <button type="button" class="boton-secundario px-3 py-1.5" onClick={() => abrirEquipo(e)}>
                                  Editar
                                </button>
                              </Show>
                              <Show
                                when={!e.orden_abierta_id}
                                fallback={<span class="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">Orden abierta</span>}
                              >
                                <Show when={auth.puede('reparaciones:crear')}>
                                  <A
                                    href={`/recepcion?cliente=${d().cliente.id_cliente}&equipo=${e.id_equipo}`}
                                    class="boton-secundario px-3 py-1.5"
                                  >
                                    Recibir
                                  </A>
                                </Show>
                              </Show>
                            </div>
                          </div>
                          <p class="mt-2 text-sm text-slate-600">
                            <span class="text-slate-500">Accesorios del último ingreso: </span>
                            {e.accesorios_incluidos.length ? e.accesorios_incluidos.join(', ') : 'ninguno'}
                          </p>
                        </div>
                      )}
                    </For>
                  </div>
                </Tarjeta>
              </div>

              <Tarjeta titulo="Antecedentes de reparaciones" class="mt-6">
                <div class="-m-5 overflow-x-auto">
                  <table class="w-full text-left text-sm">
                    <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th class="px-5 py-3 font-medium">Folio</th>
                        <th class="px-5 py-3 font-medium">Equipo</th>
                        <th class="px-5 py-3 font-medium">Recibido</th>
                        <th class="px-5 py-3 font-medium">Estatus</th>
                        <th class="px-5 py-3 font-medium">Técnico</th>
                        <th class="px-5 py-3 text-right font-medium">Total</th>
                        <th class="px-5 py-3 text-right font-medium">Saldo</th>
                        <th class="px-5 py-3" />
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      <For
                        each={d().ordenes}
                        fallback={
                          <tr>
                            <td colspan="8" class="px-5 py-8 text-center text-slate-500">
                              Sin reparaciones registradas.
                            </td>
                          </tr>
                        }
                      >
                        {(o) => (
                          <tr>
                            <td class="px-5 py-3 font-mono font-medium">{o.folio}</td>
                            <td class="px-5 py-3">
                              {o.marca} {o.modelo}
                            </td>
                            <td class="px-5 py-3 whitespace-nowrap">{fecha(o.fecha_recepcion)}</td>
                            <td class="px-5 py-3">
                              <InsigniaEstatus estatus={o.estatus} />
                            </td>
                            <td class="px-5 py-3">{o.tecnico_nombre ?? <span class="text-slate-400">Sin asignar</span>}</td>
                            <td class="px-5 py-3 text-right">{dinero(o.total_estimado)}</td>
                            <td class="px-5 py-3 text-right" classList={{ 'font-semibold text-amber-700': (o.saldo_pendiente ?? 0) > 0 }}>
                              {dinero(o.saldo_pendiente)}
                            </td>
                            <td class="px-5 py-3 text-right">
                              <A href={`/ordenes/${o.id_reparacion}/ticket-recepcion`} class="text-marca-600 hover:underline">
                                Ticket
                              </A>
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

      <Modal abierto={editando()} titulo="Editar cliente" alCerrar={() => setEditando(false)}>
        <form onSubmit={guardarCliente} class="space-y-5">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <FormCliente datos={cliente} set={setCliente} errores={errores()} />
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setEditando(false)}>
              Cancelar
            </button>
            <button type="submit" class="boton-primario" disabled={guardando()}>
              {guardando() ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        abierto={equipoAbierto()}
        titulo={equipoId() ? 'Editar equipo' : 'Agregar equipo'}
        alCerrar={() => setEquipoAbierto(false)}
      >
        <form onSubmit={guardarEquipo} class="space-y-5">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <FormEquipo datos={equipo} set={setEquipo} errores={errores()} />
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setEquipoAbierto(false)}>
              Cancelar
            </button>
            <button type="submit" class="boton-primario" disabled={guardando()}>
              {guardando() ? 'Guardando…' : 'Guardar equipo'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
