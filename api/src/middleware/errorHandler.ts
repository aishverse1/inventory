/** Turns every error into a consistent JSON response: { error: { code, message, details, requestId } } */
import type { NextFunction, Request, Response } from 'express';
import { HttpError, toHttpError } from '../lib/errors';

export function notFoundHandler(req: Request) {
  throw new HttpError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`);
}

// Express recognises error handlers by their 4 arguments, so `_next` must stay.
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const httpError = toHttpError(err);

  if (httpError.status >= 500) {
    req.log?.error({ err }, 'request failed');
  }
  if (httpError.status === 503) {
    res.set('Retry-After', '1'); // tells the client it's safe to retry shortly
  }

  res.status(httpError.status).json({
    error: {
      code: httpError.code,
      message: httpError.message,
      details: httpError.details,
      requestId: req.id,
    },
  });
}
