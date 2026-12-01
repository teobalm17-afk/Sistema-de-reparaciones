import { createResource, createSignal, For, Show } from 'solid-js';
import { A, useNavigate, useSearchParams } from '@solidjs/router';
import { api, ApiError, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { CONCEPTOS, dinero, etiquetaConcepto, etiquetaMetodo, fecha, fechaHora, hoyISO, METODOS_PAGO } from '../../lib/formato';
import type { Listado, Movimiento, OrdenLista } from '../../lib/tipos';
import { FormCobro, type OrdenCobrable } from '../../componentes/FormCobro';
import { Aviso, Campo, Cargando, InsigniaEstatus, Tarjeta } from '../../componentes/ui';

interface Corte {
  fecha: string;
  taller: { nombre: string; direccion: string; telefono: string };
  generado_por: string;
  totales: { ingresos: number; egresos: number; balance: number; efectivo_esperado: number; movimientos: number };
  porConcepto: { tipo: string; concepto: string; cantidad: number; total: number }[];
  porMetodo: { metodo_pago: string; ingresos: number; egresos: number; neto: number }[];
  porUsuario: { usuario: string; ingresos: number; egresos: number; movimientos: number }[];
  movimientos: Movimiento[];
}

type Pestana = 'cobrar' | 'movimiento' | 'corte';

export default function Caja() {
  const auth = useAuth();
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();

  const pestanas = () =>
    [
      auth.puede('caja:cobrar') && { clave: 'cobrar' as Pestana, etiqueta: 'Cobrar orden' },
      auth.puede('caja:egresos', 'caja:cobrar') && { clave: 'movimiento' as Pestana, etiqueta: 'Egresos y otros ingresos' },
      auth.puede('caja:corte') && { clave: 'corte' as Pestana, etiqueta: 'Corte de caja' },
    ].filter(Boolean) as { clave: Pestana; etiqueta: string }[];
  const pestana = () => ((params.tab as Pestana) || pestanas()[0]?.clave) ?? 'cobrar';

  return (
    <div>
      <Show when={pestana() === 'corte'}>
        <style>{'@page { size: letter; margin: 12mm; }'}</style>
      </Show>
      <div class="print:hidden">
        <h1 class="text-2xl font-semibold tracking-tight">Caja</h1>
        <div class="mt-4 flex gap-1.5 border-b border-slate-200">
          <For each={pestanas()}>
            {(p) => (
              <button
                type="button"
                class="-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition"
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
      </div>

      <div class="mt-6 print:mt-0">
        <Show when={pestana() === 'cobrar'}>
          <Cobrar alCobrar={(id) => navegar(`/caja/ticket/${id}`)} />
        </Show>
        <Show when={pestana() === 'movimiento'}>
          <OtroMovimiento alGuardar={(id) => navegar(`/caja/ticket/${id}`)} />
        </Show>
        <Show when={pestana() === 'corte'}>
          <CorteCaja />
        </Show>
      </div>
    </div>
  );
}

/* ====================================================================== Cobrar */
function Cobrar(props: { alCobrar: (idMovimiento: number) => void }) {
  const [texto, setTexto] = createSignal('');
  const [termino, setTermino] = createSignal('');
  const [soloListas, setSoloListas] = createSignal(true);
  let espera: number | undefined;

  const [lista, { refetch }] = createResource(
    () => ({ t: termino(), listas: soloListas() }),
    (f) =>
      api.get<Listado<OrdenLista>>(
        `/reparaciones${qs({ estatus: f.listas && !f.t ? 'reparado' : 'abiertas', buscar: f.t, limite: 30 })}`,
      ),
  );
  const [orden, setOrden] = createSignal<OrdenCobrable | null>(null);

  return (
    <div>
      <div class="flex flex-wrap items-center gap-3">
        <input
          class="campo max-w-md flex-1"
          type="search"
          placeholder="Folio, nombre del cliente o IMEI…"
          value={texto()}
          autofocus
          onInput={(e) => {
            const v = e.currentTarget.value;
            setTexto(v);
            clearTimeout(espera);
            espera = window.setTimeout(() => setTermino(v.trim()), 300);
          }}
        />
        <label class="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={soloListas()} onChange={(e) => setSoloListas(e.currentTarget.checked)} />
          Sólo listas para entregar
        </label>
      </div>

      <div class="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <Show when={lista.latest} fallback={<div class="px-5"><Cargando /></div>}>
          <table class="w-full text-left text-sm">
            <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th class="px-4 py-3 font-medium">Folio</th>
                <th class="px-4 py-3 font-medium">Cliente</th>
                <th class="px-4 py-3 font-medium">Estatus</th>
                <th class="px-4 py-3 text-right font-medium">Total</th>
                <th class="px-4 py-3 text-right font-medium">Pagado</th>
                <th class="px-4 py-3 text-right font-medium">Saldo</th>
                <th class="px-4 py-3" />
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <For
                each={lista.latest?.datos}
                fallback={
                  <tr>
                    <td colspan="7" class="px-4 py-10 text-center text-slate-500">
                      Sin órdenes por cobrar en esta vista.
                    </td>
                  </tr>
                }
              >
                {(o) => (
                  <tr>
                    <td class="px-4 py-3 font-mono font-medium">
                      <A href={`/ordenes/${o.id_reparacion}`} class="hover:underline">
                        {o.folio}
                      </A>
                    </td>
                    <td class="px-4 py-3">
                      {o.cliente_nombre}
                      <span class="block text-xs text-slate-500">
                        {o.marca} {o.modelo}
                      </span>
                    </td>
                    <td class="px-4 py-3">
                      <InsigniaEstatus estatus={o.estatus} />
                    </td>
                    <td class="px-4 py-3 text-right">{dinero(o.total_estimado)}</td>
                    <td class="px-4 py-3 text-right">{dinero(o.total_pagado)}</td>
                    <td class="px-4 py-3 text-right font-semibold" classList={{ 'text-amber-700': o.saldo_pendiente > 0 }}>
                      {dinero(o.saldo_pendiente)}
                    </td>
                    <td class="px-4 py-3 text-right">
                      <button
                        type="button"
                        class="boton-primario px-3 py-1.5"
                        disabled={o.total_estimado > 0 && o.saldo_pendiente <= 0}
                        onClick={() => setOrden(o)}
                      >
                        Cobrar
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </div>

      <FormCobro
        orden={orden()}
        abierto={!!orden()}
        alCerrar={() => setOrden(null)}
        alCobrar={(id) => {
          setOrden(null);
          refetch();
          props.alCobrar(id);
        }}
      />
    </div>
  );
}

/* ====================================================================== Egresos / otros ingresos */
function OtroMovimiento(props: { alGuardar: (idMovimiento: number) => void }) {
  const auth = useAuth();
  const opciones = () => [
    ...(auth.puede('caja:egresos') ? ['gasto_operativo', 'compra_refacciones', 'devolucion', 'otro_egreso'] : []),
    ...(auth.puede('caja:cobrar') ? ['venta_mostrador', 'otro_ingreso'] : []),
  ];
  const [concepto, setConcepto] = createSignal(opciones()[0] ?? 'gasto_operativo');
  const [monto, setMonto] = createSignal('');
  const [metodo, setMetodo] = createSignal('efectivo');
  const [referencia, setReferencia] = createSignal('');
  const [descripcion, setDescripcion] = createSignal('');
  const [folio, setFolio] = createSignal('');
  const [error, setError] = createSignal('');
  const [errores, setErrores] = createSignal<Record<string, string>>({});
  const [enviando, setEnviando] = createSignal(false);
  const esEgreso = () => ['gasto_operativo', 'compra_refacciones', 'devolucion', 'otro_egreso'].includes(concepto());

  const enviar = async (e: SubmitEvent) => {
    e.preventDefault();
    setError('');
    setErrores({});
    setEnviando(true);
    try {
      let reparacion_id: number | null = null;
      if (concepto() === 'devolucion') {
        const f = folio().trim().toUpperCase();
        const r = await api.get<Listado<OrdenLista>>(`/reparaciones${qs({ estatus: 'todas', buscar: f, limite: 5 })}`);
        const o = r.datos.find((x) => x.folio === f);
        if (!o) throw new ApiError(422, 'FOLIO', `No se encontró la orden con folio ${f}.`);
        reparacion_id = o.id_reparacion;
      }
      const r = await api.post<{ id_movimiento: number }>('/caja/movimientos', {
        concepto: concepto(),
        reparacion_id,
        monto: Number(monto()),
        metodo_pago: metodo(),
        referencia: referencia(),
        descripcion: descripcion(),
      });
      props.alGuardar(r.id_movimiento);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrores(err.erroresPorCampo);
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} class="max-w-2xl">
      <Tarjeta titulo={esEgreso() ? 'Registrar egreso' : 'Registrar ingreso sin orden'}>
        <div class="space-y-4">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <Campo etiqueta="Concepto" requerido>
            <select class="campo" value={concepto()} onChange={(e) => setConcepto(e.currentTarget.value)}>
              <For each={opciones()}>
                {(c) => (
                  <option value={c}>
                    {['venta_mostrador', 'otro_ingreso'].includes(c) ? 'Ingreso · ' : 'Egreso · '}
                    {CONCEPTOS[c]}
                  </option>
                )}
              </For>
            </select>
          </Campo>
          <Show when={concepto() === 'devolucion'}>
            <Campo etiqueta="Folio de la orden" requerido error={errores()['reparacion_id']} ayuda="Ej. REP-2026-000003. No puede exceder lo pagado.">
              <input class="campo font-mono uppercase" required value={folio()} onInput={(e) => setFolio(e.currentTarget.value)} />
            </Campo>
          </Show>
          <div class="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Monto" requerido error={errores()['monto']}>
              <input class="campo" type="number" min="0.01" step="0.01" required value={monto()} onInput={(e) => setMonto(e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Método">
              <select class="campo" value={metodo()} onChange={(e) => setMetodo(e.currentTarget.value)}>
                <For each={METODOS_PAGO}>{(m) => <option value={m.valor}>{m.etiqueta}</option>}</For>
              </select>
            </Campo>
          </div>
          <Campo etiqueta="Descripción" requerido={esEgreso()} error={errores()['descripcion']}>
            <input
              class="campo"
              placeholder={esEgreso() ? 'Ej. Pago de luz, compra de soldadura, devolución de anticipo…' : 'Ej. Venta de funda'}
              value={descripcion()}
              onInput={(e) => setDescripcion(e.currentTarget.value)}
            />
          </Campo>
          <Show when={metodo() !== 'efectivo'}>
            <Campo etiqueta="Referencia">
              <input class="campo" value={referencia()} onInput={(e) => setReferencia(e.currentTarget.value)} />
            </Campo>
          </Show>
          <div class="flex justify-end">
            <button type="submit" class="boton-primario" disabled={enviando()}>
              {enviando() ? 'Guardando…' : 'Registrar y generar comprobante'}
            </button>
          </div>
        </div>
      </Tarjeta>
    </form>
  );
}

/* ====================================================================== Corte */
function CorteCaja() {
  const [dia, setDia] = createSignal(hoyISO());
  const [corte] = createResource(dia, (f) => api.get<Corte>(`/caja/corte${qs({ fecha: f })}`));

  return (
    <div>
      <div class="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <Campo etiqueta="Día del corte" class="w-52">
          <input class="campo" type="date" max={hoyISO()} value={dia()} onInput={(e) => setDia(e.currentTarget.value || hoyISO())} />
        </Campo>
        <button type="button" class="boton-primario" onClick={() => window.print()} disabled={!corte.latest}>
          Imprimir corte
        </button>
      </div>

      <Show when={!corte.error} fallback={<Aviso tipo="error">{(corte.error as unknown as Error)?.message}</Aviso>}>
        <Show when={corte.latest} fallback={<Cargando />}>
          {(c) => (
            <div class="mt-6 space-y-6 print:mt-0 print:space-y-4 print:text-[12px]">
              <div class="hidden text-center print:block">
                <p class="text-lg font-bold uppercase">{c().taller.nombre}</p>
                <p class="font-semibold">CORTE DE CAJA · {fecha(c().fecha)}</p>
                <p class="text-xs">Generado por {c().generado_por}</p>
              </div>

              <div class="grid gap-3 sm:grid-cols-4">
                <Indicador titulo="Ingresos" valor={dinero(c().totales.ingresos)} clase="text-emerald-700" />
                <Indicador titulo="Egresos" valor={dinero(c().totales.egresos)} clase="text-red-600" />
                <Indicador titulo="Balance del día" valor={dinero(c().totales.balance)} />
                <Indicador titulo="Efectivo esperado en caja" valor={dinero(c().totales.efectivo_esperado)} clase="text-marca-700" />
              </div>

              <Aviso tipo="info">
                El corte suma sólo el dinero que realmente entró o salió este día: los anticipos cuentan el día en que se recibieron y la
                liquidación sólo aporta el saldo restante, por lo que ningún anticipo se cuenta dos veces.
              </Aviso>

              <div class="grid gap-6 lg:grid-cols-3 print:grid-cols-3">
                <Tarjeta titulo="Por método de pago">
                  <table class="w-full text-sm">
                    <tbody class="divide-y divide-slate-100">
                      <For each={c().porMetodo} fallback={<tr><td class="py-2 text-slate-500">Sin movimientos</td></tr>}>
                        {(m) => (
                          <tr>
                            <td class="py-2">{etiquetaMetodo(m.metodo_pago)}</td>
                            <td class="py-2 text-right text-xs text-slate-500">
                              +{dinero(m.ingresos)} / −{dinero(m.egresos)}
                            </td>
                            <td class="py-2 text-right font-semibold">{dinero(m.neto)}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </Tarjeta>
                <Tarjeta titulo="Por concepto">
                  <table class="w-full text-sm">
                    <tbody class="divide-y divide-slate-100">
                      <For each={c().porConcepto} fallback={<tr><td class="py-2 text-slate-500">Sin movimientos</td></tr>}>
                        {(p) => (
                          <tr>
                            <td class="py-2">
                              {etiquetaConcepto(p.concepto)} <span class="text-xs text-slate-500">({p.cantidad})</span>
                            </td>
                            <td class="py-2 text-right font-medium" classList={{ 'text-red-600': p.tipo === 'egreso' }}>
                              {p.tipo === 'egreso' ? '−' : ''}
                              {dinero(p.total)}
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </Tarjeta>
                <Tarjeta titulo="Por usuario">
                  <table class="w-full text-sm">
                    <tbody class="divide-y divide-slate-100">
                      <For each={c().porUsuario} fallback={<tr><td class="py-2 text-slate-500">Sin movimientos</td></tr>}>
                        {(u) => (
                          <tr>
                            <td class="py-2">{u.usuario}</td>
                            <td class="py-2 text-right text-xs text-slate-500">{u.movimientos} mov.</td>
                            <td class="py-2 text-right font-medium">{dinero(u.ingresos - u.egresos)}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </Tarjeta>
              </div>

              <Tarjeta titulo={`Movimientos (${c().totales.movimientos})`}>
                <div class="-m-5 overflow-x-auto">
                  <table class="w-full text-left text-sm">
                    <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th class="px-4 py-2.5 font-medium">Hora</th>
                        <th class="px-4 py-2.5 font-medium">Concepto</th>
                        <th class="px-4 py-2.5 font-medium">Orden / descripción</th>
                        <th class="px-4 py-2.5 font-medium">Método</th>
                        <th class="px-4 py-2.5 font-medium">Usuario</th>
                        <th class="px-4 py-2.5 text-right font-medium">Monto</th>
                        <th class="px-4 py-2.5 print:hidden" />
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      <For
                        each={c().movimientos}
                        fallback={
                          <tr>
                            <td colspan="7" class="px-4 py-8 text-center text-slate-500">
                              Sin movimientos este día.
                            </td>
                          </tr>
                        }
                      >
                        {(m) => (
                          <tr>
                            <td class="px-4 py-2.5 whitespace-nowrap">{fechaHora(m.fecha).slice(11)}</td>
                            <td class="px-4 py-2.5">{etiquetaConcepto(m.concepto)}</td>
                            <td class="px-4 py-2.5">
                              <Show when={m.folio}>
                                <span class="font-mono">{m.folio}</span> · {m.cliente_nombre}
                              </Show>
                              <Show when={m.descripcion}>
                                <span class="block text-xs text-slate-500">{m.descripcion}</span>
                              </Show>
                            </td>
                            <td class="px-4 py-2.5">{etiquetaMetodo(m.metodo_pago)}</td>
                            <td class="px-4 py-2.5">{m.usuario}</td>
                            <td class="px-4 py-2.5 text-right font-medium whitespace-nowrap" classList={{ 'text-red-600': m.tipo === 'egreso' }}>
                              {m.tipo === 'egreso' ? '−' : ''}
                              {dinero(m.monto)}
                            </td>
                            <td class="px-4 py-2.5 text-right print:hidden">
                              <A href={`/caja/ticket/${m.id_movimiento}`} class="text-marca-600 hover:underline">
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

              <div class="hidden grid-cols-2 gap-16 pt-12 text-center text-xs print:grid">
                <div class="border-t border-slate-500 pt-1">Entrega (cajero)</div>
                <div class="border-t border-slate-500 pt-1">Recibe (gerente)</div>
              </div>
            </div>
          )}
        </Show>
      </Show>
    </div>
  );
}

function Indicador(props: { titulo: string; valor: string; clase?: string }) {
  return (
    <div class="rounded-xl border border-slate-200 bg-white p-4">
      <p class="text-xs font-medium uppercase tracking-wide text-slate-500">{props.titulo}</p>
      <p class={`mt-1 text-2xl font-semibold ${props.clase ?? ''}`}>{props.valor}</p>
    </div>
  );
}

export { Indicador };
