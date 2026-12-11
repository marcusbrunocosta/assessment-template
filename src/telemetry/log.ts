import { context, isSpanContextValid, logs, SeverityNumber, trace, type Context } from '@opentelemetry/api';

export function writeLog(
  event: string,
  fields: Record<string, string | number>,
  level: 'info' | 'warn' | 'error' = 'info',
  logContext: Context = context.active(),
): void {
  const span = trace.getSpanContext(logContext);
  const traceId = span && isSpanContextValid(span) ? span.traceId : null;
  const entry = JSON.stringify({ time: new Date().toISOString(), level, event, trace_id: traceId, ...fields });
  process.stdout.write(`${entry}\n`);

  const severity = { info: SeverityNumber.INFO, warn: SeverityNumber.WARN, error: SeverityNumber.ERROR };
  logs.getLogger('seat-reservations').emit({
    context: logContext,
    body: entry,
    severityText: level.toUpperCase(),
    severityNumber: severity[level],
  });
}
