import { metrics } from '@opentelemetry/api';

const meter = metrics.getMeter('seat-reservations');

export const httpRequests = meter.createCounter('seat_http_requests', {
  description: 'Requisições HTTP por método, rota e status',
});

export const httpDuration = meter.createHistogram('seat_http_request_duration', {
  description: 'Duração da requisição HTTP',
  unit: 's',
  advice: { explicitBucketBoundaries: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10] },
});

export const conflicts = meter.createCounter('seat_conflicts', {
  description: 'Conflitos por código de erro',
});

export const reservations = meter.createCounter('seat_reservations', {
  description: 'Reservas criadas, confirmadas ou canceladas',
});

export const confirmationDuration = meter.createHistogram('seat_reservation_confirmation_duration', {
  description: 'Tempo desde a criação até a confirmação de uma reserva',
  unit: 's',
  advice: { explicitBucketBoundaries: [0.1, 0.25, 0.5, 1, 1.5, 2, 3, 5, 10, 30, 60, 120] },
});
