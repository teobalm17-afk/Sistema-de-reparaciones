/**
 * Genera el hash bcrypt de una contraseña (útil para crear usuarios a mano en MySQL).
 *   npm run hash -w backend -- "MiClaveSegura1"
 */
import bcrypt from 'bcryptjs';

const texto = process.argv[2];
if (!texto) {
  console.error('Uso: npm run hash -w backend -- "contraseña"');
  process.exit(1);
}
console.log(await bcrypt.hash(texto, 10));
