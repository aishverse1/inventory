/**
 * Runs once before all tests: starts a real Postgres (Testcontainers) and applies migrations.
 * Set TEST_DATABASE_URL to use an existing, throwaway database instead (no Docker needed).
 * WARNING: tests delete all data in that database.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import { migrate } from '../src/db/migrate';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  let databaseUrl = process.env.TEST_DATABASE_URL;
  let stopContainer: (() => Promise<unknown>) | undefined;

  if (!databaseUrl) {
    useColimaIfPresent();
    const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
    const container = await new PostgreSqlContainer('postgres:16-alpine').start();
    databaseUrl = container.getConnectionUri();
    stopContainer = () => container.stop();
  }

  await migrate(databaseUrl, () => {});
  project.provide('databaseUrl', databaseUrl);

  return async () => {
    await stopContainer?.();
  };
}

/** Colima (the Docker engine we use on macOS) puts its socket in ~/.colima, not /var/run. */
function useColimaIfPresent() {
  const colimaSocket = path.join(os.homedir(), '.colima/default/docker.sock');
  if (!process.env.DOCKER_HOST && fs.existsSync(colimaSocket)) {
    process.env.DOCKER_HOST = `unix://${colimaSocket}`;
    process.env.TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE ??= '/var/run/docker.sock';
  }
}
