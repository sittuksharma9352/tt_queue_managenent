import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

/** Validates and replaces req.body with the parsed (trimmed, typed) value. Unknown keys are stripped. */
export function validateBody<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    req.body = schema.parse(req.body ?? {});
    next();
  };
}
