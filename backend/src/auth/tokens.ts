import jwt, { type SignOptions } from 'jsonwebtoken';
import type { CookieOptions } from 'express';
import { env, usaHttps } from '../config/env.js';

interface CargaToken {
  sub: string; // id_usuario
}

export function firmarToken(idUsuario: number): string {
  const opciones: SignOptions = {
    expiresIn: env.JWT_EXPIRES as SignOptions['expiresIn'],
    algorithm: 'HS256',
  };
  return jwt.sign({ sub: String(idUsuario) } satisfies CargaToken, env.JWT_SECRET, opciones);
}

/** Devuelve el id del usuario o null si el token es inválido o expiró. */
export function verificarToken(token: string): number | null {
  try {
    const carga = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as CargaToken;
    const id = Number(carga.sub);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/**
 * Cookie httpOnly: JavaScript del navegador no puede leer el token (protege de XSS).
 * SameSite=Lax + API sólo-JSON protegen contra CSRF.
 */
export const opcionesCookie: CookieOptions = {
  httpOnly: true,
  secure: usaHttps,
  sameSite: 'lax',
  path: '/',
};

/** Convierte '8h', '30m', '1d' o segundos a milisegundos para maxAge de la cookie. */
export function duracionMs(valor: string): number {
  const m = /^(\d+)\s*([smhd]?)$/.exec(valor.trim());
  if (!m) return 8 * 60 * 60 * 1000;
  const n = Number(m[1]);
  const factor = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2] as '' | 's' | 'm' | 'h' | 'd'];
  return n * factor * 1000;
}
