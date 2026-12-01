import { z } from 'zod';

/** Escapa % y _ para usar texto del usuario dentro de LIKE. */
export function patronLike(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** ?pagina=1&limite=20&buscar=texto */
export const esquemaListado = z.object({
  buscar: z.string().trim().max(100).optional().default(''),
  pagina: z.coerce.number().int().min(1).optional().default(1),
  limite: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export function paginar(pagina: number, limite: number) {
  return { limit: limite, offset: (pagina - 1) * limite };
}

/** Lee un :id de la URL y valida que sea entero positivo. */
export const esquemaId = z.object({
  id: z.coerce.number().int().positive('Identificador inválido'),
});

/** mysql2 normalmente entrega JSON ya parseado; esto cubre el caso en que llega como texto. */
export function leerJson<T>(valor: unknown, porDefecto: T): T {
  if (valor === null || valor === undefined) return porDefecto;
  if (typeof valor === 'string') {
    try {
      return JSON.parse(valor) as T;
    } catch {
      return porDefecto;
    }
  }
  return valor as T;
}

/** Bandera de query string: ?x=1 o ?x=true → true; cualquier otra cosa → false. */
export const bandera = z
  .string()
  .optional()
  .transform((v) => v === '1' || v === 'true');
