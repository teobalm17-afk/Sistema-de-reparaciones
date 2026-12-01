import { Match, Switch, type Component } from 'solid-js';
import { Navigate, useLocation, type RouteSectionProps } from '@solidjs/router';
import { useAuth } from '../lib/auth';
import type { Modulo } from '../modulos';
import AppLayout from './AppLayout';
import SinAcceso from '../paginas/SinAcceso';

/** Pantalla mientras se verifica la sesión al abrir la app. */
export function Cargando() {
  return (
    <div class="flex min-h-screen items-center justify-center">
      <div class="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-marca-600" />
    </div>
  );
}

/**
 * Ruta padre de toda la zona privada: sin sesión → /login?r=<ruta actual>.
 */
export const ZonaPrivada: Component<RouteSectionProps> = (props) => {
  const auth = useAuth();
  const ubicacion = useLocation();
  const destino = () => encodeURIComponent(ubicacion.pathname + ubicacion.search);

  return (
    <Switch>
      <Match when={auth.cargando()}>
        <Cargando />
      </Match>
      <Match when={!auth.usuario()}>
        <Navigate href={`/login?r=${destino()}`} />
      </Match>
      <Match when={auth.usuario()}>
        <AppLayout>{props.children}</AppLayout>
      </Match>
    </Switch>
  );
};

/** Envuelve la página de un módulo y verifica sus permisos. */
export function protegida(modulo: Modulo): Component {
  return () => {
    const auth = useAuth();
    const Pagina = modulo.componente;
    return (
      <Switch fallback={<SinAcceso />}>
        <Match when={modulo.permisos.length === 0 || auth.puede(...modulo.permisos)}>
          <Pagina />
        </Match>
      </Switch>
    );
  };
}
