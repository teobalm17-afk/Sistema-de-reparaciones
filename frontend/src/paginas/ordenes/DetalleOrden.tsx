import { createEffect, createResource, createSignal, For, Show } from 'solid-js';
import { A, useNavigate, useParams } from '@solidjs/router';
import { api, ApiError, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dinero, ESTATUS, etiquetaConcepto, etiquetaMetodo, etiquetaSerie, etiquetaTipo, fecha, fechaHora, telefono } from '../../lib/formato';
import type { DetalleOrden as Detalle, EventoBitacora, Listado, Refaccion, Tecnico } from '../../lib/tipos';
import { FormCobro } from '../../componentes/FormCobro';
import { Aviso, Campo, Cargando, InsigniaEstatus, Modal, Tarjeta } from '../../componentes/ui';

/** Texto legible para cada evento de la bitácora de la orden. */
function describir(ev: EventoBitacora): string {
  const d = ev.detalle as Record<string, string | number | null>;
  const est = (v: unknown) => ESTATUS[String(v)]?.etiqueta ?? String(v);
  switch (ev.accion) {
    case 'CREAR_ORDEN':
      return 'Orden creada en recepción';
    case 'CAMBIO_ESTATUS':
      return `Estatus: ${est(d.de)} → ${est(d.a)}${d.motivo && d.a === 'cancelado' ? ` (${d.motivo})` : ''}`;
    case 'ASIGNAR_TECNICO':
      return d.a ? 'Técnico asignado / reasignado' : 'Se quitó el técnico';
    case 'REGISTRAR_DIAGNOSTICO':
      return 'Diagnóstico registrado';
    case 'CAMBIO_MANO_OBRA':
      return `Mano de obra: ${dinero(Number(d.de))} → ${dinero(Number(d.a))}`;
    case 'CAMBIO_FECHA_COMPROMISO':
      return `Fecha compromiso: ${fecha(String(d.de ?? ''))} → ${fecha(String(d.a ?? ''))}`;
    case 'AGREGAR_REFACCION':
      return `Refacción agregada (${d.cantidad} × ${dinero(Number(d.precio_unitario))})`;
    case 'QUITAR_REFACCION':
      return `Refacción retirada (${d.cantidad}) · regresó al inventario`;
    case 'REGISTRAR_INGRESO':
      return `Cobro: ${etiquetaConcepto(String(d.concepto))} ${dinero(Number(d.monto))} (${etiquetaMetodo(String(d.metodo_pago))})`;
    case 'REGISTRAR_EGRESO':
      return `Egreso: ${etiquetaConcepto(String(d.concepto))} ${dinero(Number(d.monto))}`;
    default:
      return ev.accion;
  }
}

