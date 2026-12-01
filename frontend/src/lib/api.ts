/**
 * Cliente HTTP de la API.
 * - Todas las rutas son relativas a /api (Vite las redirige al backend en desarrollo).
 * - La sesión viaja en una cookie httpOnly: aquí nunca se toca el token.
 * - Los errores llegan como ApiError con el mensaje listo para mostrar.
 */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly codigo: string,
    mensaje: string,
    public readonly detalles?: unknown,
  ) {
    super(mensaje);
  }

  /** Errores de validación por campo: { campo: mensaje } */
  get erroresPorCampo(): Record<string, string> {
    if (!Array.isArray(this.detalles)) return {};
    return Object.fromEntries(
      (this.detalles as { campo: string; mensaje: string }[]).map((d) => [d.campo, d.mensaje]),
    );
  }
}

let alExpirarSesion: (() => void) | null = null;

/** El AuthProvider se registra aquí para enterarse cuando la sesión expira. */
export function registrarAlExpirarSesion(fn: () => void) {
  alExpirarSesion = fn;
}

async function peticion<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`/api${ruta}`, {
      method: metodo,
      credentials: 'same-origin',
      headers: metodo === 'GET' ? { Accept: 'application/json' } : {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: metodo === 'GET' ? undefined : JSON.stringify(cuerpo ?? {}),
    });
  } catch {
    throw new ApiError(0, 'SIN_CONEXION', 'No hay conexión con el servidor. Revisa tu red.');
  }

  if (respuesta.status === 204) return undefined as T;

  const datos = await respuesta.json().catch(() => null);

  if (!respuesta.ok) {
    const e = datos?.error;
    if (respuesta.status === 401 && !ruta.startsWith('/auth/login')) alExpirarSesion?.();
    // En validaciones, se agrega el primer detalle al mensaje general para que siempre sea claro
    let mensaje: string = e?.mensaje ?? `Error ${respuesta.status}`;
    if (Array.isArray(e?.detalles) && e.detalles[0]?.mensaje) mensaje = `${mensaje} ${e.detalles[0].mensaje}.`;
    throw new ApiError(respuesta.status, e?.codigo ?? 'ERROR', mensaje, e?.detalles);
  }

  return datos as T;
}

/** Arma ?a=1&b=2 omitiendo valores vacíos. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const api = {
  get: <T>(ruta: string) => peticion<T>('GET', ruta),
  post: <T>(ruta: string, cuerpo?: unknown) => peticion<T>('POST', ruta, cuerpo),
  put: <T>(ruta: string, cuerpo?: unknown) => peticion<T>('PUT', ruta, cuerpo),
  patch: <T>(ruta: string, cuerpo?: unknown) => peticion<T>('PATCH', ruta, cuerpo),
  delete: <T>(ruta: string) => peticion<T>('DELETE', ruta, {}),
};
