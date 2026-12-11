import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { connect } from 'amqplib';
import { createApp } from '../../src/app';
import { MongoService } from '../../src/mongo/mongo.service';

export const headers = { 'Content-Type': 'application/json' };
export const validEvent = { name: 'Show', startsAt: '2027-03-10T20:00:00Z', rows: 2, seatsPerRow: 2 };

export function useTestApis() {
  let firstApp: NestExpressApplication | undefined;
  let secondApp: NestExpressApplication | undefined;
  const urls = {
    first: '', second: '',
    get primaryApp() {
      assert.ok(firstApp);
      return firstApp;
    },
  };
  const suffix = randomUUID();
  const queue = `seat-test-${suffix}`;
  const rabbitUrl = process.env.TEST_RABBITMQ_URL ?? 'amqp://tickets:tickets-local@127.0.0.1:5672';

  before(async () => {
    process.env.MONGODB_URI = process.env.TEST_MONGODB_URI
      ?? 'mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true';
    process.env.MONGODB_DATABASE = `seat_test_${suffix}`;
    process.env.RABBITMQ_URL = rabbitUrl;
    process.env.PAYMENT_QUEUE = queue;

    firstApp = await createApp();
    await firstApp.listen(0, '127.0.0.1');
    urls.first = await firstApp.getUrl();

    secondApp = await createApp();
    await secondApp.listen(0, '127.0.0.1');
    urls.second = await secondApp.getUrl();
  });

  after(async () => {
    try {
      if (urls.first) await firstApp?.get(MongoService).db.dropDatabase();
    } finally {
      await Promise.all([firstApp?.close(), secondApp?.close()]);
      if (urls.first) {
        const connection = await connect(rabbitUrl);
        try {
          const channel = await connection.createChannel();
          await channel.deleteQueue(queue);
        } finally {
          await connection.close();
        }
      }
    }
  });

  return urls;
}

export async function createEvent(apiUrl: string, event = validEvent) {
  const response = await fetch(`${apiUrl}/events`, {
    method: 'POST', headers, body: JSON.stringify(event),
  });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('etag'), '"1"');
  const created = await response.json() as { id: string };
  assert.ok(created.id);
  return created;
}
