import { createSignal, For } from 'solid-js';
import type { SetStoreFunction } from 'solid-js/store';
import { TIPOS_DISPOSITIVO, etiquetaSerie } from '../lib/formato';
import type { DatosEquipo } from '../lib/tipos';
import { Campo } from './ui';

/** Accesorios frecuentes para marcar con un clic (SC-01-2026). */
const ACCESORIOS_COMUNES = [
  'Cargador',
  'Cable USB',
  'Funda',
  'Mica / protector',
  'Chip SIM',
  'Memoria SD',
  'Batería',
  'Control',
  'Caja original',
  'Lápiz / stylus',
];

/** Valor que se guarda cuando el equipo no permite leer su serie/IMEI (pantalla rota, no enciende, etc.). */
export const SERIE_NO_DISPONIBLE = 'NO DISPONIBLE';

export const equipoVacio = (): DatosEquipo => ({
  tipo_dispositivo: 'celular',
  marca: '',
  modelo: '',
  numero_serie_imei: '',
  color: '',
  falla_reportada: '',
  accesorios_incluidos: [],
  estado_fisico_ingreso: '',
});

export function FormEquipo(props: {
  datos: DatosEquipo;
  set: SetStoreFunction<DatosEquipo>;
  errores: Record<string, string>;
  prefijo?: string;
}) {
  const err = (campo: string) => props.errores[(props.prefijo ?? '') + campo];
  const [otro, setOtro] = createSignal('');

  const ayudaSerie = () => {
    switch (props.datos.tipo_dispositivo) {
      case 'celular':
        return 'Marca *#06# para ver el IMEI. Con pantalla rota: revisa la bandeja SIM, la parte trasera o la caja.';
      case 'tablet':
        return 'Está en Ajustes › Acerca de, o en la parte trasera. Con SIM tiene IMEI.';
      case 'consola':
        return 'Está en una etiqueta en la parte trasera o inferior del equipo.';
      case 'laptop':
      case 'computadora':
        return 'Está en la etiqueta de la base o en Ajustes › Acerca de.';
      default:
        return 'Búscalo en la etiqueta del equipo (parte trasera, inferior o caja).';
    }
  };

  const sinSerie = () => props.datos.numero_serie_imei === SERIE_NO_DISPONIBLE;

  const tiene = (a: string) => props.datos.accesorios_incluidos.includes(a);
  const alternar = (a: string) =>
    props.set('accesorios_incluidos', (lista) => (lista.includes(a) ? lista.filter((x) => x !== a) : [...lista, a]));
  const agregarOtro = () => {
    const v = otro().trim();
    if (v && !tiene(v)) props.set('accesorios_incluidos', (l) => [...l, v]);
    setOtro('');
  };
  const extras = () => props.datos.accesorios_incluidos.filter((a) => !ACCESORIOS_COMUNES.includes(a));

  return (
    <div class="grid gap-4 sm:grid-cols-2">
      <Campo etiqueta="Tipo de dispositivo" requerido error={err('tipo_dispositivo')}>
        <select
          class="campo"
          value={props.datos.tipo_dispositivo}
          onChange={(e) => props.set('tipo_dispositivo', e.currentTarget.value)}
        >
          <For each={TIPOS_DISPOSITIVO}>{(t) => <option value={t.valor}>{t.etiqueta}</option>}</For>
        </select>
      </Campo>
      <Campo etiqueta="Color" error={err('color')}>
        <input class="campo" value={props.datos.color} onInput={(e) => props.set('color', e.currentTarget.value)} />
      </Campo>
      <Campo etiqueta="Marca" requerido error={err('marca')}>
        <input class="campo" value={props.datos.marca} onInput={(e) => props.set('marca', e.currentTarget.value)} />
      </Campo>
      <Campo etiqueta="Modelo" requerido error={err('modelo')}>
        <input class="campo" value={props.datos.modelo} onInput={(e) => props.set('modelo', e.currentTarget.value)} />
      </Campo>
      <Campo
        etiqueta={etiquetaSerie(props.datos.tipo_dispositivo)}
        requerido
        error={err('numero_serie_imei')}
        class="sm:col-span-2"
        ayuda={ayudaSerie()}
      >
        <input
          class="campo font-mono uppercase tracking-wide disabled:bg-slate-100 disabled:text-slate-400"
          value={props.datos.numero_serie_imei}
          disabled={sinSerie()}
          onInput={(e) => props.set('numero_serie_imei', e.currentTarget.value)}
          autocomplete="off"
          spellcheck={false}
        />
        <label class="mt-2 flex cursor-pointer items-start gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            class="mt-0.5 h-4 w-4 rounded border-slate-300"
            checked={sinSerie()}
            onChange={(e) => props.set('numero_serie_imei', e.currentTarget.checked ? SERIE_NO_DISPONIBLE : '')}
          />
          <span>
            No se puede obtener ahora (pantalla rota, no enciende, bloqueado…). Se registra como «{SERIE_NO_DISPONIBLE}»
            y puedes capturarlo después editando el equipo.
          </span>
        </label>
      </Campo>
      <Campo etiqueta="Falla reportada por el cliente" requerido error={err('falla_reportada')} class="sm:col-span-2">
        <textarea
          class="campo"
          rows={2}
          value={props.datos.falla_reportada}
          onInput={(e) => props.set('falla_reportada', e.currentTarget.value)}
        />
      </Campo>
      <Campo
        etiqueta="Estado físico al ingreso"
        requerido
        error={err('estado_fisico_ingreso')}
        class="sm:col-span-2"
        ayuda="Golpes, rayones, pantalla rota, piezas faltantes, si enciende…"
      >
        <textarea
          class="campo"
          rows={2}
          value={props.datos.estado_fisico_ingreso}
          onInput={(e) => props.set('estado_fisico_ingreso', e.currentTarget.value)}
        />
      </Campo>

      <div class="sm:col-span-2">
        <span class="etiqueta">Accesorios incluidos</span>
        <div class="flex flex-wrap gap-2">
          <For each={[...ACCESORIOS_COMUNES, ...extras()]}>
            {(a) => (
              <button
                type="button"
                onClick={() => alternar(a)}
                class="rounded-full border px-3 py-1.5 text-sm transition"
                classList={{
                  'border-marca-600 bg-marca-50 font-medium text-marca-700': tiene(a),
                  'border-slate-300 bg-white text-slate-600 hover:bg-slate-50': !tiene(a),
                }}
                aria-pressed={tiene(a)}
              >
                {tiene(a) ? '✓ ' : ''}
                {a}
              </button>
            )}
          </For>
        </div>
        <div class="mt-2 flex gap-2">
          <input
            class="campo max-w-xs py-2 text-sm"
            placeholder="Otro accesorio…"
            value={otro()}
            onInput={(e) => setOtro(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                agregarOtro();
              }
            }}
          />
          <button type="button" class="boton-secundario py-2" onClick={agregarOtro}>
            Agregar
          </button>
        </div>
        <p class="mt-1.5 text-xs text-slate-500">
          {props.datos.accesorios_incluidos.length === 0
            ? 'Sin accesorios: el equipo se recibe solo.'
            : `${props.datos.accesorios_incluidos.length} accesorio(s) marcados.`}
        </p>
      </div>
    </div>
  );
}
