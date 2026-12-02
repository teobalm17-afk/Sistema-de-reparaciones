import { z } from 'zod';

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

/** Acepta "55 1234-5678", "(55) 12345678", etc. y guarda sólo dígitos. */
const telefono = z
  .string()
  .transform((v) => v.replace(/\D/g, ''))
  .refine((v) => v.length >= 10 && v.length <= 15, 'El teléfono debe tener al menos 10 dígitos');

export const esquemaCliente = z.object({
  nombre: z.string().trim().min(2, 'Escribe el nombre del cliente').max(120),
  telefono,
  correo: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => (v ? v.toLowerCase() : null))
    .refine((v) => v === null || z.string().email().safeParse(v).success, 'Correo no válido'),
  direccion: textoOpcional(255),
  notas: textoOpcional(1000),
});
export type DatosCliente = z.infer<typeof esquemaCliente>;

export const TIPOS_DISPOSITIVO = [
  'celular',
  'tablet',
  'laptop',
  'computadora',
  'consola',
  'television',
  'audio',
  'smartwatch',
  'otro',
] as const;

/** SC-01-2026: Número de Serie / IMEI obligatorio y lista de accesorios incluidos. */
export const esquemaEquipo = z.object({
  tipo_dispositivo: z.enum(TIPOS_DISPOSITIVO, {
    errorMap: () => ({ message: 'Selecciona el tipo de dispositivo' }),
  }),
  marca: z.string().trim().min(1, 'Escribe la marca').max(60),
  modelo: z.string().trim().min(1, 'Escribe el modelo').max(80),
  numero_serie_imei: z
    .string()
    .trim()
    .toUpperCase()
    .min(3, 'Escribe el número de serie del equipo (IMEI en celulares)')
    .max(60),
  color: textoOpcional(40),
  falla_reportada: z.string().trim().min(3, 'Describe la falla reportada').max(2000),
  accesorios_incluidos: z
    .array(z.string().trim().min(1).max(40))
    .max(20, 'Máximo 20 accesorios')
    .default([])
    .transform((lista) => [...new Set(lista)]),
  estado_fisico_ingreso: z.string().trim().min(3, 'Describe el estado físico del equipo').max(2000),
});
export type DatosEquipo = z.infer<typeof esquemaEquipo>;
