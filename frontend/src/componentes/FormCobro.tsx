import { createEffect, createSignal, For, Show } from 'solid-js';
import { api, ApiError } from '../lib/api';
import { dinero, METODOS_PAGO } from '../lib/formato';
import { Aviso, Campo, Modal } from './ui';

export interface OrdenCobrable {
  id_reparacion: number;
  folio: string;
  estatus: string;
  total_estimado: number;
  total_pagado: number;
  saldo_pendiente: number;
  cliente_nombre?: string;
}

/**
 * Cobro de una orden: anticipo, abono o liquidación.
 * La liquidación siempre es exactamente el saldo pendiente (regla DEV-01: el anticipo nunca se cuenta dos veces).
 */
export function FormCobro(props: {
  orden: OrdenCobrable | null;
  abierto: boolean;
  alCerrar: () => void;
  alCobrar: (idMovimiento: number) => void;
}) {
  const [concepto, setConcepto] = createSignal<'anticipo' | 'abono' | 'liquidacion'>('liquidacion');
  const [monto, setMonto] = createSignal('');
  const [metodo, setMetodo] = createSignal('efectivo');
  const [referencia, setReferencia] = createSignal('');
  const [recibido, setRecibido] = createSignal('');
  const [error, setError] = createSignal('');
  const [enviando, setEnviando] = createSignal(false);

  const saldo = () => Number(props.orden?.saldo_pendiente ?? 0);
  const sinTotal = () => Number(props.orden?.total_estimado ?? 0) === 0;

  // Al abrir: liquidación si ya hay total; anticipo si aún no hay diagnóstico
  createEffect(() => {
    if (props.abierto && props.orden) {
      setError('');
      setReferencia('');
      setRecibido('');
      if (sinTotal()) {
        setConcepto('anticipo');
        setMonto('');
      } else {
        setConcepto('liquidacion');
        setMonto(saldo().toFixed(2));
      }
    }
  });

  const elegir = (c: 'anticipo' | 'abono' | 'liquidacion') => {
    setConcepto(c);
    setMonto(c === 'liquidacion' ? saldo().toFixed(2) : '');
  };

  const cambio = () => {
    const r = Number(recibido());
    const m = Number(monto());
    return metodo() === 'efectivo' && r > 0 && m > 0 ? r - m : null;
  };

  const enviar = async (e: SubmitEvent) => {
    e.preventDefault();
    if (!props.orden) return;
    setError('');
    setEnviando(true);
    try {
      const r = await api.post<{ id_movimiento: number }>('/caja/movimientos', {
        concepto: concepto(),
        reparacion_id: props.orden.id_reparacion,
        monto: Number(monto()),
        metodo_pago: metodo(),
        referencia: referencia(),
      });
      props.alCobrar(r.id_movimiento);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo registrar el cobro.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal abierto={props.abierto} titulo={`Cobrar · ${props.orden?.folio ?? ''}`} alCerrar={props.alCerrar} ancho="max-w-lg">
      <Show when={props.orden}>
        {(o) => (
          <form onSubmit={enviar} class="space-y-5">
            <Show when={o().cliente_nombre}>
              <p class="text-sm text-slate-500">{o().cliente_nombre}</p>
            </Show>
            <div class="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-sm">
              <div>
                <p class="text-slate-500">Total</p>
                <p class="font-semibold">{dinero(o().total_estimado)}</p>
              </div>
              <div>
                <p class="text-slate-500">Pagado</p>
                <p class="font-semibold">{dinero(o().total_pagado)}</p>
              </div>
              <div>
                <p class="text-slate-500">Saldo</p>
                <p class="font-semibold text-amber-700">{dinero(o().saldo_pendiente)}</p>
              </div>
            </div>

            <Show when={error()}>
              <Aviso tipo="error">{error()}</Aviso>
            </Show>

            <div>
              <span class="etiqueta">Tipo de cobro</span>
              <div class="grid grid-cols-3 gap-2">
                <For each={['anticipo', 'abono', 'liquidacion'] as const}>
                  {(c) => (
                    <button
                      type="button"
                      disabled={(c !== 'anticipo' && sinTotal()) || (c !== 'anticipo' && saldo() <= 0)}
                      onClick={() => elegir(c)}
                      class="rounded-lg border px-3 py-2 text-sm font-medium capitalize disabled:opacity-40"
                      classList={{
                        'border-marca-600 bg-marca-50 text-marca-700': concepto() === c,
                        'border-slate-300 text-slate-600': concepto() !== c,
                      }}
                    >
                      {c === 'liquidacion' ? 'Liquidación' : c}
                    </button>
                  )}
                </For>
              </div>
              <p class="mt-1.5 text-xs text-slate-500">
                {concepto() === 'liquidacion'
                  ? 'Liquida exactamente el saldo pendiente. El anticipo ya registrado no se vuelve a cobrar.'
                  : concepto() === 'abono'
                    ? 'Pago parcial; no puede exceder el saldo.'
                    : sinTotal()
                      ? 'Aún no hay diagnóstico: el anticipo queda a cuenta del total.'
                      : 'Pago a cuenta; no puede exceder el saldo.'}
              </p>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <Campo etiqueta="Monto" requerido>
                <input
                  class="campo text-lg font-semibold"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  readOnly={concepto() === 'liquidacion'}
                  value={monto()}
                  onInput={(e) => setMonto(e.currentTarget.value)}
                />
              </Campo>
              <Campo etiqueta="Método de pago">
                <select class="campo" value={metodo()} onChange={(e) => setMetodo(e.currentTarget.value)}>
                  <For each={METODOS_PAGO}>{(m) => <option value={m.valor}>{m.etiqueta}</option>}</For>
                </select>
              </Campo>
              <Show
                when={metodo() === 'efectivo'}
                fallback={
                  <Campo etiqueta="Referencia / autorización" class="sm:col-span-2">
                    <input class="campo" value={referencia()} onInput={(e) => setReferencia(e.currentTarget.value)} />
                  </Campo>
                }
              >
                <Campo etiqueta="Efectivo recibido" ayuda="Opcional, para calcular el cambio">
                  <input
                    class="campo"
                    type="number"
                    step="0.01"
                    min="0"
                    value={recibido()}
                    onInput={(e) => setRecibido(e.currentTarget.value)}
                  />
                </Campo>
                <div class="flex items-end pb-2.5">
                  <Show when={cambio() !== null}>
                    <p class="text-sm">
                      Cambio:{' '}
                      <span class="text-lg font-semibold" classList={{ 'text-red-600': (cambio() ?? 0) < 0 }}>
                        {dinero(cambio())}
                      </span>
                    </p>
                  </Show>
                </div>
              </Show>
            </div>

            <div class="flex justify-end gap-2">
              <button type="button" class="boton-secundario" onClick={props.alCerrar}>
                Cancelar
              </button>
              <button type="submit" class="boton-primario" disabled={enviando() || !(Number(monto()) > 0)}>
                {enviando() ? 'Registrando…' : `Cobrar ${dinero(Number(monto()) || 0)}`}
              </button>
            </div>
          </form>
        )}
      </Show>
    </Modal>
  );
}
