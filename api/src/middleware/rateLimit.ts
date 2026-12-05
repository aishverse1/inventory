/**
 * Rate limits inside the API (the ingress has its own limit in front of this).
 * Note: counts are kept in memory, so each API pod limits independently.
 */
import rateLimit from 'express-rate-limit';
import { config } from '../config';
import { HttpError } from '../lib/errors';

const tooManyRequests = new HttpError(429, 'TOO_MANY_REQUESTS', 'Too many requests, please slow down');

/** General limit for all /api routes. */
export const apiRateLimit = rateLimit({
  windowMs: 60_000,
  limit: config.RATE_LIMIT_PER_MINUTE,
  standardHeaders: 'draft-8', // sends RateLimit and Retry-After headers so clients can back off
  legacyHeaders: false,
  handler: (_req, _res, next) => next(tooManyRequests),
});

/** Much stricter limit on login, to slow down password guessing. */
export const loginRateLimit = rateLimit({
  windowMs: 60_000,
  limit: config.LOGIN_RATE_LIMIT_PER_MINUTE,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => next(tooManyRequests),
});
