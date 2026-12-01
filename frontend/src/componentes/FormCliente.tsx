import type { SetStoreFunction } from 'solid-js/store';
import type { DatosCliente } from '../lib/tipos';
import { Campo } from './ui';

export const clienteVacio = (): DatosCliente => ({
  nombre: '',
  telefono: '',
  correo: '',
  direccion: '',
  notas: '',
});

/**
 * Campos del cliente. Se usa en el alta/edición de clientes y en la recepción.
 * `prefijo` permite mapear errores del backend (p. ej. "cliente.telefono").
 */
export function FormCliente(props: {
  datos: DatosCliente;
  set: SetStoreFunction<DatosCliente>;
  errores: Record<string, string>;
  prefijo?: string;
}) {
  const err = (campo: string) => props.errores[(props.prefijo ?? '') + campo];

  return (
    <div class="grid gap-4 sm:grid-cols-2">
      <Campo etiqueta="Nombre completo" requerido error={err('nombre')} class="sm:col-span-2">
        <input
          class="campo"
          value={props.datos.nombre}
          onInput={(e) => props.set('nombre', e.currentTarget.value)}
          autocomplete="off"
        />
      </Campo>
      <Campo etiqueta="Teléfono" requerido error={err('telefono')} ayuda="10 dígitos">
        <input
          class="campo"
          type="tel"
          inputmode="tel"
          value={props.datos.telefono}
          onInput={(e) => props.set('telefono', e.currentTarget.value)}
        />
      </Campo>
      <Campo etiqueta="Correo" error={err('correo')}>
        <input
          class="campo"
          type="email"
          value={props.datos.correo}
          onInput={(e) => props.set('correo', e.currentTarget.value)}
        />
      </Campo>
      <Campo etiqueta="Dirección" error={err('direccion')} class="sm:col-span-2">
        <input
          class="campo"
          value={props.datos.direccion}
          onInput={(e) => props.set('direccion', e.currentTarget.value)}
        />
      </Campo>
      <Campo etiqueta="Notas" error={err('notas')} class="sm:col-span-2">
        <textarea
          class="campo min-h-16"
          rows={2}
          value={props.datos.notas}
          onInput={(e) => props.set('notas', e.currentTarget.value)}
        />
      </Campo>
    </div>
  );
}
