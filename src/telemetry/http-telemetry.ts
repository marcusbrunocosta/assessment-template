import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import type { NextFunction, Request, Response } from 'express';
import { writeLog } from './log';
import { conflicts, httpDuration, httpRequests } from './metrics';

export function httpTelemetry(request: Request, response: Response, next: NextFunction): void {
  const method = request.method;
  const startedAt = performance.now();
  const parent = propagation.extract(ROOT_CONTEXT, request.headers);
  const span = trace.getTracer('seat-reservations').startSpan(method, { kind: SpanKind.SERVER }, parent);
  const requestContext = trace.setSpan(parent, span);

  response.once('close', () => {
    // Usar o molde da rota evita uma série nova a cada ID de evento ou reserva.
    const path: unknown = request.route?.path;
    const route = typeof path === 'string' ? path : 'unmatched';
    const duration = (performance.now() - startedAt) / 1_000;
    const status = response.writableFinished ? response.statusCode : 499;
    const code = response.locals.errorCode;
    const errorCode = typeof code === 'string' ? code : '';

    span.updateName(`${method} ${route}`);
    span.setAttributes({ 'http.request.method': method, 'http.response.status_code': status });
    if (route !== 'unmatched') span.setAttribute('http.route', route);
    if (status >= 500 || status === 499) span.setStatus({ code: SpanStatusCode.ERROR });

    httpRequests.add(1, { method, route, status_code: String(status) });
    httpDuration.record(duration, { method, route });
    if (errorCode && [409, 412, 422].includes(status)) conflicts.add(1, { code: errorCode });

    writeLog('http_request', {
      method, route, status, duration_ms: Math.round(duration * 1_000), error_code: errorCode,
    }, status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', requestContext);
    span.end();
  });

  context.with(requestContext, next);
}
