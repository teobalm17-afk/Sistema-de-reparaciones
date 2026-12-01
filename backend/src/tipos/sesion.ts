import type { Rol } from '../auth/permisos.js';


export interface UsuarioSesion {
  id: number;
  nombre_completo: string;
  usuario: string;
  correo: string;
  rol: Rol;
}

declare global {
  namespace Express {
    interface Request {
      /** Lo llena el middleware autenticar() */
      usuario?: UsuarioSesion;
    }
  }
}
