import { createResource, createSignal, For, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fechaHora } from '../../lib/formato';
import { NOMBRE_ROL, type Rol } from '../../lib/tipos';
import { Aviso, Campo, Cargando, Modal } from '../../componentes/ui';

interface Usuario {
  id_usuario: number;
  nombre_completo: string;
  usuario: string;
  correo: string;
  rol: Rol;
  telefono: string | null;
  activo: number;
  ultimo_acceso: string | null;
  ordenes_abiertas: number;
}

const DESCRIPCION_ROL: Record<Rol, string> = {
  gerente: 'Acceso total: usuarios, inventario, caja, reportes y bitácora.',
  cajero: 'Mostrador: clientes, recepción, órdenes, cobros, egresos y corte de caja.',
  tecnico: 'Sólo sus órdenes asignadas: diagnóstico, estados y refacciones.',
};

const vacio = () => ({ nombre_completo: '', usuario: '', correo: '', rol: 'cajero' as Rol, telefono: '', password: '' });

export default function Usuarios() {
  const auth = useAuth();
  const [lista, { refetch }] = createResource(() => api.get<{ datos: Usuario[] }>('/usuarios'));

  const [modal, setModal] = createSignal<'nuevo' | 'editar' | 'password' | null>(null);
  const [actual, setActual] = createSignal<Usuario | null>(null);
  const [form, setForm] = createStore(vacio());
  const [errores, setErrores] = createSignal<Record<string, string>>({});
  const [error, setError] = createSignal('');
  const [aviso, setAviso] = createSignal('');
  const [ocupado, setOcupado] = createSignal(false);

  const abrir = (tipo: 'nuevo' | 'editar' | 'password', u?: Usuario) => {
    setActual(u ?? null);
    setErrores({});
    setError('');
    setForm(
      u
        ? { nombre_completo: u.nombre_completo, usuario: u.usuario, correo: u.correo, rol: u.rol, telefono: u.telefono ?? '', password: '' }
        : vacio(),
    );
    setModal(tipo);
  };

  const ejecutar = async (fn: () => Promise<unknown>, exito: string) => {
    setOcupado(true);
    setErrores({});
    setError('');
    setAviso('');
    try {
      await fn();
      setModal(null);
      setAviso(exito);
      refetch();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrores(err.erroresPorCampo);
        if (!modal()) setAviso('');
        if (!modal()) alert(err.message);
      }
    } finally {
      setOcupado(false);
    }
  };

  const guardar = (e: SubmitEvent) => {
    e.preventDefault();
    if (modal() === 'nuevo') ejecutar(() => api.post('/usuarios', form), `Usuario "${form.usuario}" creado.`);
    else ejecutar(() => api.put(`/usuarios/${actual()!.id_usuario}`, { ...form, password: undefined }), 'Usuario actualizado.');
  };

  const cambiarPassword = (e: SubmitEvent) => {
    e.preventDefault();
    ejecutar(() => api.post(`/usuarios/${actual()!.id_usuario}/password`, { password: form.password }), 'Contraseña restablecida.');
  };

  const alternar = (u: Usuario) => {
    const accion = u.activo ? 'desactivar' : 'activar';
    if (!confirm(`¿Seguro que deseas ${accion} a ${u.nombre_completo}?`)) return;
    ejecutar(() => api.patch(`/usuarios/${u.id_usuario}/activo`, { activo: !u.activo }), `Usuario ${accion === 'activar' ? 'activado' : 'desactivado'}.`);
  };

  return (
    <div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">Usuarios y permisos</h1>
          <p class="text-sm text-slate-500">Una cuenta por persona. Desactivar bloquea el acceso de inmediato.</p>
        </div>
        <button type="button" class="boton-primario" onClick={() => abrir('nuevo')}>
          + Nuevo usuario
        </button>
      </div>

      <Show when={aviso()}>
        <div class="mt-4">
          <Aviso tipo="exito">{aviso()}</Aviso>
        </div>
      </Show>

      <div class="mt-5 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <Show when={lista.latest} fallback={<div class="px-5"><Cargando /></div>}>
          <table class="w-full text-left text-sm">
            <thead class="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th class="px-4 py-3 font-medium">Nombre</th>
                <th class="px-4 py-3 font-medium">Usuario</th>
                <th class="px-4 py-3 font-medium">Rol</th>
                <th class="px-4 py-3 font-medium">Último acceso</th>
                <th class="px-4 py-3 font-medium">Estado</th>
                <th class="px-4 py-3" />
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <For each={lista.latest?.datos}>
                {(u) => (
                  <tr classList={{ 'opacity-60': !u.activo }}>
                    <td class="px-4 py-3">
                      <span class="font-medium">{u.nombre_completo}</span>
                      <span class="block text-xs text-slate-500">{u.correo}</span>
                    </td>
                    <td class="px-4 py-3 font-mono text-xs">{u.usuario}</td>
                    <td class="px-4 py-3">
                      {NOMBRE_ROL[u.rol]}
                      <Show when={u.rol === 'tecnico' && u.ordenes_abiertas > 0}>
                        <span class="block text-xs text-slate-500">{u.ordenes_abiertas} orden(es) en curso</span>
                      </Show>
                    </td>
                    <td class="px-4 py-3 whitespace-nowrap text-slate-500">{fechaHora(u.ultimo_acceso)}</td>
                    <td class="px-4 py-3">
                      <span
                        class="rounded-full px-2.5 py-0.5 text-xs font-medium"
                        classList={{ 'bg-emerald-100 text-emerald-800': !!u.activo, 'bg-slate-200 text-slate-600': !u.activo }}
                      >
                        {u.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td class="px-4 py-3 text-right whitespace-nowrap">
                      <div class="flex justify-end gap-1.5">
                        <button type="button" class="boton-secundario px-2.5 py-1 text-xs" onClick={() => abrir('editar', u)}>
                          Editar
                        </button>
                        <button type="button" class="boton-secundario px-2.5 py-1 text-xs" onClick={() => abrir('password', u)}>
                          Contraseña
                        </button>
                        <Show when={u.id_usuario !== auth.usuario()?.id}>
                          <button type="button" class="boton-secundario px-2.5 py-1 text-xs" onClick={() => alternar(u)}>
                            {u.activo ? 'Desactivar' : 'Activar'}
                          </button>
                        </Show>
                      </div>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </div>

      <Modal
        abierto={modal() === 'nuevo' || modal() === 'editar'}
        titulo={modal() === 'nuevo' ? 'Nuevo usuario' : 'Editar usuario'}
        alCerrar={() => setModal(null)}
      >
        <form onSubmit={guardar} class="space-y-4">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <div class="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Nombre completo" requerido error={errores()['nombre_completo']} class="sm:col-span-2">
              <input class="campo" value={form.nombre_completo} onInput={(e) => setForm('nombre_completo', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Usuario (para iniciar sesión)" requerido error={errores()['usuario']}>
              <input class="campo font-mono lowercase" autocomplete="off" value={form.usuario} onInput={(e) => setForm('usuario', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Correo" requerido error={errores()['correo']}>
              <input class="campo" type="email" value={form.correo} onInput={(e) => setForm('correo', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Teléfono" error={errores()['telefono']}>
              <input class="campo" type="tel" value={form.telefono} onInput={(e) => setForm('telefono', e.currentTarget.value)} />
            </Campo>
            <Campo etiqueta="Rol" requerido error={errores()['rol']}>
              <select
                class="campo"
                value={form.rol}
                disabled={modal() === 'editar' && actual()?.id_usuario === auth.usuario()?.id}
                onChange={(e) => setForm('rol', e.currentTarget.value as Rol)}
              >
                <option value="gerente">Gerente</option>
                <option value="cajero">Cajero</option>
                <option value="tecnico">Técnico</option>
              </select>
            </Campo>
            <p class="-mt-2 text-xs text-slate-500 sm:col-span-2">{DESCRIPCION_ROL[form.rol]}</p>
            <Show when={modal() === 'nuevo'}>
              <Campo etiqueta="Contraseña inicial" requerido error={errores()['password']} ayuda="Mínimo 8 caracteres, con letras y números." class="sm:col-span-2">
                <input class="campo" type="text" autocomplete="new-password" value={form.password} onInput={(e) => setForm('password', e.currentTarget.value)} />
              </Campo>
            </Show>
          </div>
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

      <Modal abierto={modal() === 'password'} titulo={`Restablecer contraseña · ${actual()?.usuario ?? ''}`} alCerrar={() => setModal(null)} ancho="max-w-md">
        <form onSubmit={cambiarPassword} class="space-y-4">
          <Show when={error()}>
            <Aviso tipo="error">{error()}</Aviso>
          </Show>
          <Campo etiqueta="Nueva contraseña" requerido error={errores()['password']} ayuda="Mínimo 8 caracteres, con letras y números. Compártela en persona.">
            <input class="campo" type="text" autocomplete="new-password" value={form.password} onInput={(e) => setForm('password', e.currentTarget.value)} />
          </Campo>
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setModal(null)}>
              Cancelar
            </button>
            <button type="submit" class="boton-primario" disabled={ocupado()}>
              Restablecer
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
