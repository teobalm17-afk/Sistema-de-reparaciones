import bcrypt from 'bcryptjs';

const COSTO = 10;

/**
 * Hash ficticio para comparar cuando el usuario no existe.
 * Así el tiempo de respuesta es el mismo y no se revela qué usuarios existen.
 */
const HASH_FICTICIO = '$2b$10$aFSLUMoxxSsLVBF2Vp.10OikKafDvdCdA07xREmRzjO7W19ZcX43C';

export function hashPassword(texto: string): Promise<string> {
  return bcrypt.hash(texto, COSTO);
}

export function verificarPassword(texto: string, hash: string | null | undefined): Promise<boolean> {
  return bcrypt.compare(texto, hash ?? HASH_FICTICIO);
}

/** Reglas mínimas para contraseñas nuevas. */
export const REGLA_PASSWORD = {
  min: 8,
  mensaje: 'La contraseña debe tener al menos 8 caracteres, una letra y un número.',
  valida: (p: string) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p),
};
