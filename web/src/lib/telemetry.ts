/**
 * Browser tracing. Each API call becomes a span named like "POST /stock/movements";
 * its trace id travels to the API in the `traceparent` header, so Grafana shows one
 * trace from the click in the browser, through the API, down to the Postgres queries.
 *
 * Spans are sent to `/otlp/v1/traces` (the ingress forwards that to the OTel Collector).
 */
import { propagation, trace } from '@opentelemetry/api'
import { W3CTraceContextPropagator } from '@opentelemetry/core'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'

/** @param exportUrl where to send spans; leave out to record spans without sending them. */
export function startTelemetry(exportUrl?: string) {
  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': 'web' }),
    spanProcessors: exportUrl ? [new BatchSpanProcessor({
            exporter: new OTLPTraceExporter({ url: exportUrl }),
            scheduledDelayMillis: 1000, // send within a second, so traces show up quickly
          })] : [],
  })
  trace.setGlobalTracerProvider(provider)
  propagation.setGlobalPropagator(new W3CTraceContextPropagator())
}