export default function DetalleOrden() {
  const params = useParams();
  const auth = useAuth();
  const navegar = useNavigate();
  const [detalle, { refetch }] = createResource(() => params.id, (id) => api.get<Detalle>(`/reparaciones/${id}`));
  const o = () => detalle.latest?.orden;
  const final = () => ['entregado', 'cancelado'].includes(o()?.estatus ?? '');

  const [aviso, setAviso] = createSignal<{ tipo: 'error' | 'exito'; texto: string } | null>(null);
  const [ocupado, setOcupado] = createSignal(false);

  const accion = async (fn: () => Promise<unknown>, exito: string) => {
    setOcupado(true);
    setAviso(null);
    try {
      await fn();
      setAviso({ tipo: 'exito', texto: exito });
      await refetch();
      return true;
    } catch (err) {
      setAviso({ tipo: 'error', texto: err instanceof ApiError ? err.message : 'Ocurrió un error.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return false;
    } finally {
      setOcupado(false);
    }
  };

  // ------------------------------------------------------------ Estatus
  const [cancelando, setCancelando] = createSignal(false);
  const [motivo, setMotivo] = createSignal('');
  const cambiarEstatus = (a: string) => {
    if (a === 'cancelado') {
      setMotivo('');
      setCancelando(true);
      return;
    }
    accion(() => api.post(`/reparaciones/${params.id}/estatus`, { estatus: a }), `Estatus actualizado: ${ESTATUS[a]?.etiqueta ?? a}.`);
  };
  const confirmarCancelacion = async (e: SubmitEvent) => {
    e.preventDefault();
    const ok = await accion(
      () => api.post(`/reparaciones/${params.id}/estatus`, { estatus: 'cancelado', motivo_cancelacion: motivo() }),
      'Orden cancelada.',
    );
    if (ok) setCancelando(false);
  };

  // ------------------------------------------------------------ Diagnóstico
  const [diagnostico, setDiagnostico] = createSignal('');
  const [manoObra, setManoObra] = createSignal('');
  createEffect(() => {
    const ord = o();
    if (ord) {
      setDiagnostico(ord.diagnostico ?? '');
      setManoObra(String(ord.costo_mano_obra ?? 0));
    }
  });
  const guardarDiagnostico = (e: SubmitEvent) => {
    e.preventDefault();
    accion(
      () => api.patch(`/reparaciones/${params.id}/diagnostico`, { diagnostico: diagnostico(), costo_mano_obra: Number(manoObra() || 0) }),
      'Diagnóstico guardado.',
    );
  };

  // ------------------------------------------------------------ Técnico
  const [tecnicos] = createResource(
    () => auth.puede('reparaciones:asignar_tecnico'),
    () => api.get<{ datos: Tecnico[] }>('/tecnicos'),
  );
  const asignar = (valor: string) =>
    accion(
      () => api.patch(`/reparaciones/${params.id}/tecnico`, { tecnico_id: valor ? Number(valor) : null }),
      'Técnico actualizado.',
    );

  // ------------------------------------------------------------ Datos de mostrador
  const [editandoDatos, setEditandoDatos] = createSignal(false);
  const [fechaComp, setFechaComp] = createSignal('');
  const [obs, setObs] = createSignal('');
  const abrirDatos = () => {
    setFechaComp(o()?.fecha_compromiso?.slice(0, 10) ?? '');
    setObs(o()?.observaciones ?? '');
    setEditandoDatos(true);
  };
  const guardarDatos = async (e: SubmitEvent) => {
    e.preventDefault();
    const ok = await accion(
      () => api.patch(`/reparaciones/${params.id}/datos`, { fecha_compromiso: fechaComp() || null, observaciones: obs() }),
      'Datos actualizados.',
    );
    if (ok) setEditandoDatos(false);
  };

  // ------------------------------------------------------------ Refacciones
  const [busRef, setBusRef] = createSignal('');
  const [terminoRef, setTerminoRef] = createSignal('');
  const [refSel, setRefSel] = createSignal<Refaccion | null>(null);
  const [cantidad, setCantidad] = createSignal('1');
  let esperaRef: number | undefined;
  const [opciones] = createResource(terminoRef, (t) =>
    api.get<Listado<Refaccion>>(`/refacciones${qs({ buscar: t, con_stock: 1, limite: 8 })}`),
  );
  const buscarRef = (v: string) => {
    setBusRef(v);
    setRefSel(null);
    clearTimeout(esperaRef);
    esperaRef = window.setTimeout(() => setTerminoRef(v.trim()), 250);
  };
  const agregarRefaccion = async (e: SubmitEvent) => {
    e.preventDefault();
    const r = refSel();
    if (!r) return;
    const ok = await accion(
      () => api.post(`/reparaciones/${params.id}/refacciones`, { refaccion_id: r.id_refaccion, cantidad: Number(cantidad()) }),
      `Se agregó ${cantidad()} × ${r.nombre}. Stock descontado.`,
    );
    if (ok) {
      setRefSel(null);
      setBusRef('');
      setTerminoRef('');
      setCantidad('1');
    }
  };
  const quitarRefaccion = (linea: number, nombre: string) => {
    if (!confirm(`¿Quitar "${nombre}" de la orden? Regresará al inventario.`)) return;
    accion(() => api.delete(`/reparaciones/${params.id}/refacciones/${linea}`), 'Refacción retirada y devuelta al inventario.');
  };

  // ------------------------------------------------------------ Cobro
  const [cobrando, setCobrando] = createSignal(false);
  const alCobrar = (idMov: number) => {
    setCobrando(false);
    refetch();
    navegar(`/caja/ticket/${idMov}`);
  };

  return (
    <div>
      <A href="/ordenes" class="text-sm text-slate-500 hover:text-slate-800">
        ← Órdenes
      </A>

      <Show when={!detalle.error} fallback={<div class="mt-4"><Aviso tipo="error">{(detalle.error as unknown as Error)?.message}</Aviso></div>}>
        <Show when={detalle.latest} fallback={<Cargando />}>
          {(d) => (
            <>
              {/* ------------------------------------------------ Encabezado */}
              <div class="mt-2 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div class="flex flex-wrap items-center gap-3">
                    <h1 class="font-mono text-2xl font-bold tracking-tight">{d().orden.folio}</h1>
                    <InsigniaEstatus estatus={d().orden.estatus} />
                    <Show when={d().orden.vencida}>
                      <span class="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">Vencida</span>
                    </Show>
                  </div>
                  <p class="mt-1 text-sm text-slate-500">
                    Recibida el {fechaHora(d().orden.fecha_recepcion)} por {d().orden.cajero_nombre}
                  </p>
                </div>
                <div class="flex flex-wrap gap-2">
                  <A href={`/ordenes/${d().orden.id_reparacion}/ticket-recepcion`} class="boton-secundario">
                    Comprobante de recepción
                  </A>
                  <Show when={auth.puede('caja:cobrar') && !final() && (d().orden.saldo_pendiente > 0 || d().orden.total_estimado === 0)}>
                    <button type="button" class="boton-secundario" onClick={() => setCobrando(true)}>
                      Cobrar
                    </button>
                  </Show>
                </div>
              </div>

              <Show when={aviso()}>
                {(a) => (
                  <div class="mt-4">
                    <Aviso tipo={a().tipo}>{a().texto}</Aviso>
                  </div>
                )}
              </Show>

              {/* ------------------------------------------------ Acciones de estatus */}
              <Show when={d().transiciones.length > 0}>
                <div class="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
                  <span class="mr-2 text-sm font-medium text-slate-600">Siguiente paso:</span>
                  <For each={d().transiciones}>
                    {(t) => (
                      <button
                        type="button"
                        disabled={ocupado() || (t.a === 'entregado' && d().orden.saldo_pendiente > 0)}
                        onClick={() => cambiarEstatus(t.a)}
                        class={t.a === 'cancelado' ? 'boton border border-red-200 bg-white text-red-700 hover:bg-red-50' : 'boton-primario'}
                      >
                        {t.etiqueta}
                      </button>
                    )}
                  </For>
                  <Show when={d().orden.estatus === 'reparado' && d().orden.saldo_pendiente > 0}>
                    <span class="text-sm text-amber-700">
                      Saldo pendiente de {dinero(d().orden.saldo_pendiente)}: cóbralo antes de entregar.
                    </span>
                  </Show>
                  <Show when={d().orden.estatus === 'recibido' && !d().orden.tecnico_id}>
                    <span class="text-sm text-amber-700">Asigna un técnico para iniciar el diagnóstico.</span>
                  </Show>
                </div>
              </Show>

              <div class="mt-6 grid gap-6 lg:grid-cols-3">
                {/* ================================================ Columna principal */}
                <div class="space-y-6 lg:col-span-2">
                  <Tarjeta titulo="Equipo">
                    <div class="grid gap-4 text-sm sm:grid-cols-2">
                      <div>
                        <p class="text-slate-500">Dispositivo</p>
                        <p class="font-semibold">
                          {etiquetaTipo(d().orden.tipo_dispositivo)} · {d().orden.marca} {d().orden.modelo}
                        </p>
                      </div>
                      <div>
                        <p class="text-slate-500">{etiquetaSerie(d().orden.tipo_dispositivo)}</p>
                        <p class="font-mono font-semibold">{d().orden.numero_serie_imei}</p>
                      </div>
                      <div class="sm:col-span-2">
                        <p class="text-slate-500">Falla reportada</p>
                        <p class="whitespace-pre-line">{d().orden.falla_reportada}</p>
                      </div>
                      <div>
                        <p class="text-slate-500">Estado físico al ingreso</p>
                        <p class="whitespace-pre-line">{d().orden.estado_fisico_ingreso}</p>
                      </div>
                      <div>
                        <p class="text-slate-500">Accesorios recibidos</p>
                        <p>{d().orden.accesorios_incluidos.length ? d().orden.accesorios_incluidos.join(', ') : 'Ninguno'}</p>
                      </div>
                    </div>
                  </Tarjeta>

                  <Tarjeta titulo="Diagnóstico y mano de obra">
                    <Show
                      when={d().puedeEditarDiagnostico}
                      fallback={
                        <div class="text-sm">
                          <p class="whitespace-pre-line">{d().orden.diagnostico || <span class="text-slate-400">Sin diagnóstico registrado.</span>}</p>
                          <p class="mt-3 text-slate-500">
                            Mano de obra: <span class="font-semibold text-slate-800">{dinero(d().orden.costo_mano_obra)}</span>
                          </p>
                        </div>
                      }
                    >
                      <form onSubmit={guardarDiagnostico} class="space-y-4">
                        <Campo etiqueta="Diagnóstico técnico" ayuda="Obligatorio antes de enviar a autorización del cliente.">
                          <textarea class="campo" rows={4} value={diagnostico()} onInput={(e) => setDiagnostico(e.currentTarget.value)} />
                        </Campo>
                        <div class="flex flex-wrap items-end gap-3">
                          <Campo etiqueta="Costo de mano de obra" class="w-48">
                            <input
                              class="campo"
                              type="number"
                              min="0"
                              step="0.01"
                              value={manoObra()}
                              onInput={(e) => setManoObra(e.currentTarget.value)}
                            />
                          </Campo>
                          <button type="submit" class="boton-primario mb-px" disabled={ocupado()}>
                            Guardar diagnóstico
                          </button>
                        </div>
                      </form>
                    </Show>
                  </Tarjeta>

                  <Tarjeta titulo="Refacciones utilizadas">
                    <div class="-mx-5 -mt-5 overflow-x-auto">
                      <table class="w-full text-left text-sm">
                        <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                          <tr>
                            <th class="px-5 py-2.5 font-medium">Refacción</th>
                            <th class="px-5 py-2.5 text-center font-medium">Cant.</th>
                            <th class="px-5 py-2.5 text-right font-medium">Precio</th>
                            <th class="px-5 py-2.5 text-right font-medium">Subtotal</th>
                            <th class="px-5 py-2.5" />
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">
                          <For
                            each={d().refacciones}
                            fallback={
                              <tr>
                                <td colspan="5" class="px-5 py-6 text-center text-slate-500">
                                  Sin refacciones.
                                </td>
                              </tr>
                            }
                          >
                            {(r) => (
                              <tr>
                                <td class="px-5 py-2.5">
                                  {r.nombre}
                                  <span class="block font-mono text-xs text-slate-500">
                                    {r.sku} · {r.registro}
                                  </span>
                                </td>
                                <td class="px-5 py-2.5 text-center">{r.cantidad}</td>
                                <td class="px-5 py-2.5 text-right">{dinero(r.precio_unitario)}</td>
                                <td class="px-5 py-2.5 text-right font-medium">{dinero(r.subtotal)}</td>
                                <td class="px-5 py-2.5 text-right">
                                  <Show when={d().puedeConsumir}>
                                    <button
                                      type="button"
                                      class="text-xs font-medium text-red-600 hover:underline"
                                      onClick={() => quitarRefaccion(r.id_reparacion_refaccion, r.nombre)}
                                    >
                                      Quitar
                                    </button>
                                  </Show>
                                </td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </div>

                    <Show
                      when={d().puedeConsumir}
                      fallback={
                        <Show when={auth.puede('refacciones:consumir') && !final()}>
                          <p class="mt-4 text-xs text-slate-500">
                            Las refacciones se agregan cuando la orden está en diagnóstico o en reparación.
                          </p>
                        </Show>
                      }
                    >
                      <form onSubmit={agregarRefaccion} class="mt-4 rounded-lg bg-slate-50 p-4">
                        <p class="mb-2 text-sm font-semibold">Agregar refacción (se descuenta del inventario)</p>
                        <div class="flex flex-wrap gap-2">
                          <div class="relative min-w-60 flex-1">
                            <input
                              class="campo"
                              placeholder="Buscar por SKU, nombre o modelo compatible…"
                              value={refSel() ? `${refSel()!.sku} · ${refSel()!.nombre}` : busRef()}
                              onInput={(e) => buscarRef(e.currentTarget.value)}
                            />
                            <Show when={!refSel() && terminoRef() && opciones.latest}>
                              <div class="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                                <For
                                  each={opciones.latest?.datos}
                                  fallback={<p class="px-3 py-2 text-sm text-slate-500">Sin coincidencias con stock disponible.</p>}
                                >
                                  {(r) => (
                                    <button
                                      type="button"
                                      class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-marca-50"
                                      onClick={() => setRefSel(r)}
                                    >
                                      <span>
                                        <span class="font-mono text-xs text-slate-500">{r.sku}</span> {r.nombre}
                                        <Show when={r.compatibilidad}>
                                          <span class="block text-xs text-slate-500">{r.compatibilidad}</span>
                                        </Show>
                                      </span>
                                      <span class="whitespace-nowrap text-right text-xs">
                                        {dinero(r.precio_publico)}
                                        <span class="block text-slate-500">stock {r.stock_actual}</span>
                                      </span>
                                    </button>
                                  )}
                                </For>
                              </div>
                            </Show>
                          </div>
                          <input
                            class="campo w-24"
                            type="number"
                            min="1"
                            max={refSel()?.stock_actual ?? 999}
                            value={cantidad()}
                            onInput={(e) => setCantidad(e.currentTarget.value)}
                          />
                          <button type="submit" class="boton-primario" disabled={!refSel() || ocupado()}>
                            Agregar
                          </button>
                        </div>
                      </form>
                    </Show>
                  </Tarjeta>

                  <Tarjeta titulo="Historial de la orden">
                    <ol class="relative space-y-4 border-l border-slate-200 pl-5">
                      <For each={d().bitacora}>
                        {(ev) => (
                          <li class="text-sm">
                            <span class="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-marca-500" />
                            <p class="font-medium">{describir(ev)}</p>
                            <p class="text-xs text-slate-500">
                              {fechaHora(ev.fecha)} · {ev.usuario ?? 'Sistema'}
                            </p>
                          </li>
                        )}
                      </For>
                    </ol>
                  </Tarjeta>
                </div>

                {/* ================================================ Columna lateral */}
                <div class="space-y-6">
                  <Tarjeta titulo="Cuenta">
                    <dl class="space-y-2 text-sm">
                      <div class="flex justify-between">
                        <dt class="text-slate-500">Mano de obra</dt>
                        <dd>{dinero(d().orden.costo_mano_obra)}</dd>
                      </div>
                      <div class="flex justify-between">
                        <dt class="text-slate-500">Refacciones</dt>
                        <dd>{dinero(d().orden.costo_refacciones)}</dd>
                      </div>
                      <div class="flex justify-between border-t border-slate-100 pt-2 font-semibold">
                        <dt>Total</dt>
                        <dd>{dinero(d().orden.total_estimado)}</dd>
                      </div>
                      <div class="flex justify-between">
                        <dt class="text-slate-500">Pagado</dt>
                        <dd>{dinero(d().orden.total_pagado)}</dd>
                      </div>
                      <div class="flex justify-between text-base font-bold" classList={{ 'text-amber-700': d().orden.saldo_pendiente > 0 }}>
                        <dt>Saldo</dt>
                        <dd>{dinero(d().orden.saldo_pendiente)}</dd>
                      </div>
                    </dl>
                    <Show when={d().pagos.length > 0}>
                      <ul class="mt-4 space-y-2 border-t border-slate-100 pt-3 text-sm">
                        <For each={d().pagos}>
                          {(p) => (
                            <li class="flex items-start justify-between gap-2">
                              <span>
                                {etiquetaConcepto(p.concepto)}
                                <span class="block text-xs text-slate-500">
                                  {fechaHora(p.fecha)} · {etiquetaMetodo(p.metodo_pago)}
                                </span>
                              </span>
                              <span class="text-right">
                                <span classList={{ 'text-red-600': p.tipo === 'egreso' }}>
                                  {p.tipo === 'egreso' ? '−' : ''}
                                  {dinero(p.monto)}
                                </span>
                                <A href={`/caja/ticket/${p.id_movimiento}`} class="block text-xs text-marca-600 hover:underline">
                                  Ticket
                                </A>
                              </span>
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                  </Tarjeta>

                  <Tarjeta titulo="Cliente">
                    <p class="font-semibold">
                      <Show when={auth.puede('clientes:leer')} fallback={d().orden.cliente_nombre}>
                        <A href={`/clientes/${d().orden.id_cliente}`} class="hover:underline">
                          {d().orden.cliente_nombre}
                        </A>
                      </Show>
                    </p>
                    <p class="text-sm text-slate-600">{telefono(d().orden.cliente_telefono)}</p>
                    <Show when={d().orden.cliente_correo}>
                      <p class="text-sm text-slate-600 break-all">{d().orden.cliente_correo}</p>
                    </Show>
                  </Tarjeta>

                  <Tarjeta titulo="Técnico responsable">
                    <Show
                      when={auth.puede('reparaciones:asignar_tecnico') && !final()}
                      fallback={<p class="text-sm">{d().orden.tecnico_nombre ?? 'Sin asignar'}</p>}
                    >
                      <select
                        class="campo"
                        value={d().orden.tecnico_id ?? ''}
                        disabled={ocupado()}
                        onChange={(e) => asignar(e.currentTarget.value)}
                      >
                        <option value="" disabled={d().orden.estatus !== 'recibido'} selected={!d().orden.tecnico_id}>
                          Sin asignar
                        </option>
                        <For each={tecnicos.latest?.datos}>
                          {(t) => (
                            <option value={t.id_usuario} selected={t.id_usuario === d().orden.tecnico_id}>
                              {t.nombre_completo} ({t.ordenes_abiertas} en curso)
                            </option>
                          )}
                        </For>
                      </select>
                    </Show>
                  </Tarjeta>

                  <Tarjeta
                    titulo="Fechas y notas"
                    acciones={
                      <Show when={auth.puede('reparaciones:crear') && !final()}>
                        <button type="button" class="text-sm font-medium text-marca-600 hover:underline" onClick={abrirDatos}>
                          Editar
                        </button>
                      </Show>
                    }
                  >
                    <dl class="space-y-2 text-sm">
                      <div class="flex justify-between">
                        <dt class="text-slate-500">Compromiso</dt>
                        <dd classList={{ 'font-semibold text-red-600': !!d().orden.vencida }}>{fecha(d().orden.fecha_compromiso)}</dd>
                      </div>
                      <Show when={d().orden.fecha_autorizacion}>
                        <div class="flex justify-between">
                          <dt class="text-slate-500">Autorizada</dt>
                          <dd>{fechaHora(d().orden.fecha_autorizacion)}</dd>
                        </div>
                      </Show>
                      <Show when={d().orden.fecha_reparado}>
                        <div class="flex justify-between">
                          <dt class="text-slate-500">Reparada</dt>
                          <dd>{fechaHora(d().orden.fecha_reparado)}</dd>
                        </div>
                      </Show>
                      <Show when={d().orden.fecha_entrega}>
                        <div class="flex justify-between">
                          <dt class="text-slate-500">Entregada</dt>
                          <dd>{fechaHora(d().orden.fecha_entrega)}</dd>
                        </div>
                      </Show>
                      <Show when={d().orden.fecha_cancelacion}>
                        <div class="flex justify-between">
                          <dt class="text-slate-500">Cancelada</dt>
                          <dd>{fechaHora(d().orden.fecha_cancelacion)}</dd>
                        </div>
                        <p class="text-red-700">Motivo: {d().orden.motivo_cancelacion}</p>
                      </Show>
                    </dl>
                    <Show when={d().orden.observaciones}>
                      <p class="mt-3 whitespace-pre-line border-t border-slate-100 pt-3 text-sm">{d().orden.observaciones}</p>
                    </Show>
                  </Tarjeta>
                </div>
              </div>
            </>
          )}
        </Show>
      </Show>

      <Modal abierto={cancelando()} titulo="Cancelar orden" alCerrar={() => setCancelando(false)} ancho="max-w-md">
        <form onSubmit={confirmarCancelacion} class="space-y-4">
          <p class="text-sm text-slate-600">
            La orden quedará cerrada y no podrá modificarse. Si hubo anticipo y se devuelve, regístralo en Caja como devolución.
          </p>
          <Campo etiqueta="Motivo de cancelación" requerido>
            <input class="campo" required minLength={3} value={motivo()} onInput={(e) => setMotivo(e.currentTarget.value)} />
          </Campo>
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setCancelando(false)}>
              Volver
            </button>
            <button type="submit" class="boton bg-red-600 text-white hover:bg-red-700" disabled={ocupado()}>
              Cancelar orden
            </button>
          </div>
        </form>
      </Modal>

      <Modal abierto={editandoDatos()} titulo="Fechas y notas" alCerrar={() => setEditandoDatos(false)} ancho="max-w-md">
        <form onSubmit={guardarDatos} class="space-y-4">
          <Campo etiqueta="Fecha compromiso">
            <input class="campo" type="date" value={fechaComp()} onInput={(e) => setFechaComp(e.currentTarget.value)} />
          </Campo>
          <Campo etiqueta="Observaciones">
            <textarea class="campo" rows={3} value={obs()} onInput={(e) => setObs(e.currentTarget.value)} />
          </Campo>
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setEditandoDatos(false)}>
              Cancelar
            </button>
            <button type="submit" class="boton-primario" disabled={ocupado()}>
              Guardar
            </button>
          </div>
        </form>
      </Modal>

      <FormCobro orden={o() ?? null} abierto={cobrando()} alCerrar={() => setCobrando(false)} alCobrar={alCobrar} />
    </div>
  );
}
