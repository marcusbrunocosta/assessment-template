import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEvent, headers, useTestApis, validEvent } from './http-fixture';

const urls = useTestApis();

test('cria o evento e expõe os assentos em outra instância da API', async () => {
  const created = await createEvent(urls.first);
  const response = await fetch(`${urls.second}/events/${created.id}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('etag'), '"1"');
  assert.deepEqual(await response.json(), {
    id: created.id,
    name: 'Show',
    startsAt: '2027-03-10T20:00:00.000Z',
    version: 1,
    seats: { total: 4, available: 4, held: 0, sold: 0 },
  });

  const seats = await fetch(`${urls.second}/events/${created.id}/seats`);
  assert.equal(seats.status, 200);
  assert.deepEqual(await seats.json(), ['A1', 'A2', 'B1', 'B2'].map((id) => ({
    id, status: 'AVAILABLE', reservationId: null,
  })));
});

test('só uma edição concorrente da mesma versão vence entre duas instâncias', async () => {
  const event = await createEvent(urls.first);
  const edits = await Promise.all([urls.first, urls.second].map((base, index) => fetch(`${base}/events/${event.id}`, {
    method: 'PATCH',
    headers: { ...headers, 'If-Match': '"1"' },
    body: JSON.stringify({ name: `Edição ${index}`, startsAt: '2027-03-11T20:00:00Z' }),
  })));
  assert.deepEqual(edits.map((response) => response.status).sort(), [200, 412]);

  const winner = edits.find((response) => response.status === 200);
  const loser = edits.find((response) => response.status === 412);
  assert.ok(winner && loser);
  assert.equal(winner.headers.get('etag'), '"2"');
  const saved = await winner.json();
  assert.deepEqual(await loser.json(), { code: 'VERSION_MISMATCH', message: 'Versão atual é 2' });
  const current = await fetch(`${urls.second}/events/${event.id}`);
  assert.deepEqual(await current.json(), saved);
});

test('devolve os erros de validação no formato do contrato', async () => {
  const invalidBodies = [
    JSON.stringify({ ...validEvent, rows: 27 }),
    JSON.stringify({ ...validEvent, seatsPerRow: '2' }),
    JSON.stringify({ ...validEvent, startsAt: '2027-02-30T20:00:00Z' }),
    JSON.stringify({ ...validEvent, version: 1 }),
    '{',
  ];
  for (const body of invalidBodies) {
    const response = await fetch(`${urls.first}/events`, { method: 'POST', headers, body });
    assert.equal(response.status, 400);
    assert.match(await response.text(), /"code":"VALIDATION_ERROR"/);
  }
});

test('exige If-Match e rejeita alterações vazias ou headers inválidos', async () => {
  const event = await createEvent(urls.first);
  const url = `${urls.first}/events/${event.id}`;

  const missing = await fetch(url, { method: 'PATCH', headers, body: '{"name":"Outro nome"}' });
  assert.equal(missing.status, 428);
  assert.match(await missing.text(), /"code":"PRECONDITION_REQUIRED"/);

  const malformed = await fetch(url, {
    method: 'PATCH', headers: { ...headers, 'If-Match': '1' }, body: '{"name":"Outro nome"}',
  });
  assert.equal(malformed.status, 400);
  assert.match(await malformed.text(), /"code":"VALIDATION_ERROR"/);

  const empty = await fetch(url, {
    method: 'PATCH', headers: { ...headers, 'If-Match': '"1"' }, body: '{}',
  });
  assert.equal(empty.status, 400);
  assert.match(await empty.text(), /"code":"VALIDATION_ERROR"/);
});

test('retorna NOT_FOUND para evento inexistente', async () => {
  const url = `${urls.first}/events/inexistente`;
  const responses = await Promise.all([
    fetch(url),
    fetch(`${url}/seats`),
    fetch(url, { method: 'PATCH', headers: { ...headers, 'If-Match': '"1"' }, body: '{"name":"Outro"}' }),
  ]);
  for (const response of responses) {
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { code: 'NOT_FOUND', message: 'Evento não encontrado' });
  }
});
