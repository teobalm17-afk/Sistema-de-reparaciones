import { createResource, createSignal, For, Show, type JSX } from 'solid-js';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dinero, ESTATUS, etiquetaConcepto, etiquetaMetodo, etiquetaTipo, fecha, hoyISO, rangoMes } from '../../lib/formato';
import { Aviso, Campo, Cargando, Tarjeta } from '../../componentes/ui';

interface Operativos {
  resumen: { recibidas: number; reparadas: number; entregadas: number; canceladas: number };
  porEstatus: { estatus: string; total: number }[];
  porTipo: { tipo_dispositivo: string; total: number }[];
  productividad: {
    id_usuario: number;
    tecnico: string;
    asignadas: number | null;
    reparadas: number | null;
    entregadas: number | null;
    mano_obra_entregada: number;
    horas_promedio: number | null;
    en_curso: number | null;
  }[];
  refacciones: { sku: string; nombre: string; cantidad: number; importe: number; ordenes: number }[];
}

interface Financieros {
  totales: { ingresos: number; egresos: number; balance: number };
  porDia: { dia: string; ingresos: number; egresos: number; balance: number }[];
  porConcepto: { tipo: string; concepto: string; cantidad: number; total: number }[];
  porMetodo: { metodo_pago: string; ingresos: number; egresos: number }[];
  margen: { venta_refacciones: number; costo_refacciones: number };
  porCobrar: { total: number; ordenes: number };
}

function Barra(props: { valor: number; maximo: number; clase?: string }) {
  const ancho = () => (props.maximo > 0 ? Math.max(2, (props.valor / props.maximo) * 100) : 0);
  return (
    <div class="h-2.5 w-full rounded-full bg-slate-100">
      <div class={`h-2.5 rounded-full ${props.clase ?? 'bg-marca-500'}`} style={{ width: `${ancho()}%` }} />
    </div>
  );
}

function Cifra(props: { titulo: string; valor: JSX.Element; clase?: string }) {
  return (
    <div class="rounded-xl border border-slate-200 bg-white p-4">
      <p class="text-xs font-medium uppercase tracking-wide text-slate-500">{props.titulo}</p>
      <p class={`mt-1 text-2xl font-semibold ${props.clase ?? ''}`}>{props.valor}</p>
    </div>
  );
}

