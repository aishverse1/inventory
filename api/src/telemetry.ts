/**
 * OpenTelemetry tracing. Loaded first with `node --require ./dist/telemetry.js ...`
 * because auto-instrumentation must patch express/pg/http before they are imported.
 *
 * - Incoming `traceparent` headers (sent by the web app) continue the browser's trace.
 * - Every HTTP request, Express route and Postgres query becomes a span.
 * - Spans are sent over OTLP to the OTel Collector, which forwards them to Tempo.
 * - pino log lines get trace_id/span_id added automatically.
 *
 * Tracing is off unless OTEL_EXPORTER_OTLP_ENDPOINT is set (e.g. http://otel-collector:4318).
 * The service name comes from OTEL_SERVICE_NAME.
 */
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeSDK } from '@opentelemetry/sdk-node';

let sdk: NodeSDK | undefined;

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  sdk = new NodeSDK({
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': { enabled: false }, // too noisy
      }),
    ],
  });
  sdk.start();
}

/**
 * Flush pending spans. Short-lived jobs call this before exiting.
 * Never throws: if the collector is unreachable, the spans are lost but the job's own
 * result must not change (a failed job would be retried and do its work twice).
 */
export async function shutdownTelemetry() {
  try {
    await sdk?.shutdown();
  } catch (err) {
    console.warn(`telemetry: could not flush spans (${(err as Error).message})`);
  }
}

process.once('SIGTERM', () => {
  void shutdownTelemetry();
});
