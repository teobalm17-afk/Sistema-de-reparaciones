import { createSignal, For, Show, type ParentComponent } from 'solid-js';
import { api, ApiError } from '../lib/api';
import { Aviso, Campo, Modal } from './ui';
import { A, useLocation, useNavigate } from '@solidjs/router';
import { useAuth } from '../lib/auth';
import { NOMBRE_ROL } from '../lib/tipos';
import { MODULOS } from '../modulos';

/** Estructura de la zona privada: menú lateral (filtrado por permisos) + barra superior. */
const AppLayout: ParentComponent = (props) => {
  const auth = useAuth();
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const [menuAbierto, setMenuAbierto] = createSignal(false);

  const visibles = () =>
    MODULOS.filter((m) => m.enMenu !== false && (m.permisos.length === 0 || auth.puede(...m.permisos)));

  const iniciales = () =>
    (auth.usuario()?.nombre_completo ?? '?')
      .split(' ')
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase();

  const nombreRol = () => {
    const rol = auth.usuario()?.rol;
    return rol ? NOMBRE_ROL[rol] : '';
  };

  // Cambio de contraseña propia
  const [cambiando, setCambiando] = createSignal(false);
  const [actual, setActual] = createSignal('');
  const [nueva, setNueva] = createSignal('');
  const [msg, setMsg] = createSignal<{ tipo: 'error' | 'exito'; texto: string } | null>(null);
  const cambiarPassword = async (e: SubmitEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await api.post('/auth/cambiar-password', { password_actual: actual(), password_nueva: nueva() });
      setMsg({ tipo: 'exito', texto: 'Contraseña actualizada.' });
      setActual('');
      setNueva('');
    } catch (err) {
      setMsg({ tipo: 'error', texto: err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña.' });
    }
  };

  const salir = async () => {
    await auth.cerrarSesion();
    navegar('/login', { replace: true });
  };

  const esActivo = (ruta: string) =>
    ruta === '/' ? ubicacion.pathname === '/' : ubicacion.pathname.startsWith(ruta);

  return (
    <div class="min-h-screen lg:pl-64 print:pl-0">
      {/* Fondo oscuro del menú en móvil */}
      <Show when={menuAbierto()}>
        <div class="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setMenuAbierto(false)} />
      </Show>

      {/* Menú lateral */}
      <aside
        class="fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-slate-900 text-slate-300 transition-transform lg:translate-x-0 print:hidden"
        classList={{ '-translate-x-full': !menuAbierto(), 'translate-x-0': menuAbierto() }}
      >
        <div class="flex h-16 items-center gap-3 border-b border-white/10 px-5">
          <div class="grid h-9 w-9 place-items-center rounded-lg bg-marca-600 text-sm font-bold text-white">TE</div>
          <div>
            <p class="text-sm font-semibold text-white">Taller ERP</p>
            <p class="text-xs text-slate-400">Reparación de equipos</p>
          </div>
        </div>

        <nav class="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          <For each={visibles()}>
            {(m) => (
              <A
                href={m.ruta}
                end={m.ruta === '/'}
                onClick={() => setMenuAbierto(false)}
                class="block rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-white/5 hover:text-white"
                classList={{ 'bg-white/10 text-white': esActivo(m.ruta) }}
              >
                {m.etiqueta}
              </A>
            )}
          </For>
        </nav>

        <div class="border-t border-white/10 p-4 text-xs text-slate-500">
          Sesión de {nombreRol()}
        </div>
      </aside>

      {/* Barra superior */}
      <header class="sticky top-0 z-20 flex h-16 print:hidden items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
        <button
          type="button"
          class="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
          aria-label="Abrir menú"
          onClick={() => setMenuAbierto(true)}
        >
          <svg class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div class="hidden lg:block" />

        <div class="flex items-center gap-3">
          <div class="text-right">
            <p class="text-sm font-semibold leading-tight">{auth.usuario()?.nombre_completo}</p>
            <p class="text-xs text-slate-500">{nombreRol()}</p>
          </div>
          <div class="grid h-9 w-9 place-items-center rounded-full bg-marca-100 text-sm font-semibold text-marca-700">
            {iniciales()}
          </div>
          <button
            type="button"
            class="hidden rounded-lg px-2 py-2 text-xs text-slate-500 hover:bg-slate-100 sm:block"
            onClick={() => {
              setMsg(null);
              setCambiando(true);
            }}
          >
            Contraseña
          </button>
          <button type="button" class="boton-secundario ml-1 py-2" onClick={salir}>
            Salir
          </button>
        </div>
      </header>

      <main class="mx-auto max-w-7xl p-4 sm:p-6 print:max-w-none print:p-0">{props.children}</main>

      <Modal abierto={cambiando()} titulo="Cambiar mi contraseña" alCerrar={() => setCambiando(false)} ancho="max-w-md">
        <form onSubmit={cambiarPassword} class="space-y-4">
          <Show when={msg()}>{(m) => <Aviso tipo={m().tipo}>{m().texto}</Aviso>}</Show>
          <Campo etiqueta="Contraseña actual" requerido>
            <input class="campo" type="password" autocomplete="current-password" required value={actual()} onInput={(e) => setActual(e.currentTarget.value)} />
          </Campo>
          <Campo etiqueta="Nueva contraseña" requerido ayuda="Mínimo 8 caracteres, con letras y números.">
            <input class="campo" type="password" autocomplete="new-password" required value={nueva()} onInput={(e) => setNueva(e.currentTarget.value)} />
          </Campo>
          <div class="flex justify-end gap-2">
            <button type="button" class="boton-secundario" onClick={() => setCambiando(false)}>
              Cerrar
            </button>
            <button type="submit" class="boton-primario">
              Cambiar
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AppLayout;
