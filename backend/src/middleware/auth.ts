import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { consultarUno } from '../db/pool.js';
import { opcionesCookie, verificarToken } from '../auth/tokens.js';
import { tienePermiso, type Permiso, type Rol } from '../auth/permisos.js';
import type { UsuarioSesion } from '../tipos/sesion.js';
import { ErrorApi } from './errores.js';

interface FilaUsuario {
  id_usuario: number;
  nombre_completo: string;
  usuario: string;
  correo: string;
  rol: Rol;
  activo: number;
}

/**
 * Exige sesión válida.
 * Además del token, consulta la BD en cada petición: si el gerente desactiva
 * una cuenta o le cambia el rol, el efecto es inmediato.
 */
export const autenticar: RequestHandler = async (req, res, next) => {
  const token: string | undefined = req.cookies?.[env.COOKIE_NAME];
  const id = token ? verificarToken(token) : null;
  if (!id) return next(ErrorApi.noAutenticado());

  const fila = await consultarUno<FilaUsuario>(
    `SELECT id_usuario, nombre_completo, usuario, correo, rol, activo
       FROM usuarios WHERE id_usuario = ?`,
    [id],
  );

  if (!fila || fila.activo !== 1) {
    res.clearCookie(env.COOKIE_NAME, opcionesCookie);
    return next(ErrorApi.noAutenticado('Tu cuenta no está activa. Contacta al gerente.'));
  }

  const usuario: UsuarioSesion = {
    id: fila.id_usuario,
    nombre_completo: fila.nombre_completo,
    usuario: fila.usuario,
    correo: fila.correo,
    rol: fila.rol,
  };
  req.usuario = usuario;
  next();
};

/**
 * Exige al menos UNO de los permisos indicados.
 *   router.get('/', autorizar('reparaciones:leer_todas', 'reparaciones:leer_asignadas'), ...)
 */
export function autorizar(...permisos: Permiso[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.usuario) return next(ErrorApi.noAutenticado());
    if (!tienePermiso(req.usuario.rol, ...permisos)) return next(ErrorApi.prohibido());
    next();
  };
}

/**
 * Protección CSRF complementaria: toda petición que modifica datos debe ser JSON.
 * Un formulario HTML de otro sitio no puede enviar Content-Type: application/json
 * sin una verificación previa (preflight) que el navegador bloquearía.
 */
export const exigirJson: RequestHandler = (req, _res, next) => {
  const modifica = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (modifica && !req.is('application/json')) {
    return next(new ErrorApi(415, 'SOLO_JSON', 'Las peticiones deben enviarse como application/json.'));
  }
  next();
};
