import { createResource, createSignal, For, onMount, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { useNavigate, useSearchParams } from '@solidjs/router';
import { api, ApiError, qs } from '../../lib/api';
import { dinero, etiquetaTipo, hoyISO, METODOS_PAGO, telefono } from '../../lib/formato';
import type { ClienteResumen, DetalleCliente, Equipo, Listado, Tecnico } from '../../lib/tipos';
import { FormCliente, clienteVacio } from '../../componentes/FormCliente';
import { FormEquipo, equipoVacio } from '../../componentes/FormEquipo';
import { Aviso, Campo, Cargando, Tarjeta } from '../../componentes/ui';

/**
 * Recepción en mostrador: cliente → equipo → orden (+ anticipo) en un solo paso.
 * Al guardar, abre el comprobante de recepción para imprimir.
 */
export default function Recepcion() {
  const navegar = useNavigate();
  const [params] = useSearchParams();

  // ------------------------------------------------------------ Paso 1: cliente
  const [modoCliente, setModoCliente] = createSignal<'buscar' | 'nuevo'>('buscar');
  const [clienteId, setClienteId] = createSignal<number | null>(null);
  const [nuevoCliente, setNuevoCliente] = createStore(clienteVacio());
  const [busqueda, setBusqueda] = createSignal('');
  const [termino, setTermino] = createSignal('');
  let espera: number | undefined;

  const [resultados] = createResource(termino, (t) =>
    t.length >= 2 ? api.get<Listado<ClienteResumen>>(`/clientes${qs({ buscar: t, limite: 6 })}`) : Promise.resolve(null),
  );
  const [cliente] = createResource(clienteId, (id) => api.get<DetalleCliente>(`/clientes/${id}`));

  const buscar = (v: string) => {
    setBusqueda(v);
    clearTimeout(espera);
    espera = window.setTimeout(() => setTermino(v.trim()), 250);
  };

  const elegirCliente = (id: number) => {
    setClienteId(id);
    setEquipoId(null);
    setModoEquipo('nuevo');
    setEquipo(equipoVacio());
  };

  const cambiarCliente = () => {
    setClienteId(null);
    setEquipoId(null);
    setModoEquipo('nuevo');
    setEquipo(equipoVacio());
  };

  // ------------------------------------------------------------ Paso 2: equipo
  const [modoEquipo, setModoEquipo] = createSignal<'nuevo' | 'existente'>('nuevo');
  const [equipoId, setEquipoId] = createSignal<number | null>(null);
  const [equipo, setEquipo] = createStore(equipoVacio());

  const usarEquipo = (e: Equipo) => {
    setEquipoId(e.id_equipo);
    setModoEquipo('existente');
    // Se precargan los datos fijos; la falla y el estado son de este nuevo ingreso
    setEquipo({
      tipo_dispositivo: e.tipo_dispositivo,
      marca: e.marca,
      modelo: e.modelo,
      numero_serie_imei: e.numero_serie_imei,
      color: e.color ?? '',
      falla_reportada: '',
      accesorios_incluidos: [],
      estado_fisico_ingreso: '',
    });
  };

  const equipoNuevo = () => {
    setEquipoId(null);
    setModoEquipo('nuevo');
    setEquipo(equipoVacio());
  };

  // ------------------------------------------------------------ Paso 3: orden
  const [tecnicos] = createResource(() => api.get<{ datos: Tecnico[] }>('/tecnicos'));
  const [orden, setOrden] = createStore({
    tecnico_id: '',
    fecha_compromiso: hoyISO(3),
    observaciones: '',
    anticipo: '',
    metodo_pago: 'efectivo',
    referencia: '',
  });

  // ------------------------------------------------------------ Envío
  const [errores, setErrores] = createSignal<Record<string, string>>({});
  const [error, setError] = createSignal('');
  const [enviando, setEnviando] = createSignal(false);

  onMount(() => {
    const c = Number(params.cliente);
    if (c > 0) {
      elegirCliente(c);
      const eq = Number(params.equipo);
      if (eq > 0) {
        // Espera a que cargue el detalle del cliente para precargar el equipo
        const revisar = () => {
          if (cliente.loading) return setTimeout(revisar, 100);
          const e = cliente.latest?.equipos.find((x) => x.id_equipo === eq);
          if (e && !e.orden_abierta_id) usarEquipo(e);
        };
        revisar();
      }
    }
  });

  const enviar = async (ev: SubmitEvent) => {
    ev.preventDefault();
    setErrores({});
    setError('');

    if (modoCliente() === 'buscar' && !clienteId()) {
      setError('Selecciona un cliente o registra uno nuevo.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const monto = Number(orden.anticipo);
    const cuerpo = {
      cliente_id: modoCliente() === 'buscar' ? clienteId() : null,
      cliente: modoCliente() === 'nuevo' ? nuevoCliente : null,
      equipo_id: equipoId(),
      equipo,
      tecnico_id: orden.tecnico_id ? Number(orden.tecnico_id) : null,
      fecha_compromiso: orden.fecha_compromiso || null,
      observaciones: orden.observaciones,
      anticipo:
        orden.anticipo && monto > 0
          ? { monto, metodo_pago: orden.metodo_pago, referencia: orden.referencia }
          : null,
    };

    setEnviando(true);
    try {
      const r = await api.post<{ id_reparacion: number; folio: string }>('/recepciones', cuerpo);
      navegar(`/ordenes/${r.id_reparacion}/ticket-recepcion?nuevo=1`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrores(err.erroresPorCampo);
        setError(err.message);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setEnviando(false);
    }
  };

  const errorEquipoAbierto = (e: Equipo) => !!e.orden_abierta_id;

  return (
    <form onSubmit={enviar} class="mx-auto max-w-4xl space-y-6 pb-24">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight">Recepción de equipo</h1>
        <p class="text-sm text-slate-500">Registra el equipo y genera el comprobante de recepción.</p>
      </div>

      <Show when={error()}>
        <Aviso tipo="error">{error()}</Aviso>
      </Show>

      {/* ------------------------------------------------ 1. Cliente */}
      <Tarjeta
        titulo="1. Cliente"
        acciones={
          <Show when={!clienteId()}>
            <div class="flex rounded-lg bg-slate-100 p-1 text-sm">
              <button
                type="button"
                class="rounded-md px-3 py-1"
                classList={{ 'bg-white shadow-sm font-medium': modoCliente() === 'buscar' }}
                onClick={() => setModoCliente('buscar')}
              >
                Buscar
              </button>
              <button
                type="button"
                class="rounded-md px-3 py-1"
                classList={{ 'bg-white shadow-sm font-medium': modoCliente() === 'nuevo' }}
                onClick={() => setModoCliente('nuevo')}
              >
                Nuevo
              </button>
            </div>
          </Show>
        }
      >
        <Show when={modoCliente() === 'buscar'} fallback={<FormCliente datos={nuevoCliente} set={setNuevoCliente} errores={errores()} prefijo="cliente." />}>
          <Show
            when={clienteId()}
            fallback={
              <div>
                <input
                  class="campo"
                  type="search"
                  placeholder="Nombre, teléfono o IMEI del cliente…"
                  value={busqueda()}
                  onInput={(e) => buscar(e.currentTarget.value)}
                  autofocus
                />
                <Show when={errores()['cliente_id']}>
                  <p class="mt-1 text-xs font-medium text-red-600">{errores()['cliente_id']}</p>
                </Show>
                <div class="mt-3 space-y-2">
                  <Show when={resultados.loading}>
                    <Cargando texto="Buscando…" />
                  </Show>
                  <For each={termino().length >= 2 ? resultados.latest?.datos : []}>
                    {(c) => (
                      <button
                        type="button"
                        class="flex w-full items-center justify-between rounded-lg border border-slate-200 px-4 py-3 text-left hover:border-marca-500 hover:bg-marca-50"
                        onClick={() => elegirCliente(c.id_cliente)}
                      >
                        <span>
                          <span class="font-medium">{c.nombre}</span>
                          <span class="ml-2 text-sm text-slate-500">{telefono(c.telefono)}</span>
                        </span>
                        <span class="text-xs text-slate-500">{c.total_equipos} equipo(s)</span>
                      </button>
                    )}
                  </For>
                  <Show when={termino().length >= 2 && !resultados.loading && resultados.latest?.datos.length === 0}>
                    <p class="text-sm text-slate-500">
                      No se encontró.{' '}
                      <button type="button" class="font-medium text-marca-600 hover:underline" onClick={() => setModoCliente('nuevo')}>
                        Registrar cliente nuevo
                      </button>
                    </p>
                  </Show>
                </div>
              </div>
            }
          >
            <Show when={cliente.latest} fallback={<Cargando />}>
              {(d) => (
                <div class="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3">
                  <div>
                    <p class="font-semibold">{d().cliente.nombre}</p>
                    <p class="text-sm text-slate-500">
                      {telefono(d().cliente.telefono)}
                      {d().cliente.correo ? ` · ${d().cliente.correo}` : ''}
                    </p>
                  </div>
                  <button type="button" class="boton-secundario py-1.5" onClick={cambiarCliente}>
                    Cambiar
                  </button>
                </div>
              )}
            </Show>
          </Show>
        </Show>
      </Tarjeta>

      {/* ------------------------------------------------ 2. Equipo */}
      <Tarjeta titulo="2. Equipo">
        <Show when={clienteId() && (cliente.latest?.equipos.length ?? 0) > 0}>
          <div class="mb-5">
            <p class="etiqueta">Equipos registrados de este cliente</p>
            <div class="grid gap-2 sm:grid-cols-2">
              <For each={cliente.latest?.equipos}>
                {(e) => (
                  <button
                    type="button"
                    disabled={errorEquipoAbierto(e)}
                    onClick={() => usarEquipo(e)}
                    class="rounded-lg border px-4 py-3 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50"
                    classList={{
                      'border-marca-600 bg-marca-50 ring-2 ring-marca-100': equipoId() === e.id_equipo,
                      'border-slate-200 hover:border-marca-500': equipoId() !== e.id_equipo,
                    }}
                  >
                    <span class="block font-medium">
                      {e.marca} {e.modelo} <span class="font-normal text-slate-500">· {etiquetaTipo(e.tipo_dispositivo)}</span>
                    </span>
                    <span class="block font-mono text-xs text-slate-500">{e.numero_serie_imei}</span>
                    <Show when={errorEquipoAbierto(e)}>
                      <span class="mt-1 block text-xs font-medium text-amber-700">Ya tiene una orden abierta</span>
                    </Show>
                  </button>
                )}
              </For>
              <button
                type="button"
                onClick={equipoNuevo}
                class="rounded-lg border border-dashed px-4 py-3 text-left text-sm"
                classList={{
                  'border-marca-600 bg-marca-50 font-medium text-marca-700': modoEquipo() === 'nuevo',
                  'border-slate-300 text-slate-600 hover:border-marca-500': modoEquipo() !== 'nuevo',
                }}
              >
                + Equipo nuevo
              </button>
            </div>
          </div>
        </Show>
        <FormEquipo datos={equipo} set={setEquipo} errores={errores()} prefijo="equipo." />
      </Tarjeta>

      {/* ------------------------------------------------ 3. Orden */}
      <Tarjeta titulo="3. Orden de reparación">
        <div class="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Técnico responsable" error={errores()['tecnico_id']} ayuda="Puedes asignarlo después.">
            <select class="campo" value={orden.tecnico_id} onChange={(e) => setOrden('tecnico_id', e.currentTarget.value)}>
              <option value="">Sin asignar</option>
              <For each={tecnicos()?.datos}>
                {(t) => (
                  <option value={t.id_usuario}>
                    {t.nombre_completo} — {t.ordenes_abiertas} en curso
                  </option>
                )}
              </For>
            </select>
          </Campo>
          <Campo etiqueta="Fecha compromiso" error={errores()['fecha_compromiso']}>
            <input
              class="campo"
              type="date"
              min={hoyISO()}
              value={orden.fecha_compromiso}
              onInput={(e) => setOrden('fecha_compromiso', e.currentTarget.value)}
            />
          </Campo>
          <Campo etiqueta="Observaciones" error={errores()['observaciones']} class="sm:col-span-2">
            <textarea
              class="campo"
              rows={2}
              placeholder="Contraseña/patrón proporcionado, respaldo solicitado, instrucciones del cliente…"
              value={orden.observaciones}
              onInput={(e) => setOrden('observaciones', e.currentTarget.value)}
            />
          </Campo>
        </div>

        <div class="mt-5 rounded-lg bg-slate-50 p-4">
          <p class="text-sm font-semibold">Anticipo (opcional)</p>
          <div class="mt-3 grid gap-4 sm:grid-cols-3">
            <Campo etiqueta="Monto" error={errores()['anticipo.monto']}>
              <div class="relative">
                <span class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400">$</span>
                <input
                  class="campo pl-7"
                  type="number"
                  min="0"
                  step="0.01"
                  inputmode="decimal"
                  placeholder="0.00"
                  value={orden.anticipo}
                  onInput={(e) => setOrden('anticipo', e.currentTarget.value)}
                />
              </div>
            </Campo>
            <Campo etiqueta="Método de pago">
              <select class="campo" value={orden.metodo_pago} onChange={(e) => setOrden('metodo_pago', e.currentTarget.value)}>
                <For each={METODOS_PAGO}>{(m) => <option value={m.valor}>{m.etiqueta}</option>}</For>
              </select>
            </Campo>
            <Show when={orden.metodo_pago !== 'efectivo'}>
              <Campo etiqueta="Referencia / autorización">
                <input class="campo" value={orden.referencia} onInput={(e) => setOrden('referencia', e.currentTarget.value)} />
              </Campo>
            </Show>
          </div>
        </div>
      </Tarjeta>

      {/* ------------------------------------------------ Barra de acción fija */}
      <div class="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 backdrop-blur lg:left-64 print:hidden">
        <div class="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <p class="text-sm text-slate-500">
            <Show when={Number(orden.anticipo) > 0} fallback="Sin anticipo">
              Anticipo: <span class="font-semibold text-slate-800">{dinero(Number(orden.anticipo))}</span>
            </Show>
          </p>
          <button type="submit" class="boton-primario px-6" disabled={enviando()}>
            {enviando() ? 'Guardando…' : 'Registrar y generar comprobante'}
          </button>
        </div>
      </div>
    </form>
  );
}
