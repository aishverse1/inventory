/**
 * All configuration comes from environment variables and is validated once, at startup.
 * If something is missing or malformed the process fails fast with a clear message.
 */
import { z } from 'zod';

// For local development, read variables from api/.env if it exists.
// (In Kubernetes they come from ConfigMaps and Secrets instead.)
if (process.env.NODE_ENV !== 'test') {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: that's fine.
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  LOG_LEVEL: z.string().default('info'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(10),

  // Optional here so the report job does not need it; the API server refuses to start without it.
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters').optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),

  // The refresh token cookie is marked Secure (HTTPS only) in production. Browsers also
  // accept Secure cookies on http://localhost.
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? process.env.NODE_ENV === 'production' : value === 'true')),

  // Nightly cleanup (src/jobs/cleanup.ts). 0 = keep forever.
  IDEMPOTENCY_KEY_RETENTION_HOURS: z.coerce.number().int().positive().default(24),
  SESSION_RETENTION_DAYS: z.coerce.number().int().positive().default(7),
  AUDIT_LOG_RETENTION_DAYS: z.coerce.number().int().min(0).default(365),

  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),

  MINIO_ENDPOINT: z.string().default('localhost'),
  MINIO_PORT: z.coerce.number().int().default(9000),
  MINIO_USE_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  MINIO_ACCESS_KEY: z.string().default('minioadmin'),
  MINIO_SECRET_KEY: z.string().default('minioadmin'),
  REPORTS_BUCKET: z.string().default('reports'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`Invalid environment configuration:\n${problems.join('\n')}`);
}

export const config = parsed.data;
