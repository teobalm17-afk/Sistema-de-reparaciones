import { createSignal, For, Show, type ParentComponent } from 'solid-js';
import { api, ApiError } from '../lib/api';
import { Aviso, Campo, Modal } from './ui';
import { A, useLocation, useNavigate } from '@solidjs/router';
import { useAuth } from '../lib/auth';
import { NOMBRE_ROL } from '../lib/tipos';
import { MENU_META, MODULOS, ORDEN_GRUPOS, type Modulo } from '../modulos';
import Icono from './Iconos';

/** Estructura de la zona privada: barra superior con menús desplegables (filtrados por permisos). */
const AppLayout: ParentComponent = (props) => {
  const auth = useAuth();
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const [menuMovil, setMenuMovil] = createSignal(false);
  const [abierto, setAbierto] = createSignal<string | null>(null); // grupo desplegado o 'perfil'
  const cerrarTodo = () => {
    setAbierto(null);
    setMenuMovil(false);
  };

  const visibles = () =>
    MODULOS.filter((m) => m.enMenu !== false && (m.permisos.length === 0 || auth.puede(...m.permisos)));

  /** Grupos del menú con los módulos que el usuario puede ver; los grupos vacíos desaparecen. */
  const grupos = () =>
    ORDEN_GRUPOS.map((titulo) => ({
      titulo,
      items: visibles().filter((m) => MENU_META[m.ruta]?.grupo === titulo) as Modulo[],
    })).filter((g) => g.items.length > 0);

  const grupoActivo = (items: Modulo[]) => items.some((m) => esActivo(m.ruta));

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

  const claseEnlace = (activo: boolean) =>
    `flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
      activo ? 'text-marca-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <div class="min-h-screen print:pl-0">
      {/* Capa invisible: al hacer clic fuera se cierran los desplegables */}
      <Show when={abierto() !== null}>
        <div class="fixed inset-0 z-20 print:hidden" onClick={() => setAbierto(null)} />
      </Show>

      <header class="sticky top-0 z-30 border-b border-slate-200 bg-white print:hidden">
        <div class="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Marca */}
          <A href="/" class="flex shrink-0 items-center gap-3" onClick={cerrarTodo}>
            <div class="grid h-9 w-9 place-items-center rounded-lg bg-marca-600 text-sm font-bold text-white">MT</div>
            <div class="hidden leading-tight sm:block">
              <p class="text-sm font-semibold text-slate-900">MEWTREE</p>
              <p class="text-xs text-slate-500">Micro ERP Web</p>
            </div>
          </A>

          {/* Menú de escritorio */}
          <nav class="hidden flex-1 items-center justify-center gap-1 lg:flex">
            <For each={grupos()}>
              {(g) => (
                <Show
                  when={g.items.length > 1}
                  fallback={
                    <A
                      href={g.items[0].ruta}
                      end={g.items[0].ruta === '/'}
                      class={claseEnlace(esActivo(g.items[0].ruta))}
                      onClick={cerrarTodo}
                    >
                      {g.items[0].etiqueta}
                    </A>
                  }
                >
                  <div class="relative">
                    <button
                      type="button"
                      class={claseEnlace(grupoActivo(g.items))}
                      aria-expanded={abierto() === g.titulo}
                      onClick={() => setAbierto(abierto() === g.titulo ? null : g.titulo)}
                    >
                      {g.titulo}
                      <svg class="h-4 w-4 transition" classList={{ 'rotate-180': abierto() === g.titulo }} fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6" />
                      </svg>
                    </button>
                    <Show when={abierto() === g.titulo}>
                      <div class="absolute left-1/2 top-full z-30 mt-2 w-80 -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                        <p class="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-widest text-slate-400">{g.titulo}</p>
                        <For each={g.items}>
                          {(m) => (
                            <A
                              href={m.ruta}
                              onClick={cerrarTodo}
                              class="flex items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-slate-50"
                              classList={{ 'bg-slate-50': esActivo(m.ruta) }}
                            >
                              <span class="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-marca-100 text-marca-700">
                                <Icono nombre={MENU_META[m.ruta].icono} />
                              </span>
                              <span>
                                <span class="block text-sm font-semibold text-slate-900">{m.etiqueta}</span>
                                <span class="block text-xs text-slate-500">{m.descripcion}</span>
                              </span>
                            </A>
                          )}
                        </For>
                      </div>
                    </Show>
                  </div>
                </Show>
              )}
            </For>
          </nav>

          {/* Perfil + botón de menú móvil */}
          <div class="flex items-center gap-2">
            <div class="relative">
              <button
                type="button"
                class="flex items-center gap-2 rounded-lg bg-marca-600 px-3 py-2 text-sm font-semibold text-white hover:bg-marca-700"
                aria-expanded={abierto() === 'perfil'}
                onClick={() => setAbierto(abierto() === 'perfil' ? null : 'perfil')}
              >
                <span class="grid h-6 w-6 place-items-center rounded-full bg-white/20 text-xs">{iniciales()}</span>
                <span class="hidden sm:inline">Mi perfil</span>
              </button>
              <Show when={abierto() === 'perfil'}>
                <div class="absolute right-0 top-full z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                  <div class="px-3 py-2">
                    <p class="text-sm font-semibold text-slate-900">{auth.usuario()?.nombre_completo}</p>
                    <p class="text-xs text-slate-500">{nombreRol()}</p>
                  </div>
                  <div class="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    class="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                    onClick={() => {
                      setAbierto(null);
                      setMsg(null);
                      setCambiando(true);
                    }}
                  >
                    Cambiar contraseña
                  </button>
                  <button
                    type="button"
                    class="block w-full rounded-lg px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50"
                    onClick={salir}
                  >
                    Cerrar sesión
                  </button>
                </div>
              </Show>
            </div>

            <button
              type="button"
              class="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Abrir menú"
              onClick={() => setMenuMovil(!menuMovil())}
            >
              <svg class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d={menuMovil() ? 'M6 6l12 12M18 6L6 18' : 'M4 6h16M4 12h16M4 18h16'} />
              </svg>
            </button>
          </div>
        </div>

        {/* Menú móvil: lista vertical con todos los módulos agrupados */}
        <Show when={menuMovil()}>
          <nav class="max-h-[75vh] overflow-y-auto border-t border-slate-100 bg-white px-4 pb-4 lg:hidden">
            <For each={grupos()}>
              {(g) => (
                <div class="pt-3">
                  <Show when={g.items.length > 1}>
                    <p class="px-3 pb-1 text-[11px] font-semibold uppercase tracking-widest text-slate-400">{g.titulo}</p>
                  </Show>
                  <For each={g.items}>
                    {(m) => (
                      <A
                        href={m.ruta}
                        end={m.ruta === '/'}
                        onClick={cerrarTodo}
                        class="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        classList={{ 'bg-slate-100 text-marca-700': esActivo(m.ruta) }}
                      >
                        <Icono nombre={MENU_META[m.ruta].icono} class="h-5 w-5 text-slate-500" />
                        {m.etiqueta}
                      </A>
                    )}
                  </For>
                </div>
              )}
            </For>
          </nav>
        </Show>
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
