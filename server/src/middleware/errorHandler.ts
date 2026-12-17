import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { DomainError } from '../domain/errors.js';
import { HttpError } from '../utils/httpError.js';

interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

const DOMAIN_STATUS: Record<DomainError['code'], number> = {
  INVALID_TRANSITION: 409,
  INCONSISTENT_PAIRING: 409,
  PLAYER_NOT_FOUND: 404,
  NOT_ACTIVE: 409,
  INVALID_MATCH: 422,
};

function isDuplicateKeyError(err: unknown): err is { code: number; keyValue?: Record<string, unknown> } {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } } satisfies ErrorBody);
};

/** Central error → HTTP mapping. Never leaks stack traces or internals to the client. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let status = 500;
  let body: ErrorBody = { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } };

  if (err instanceof HttpError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, details: err.details } };
  } else if (err instanceof ZodError) {
    status = 400;
    body = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    };
  } else if (err instanceof DomainError) {
    status = DOMAIN_STATUS[err.code];
    body = { error: { code: err.code, message: err.message } };
  } else if (isDuplicateKeyError(err)) {
    status = 409;
    const field = Object.keys(err.keyValue ?? {})[0];
    body = { error: { code: 'DUPLICATE', message: field ? `${field} already exists` : 'Duplicate record' } };
  } else if (err instanceof mongoose.Error.VersionError) {
    status = 409;
    body = { error: { code: 'STALE_UPDATE', message: 'This record was changed by someone else. Refresh and try again.' } };
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    body = { error: { code: 'VALIDATION_ERROR', message: err.message } };
  } else if (err instanceof SyntaxError && 'body' in err) {
    status = 400;
    body = { error: { code: 'BAD_JSON', message: 'Malformed JSON body' } };
  } else if (typeof err === 'object' && err !== null && (err as { type?: string }).type === 'entity.too.large') {
    status = 413;
    body = { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' } };
  }

  if (status >= 500) console.error('[error]', err);
  res.status(status).json(body);
};
