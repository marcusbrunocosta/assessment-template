import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { createWorker } from '../../src/payments/worker-app';
import { ReservationsRepository } from '../../src/reservations/reservations.repository';
import { createEvent, headers, useTestApis } from './http-fixture';

const urls = useTestApis();

async function reserve(eventId: string, key: string, tracingHeaders: Record<string, string> = {}) {
  const response = await fetch(`${urls.first}/events/${eventId}/reservations`, {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': key, ...tracingHeaders },
    body: JSON.stringify({ seatIds: ['A1', 'A2'] }),
  });
  assert.equal(response.status, 201);
  return await response.json() as { id: string; status: string; updatedAt: string };
}

async function waitForPayment(id: string) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${urls.second}/reservations/${id}`);
    assert.equal(response.status, 200);
    const reservation = await response.json() as { id: string; status: string; updatedAt: string };
    if (reservation.status !== 'PENDING') return reservation;
    await setTimeout(25);
  }
  assert.fail(`A reserva ${id} continuou pendente`);
}

async function readSeats(eventId: string) {
  const response = await fetch(`${urls.second}/events/${eventId}/seats`);
  assert.equal(response.status, 200);
  return await response.json() as { id: string; status: string; reservationId: string | null }[];
}

test('recupera uma tentativa de publicação interrompida sem repetir o POST', async () => {
  process.env.PAYMENT_MIN_LATENCY_MS = '20';
  process.env.PAYMENT_MAX_LATENCY_MS = '20';
  process.env.PAYMENT_DECLINE_RATE = '0';
  const { id: eventId } = await createEvent(urls.first);
  const pending = await reserve(eventId, 'recuperacao-outbox');
  assert.equal(pending.status, 'PENDING');

  // Reproduz o estado deixado por um worker que tomou a pendência e caiu antes de publicar.
  const repository = urls.primaryApp.get(ReservationsRepository);
  const now = new Date();
  const retryAt = new Date(now.getTime() + 750);
  const claimed = await repository.claimPaymentPublication(now, retryAt);
  assert.equal(claimed?._id, pending.id);
  assert.equal(await repository.claimPaymentPublication(now, retryAt), null);
  assert.deepEqual((await readSeats(eventId)).slice(0, 2).map((seat) => seat.status), ['HELD', 'HELD']);

  const restarted = await createWorker();
  try {
    assert.equal((await waitForPayment(pending.id)).status, 'CONFIRMED');
    assert.deepEqual((await readSeats(eventId)).slice(0, 2).map((seat) => seat.status), ['SOLD', 'SOLD']);
  } finally {
    await restarted.close();
  }
});

test('aprova e vende os assentos e devolve a mesma reserva em um reenvio HTTP', async () => {
  process.env.PAYMENT_MIN_LATENCY_MS = '20';
  process.env.PAYMENT_MAX_LATENCY_MS = '20';
  process.env.PAYMENT_DECLINE_RATE = '0';
  const event = await createEvent(urls.first);
  const pending = await reserve(event.id, 'pagamento-aprovado');
  assert.equal(pending.status, 'PENDING');
  assert.deepEqual(await reserve(event.id, 'pagamento-aprovado'), pending);

  const worker = await createWorker();
  try {
    const confirmed = await waitForPayment(pending.id);
    assert.equal(confirmed.status, 'CONFIRMED');
    assert.deepEqual((await readSeats(event.id)).slice(0, 2), ['A1', 'A2'].map((id) => ({
      id, status: 'SOLD', reservationId: pending.id,
    })));
    const replay = await reserve(event.id, 'pagamento-aprovado');
    assert.equal(replay.id, pending.id);
    assert.equal(replay.status, 'CONFIRMED');
    assert.equal(replay.updatedAt, confirmed.updatedAt);
  } finally {
    await worker.close();
  }
});

test('recusa e libera os assentos para um novo pedido', async () => {
  process.env.PAYMENT_MIN_LATENCY_MS = '20';
  process.env.PAYMENT_MAX_LATENCY_MS = '20';
  process.env.PAYMENT_DECLINE_RATE = '1';
  const event = await createEvent(urls.first);
  const pending = await reserve(event.id, 'pagamento-recusado');
  assert.equal(pending.status, 'PENDING');

  const worker = await createWorker();
  try {
    assert.equal((await waitForPayment(pending.id)).status, 'CANCELLED');
    assert.deepEqual((await readSeats(event.id)).slice(0, 2), ['A1', 'A2'].map((id) => ({
      id, status: 'AVAILABLE', reservationId: null,
    })));
    const again = await reserve(event.id, 'novo-pedido-apos-recusa');
    assert.notEqual(again.id, pending.id);
    assert.equal((await waitForPayment(again.id)).status, 'CANCELLED');
  } finally {
    await worker.close();
  }
});

test('responde que a API está viva e pronta com MongoDB e RabbitMQ ativos', async () => {
  for (const route of ['live', 'ready']) {
    const response = await fetch(`${urls.second}/health/${route}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  }
});

test('continua no worker o trace criado pela API ao publicar no RabbitMQ', async () => {
  process.env.PAYMENT_MIN_LATENCY_MS = '20';
  process.env.PAYMENT_MAX_LATENCY_MS = '20';
  process.env.PAYMENT_DECLINE_RATE = '0';
  const traceId = '1234567890abcdef1234567890abcdef';
  let paymentSpan: { traceId: string; parentSpanId: string | undefined } | undefined;
  let apiSpanId: string | undefined;
  const sdk = new NodeSDK({
    metricReaders: [],
    logRecordProcessors: [],
    spanProcessors: [{
      onStart() {},
      onEnd(span) {
        const spanContext = span.spanContext();
        if (spanContext.traceId !== traceId) return;
        if (span.name === 'POST /events/:eventId/reservations') apiSpanId = spanContext.spanId;
        if (span.name === 'process payment') {
          paymentSpan = { traceId: spanContext.traceId, parentSpanId: span.parentSpanContext?.spanId };
        }
      },
      async forceFlush() {},
      async shutdown() {},
    }],
  });
  sdk.start();
  try {
    const event = await createEvent(urls.first);
    await reserve(event.id, 'pagamento-com-trace', { traceparent: `00-${traceId}-0123456789abcdef-01` });
    const worker = await createWorker();
    try {
      const deadline = Date.now() + 5_000;
      while (!paymentSpan && Date.now() < deadline) await setTimeout(25);
      assert.ok(paymentSpan, 'O worker não registrou o span do pagamento');
      assert.ok(apiSpanId);
      assert.equal(paymentSpan.traceId, traceId);
      assert.equal(paymentSpan.parentSpanId, apiSpanId);
    } finally {
      await worker.close();
    }
  } finally {
    await sdk.shutdown();
  }
});
