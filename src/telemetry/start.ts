import { hostname } from 'node:os';
import { NodeSDK } from '@opentelemetry/sdk-node';

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  // Cada réplica precisa de sua própria série antes de somar os contadores.
  const instance = `service.instance.id=${hostname()}:${process.pid}`;
  const attributes = process.env.OTEL_RESOURCE_ATTRIBUTES;
  process.env.OTEL_RESOURCE_ATTRIBUTES = attributes ? `${instance},${attributes}` : instance;
  new NodeSDK().start();
}
