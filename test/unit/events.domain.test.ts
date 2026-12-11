import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSeats } from '../../src/events/events.domain';

test('gera os assentos por fileira e os inicia disponíveis', () => {
  const seats = createSeats('event-1', 2, 3);
  assert.deepEqual(seats.map((seat) => seat.seatId), ['A1', 'A2', 'A3', 'B1', 'B2', 'B3']);
  for (const [position, seat] of seats.entries()) {
    assert.equal(seat.eventId, 'event-1');
    assert.equal(seat.position, position);
    assert.equal(seat.status, 'AVAILABLE');
    assert.equal(seat.reservationId, null);
  }
});

test('comporta o tamanho máximo do mapa sem repetir identificadores', () => {
  const seats = createSeats('event-1', 26, 100);
  assert.equal(seats.length, 2600);
  assert.equal(new Set(seats.map((seat) => seat.seatId)).size, 2600);
  assert.equal(seats.at(-1)?.seatId, 'Z100');
});