export default function Reportes() {
  const auth = useAuth();
  const [rango, setRango] = createSignal(rangoMes(0));

  const [ops] = createResource(
    () => (auth.puede('reportes:operativos') ? rango() : false),
    (r) => api.get<Operativos>(`/reportes/operativos${qs(r)}`),
  );
  const [fin] = createResource(
    () => (auth.puede('reportes:financieros') ? rango() : false),
    (r) => api.get<Financieros>(`/reportes/financieros${qs(r)}`),
  );

  const presets = [
    { etiqueta: 'Hoy', rango: () => ({ desde: hoyISO(), hasta: hoyISO() }) },
    { etiqueta: 'Últimos 7 días', rango: () => ({ desde: hoyISO(-6), hasta: hoyISO() }) },
    { etiqueta: 'Este mes', rango: () => rangoMes(0) },
    { etiqueta: 'Mes pasado', rango: () => rangoMes(-1) },
  ];

  return (
    <div>
      <style>{'@page { size: letter; margin: 12mm; }'}</style>
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">Reportes</h1>
          <p class="text-sm text-slate-500">
            Del {fecha(rango().desde)} al {fecha(rango().hasta)}
          </p>
        </div>
        <div class="flex flex-wrap items-end gap-2 print:hidden">
          <For each={presets}>
            {(p) => (
              <button type="button" class="boton-secundario py-2" onClick={() => setRango(p.rango())}>
                {p.etiqueta}
              </button>
            )}
          </For>
          <Campo etiqueta="Desde" class="w-40">
            <input class="campo py-2" type="date" value={rango().desde} onChange={(e) => setRango((r) => ({ ...r, desde: e.currentTarget.value }))} />
          </Campo>
          <Campo etiqueta="Hasta" class="w-40">
            <input class="campo py-2" type="date" value={rango().hasta} onChange={(e) => setRango((r) => ({ ...r, hasta: e.currentTarget.value }))} />
          </Campo>
          <button type="button" class="boton-primario py-2" onClick={() => window.print()}>
            Imprimir
          </button>
        </div>
      </div>

      {/* ============================================================ Operativos */}
      <Show when={auth.puede('reportes:operativos')}>
        <h2 class="mt-8 text-lg font-semibold">Operación del taller</h2>
        <Show when={!ops.error} fallback={<Aviso tipo="error">{(ops.error as unknown as Error)?.message}</Aviso>}>
          <Show when={ops.latest} fallback={<Cargando />}>
            {(o) => (
              <div class="mt-3 space-y-6">
                <div class="grid gap-3 sm:grid-cols-4">
                  <Cifra titulo="Recibidas" valor={o().resumen.recibidas} />
                  <Cifra titulo="Reparadas" valor={o().resumen.reparadas} clase="text-emerald-700" />
                  <Cifra titulo="Entregadas" valor={o().resumen.entregadas} />
                  <Cifra titulo="Canceladas" valor={o().resumen.canceladas} clase="text-red-600" />
                </div>

                <div class="grid gap-6 lg:grid-cols-2 print:grid-cols-2">
                  <Tarjeta titulo="Órdenes recibidas · estatus actual">
                    <div class="space-y-3">
                      <For each={o().porEstatus} fallback={<p class="text-sm text-slate-500">Sin órdenes en el periodo.</p>}>
                        {(e) => (
                          <div class="text-sm">
                            <div class="mb-1 flex justify-between">
                              <span>{ESTATUS[e.estatus]?.etiqueta ?? e.estatus}</span>
                              <span class="font-semibold">{e.total}</span>
                            </div>
                            <Barra valor={e.total} maximo={Math.max(...o().porEstatus.map((x) => x.total))} />
                          </div>
                        )}
                      </For>
                    </div>
                  </Tarjeta>
                  <Tarjeta titulo="Por tipo de dispositivo">
                    <div class="space-y-3">
                      <For each={o().porTipo} fallback={<p class="text-sm text-slate-500">Sin órdenes en el periodo.</p>}>
                        {(t) => (
                          <div class="text-sm">
                            <div class="mb-1 flex justify-between">
                              <span>{etiquetaTipo(t.tipo_dispositivo)}</span>
                              <span class="font-semibold">{t.total}</span>
                            </div>
                            <Barra valor={t.total} maximo={Math.max(...o().porTipo.map((x) => x.total))} clase="bg-sky-500" />
                          </div>
                        )}
                      </For>
                    </div>
                  </Tarjeta>
                </div>

                <Tarjeta titulo="Productividad por técnico">
                  <div class="-m-5 overflow-x-auto">
                    <table class="w-full text-left text-sm">
                      <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                        <tr>
                          <th class="px-5 py-2.5 font-medium">Técnico</th>
                          <th class="px-5 py-2.5 text-center font-medium">Recibidas</th>
                          <th class="px-5 py-2.5 text-center font-medium">Reparadas</th>
                          <th class="px-5 py-2.5 text-center font-medium">Entregadas</th>
                          <th class="px-5 py-2.5 text-center font-medium">En curso hoy</th>
                          <th class="px-5 py-2.5 text-center font-medium">Horas prom. a reparar</th>
                          <th class="px-5 py-2.5 text-right font-medium">Mano de obra entregada</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-100">
                        <For each={o().productividad}>
                          {(p) => (
                            <tr>
                              <td class="px-5 py-2.5 font-medium">{p.tecnico}</td>
                              <td class="px-5 py-2.5 text-center">{p.asignadas ?? 0}</td>
                              <td class="px-5 py-2.5 text-center font-semibold text-emerald-700">{p.reparadas ?? 0}</td>
                              <td class="px-5 py-2.5 text-center">{p.entregadas ?? 0}</td>
                              <td class="px-5 py-2.5 text-center">{p.en_curso ?? 0}</td>
                              <td class="px-5 py-2.5 text-center">{p.horas_promedio ?? '—'}</td>
                              <td class="px-5 py-2.5 text-right">{dinero(p.mano_obra_entregada)}</td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Tarjeta>

                <Tarjeta titulo="Refacciones más usadas">
                  <div class="-m-5 overflow-x-auto">
                    <table class="w-full text-left text-sm">
                      <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                        <tr>
                          <th class="px-5 py-2.5 font-medium">Refacción</th>
                          <th class="px-5 py-2.5 text-center font-medium">Piezas</th>
                          <th class="px-5 py-2.5 text-center font-medium">Órdenes</th>
                          <th class="px-5 py-2.5 text-right font-medium">Importe</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-100">
                        <For each={o().refacciones} fallback={<tr><td colspan="4" class="px-5 py-6 text-center text-slate-500">Sin consumo en el periodo.</td></tr>}>
                          {(r) => (
                            <tr>
                              <td class="px-5 py-2.5">
                                {r.nombre} <span class="font-mono text-xs text-slate-500">{r.sku}</span>
                              </td>
                              <td class="px-5 py-2.5 text-center font-semibold">{r.cantidad}</td>
                              <td class="px-5 py-2.5 text-center">{r.ordenes}</td>
                              <td class="px-5 py-2.5 text-right">{dinero(r.importe)}</td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Tarjeta>
              </div>
            )}
          </Show>
        </Show>
      </Show>

      {/* ============================================================ Financieros */}
      <Show when={auth.puede('reportes:financieros')}>
        <h2 class="mt-10 text-lg font-semibold print:break-before-page">Ingresos vs. egresos</h2>
        <Show when={!fin.error} fallback={<Aviso tipo="error">{(fin.error as unknown as Error)?.message}</Aviso>}>
          <Show when={fin.latest} fallback={<Cargando />}>
            {(f) => {
              const maxDia = () => Math.max(1, ...f().porDia.map((d) => Math.max(Number(d.ingresos), Number(d.egresos))));
              const utilidad = () => Number(f().margen.venta_refacciones) - Number(f().margen.costo_refacciones);
              return (
                <div class="mt-3 space-y-6">
                  <div class="grid gap-3 sm:grid-cols-4">
                    <Cifra titulo="Ingresos" valor={dinero(f().totales.ingresos)} clase="text-emerald-700" />
                    <Cifra titulo="Egresos" valor={dinero(f().totales.egresos)} clase="text-red-600" />
                    <Cifra titulo="Balance" valor={dinero(f().totales.balance)} />
                    <Cifra titulo={`Por cobrar (${f().porCobrar.ordenes} órdenes)`} valor={dinero(f().porCobrar.total)} clase="text-amber-700" />
                  </div>

                  <Tarjeta titulo="Por día">
                    <div class="space-y-3">
                      <For each={f().porDia} fallback={<p class="text-sm text-slate-500">Sin movimientos en el periodo.</p>}>
                        {(d) => (
                          <div class="grid grid-cols-[6rem_1fr_7rem] items-center gap-3 text-sm">
                            <span class="text-slate-600">{fecha(d.dia)}</span>
                            <div class="space-y-1">
                              <Barra valor={Number(d.ingresos)} maximo={maxDia()} clase="bg-emerald-500" />
                              <Barra valor={Number(d.egresos)} maximo={maxDia()} clase="bg-red-400" />
                            </div>
                            <span class="text-right font-semibold" classList={{ 'text-red-600': Number(d.balance) < 0 }}>
                              {dinero(d.balance)}
                            </span>
                          </div>
                        )}
                      </For>
                    </div>
                    <p class="mt-3 flex gap-4 text-xs text-slate-500">
                      <span class="flex items-center gap-1.5">
                        <span class="h-2 w-4 rounded bg-emerald-500" /> Ingresos
                      </span>
                      <span class="flex items-center gap-1.5">
                        <span class="h-2 w-4 rounded bg-red-400" /> Egresos
                      </span>
                    </p>
                  </Tarjeta>

                  <div class="grid gap-6 lg:grid-cols-3 print:grid-cols-3">
                    <Tarjeta titulo="Por concepto">
                      <table class="w-full text-sm">
                        <tbody class="divide-y divide-slate-100">
                          <For each={f().porConcepto}>
                            {(c) => (
                              <tr>
                                <td class="py-2">
                                  {etiquetaConcepto(c.concepto)} <span class="text-xs text-slate-500">({c.cantidad})</span>
                                </td>
                                <td class="py-2 text-right font-medium" classList={{ 'text-red-600': c.tipo === 'egreso' }}>
                                  {c.tipo === 'egreso' ? '−' : ''}
                                  {dinero(c.total)}
                                </td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </Tarjeta>
                    <Tarjeta titulo="Por método de pago">
                      <table class="w-full text-sm">
                        <tbody class="divide-y divide-slate-100">
                          <For each={f().porMetodo}>
                            {(m) => (
                              <tr>
                                <td class="py-2">{etiquetaMetodo(m.metodo_pago)}</td>
                                <td class="py-2 text-right">
                                  <span class="text-emerald-700">+{dinero(m.ingresos)}</span>
                                  <span class="block text-xs text-red-600">−{dinero(m.egresos)}</span>
                                </td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </Tarjeta>
                    <Tarjeta titulo="Margen en refacciones">
                      <dl class="space-y-2 text-sm">
                        <div class="flex justify-between">
                          <dt class="text-slate-500">Vendido a clientes</dt>
                          <dd>{dinero(f().margen.venta_refacciones)}</dd>
                        </div>
                        <div class="flex justify-between">
                          <dt class="text-slate-500">Costo de compra</dt>
                          <dd>{dinero(f().margen.costo_refacciones)}</dd>
                        </div>
                        <div class="flex justify-between border-t border-slate-100 pt-2 font-semibold">
                          <dt>Utilidad</dt>
                          <dd class="text-emerald-700">{dinero(utilidad())}</dd>
                        </div>
                      </dl>
                    </Tarjeta>
                  </div>
                </div>
              );
            }}
          </Show>
        </Show>
      </Show>
    </div>
  );
}
