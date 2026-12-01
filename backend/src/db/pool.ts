import mysql, {
  type Pool,
  type PoolConnection,
  type ResultSetHeader,
} from 'mysql2/promise';
import { env } from '../config/env.js';

/**
 * Pool de conexiones MySQL.
 *  - decimalNumbers: los DECIMAL llegan como number (montos con 2 decimales).
 *  - dateStrings:    las fechas llegan como texto 'YYYY-MM-DD HH:mm:ss' tal cual
 *                    están en la BD, sin conversiones de zona horaria en JS.
 */
export const pool: Pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  connectionLimit: env.DB_POOL_SIZE,
  charset: 'utf8mb4',
  decimalNumbers: true,
  dateStrings: true,
  waitForConnections: true,
  enableKeepAlive: true,
});

// Cada conexión nueva usa la zona horaria del taller (los triggers usan NOW()).
pool.pool.on('connection', (conexion) => {
  conexion.query('SET time_zone = ?', [env.DB_TIMEZONE]);
});

/** Cualquier objeto que pueda ejecutar consultas: el pool o una conexión en transacción. */
export type Ejecutor = Pool | PoolConnection;

/** SELECT → arreglo de filas tipadas. */
export async function consultar<T>(
  sql: string,
  params: unknown[] = [],
  ejecutor: Ejecutor = pool,
): Promise<T[]> {
  const [filas] = await ejecutor.query(sql, params);
  return filas as T[];
}

/** SELECT que espera una sola fila (o null). */
export async function consultarUno<T>(
  sql: string,
  params: unknown[] = [],
  ejecutor: Ejecutor = pool,
): Promise<T | null> {
  const filas = await consultar<T>(sql, params, ejecutor);
  return filas[0] ?? null;
}

/** INSERT / UPDATE / DELETE → insertId, affectedRows, etc. */
export async function ejecutar(
  sql: string,
  params: unknown[] = [],
  ejecutor: Ejecutor = pool,
): Promise<ResultSetHeader> {
  const [resultado] = await ejecutor.query<ResultSetHeader>(sql, params);
  return resultado;
}

/**
 * Ejecuta operaciones de escritura en una transacción, identificando al usuario
 * para la bitácora: los triggers leen @usuario_actual_id y lo guardan en
 * historial_operaciones.
 *
 * TODA escritura del sistema debe pasar por aquí.
 *
 *   await transaccion(req.usuario!.id, async (cx) => {
 *     await ejecutar('INSERT INTO clientes (...) VALUES (?)', [...], cx);
 *   });
 */
export async function transaccion<T>(
  usuarioId: number | null,
  trabajo: (conexion: PoolConnection) => Promise<T>,
): Promise<T> {
  const conexion = await pool.getConnection();
  try {
    await conexion.query('SET @usuario_actual_id = ?', [usuarioId]);
    await conexion.beginTransaction();
    const resultado = await trabajo(conexion);
    await conexion.commit();
    return resultado;
  } catch (error) {
    await conexion.rollback().catch(() => undefined);
    throw error;
  } finally {
    // Limpia las variables de sesión antes de devolver la conexión al pool
    await conexion
      .query('SET @usuario_actual_id = NULL, @_consumo_refaccion = 0')
      .catch(() => undefined);
    conexion.release();
  }
}

/** Verifica la conexión al arrancar. */
export async function probarConexion(): Promise<void> {
  const fila = await consultarUno<{ version: string; zona: string }>(
    'SELECT VERSION() AS version, @@session.time_zone AS zona',
  );
  console.log(`✔ MySQL ${fila?.version} conectado (zona ${fila?.zona}) · base ${env.DB_NAME}`);
}
