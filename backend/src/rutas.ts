import { Router } from 'express';
import { consultarUno } from './db/pool.js';
import { autenticar } from './middleware/auth.js';
import { rutasAuth } from './modulos/auth/auth.rutas.js';
import { rutasDashboard } from './modulos/dashboard/dashboard.rutas.js';
import { rutasClientes } from './modulos/clientes/clientes.rutas.js';
import { rutasEquipos } from './modulos/equipos/equipos.rutas.js';
import { rutasTecnicos } from './modulos/tecnicos/tecnicos.rutas.js';
import { rutasRecepcion } from './modulos/recepcion/recepcion.rutas.js';
import { rutasReparaciones } from './modulos/reparaciones/reparaciones.rutas.js';
import { rutasRefacciones } from './modulos/refacciones/refacciones.rutas.js';
import { rutasCaja } from './modulos/caja/caja.rutas.js';
import { rutasHistorial } from './modulos/historial/historial.rutas.js';
import { rutasReportes } from './modulos/reportes/reportes.rutas.js';
import { rutasUsuarios } from './modulos/usuarios/usuarios.rutas.js';

/** Registro central de rutas de la API (/api/...). */
export const rutasApi = Router();

// --- Públicas ---
rutasApi.get('/salud', async (_req, res) => {
  await consultarUno('SELECT 1');
  res.json({ ok: true, hora: new Date().toISOString() });
});

rutasApi.use('/auth', rutasAuth);

// --- Privadas (requieren sesión; cada ruta valida su permiso) ---
const privadas = Router();
privadas.use(autenticar);

privadas.use('/dashboard', rutasDashboard);
privadas.use('/clientes', rutasClientes);
privadas.use('/equipos', rutasEquipos);
privadas.use('/tecnicos', rutasTecnicos);
privadas.use('/recepciones', rutasRecepcion);
privadas.use('/reparaciones', rutasReparaciones);
privadas.use('/refacciones', rutasRefacciones);
privadas.use('/caja', rutasCaja);
privadas.use('/historial', rutasHistorial);
privadas.use('/reportes', rutasReportes);
privadas.use('/usuarios', rutasUsuarios);

rutasApi.use(privadas);
