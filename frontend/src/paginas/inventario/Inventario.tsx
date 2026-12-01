import { createResource, createSignal, For, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { useNavigate } from '@solidjs/router';
import { api, ApiError, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dinero, METODOS_PAGO } from '../../lib/formato';
import type { Listado, Refaccion } from '../../lib/tipos';
import { Aviso, Campo, Cargando, Modal } from '../../componentes/ui';

type ListadoRef = Listado<Refaccion> & { bajo_stock: number };

const vacia = () => ({
  sku: '',
  nombre: '',
  compatibilidad: '',
  stock_inicial: '0',
  stock_minimo: '1',
  costo_compra: '',
  precio_publico: '',
});

export default function Inventario() {
  const auth = useAuth();
  const navegar = useNavigate();
  const gestiona = () => auth.puede('refacciones:gestionar');

  const [texto, setTexto] = createSignal('');
  const [filtro, setFiltro] = createSignal({ buscar: '', bajo: false, inactivas: false, pagina: 1 });
  let espera: number | undefined;
  const [lista, { refetch }] = createResource(filtro, (f) =>
    api.get<ListadoRef>(
      `/refacciones${qs({ buscar: f.buscar, bajo_stock: f.bajo ? 1 : undefined, inactivas: f.inactivas ? 1 : undefined, pagina: f.pagina, limite: 30 })}`,
    ),
  );
  const paginas = () => (lista.error ? 1 : Math.max(1, Math.ceil((lista.latest?.total ?? 0) / 30)));

  // ------------------------------------------------ Alta / edición
  const [modal, setModal] = createSignal<'nueva' | 'editar' | 'entrada' | 'ajuste' | null>(null);
  const [actual, setActual] = createSignal<Refaccion | null>(null);
  const [form, setForm] = createStore(vacia());
  const [entrada, setEntrada] = createStore({
    cantidad: '1',
    costo_unitario: '',
    actualizar_costo: true,
    registrar_egreso: false,
    metodo_pago: 'efectivo',
    nota: '',
  });
  const [ajuste, setAjuste] = createStore({ stock_nuevo: '', motivo: '' });
  const [errores, setErrores] = createSignal<Record<string, string>>({});
  const [error, setError] = createSignal('');
  const [ocupado, setOcupado] = createSignal(false);

  const abrir = (tipo: 'nueva' | 'editar' | 'entrada' | 'ajuste', r?: Refaccion) => {
    setErrores({});
    setError('');
    setActual(r ?? null);
    if (tipo === 'nueva') setForm(vacia());
    if (tipo === 'editar' && r)
      setForm({
        sku: r.sku,
        nombre: r.nombre,
        compatibilidad: r.compatibilidad ?? '',
        stock_inicial: '0',
        stock_minimo: String(r.stock_minimo),
        costo_compra: String(r.costo_compra ?? ''),
        precio_publico: String(r.precio_publico),
      });
    if (tipo === 'entrada' && r)
      setEntrada({
        cantidad: '1',
        costo_unitario: String(r.costo_compra ?? ''),
        actualizar_costo: true,
        registrar_egreso: false,
        metodo_pago: 'efectivo',
        nota: '',
      });
    if (tipo === 'ajuste' && r) setAjuste({ stock_nuevo: String(r.stock_actual), motivo: '' });
    setModal(tipo);
  };

  const ejecutar = async (fn: () => Promise<unknown>) => {
    setOcupado(true);
    setErrores({});
    setError('');
    try {
      await fn();
      setModal(null);
      refetch();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrores(err.erroresPorCampo);
      }
    } finally {
      setOcupado(false);
    }
  };

  const guardar = (e: SubmitEvent) => {
    e.preventDefault();
    const cuerpo = {
      ...form,
      stock_inicial: Number(form.stock_inicial || 0),
      stock_minimo: Number(form.stock_minimo || 0),
      costo_compra: Number(form.costo_compra || 0),
      precio_publico: Number(form.precio_publico || 0),
    };
    ejecutar(() => (modal() === 'nueva' ? api.post('/refacciones', cuerpo) : api.put(`/refacciones/${actual()!.id_refaccion}`, cuerpo)));
  };

  const guardarEntrada = (e: SubmitEvent) => {
    e.preventDefault();
    ejecutar(() =>
      api.post(`/refacciones/${actual()!.id_refaccion}/entradas`, {
        ...entrada,
        cantidad: Number(entrada.cantidad),
        costo_unitario: entrada.costo_unitario ? Number(entrada.costo_unitario) : null,
      }),
    );
  };

  const guardarAjuste = (e: SubmitEvent) => {
    e.preventDefault();
    ejecutar(() =>
      api.post(`/refacciones/${actual()!.id_refaccion}/ajustes`, { stock_nuevo: Number(ajuste.stock_nuevo), motivo: ajuste.motivo }),
    );
  };

  const alternarActivo = (r: Refaccion) =>
    ejecutar(() => api.patch(`/refacciones/${r.id_refaccion}/activo`, { activo: !r.activo }));

  const margen = () => {
    const c = Number(form.costo_compra);
    const p = Number(form.precio_publico);
    return c > 0 && p > 0 ? Math.round(((p - c) / c) * 100) : null;
  };

  return (
    <div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">Inventario de refacciones</h1>
          <p class="text-sm text-slate-500">Las salidas se registran solas al usarse en una orden.</p>
        </div>
        <Show when={gestiona()}>
          <button type="button" class="boton-primario" onClick={() => abrir('nueva')}>
            + Nueva refacción
          </button>
        </Show>
      </div>

      <Show when={(lista.latest?.bajo_stock ?? 0) > 0 && !filtro().bajo}>
        <div class="mt-4">
          <Aviso tipo="error">
            {lista.latest?.bajo_stock} refacción(es) en o por debajo del stock mínimo.{' '}
            <button type="button" class="font-semibold underline" onClick={() => setFiltro((f) => ({ ...f, bajo: true, pagina: 1 }))}>
              Ver cuáles
            </button>
          </Aviso>
        </div>
      </Show>

      <div class="mt-4 flex flex-wrap items-center gap-4">
        <input
          class="campo max-w-md flex-1"
          type="search"
          placeholder="SKU, nombre o modelo compatible…"
          value={texto()}
          onInput={(e) => {
            const v = e.currentTarget.value;
            setTexto(v);
            clearTimeout(espera);
            espera = window.setTimeout(() => setFiltro((f) => ({ ...f, buscar: v.trim(), pagina: 1 })), 300);
          }}
        />
        <label class="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={filtro().bajo} onChange={(e) => setFiltro((f) => ({ ...f, bajo: e.currentTarget.checked, pagina: 1 }))} />
          Sólo bajo stock
        </label>
        <Show when={gestiona()}>
          <label class="flex items-center gap-2 text-sm text-slate-600">
            <input
              type="checkbox"
              checked={filtro().inactivas}
              onChange={(e) => setFiltro((f) => ({ ...f, inactivas: e.currentTarget.checked, pagina: 1 }))}
            />
            Ver dadas de baja
          </label>
        </Show>
      </div>

      <div class="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <Show when={!lista.error} fallback={<div class="p-5"><Aviso tipo="error">{(lista.error as unknown as Error)?.message}</Aviso></div>}>
          <Show when={lista.latest} fallback={<div class="px-5"><Cargando /></div>}>
            <table class="w-full text-left text-sm">
              <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th class="px-4 py-3 font-medium">SKU</th>
                  <th class="px-4 py-3 font-medium">Refacción</th>
                  <th class="px-4 py-3 text-center font-medium">Stock</th>
                  <th class="px-4 py-3 text-center font-medium">Mínimo</th>
                  <Show when={gestiona()}>
                    <th class="px-4 py-3 text-right font-medium">Costo</th>
                  </Show>
                  <th class="px-4 py-3 text-right font-medium">Precio</th>
                  <Show when={gestiona()}>
                    <th class="px-4 py-3" />
                  </Show>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <For
                  each={lista.latest?.datos}
                  fallback={
                    <tr>
                      <td colspan="7" class="px-4 py-10 text-center text-slate-500">
                        Sin refacciones en esta vista.
                      </td>
                    </tr>
                  }
                >
                  {(r) => (
                    <tr class="hover:bg-slate-50">
                      <td class="cursor-pointer px-4 py-3 font-mono text-xs" onClick={() => navegar(`/inventario/${r.id_refaccion}`)}>
                        {r.sku}
                      </td>
                      <td class="cursor-pointer px-4 py-3" onClick={() => navegar(`/inventario/${r.id_refaccion}`)}>
                        <span class="font-medium">{r.nombre}</span>
                        <Show when={r.compatibilidad}>
                          <span class="block text-xs text-slate-500">{r.compatibilidad}</span>
                        </Show>
                      </td>
                      <td class="px-4 py-3 text-center">
                        <span
                          class="inline-block min-w-10 rounded-full px-2 py-0.5 font-semibold"
                          classList={{
                            'bg-red-100 text-red-700': !!r.bajo_stock,
                            'bg-emerald-50 text-emerald-700': !r.bajo_stock,
                          }}
                        >
                          {r.stock_actual}
                        </span>
                      </td>
                      <td class="px-4 py-3 text-center text-slate-500">{r.stock_minimo}</td>
                      <Show when={gestiona()}>
                        <td class="px-4 py-3 text-right text-slate-500">{dinero(r.costo_compra)}</td>
                      </Show>
                      <td class="px-4 py-3 text-right font-medium">{dinero(r.precio_publico)}</td>
                      <Show when={gestiona()}>
                        <td class="px-4 py-3 text-right whitespace-nowrap">
                          <div class="flex justify-end gap-1.5">
                            <Show when={r.activo}>
                              <button type="button" class="boton-secundario px-2.5 py-1 text-xs" onClick={() => abrir('entrada', r)}>
                                + Entrada
                              </button>
                              <button type="button" class="boton-secundario px-2.5 py-1 text-xs" onClick={() => abrir('ajuste', r)}>
                                Ajuste
                              </button>
                              <button type="button" class="boton-secundario px-2.5 py-1 text-xs" onClick={() => abrir('editar', r)}>
                                Editar
                              </button>
                            </Show>
                            <button type="button" class="boton-secundario px-2.5 py-1 text-xs" onClick={() => alternarActivo(r)}>
                              {r.activo ? 'Dar de baja' : 'Reactivar'}
                            </button>
                          </div>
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
        <div class="mt-4 flex justify-end gap-2 text-sm">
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
      </Show>

      {/* ------------------------------------------------ Alta / edición */}
      <Modal
        abierto={modal() === 'nueva' || modal() === 'editar'}
        titulo={modal() === 'nueva' ? 'Nueva refacción' : 'Editar refacción'}
        alCerrar={() => setModal(null)}
      >
        <form onSubmit={guardar} class="space-y-4">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <div class="grid gap-4 sm:grid-cols-3">
            <Campo etiqueta="SKU" requerido error={errores()['sku']}>
              <input class="campo font-mono uppercase" value={form.sku} onInput={(e) => setForm('sku', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Nombre" requerido error={errores()['nombre']} class="sm:col-span-2">
              <input class="campo" value={form.nombre} onInput={(e) => setForm('nombre', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Compatibilidad" error={errores()['compatibilidad']} class="sm:col-span-3" ayuda="Modelos con los que funciona.">
              <input class="campo" value={form.compatibilidad} onInput={(e) => setForm('compatibilidad', e.currentTarget.value)} />
            </Campo>
            <Show when={modal() === 'nueva'}>
              <Campo etiqueta="Stock inicial" error={errores()['stock_inicial']}>
                <input class="campo" type="number" min="0" value={form.stock_inicial} onInput={(e) => setForm('stock_inicial', e.currentTarget.value)} />
              </Campo>
            </Show>
            <Campo etiqueta="Stock mínimo" error={errores()['stock_minimo']} ayuda="Alerta de bajo inventario">
              <input class="campo" type="number" min="0" value={form.stock_minimo} onInput={(e) => setForm('stock_minimo', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Costo de compra" error={errores()['costo_compra']}>
              <input class="campo" type="number" min="0" step="0.01" value={form.costo_compra} onInput={(e) => setForm('costo_compra', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Precio al público" error={errores()['precio_publico']} ayuda={margen() !== null ? `Margen: ${margen()}%` : undefined}>
              <input
                class="campo"
                type="number"
                min="0"
                step="0.01"
                value={form.precio_publico}
                onInput={(e) => setForm('precio_publico', e.currentTarget.value)}
              />
            </Campo>
          </div>
          <Show when={modal() === 'editar'}>
            <p class="text-xs text-slate-500">El stock se modifica con “Entrada” o “Ajuste” para que quede registrado en el kardex.</p>
          </Show>
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setModal(null)}>
              Cancelar
            </button>
            <button type="submit" class="boton-primario" disabled={ocupado()}>
              Guardar
            </button>
          </div>
        </form>
      </Modal>

      {/* ------------------------------------------------ Entrada */}
      <Modal abierto={modal() === 'entrada'} titulo={`Entrada · ${actual()?.nombre ?? ''}`} alCerrar={() => setModal(null)} ancho="max-w-lg">
        <form onSubmit={guardarEntrada} class="space-y-4">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <p class="text-sm text-slate-500">
            Stock actual: <span class="font-semibold text-slate-800">{actual()?.stock_actual}</span>
          </p>
          <div class="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Cantidad que entra" requerido error={errores()['cantidad']}>
              <input class="campo" type="number" min="1" required value={entrada.cantidad} onInput={(e) => setEntrada('cantidad', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Costo unitario" error={errores()['costo_unitario']}>
              <input
                class="campo"
                type="number"
                min="0"
                step="0.01"
                value={entrada.costo_unitario}
                onInput={(e) => setEntrada('costo_unitario', e.currentTarget.value)}
              />
            </Campo>
          </div>
          <label class="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={entrada.actualizar_costo} onChange={(e) => setEntrada('actualizar_costo', e.currentTarget.checked)} />
            Actualizar el costo de compra de la refacción
          </label>
          <label class="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={entrada.registrar_egreso} onChange={(e) => setEntrada('registrar_egreso', e.currentTarget.checked)} />
            Registrar el pago de esta compra como egreso de caja
          </label>
          <Show when={entrada.registrar_egreso}>
            <div class="grid gap-4 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
              <Campo etiqueta="Método de pago">
                <select class="campo" value={entrada.metodo_pago} onChange={(e) => setEntrada('metodo_pago', e.currentTarget.value)}>
                  <For each={METODOS_PAGO}>{(m) => <option value={m.valor}>{m.etiqueta}</option>}</For>
                </select>
              </Campo>
              <div class="flex items-end pb-2.5 text-sm">
                Egreso: <span class="ml-1 font-semibold">{dinero(Number(entrada.cantidad) * Number(entrada.costo_unitario || 0))}</span>
              </div>
            </div>
          </Show>
          <Campo etiqueta="Nota" ayuda="Proveedor, factura, etc.">
            <input class="campo" value={entrada.nota} onInput={(e) => setEntrada('nota', e.currentTarget.value)} />
          </Campo>
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setModal(null)}>
              Cancelar
            </button>
            <button type="submit" class="boton-primario" disabled={ocupado()}>
              Registrar entrada
            </button>
          </div>
        </form>
      </Modal>

      {/* ------------------------------------------------ Ajuste */}
      <Modal abierto={modal() === 'ajuste'} titulo={`Ajuste de stock · ${actual()?.nombre ?? ''}`} alCerrar={() => setModal(null)} ancho="max-w-md">
        <form onSubmit={guardarAjuste} class="space-y-4">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <p class="text-sm text-slate-500">Úsalo para conteos físicos, mermas o correcciones. Queda en el kardex con su motivo.</p>
          <Campo etiqueta="Stock real contado" requerido error={errores()['stock_nuevo']}>
            <input class="campo" type="number" min="0" required value={ajuste.stock_nuevo} onInput={(e) => setAjuste('stock_nuevo', e.currentTarget.value)} />
          </Campo>
          <Campo etiqueta="Motivo" requerido error={errores()['motivo']}>
            <input class="campo" required value={ajuste.motivo} onInput={(e) => setAjuste('motivo', e.currentTarget.value)} />
          </Campo>
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setModal(null)}>
              Cancelar
            </button>
            <button type="submit" class="boton-primario" disabled={ocupado()}>
              Aplicar ajuste
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
