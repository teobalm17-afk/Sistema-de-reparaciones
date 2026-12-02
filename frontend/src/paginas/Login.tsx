import { createSignal, Show } from 'solid-js';
import { Navigate, useNavigate, useSearchParams } from '@solidjs/router';
import { useAuth } from '../lib/auth';
import { ApiError } from '../lib/api';
import { Cargando } from '../componentes/Guardas';

/** Sólo se permite volver a rutas internas (evita redirecciones a otros sitios). */
function destinoSeguro(r: string | string[] | undefined): string {
  const valor = Array.isArray(r) ? r[0] : r;
  return valor && valor.startsWith('/') && !valor.startsWith('//') ? valor : '/';
}

export default function Login() {
  const auth = useAuth();
  const navegar = useNavigate();
  const [params] = useSearchParams();

  const [usuario, setUsuario] = createSignal('');
  const [password, setPassword] = createSignal('');
  const [verPassword, setVerPassword] = createSignal(false);
  const [enviando, setEnviando] = createSignal(false);
  const [error, setError] = createSignal('');

  const enviar = async (e: SubmitEvent) => {
    e.preventDefault();
    if (enviando()) return;
    setError('');
    setEnviando(true);
    try {
      await auth.iniciarSesion(usuario().trim(), password());
      navegar(destinoSeguro(params.r), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo iniciar sesión.');
      setPassword('');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Show when={!auth.cargando()} fallback={<Cargando />}>
      <Show when={!auth.usuario()} fallback={<Navigate href={destinoSeguro(params.r)} />}>
        <div class="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-marca-700 p-4">
          <div class="w-full max-w-sm">
            <div class="mb-8 text-center text-white">
              <div class="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-white/10 text-xl font-bold ring-1 ring-white/20">
                MT
              </div>
              <h1 class="text-2xl font-semibold tracking-tight">MEWTREE</h1>
              <p class="mt-1 text-sm text-slate-300">Micro ERP Web para Tienda de Reparación de Equipos Electrónicos</p>
            </div>

            <form onSubmit={enviar} class="rounded-2xl bg-white p-6 shadow-2xl shadow-slate-950/30 sm:p-8">
              <Show when={auth.expirada()}>
                <p class="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  Tu sesión expiró. Vuelve a iniciar sesión.
                </p>
              </Show>

              <div class="mb-4">
                <label for="usuario" class="etiqueta">Usuario o correo</label>
                <input
                  id="usuario"
                  class="campo"
                  autocomplete="username"
                  autocapitalize="none"
                  spellcheck={false}
                  autofocus
                  required
                  value={usuario()}
                  onInput={(e) => setUsuario(e.currentTarget.value)}
                />
              </div>

              <div class="mb-5">
                <label for="password" class="etiqueta">Contraseña</label>
                <div class="relative">
                  <input
                    id="password"
                    class="campo pr-20"
                    type={verPassword() ? 'text' : 'password'}
                    autocomplete="current-password"
                    required
                    value={password()}
                    onInput={(e) => setPassword(e.currentTarget.value)}
                  />
                  <button
                    type="button"
                    class="absolute inset-y-0 right-0 px-3 text-xs font-medium text-slate-500 hover:text-slate-800"
                    onClick={() => setVerPassword(!verPassword())}
                  >
                    {verPassword() ? 'Ocultar' : 'Mostrar'}
                  </button>
                </div>
              </div>

              <Show when={error()}>
                <p role="alert" class="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error()}
                </p>
              </Show>

              <button type="submit" class="boton-primario w-full py-3 text-base" disabled={enviando()}>
                {enviando() ? 'Entrando…' : 'Iniciar sesión'}
              </button>
            </form>

            <p class="mt-6 text-center text-xs text-slate-400">
              ¿Olvidaste tu contraseña? Pide al gerente que la restablezca.
            </p>
          </div>
        </div>
      </Show>
    </Show>
  );
}
