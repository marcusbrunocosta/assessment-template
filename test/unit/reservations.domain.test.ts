import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSameRequest } from '../../src/reservations/reservations.domain';

test('um reenvio precisa ter o mesmo evento e a mesma lista de assentos', () => {
  const request = { eventId: 'show-1', seatIds: ['A1', 'A2'] };
  assert.equal(isSameRequest(request, { eventId: 'show-1', seatIds: ['A1', 'A2'] }), true);
  assert.equal(isSameRequest(request, { ...request, eventId: 'show-2' }), false);
  assert.equal(isSameRequest(request, { ...request, seatIds: ['A1'] }), false);
  assert.equal(isSameRequest(request, { ...request, seatIds: ['A1', 'B2'] }), false);
  assert.equal(isSameRequest(request, { ...request, seatIds: ['A2', 'A1'] }), false);
});
