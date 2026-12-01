import { Router } from 'express';
import { z } from 'zod';
import { consultar, consultarUno, ejecutar, transaccion, type Ejecutor } from '../../db/pool.js';
import { autorizar } from '../../middleware/auth.js';
import { ErrorApi } from '../../middleware/errores.js';
import { ROLES, type Rol } from '../../auth/permisos.js';
import { hashPassword, REGLA_PASSWORD } from '../../auth/password.js';
import { esquemaId } from '../../utils/consultas.js';

export const rutasUsuarios = Router();
rutasUsuarios.use(autorizar('usuarios:gestionar'));

const password = z.string().refine(REGLA_PASSWORD.valida, REGLA_PASSWORD.mensaje);

const esquemaUsuario = z.object({
  nombre_completo: z.string().trim().min(3, 'Escribe el nombre completo').max(120),
  usuario: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,50}$/, 'Usa de 3 a 50 letras minúsculas, números, punto, guion o guion bajo'),
  correo: z.string().trim().toLowerCase().email('Correo no válido').max(120),
  rol: z.enum(ROLES),
  telefono: z.string().trim().max(20).optional().nullable().transform((v) => v || null),
});

interface FilaUsuario {
  id_usuario: number;
  rol: Rol;
  activo: number;
}

async function gerentesActivos(cx: Ejecutor, excepto: number) {
  const [f] = await consultar<{ total: number }>(
    `SELECT COUNT(*) AS total FROM usuarios WHERE rol = 'gerente' AND activo = 1 AND id_usuario <> ?`,
    [excepto],
    cx,
  );
  return f?.total ?? 0;
}

async function ordenesAbiertasDe(cx: Ejecutor, tecnicoId: number) {
  const [f] = await consultar<{ total: number }>(
    `SELECT COUNT(*) AS total FROM reparaciones WHERE tecnico_id = ? AND estatus NOT IN ('entregado','cancelado')`,
    [tecnicoId],
    cx,
  );
  return f?.total ?? 0;
}

/** GET /api/usuarios */
rutasUsuarios.get('/', async (_req, res) => {
  const datos = await consultar(
    `SELECT u.id_usuario, u.nombre_completo, u.usuario, u.correo, u.rol, u.telefono, u.activo,
            u.ultimo_acceso, u.created_at,
            (SELECT COUNT(*) FROM reparaciones r
              WHERE r.tecnico_id = u.id_usuario AND r.estatus NOT IN ('entregado','cancelado')) AS ordenes_abiertas
       FROM usuarios u
      ORDER BY u.activo DESC, FIELD(u.rol, 'gerente', 'cajero', 'tecnico'), u.nombre_completo`,
  );
  res.json({ datos });
});

/** POST /api/usuarios */
rutasUsuarios.post('/', async (req, res) => {
  const d = esquemaUsuario.extend({ password }).parse(req.body);
  const hash = await hashPassword(d.password);
  const r = await transaccion(req.usuario!.id, (cx) =>
    ejecutar(
      `INSERT INTO usuarios (nombre_completo, usuario, correo, password_hash, rol, telefono) VALUES (?, ?, ?, ?, ?, ?)`,
      [d.nombre_completo, d.usuario, d.correo, hash, d.rol, d.telefono],
      cx,
    ),
  );
  res.status(201).json({ id_usuario: r.insertId });
});

/** PUT /api/usuarios/:id */
rutasUsuarios.put('/:id', async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = esquemaUsuario.parse(req.body);
  const yo = req.usuario!;

  await transaccion(yo.id, async (cx) => {
    const actual = await consultarUno<FilaUsuario>('SELECT id_usuario, rol, activo FROM usuarios WHERE id_usuario = ?', [id], cx);
    if (!actual) throw ErrorApi.noEncontrado('El usuario');

    if (actual.rol !== d.rol) {
      if (id === yo.id) throw ErrorApi.invalido('No puedes cambiar tu propio rol.');
      if (actual.rol === 'gerente' && (await gerentesActivos(cx, id)) === 0) {
        throw ErrorApi.invalido('Debe existir al menos un gerente activo.');
      }
      if (actual.rol === 'tecnico') {
        const n = await ordenesAbiertasDe(cx, id);
        if (n > 0) throw ErrorApi.invalido(`Reasigna primero sus ${n} orden(es) abierta(s) a otro técnico.`);
      }
    }

    await ejecutar(
      `UPDATE usuarios SET nombre_completo = ?, usuario = ?, correo = ?, rol = ?, telefono = ? WHERE id_usuario = ?`,
      [d.nombre_completo, d.usuario, d.correo, d.rol, d.telefono, id],
      cx,
    );
  });
  res.json({ id_usuario: id });
});

/** PATCH /api/usuarios/:id/activo  { activo } */
rutasUsuarios.patch('/:id/activo', async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const { activo } = z.object({ activo: z.boolean() }).parse(req.body);
  const yo = req.usuario!;

  await transaccion(yo.id, async (cx) => {
    const actual = await consultarUno<FilaUsuario>('SELECT id_usuario, rol, activo FROM usuarios WHERE id_usuario = ?', [id], cx);
    if (!actual) throw ErrorApi.noEncontrado('El usuario');
    if (!activo) {
      if (id === yo.id) throw ErrorApi.invalido('No puedes desactivar tu propia cuenta.');
      if (actual.rol === 'gerente' && (await gerentesActivos(cx, id)) === 0) {
        throw ErrorApi.invalido('Debe existir al menos un gerente activo.');
      }
      if (actual.rol === 'tecnico') {
        const n = await ordenesAbiertasDe(cx, id);
        if (n > 0) throw ErrorApi.invalido(`Reasigna primero sus ${n} orden(es) abierta(s) a otro técnico.`);
      }
    }
    await ejecutar('UPDATE usuarios SET activo = ? WHERE id_usuario = ?', [activo ? 1 : 0, id], cx);
  });
  res.json({ ok: true });
});

/** POST /api/usuarios/:id/password  { password }  (restablecer contraseña) */
rutasUsuarios.post('/:id/password', async (req, res) => {
  const { id } = esquemaId.parse(req.params);
  const d = z.object({ password }).parse(req.body);
  const hash = await hashPassword(d.password);
  const r = await transaccion(req.usuario!.id, (cx) =>
    ejecutar('UPDATE usuarios SET password_hash = ? WHERE id_usuario = ?', [hash, id], cx),
  );
  if (r.affectedRows === 0) throw ErrorApi.noEncontrado('El usuario');
  res.status(204).end();
});
