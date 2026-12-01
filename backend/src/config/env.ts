import 'dotenv/config';
import { z } from 'zod';

/**
 * Variables de entorno validadas al arrancar.
 * Si falta algo o tiene un formato inválido, el servidor no inicia.
 */
const esquema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),

  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1).default('taller_erp'),
  DB_TIMEZONE: z.string().regex(/^[+-]\d{2}:\d{2}$/, 'Formato esperado: -06:00').default('-06:00'),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(10),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
  JWT_EXPIRES: z.string().default('8h'),
  COOKIE_NAME: z.string().default('taller_sid'),
  // 1 = el sistema se sirve por HTTPS (cookie Secure, HSTS). 0 = red local por HTTP.
  // Si no se define: 1 en producción, 0 en desarrollo.
  COOKIE_SECURE: z.enum(['0', '1']).optional(),

  // Datos del taller que aparecen en tickets y comprobantes
  TALLER_NOMBRE: z.string().default('Taller de Reparación Electrónica'),
  TALLER_DIRECCION: z.string().default(''),
  TALLER_TELEFONO: z.string().default(''),
  TALLER_CONDICIONES: z
    .string()
    .default(
      'Después de 30 días de notificado el equipo como listo, el taller no se hace responsable por él. ' +
        'La garantía cubre únicamente la reparación realizada. Presente este comprobante para recoger su equipo.',
    ),

  FRONTEND_DIST: z.string().optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

const resultado = esquema.safeParse(process.env);

if (!resultado.success) {
  console.error('❌ Configuración inválida en .env:');
  for (const issue of resultado.error.issues) {
    console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = resultado.data;
export const esProduccion = env.NODE_ENV === 'production';
export const usaHttps = env.COOKIE_SECURE ? env.COOKIE_SECURE === '1' : esProduccion;
