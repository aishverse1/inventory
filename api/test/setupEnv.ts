// Runs in each test worker before the test file is imported, so src/config.ts sees these values.
import { inject } from 'vitest';

process.env.DATABASE_URL = inject('databaseUrl');
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long'; // gitleaks:allow (test-only value)
process.env.LOG_LEVEL = 'silent';
process.env.RATE_LIMIT_PER_MINUTE = '100000';
process.env.LOGIN_RATE_LIMIT_PER_MINUTE = '100000';
process.env.DB_POOL_SIZE = '20';
