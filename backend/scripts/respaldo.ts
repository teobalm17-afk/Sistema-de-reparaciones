/**
 * Respaldo de la base de datos (riesgo R05 · pérdida o corrupción de datos).
 *
 *   npm run respaldo              → crea respaldos/taller_erp_AAAA-MM-DD_HHMM.sql
 *
 * Restaurar un respaldo (recrea la base completa con triggers y vistas):
 *   mysql -u root -p --default-character-set=utf8mb4 -e "source respaldos/ARCHIVO.sql"
 *
 * Requiere mysqldump (viene con MySQL). Si no está en el PATH, define MYSQLDUMP_PATH en .env, p. ej.:
 *   MYSQLDUMP_PATH=C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe
 */
import 'dotenv/config';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const e = process.env;
const carpeta = path.resolve(process.cwd(), e.RESPALDOS_DIR ?? '../respaldos');
fs.mkdirSync(carpeta, { recursive: true });

const ahora = new Date();
const p = (n: number) => String(n).padStart(2, '0');
const sello = `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}_${p(ahora.getHours())}${p(ahora.getMinutes())}`;
const base = e.DB_NAME ?? 'taller_erp';
const archivo = path.join(carpeta, `${base}_${sello}.sql`);

const args = [
  `--host=${e.DB_HOST ?? '127.0.0.1'}`,
  `--port=${e.DB_PORT ?? '3306'}`,
  `--user=${e.DB_USER ?? 'root'}`,
  '--single-transaction',
  '--routines',
  '--triggers',
  '--events',
  '--set-gtid-purged=OFF',
  '--default-character-set=utf8mb4',
  `--result-file=${archivo}`,
  '--databases',
  base,
];

const proceso = spawn(e.MYSQLDUMP_PATH || 'mysqldump', args, {
  // La contraseña viaja por variable de entorno, no en la línea de comandos
  env: { ...process.env, MYSQL_PWD: e.DB_PASSWORD ?? '' },
  stdio: ['ignore', 'inherit', 'inherit'],
});

proceso.on('error', (err) => {
  console.error('❌ No se pudo ejecutar mysqldump. Agrégalo al PATH o define MYSQLDUMP_PATH en .env.');
  console.error(err.message);
  process.exit(1);
});

proceso.on('close', (codigo) => {
  if (codigo !== 0) {
    console.error(`❌ mysqldump terminó con código ${codigo}.`);
    process.exit(codigo ?? 1);
  }
  const kb = (fs.statSync(archivo).size / 1024).toFixed(1);
  console.log(`✔ Respaldo creado: ${archivo} (${kb} KB)`);

  // Conserva sólo los últimos N respaldos
  const conservar = Number(e.RESPALDOS_CONSERVAR ?? 30);
  const viejos = fs
    .readdirSync(carpeta)
    .filter((f) => f.startsWith(`${base}_`) && f.endsWith('.sql'))
    .sort()
    .reverse()
    .slice(conservar);
  for (const f of viejos) fs.unlinkSync(path.join(carpeta, f));
  if (viejos.length) console.log(`  (se eliminaron ${viejos.length} respaldos antiguos; se conservan ${conservar})`);
});
