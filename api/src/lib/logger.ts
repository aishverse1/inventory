/**
 * Structured JSON logs to stdout. The OTel pino instrumentation adds trace_id/span_id
 * to each line, so Grafana can jump from a trace in Tempo to its log lines in Loki.
 */
import pino from 'pino';
import { config } from '../config';

export const logger = pino({
  level: config.LOG_LEVEL,
  base: { service: 'inventory-api' },
  redact: ['req.headers.authorization', 'req.headers.cookie'],
});
