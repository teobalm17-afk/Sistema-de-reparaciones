import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { esProduccion } from '../config/env.js';

/**
 * Formato único de error de la API:
 *   { "error": { "codigo": "STOCK_INSUFICIENTE", "mensaje": "...", "detalles": ... } }
 */
export class ErrorApi extends Error {
  constructor(
    public readonly status: number,
    public readonly codigo: string,
    mensaje: string,
    public readonly detalles?: unknown,
  ) {
    super(mensaje);
  }

  static noAutenticado(mensaje = 'Tu sesión expiró. Inicia sesión de nuevo.') {
    return new ErrorApi(401, 'NO_AUTENTICADO', mensaje);
  }
  static prohibido(mensaje = 'No tienes permiso para realizar esta acción.') {
    return new ErrorApi(403, 'PROHIBIDO', mensaje);
  }
  static noEncontrado(recurso = 'El recurso') {
    return new ErrorApi(404, 'NO_ENCONTRADO', `${recurso} no existe.`);
  }
  static invalido(mensaje: string, detalles?: unknown) {
    return new ErrorApi(422, 'DATOS_INVALIDOS', mensaje, detalles);
  }
}

interface ErrorMysql {
  code?: string;
  errno?: number;
  sqlState?: string;
  sqlMessage?: string;
}

function esErrorMysql(e: unknown): e is ErrorMysql {
  return typeof e === 'object' && e !== null && 'sqlState' in e;
}

/** Traduce errores de MySQL (incluidas las reglas de negocio de los triggers) a respuestas HTTP. */
function traducirMysql(e: ErrorMysql): ErrorApi | null {
  // SIGNAL SQLSTATE '45000' en triggers = regla de negocio violada
  if (e.sqlState === '45000') {
    return new ErrorApi(422, 'REGLA_DE_NEGOCIO', e.sqlMessage ?? 'Operación no permitida.');
  }
  switch (e.errno) {
    case 1062: // ER_DUP_ENTRY
      return new ErrorApi(409, 'DUPLICADO', 'Ya existe un registro con ese valor único.', e.sqlMessage);
    case 1451: // ER_ROW_IS_REFERENCED_2
      return new ErrorApi(409, 'EN_USO', 'No se puede eliminar: el registro está siendo usado.');
    case 1452: // ER_NO_REFERENCED_ROW_2
      return new ErrorApi(422, 'REFERENCIA_INVALIDA', 'Uno de los registros relacionados no existe.');
    case 3819: // ER_CHECK_CONSTRAINT_VIOLATED
      return new ErrorApi(422, 'DATOS_INVALIDOS', 'Algún valor no cumple las reglas de la base de datos.', e.sqlMessage);
    case 1406: // ER_DATA_TOO_LONG
      return new ErrorApi(422, 'DATOS_INVALIDOS', 'Algún texto excede la longitud permitida.', e.sqlMessage);
    default:
      return null;
  }
}

export const rutaNoEncontrada: RequestHandler = (_req, _res, next) => {
  next(new ErrorApi(404, 'RUTA_NO_ENCONTRADA', 'La ruta solicitada no existe.'));
};

export const manejadorErrores: ErrorRequestHandler = (err, req, res, _next) => {
  let error: ErrorApi;

  if (err instanceof ErrorApi) {
    error = err;
  } else if (err instanceof ZodError) {
    error = ErrorApi.invalido(
      'Revisa los datos enviados.',
      err.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
    );
  } else if (esErrorMysql(err) && traducirMysql(err)) {
    error = traducirMysql(err)!;
  } else if (err?.type === 'entity.parse.failed') {
    error = new ErrorApi(400, 'JSON_INVALIDO', 'El cuerpo de la petición no es JSON válido.');
  } else {
    console.error(`[${req.method} ${req.originalUrl}]`, err);
    error = new ErrorApi(
      500,
      'ERROR_INTERNO',
      'Ocurrió un error inesperado. Intenta de nuevo.',
      esProduccion ? undefined : String(err?.message ?? err),
    );
  }

  res.status(error.status).json({
    error: { codigo: error.codigo, mensaje: error.message, detalles: error.detalles },
  });
};
