import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEvent, headers, useTestApis, validEvent } from './http-fixture';

interface ReservationResponse {
  id: string;
  eventId: string;
  seatIds: string[];
  status: string;
  createdAt: string;
  updatedAt: string;
}

interface SeatResponse {
  id: string;
  status: string;
  reservationId: string | null;
}

const urls = useTestApis();

function reserve(url: string, eventId: string, seatIds: string[], key?: string) {
  return fetch(`${url}/events/${eventId}/reservations`, {
    method: 'POST',
    headers: key === undefined ? headers : { ...headers, 'Idempotency-Key': key },
    body: JSON.stringify({ seatIds }),
  });
}

async function getSeats(eventId: string): Promise<SeatResponse[]> {
  const response = await fetch(`${urls.second}/events/${eventId}/seats`);
  assert.equal(response.status, 200);
  return await response.json() as SeatResponse[];
}

async function readReservation(response: Response): Promise<ReservationResponse> {
  assert.equal(response.status, 201);
  return await response.json() as ReservationResponse;
}

async function assertError(response: Response, status: number, code: string): Promise<void> {
  assert.equal(response.status, status);
  const error = await response.json() as { code: string; message: string };
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
}

test('cria uma reserva pendente e segura seus assentos sem alterar o ETag', async () => {
  const { id } = await createEvent(urls.first, { ...validEvent, seatsPerRow: 3 });
  const seatIds = ['A1', 'A2', 'A3', 'B1', 'B2', 'B3'];
  const created = await readReservation(await reserve(urls.first, id, seatIds, 'k'.repeat(64)));
  assert.ok(created.id);
  assert.equal(created.eventId, id);
  assert.deepEqual(created.seatIds, seatIds);
  assert.equal(created.status, 'PENDING');
  assert.equal(new Date(created.createdAt).toISOString(), created.updatedAt);
  assert.ok(!('idempotencyKey' in created));

  const lookup = await fetch(`${urls.second}/reservations/${created.id}`);
  assert.equal(lookup.status, 200);
  assert.deepEqual(await lookup.json(), created);
  assert.deepEqual(await getSeats(id), seatIds.map((seatId) => ({
    id: seatId, status: 'HELD', reservationId: created.id,
  })));

  const event = await fetch(`${urls.second}/events/${id}`);
  assert.equal(event.headers.get('etag'), '"1"');
  const snapshot = await event.json() as { version: number; seats: unknown };
  assert.equal(snapshot.version, 1);
  assert.deepEqual(snapshot.seats, { total: 6, available: 0, held: 6, sold: 0 });
});

test('um assento ocupado impede que qualquer outro lugar do pedido seja segurado', async () => {
  const { id } = await createEvent(urls.first);
  const prior = await readReservation(await reserve(urls.first, id, ['B1'], 'ocupado'));
  await assertError(await reserve(urls.second, id, ['A1', 'A2', 'B1'], 'pedido-multiplo'), 409, 'SEAT_UNAVAILABLE');
  assert.deepEqual(await getSeats(id), [
    { id: 'A1', status: 'AVAILABLE', reservationId: null },
    { id: 'A2', status: 'AVAILABLE', reservationId: null },
    { id: 'B1', status: 'HELD', reservationId: prior.id },
    { id: 'B2', status: 'AVAILABLE', reservationId: null },
  ]);
});

test('dois pedidos concorrentes de assentos sobrepostos têm um único vencedor', async () => {
  const { id } = await createEvent(urls.first);
  const results = await Promise.all([
    reserve(urls.first, id, ['A1', 'A2'], 'disputa-1'),
    reserve(urls.second, id, ['A2', 'B1'], 'disputa-2'),
  ]);
  assert.deepEqual(results.map((response) => response.status).sort(), [201, 409]);
  const winner = results.find((response) => response.status === 201);
  const loser = results.find((response) => response.status === 409);
  assert.ok(winner && loser);
  const reservation = await readReservation(winner);
  await assertError(loser, 409, 'SEAT_UNAVAILABLE');
  for (const seat of await getSeats(id)) {
    const held = reservation.seatIds.includes(seat.id);
    assert.equal(seat.status, held ? 'HELD' : 'AVAILABLE');
    assert.equal(seat.reservationId, held ? reservation.id : null);
  }
});

test('reenvios simultâneos com a mesma chave devolvem uma única reserva', async () => {
  const { id } = await createEvent(urls.first);
  const requests = Array.from({ length: 12 }, (_, index) =>
    reserve(index % 2 === 0 ? urls.first : urls.second, id, ['A1', 'A2'], 'mesmo-pedido'));
  const results = await Promise.all((await Promise.all(requests)).map(readReservation));
  const first = results[0];
  assert.ok(first);
  for (const reservation of results) assert.deepEqual(reservation, first);
  assert.deepEqual(await readReservation(await reserve(urls.second, id, ['A1', 'A2'], 'mesmo-pedido')), first);
  await assertError(await reserve(urls.second, id, ['B1'], 'mesmo-pedido'), 422, 'IDEMPOTENCY_KEY_REUSED');
});

test('reuso concorrente da chave em eventos diferentes não prende assentos do pedido rejeitado', async () => {
  const first = await createEvent(urls.first);
  const second = await createEvent(urls.second);
  const results = await Promise.all([
    reserve(urls.first, first.id, ['A1'], 'mesma-chave-outro-evento'),
    reserve(urls.second, second.id, ['A1'], 'mesma-chave-outro-evento'),
  ]);
  assert.deepEqual(results.map((response) => response.status).sort(), [201, 422]);
  const winner = results.find((response) => response.status === 201);
  const loser = results.find((response) => response.status === 422);
  assert.ok(winner && loser);
  const reservation = await readReservation(winner);
  await assertError(loser, 422, 'IDEMPOTENCY_KEY_REUSED');
  const rejectedEvent = reservation.eventId === first.id ? second.id : first.id;
  assert.ok((await getSeats(rejectedEvent)).every((seat) => seat.status === 'AVAILABLE' && seat.reservationId === null));
});

test('valida os assentos e a chave e distingue evento ou reserva inexistentes', async () => {
  const { id } = await createEvent(urls.first);
  const invalid = [
    reserve(urls.first, id, ['A1']),
    reserve(urls.first, id, ['A1'], 'x'.repeat(65)),
    reserve(urls.first, id, [], 'vazio'),
    reserve(urls.first, id, ['A1', 'A1'], 'duplicado'),
    reserve(urls.first, id, ['A0'], 'formato-invalido'),
    reserve(urls.first, id, ['A1', 'A9'], 'nao-existe'),
    reserve(urls.first, id, ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'B4'], 'excesso'),
  ];
  for (const response of await Promise.all(invalid)) await assertError(response, 400, 'VALIDATION_ERROR');

  await assertError(await reserve(urls.first, 'evento-inexistente', ['A1'], 'evento-ausente'), 404, 'NOT_FOUND');
  await assertError(await fetch(`${urls.second}/reservations/reserva-inexistente`), 404, 'NOT_FOUND');
  assert.ok((await getSeats(id)).every((seat) => seat.status === 'AVAILABLE'));
});
