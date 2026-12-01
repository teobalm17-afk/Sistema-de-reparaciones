import { env } from './config/env.js';
import { pool, probarConexion } from './db/pool.js';
import { crearApp } from './app.js';

async function iniciar() {
  try {
    await probarConexion();
  } catch (error) {
    console.error('❌ No se pudo conectar a MySQL. Revisa DB_* en .env y que el servidor esté encendido.');
    console.error(error);
    process.exit(1);
  }

  const servidor = crearApp().listen(env.PORT, () => {
    console.log(`✔ API escuchando en http://localhost:${env.PORT}/api  (${env.NODE_ENV})`);
  });

  const apagar = async (senal: string) => {
    console.log(`\n${senal} recibido, cerrando...`);
    servidor.close(async () => {
      await pool.end();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => apagar('SIGINT'));
  process.on('SIGTERM', () => apagar('SIGTERM'));
}

iniciar();
