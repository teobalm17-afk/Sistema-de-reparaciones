import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { env, usaHttps } from './config/env.js';
import { exigirJson } from './middleware/auth.js';
import { manejadorErrores, rutaNoEncontrada } from './middleware/errores.js';
import { rutasApi } from './rutas.js';

export function crearApp() {
  const app = express();

  if (env.TRUST_PROXY > 0) app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  // En red local por HTTP se desactivan HSTS y upgrade-insecure-requests (si no, el navegador no cargaría la app)
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: usaHttps ? [] : null } },
      hsts: usaHttps,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // --- API ---
  // En desarrollo, Vite redirige /api a este servidor (mismo origen → sin CORS).
  app.use('/api', exigirJson, rutasApi);
  app.use('/api', rutaNoEncontrada);

  // --- Frontend compilado (producción, opcional) ---
  if (env.FRONTEND_DIST) {
    const dist = path.resolve(process.cwd(), env.FRONTEND_DIST);
    const indexHtml = path.join(dist, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(dist, { index: false, maxAge: '1h' }));
      // Fallback de SPA: cualquier GET que no sea /api devuelve index.html
      app.use((req, res, next) => {
        if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
        res.sendFile(indexHtml);
      });
      console.log(`✔ Sirviendo frontend desde ${dist}`);
    }
  }

  app.use(manejadorErrores);
  return app;
}
