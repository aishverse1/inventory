import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./test/globalSetup.ts'],
    setupFiles: ['./test/setupEnv.ts'],
    fileParallelism: false, // test files share one database
    testTimeout: 30_000,
    hookTimeout: 120_000, // starting the Postgres container can take a while
    coverage: {
      provider: 'v8',
      include: ['src/modules/**/*.service.ts', 'src/lib/**/*.ts'],
      exclude: ['src/lib/storage.ts'],
      thresholds: { lines: 80, statements: 80, functions: 80 },
    },
  },
});
