import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { consultarUno, ejecutar, transaccion } from '../../db/pool.js';
import { autenticar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';
import { duracionMs, firmarToken, opcionesCookie } from '../../auth/tokens.js';
import { hashPassword, verificarPassword, REGLA_PASSWORD } from '../../auth/password.js';
import { permisosDe, type Rol } from '../../auth/permisos.js';
import type { UsuarioSesion } from '../../tipos/sesion.js';

export const rutasAuth = Router();

// Máximo 10 intentos FALLIDOS por IP cada 15 minutos
const limiteLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: {
      codigo: 'DEMASIADOS_INTENTOS',
      mensaje: 'Demasiados intentos fallidos. Espera 15 minutos e intenta de nuevo.',
    },
  },
});

const esquemaLogin = z.object({
  usuario: z.string().trim().min(1, 'Escribe tu usuario o correo').max(120),
  password: z.string().min(1, 'Escribe tu contraseña').max(200),
});

interface FilaLogin {
  id_usuario: number;
  nombre_completo: string;
  usuario: string;
  correo: string;
  rol: Rol;
  activo: number;
  password_hash: string;
}

function respuestaSesion(u: UsuarioSesion) {
  return { usuario: u, permisos: permisosDe(u.rol) };
}

/** Registra eventos de sesión en la bitácora (no pasan por triggers). */
async function registrarEvento(accion: string, usuarioId: number | null, ip: string | undefined, detalle: object) {
  await ejecutar(
    `INSERT INTO historial_operaciones (usuario_id, accion, tabla_afectada, registro_id, detalle, ip)
     VALUES (?, ?, 'usuarios', ?, ?, ?)`,
    [usuarioId, accion, usuarioId, JSON.stringify(detalle), ip ?? null],
  );
}

/**
 * POST /api/auth/login
 * Body: { usuario: "cajero" | "cajero@taller.local", password: "..." }
 */
rutasAuth.post('/login', limiteLogin, async (req, res) => {
  const { usuario, password } = esquemaLogin.parse(req.body);

  const fila = await consultarUno<FilaLogin>(
    `SELECT id_usuario, nombre_completo, usuario, correo, rol, activo, password_hash
       FROM usuarios
      WHERE usuario = ? OR correo = ?
      LIMIT 1`,
    [usuario, usuario],
  );

  // Se compara siempre (aunque no exista el usuario) para no filtrar información por tiempo
  const valida = await verificarPassword(password, fila?.password_hash);

  if (!fila || !valida) {
    await registrarEvento('LOGIN_FALLIDO', fila?.id_usuario ?? null, req.ip, { usuario });
    throw new ErrorApi(401, 'CREDENCIALES_INVALIDAS', 'Usuario o contraseña incorrectos.');
  }
  if (fila.activo !== 1) {
    await registrarEvento('LOGIN_CUENTA_INACTIVA', fila.id_usuario, req.ip, { usuario });
    throw new ErrorApi(403, 'CUENTA_INACTIVA', 'Tu cuenta está desactivada. Contacta al gerente.');
  }

  await ejecutar('UPDATE usuarios SET ultimo_acceso = NOW() WHERE id_usuario = ?', [fila.id_usuario]);
  await registrarEvento('LOGIN', fila.id_usuario, req.ip, { usuario: fila.usuario });

  res.cookie(env.COOKIE_NAME, firmarToken(fila.id_usuario), {
    ...opcionesCookie,
    maxAge: duracionMs(env.JWT_EXPIRES),
  });

  res.json(
    respuestaSesion({
      id: fila.id_usuario,
      nombre_completo: fila.nombre_completo,
      usuario: fila.usuario,
      correo: fila.correo,
      rol: fila.rol,
    }),
  );
});

/** POST /api/auth/logout */
rutasAuth.post('/logout', autenticar, async (req, res) => {
  await registrarEvento('LOGOUT', req.usuario!.id, req.ip, {});
  res.clearCookie(env.COOKIE_NAME, opcionesCookie);
  res.status(204).end();
});

/** GET /api/auth/me → usuario de la sesión + permisos (para armar el menú) */
rutasAuth.get('/me', autenticar, (req, res) => {
  res.json(respuestaSesion(req.usuario!));
});

const esquemaCambio = z.object({
  password_actual: z.string().min(1, 'Escribe tu contraseña actual'),
  password_nueva: z.string().refine(REGLA_PASSWORD.valida, REGLA_PASSWORD.mensaje),
});

/** POST /api/auth/cambiar-password (cualquier usuario, sobre su propia cuenta) */
rutasAuth.post('/cambiar-password', autenticar, async (req, res) => {
  const { password_actual, password_nueva } = esquemaCambio.parse(req.body);
  const id = req.usuario!.id;

  const fila = await consultarUno<{ password_hash: string }>(
    'SELECT password_hash FROM usuarios WHERE id_usuario = ?',
    [id],
  );
  if (!(await verificarPassword(password_actual, fila?.password_hash))) {
    throw new ErrorApi(422, 'PASSWORD_INCORRECTA', 'La contraseña actual no es correcta.');
  }

  const nuevoHash = await hashPassword(password_nueva);
  await transaccion(id, (cx) =>
    ejecutar('UPDATE usuarios SET password_hash = ? WHERE id_usuario = ?', [nuevoHash, id], cx),
  );
  res.status(204).end();
});
