import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MongoClient, type ClientSession, type Db } from 'mongodb';

const localUri = 'mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true';

@Injectable()
export class MongoService implements OnModuleInit, OnModuleDestroy {
  private readonly client = new MongoClient(process.env.MONGODB_URI ?? localUri, {
    serverSelectionTimeoutMS: 5_000,
  });
  readonly db: Db = this.client.db(process.env.MONGODB_DATABASE ?? 'seat_reservations');

  async onModuleInit(): Promise<void> {
    await this.client.connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.close();
  }

  async transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    return this.client.withSession((session) => session.withTransaction(() => work(session)));
  }
}
