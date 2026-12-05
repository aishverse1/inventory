/** Entry point: start the HTTP server and shut down cleanly on SIGTERM (sent by Kubernetes). */
import { createApp } from './app';
import { config } from './config';
import { pool } from './db/pool';
import { logger } from './lib/logger';

if (!config.JWT_SECRET) {
  logger.fatal('JWT_SECRET is required to run the API');
  process.exit(1);
}

const server = createApp().listen(config.PORT, () => {
  logger.info({ port: config.PORT }, 'inventory API listening');
});

function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down: finishing in-flight requests');
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  // If requests don't finish in time, exit anyway.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
