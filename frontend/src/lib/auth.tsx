import {
  createContext,
  createSignal,
  onMount,
  useContext,
  type Accessor,
  type ParentComponent,
} from 'solid-js';
import { api, registrarAlExpirarSesion } from './api';
import type { Permiso, Sesion, UsuarioSesion } from './tipos';

interface ContextoAuth {
  /** Usuario autenticado o null */
  usuario: Accessor<UsuarioSesion | null>;
  /** true mientras se consulta la sesión al abrir la app */
  cargando: Accessor<boolean>;
  /** true si la sesión expiró (para mostrar aviso en el login) */
  expirada: Accessor<boolean>;
  /** ¿Tiene AL MENOS UNO de los permisos? */
  puede: (...permisos: Permiso[]) => boolean;
  iniciarSesion: (usuario: string, password: string) => Promise<void>;
  cerrarSesion: () => Promise<void>;
}

const Contexto = createContext<ContextoAuth>();

export const AuthProvider: ParentComponent = (props) => {
  const [sesion, setSesion] = createSignal<Sesion | null>(null);
  const [cargando, setCargando] = createSignal(true);
  const [expirada, setExpirada] = createSignal(false);

  // Si cualquier petición recibe 401, se limpia la sesión y las guardas redirigen al login
  registrarAlExpirarSesion(() => {
    if (sesion()) setExpirada(true);
    setSesion(null);
  });

  onMount(async () => {
    try {
      setSesion(await api.get<Sesion>('/auth/me'));
    } catch {
      setSesion(null);
    } finally {
      setCargando(false);
    }
  });

  const valor: ContextoAuth = {
    usuario: () => sesion()?.usuario ?? null,
    cargando,
    expirada,
    puede: (...permisos) => {
      const propios = sesion()?.permisos ?? [];
      return permisos.some((p) => propios.includes(p));
    },
    async iniciarSesion(usuario, password) {
      const s = await api.post<Sesion>('/auth/login', { usuario, password });
      setExpirada(false);
      setSesion(s);
    },
    async cerrarSesion() {
      try {
        await api.post('/auth/logout');
      } finally {
        setExpirada(false);
        setSesion(null);
      }
    },
  };

  return <Contexto.Provider value={valor}>{props.children}</Contexto.Provider>;
};

export function useAuth(): ContextoAuth {
  const ctx = useContext(Contexto);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
