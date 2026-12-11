import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';

export function messageTraceHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  propagation.inject(context.active(), headers, {
    set(carrier, key, value) {
      if (key === 'traceparent' || key === 'tracestate') carrier[key] = value;
    },
  });
  return headers;
}

export function tracePayment(
  queue: string,
  headers: Record<string, unknown> = {},
  processPayment: () => Promise<void>,
): Promise<void> {
  const { traceparent, tracestate } = headers;
  const parent = propagation.extract(ROOT_CONTEXT, {
    traceparent: typeof traceparent === 'string' ? traceparent : undefined,
    tracestate: typeof tracestate === 'string' ? tracestate : undefined,
  });

  return trace.getTracer('seat-reservations').startActiveSpan('process payment', {
    kind: SpanKind.CONSUMER,
    attributes: { 'messaging.system': 'rabbitmq', 'messaging.destination.name': queue },
  }, parent, async (span) => {
    try {
      await processPayment();
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}
