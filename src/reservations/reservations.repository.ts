import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ClientSession } from 'mongodb';
import { MongoService } from '../mongo/mongo.service';
import type { ReservationDocument, ReservationOutcome } from './reservations.domain';

@Injectable()
export class ReservationsRepository implements OnModuleInit {
  constructor(private readonly mongo: MongoService) {}

  private get reservations() {
    return this.mongo.db.collection<ReservationDocument>('reservations');
  }

  async onModuleInit(): Promise<void> {
    await this.reservations.createIndex({ idempotencyKey: 1 }, { unique: true });
    await this.reservations.createIndex({ status: 1, paymentPublishedAt: 1, paymentPublishAfter: 1, createdAt: 1 });
  }

  find(id: string) {
    return this.reservations.findOne({ _id: id });
  }

  findByKey(idempotencyKey: string, session?: ClientSession) {
    return this.reservations.findOne({ idempotencyKey }, { session });
  }

  async create(reservation: ReservationDocument, session: ClientSession): Promise<void> {
    await this.reservations.insertOne(reservation, { session });
  }

  claimPaymentPublication(now: Date, retryAt: Date) {
    return this.reservations.findOneAndUpdate(
      {
        status: 'PENDING',
        paymentPublishedAt: { $exists: false },
        // Reservas antigas sem os campos da outbox também podem ser recuperadas.
        $or: [{ paymentPublishAfter: { $exists: false } }, { paymentPublishAfter: { $lte: now } }],
      },
      { $set: { paymentPublishAfter: retryAt } },
      { sort: { paymentPublishAfter: 1, createdAt: 1 }, returnDocument: 'after' },
    );
  }

  async markPaymentPublished(id: string): Promise<void> {
    await this.reservations.updateOne(
      { _id: id, paymentPublishedAt: { $exists: false } },
      { $set: { paymentPublishedAt: new Date() }, $unset: { paymentPublishAfter: '', paymentTraceHeaders: '' } },
    );
  }

  settlePending(id: string, status: ReservationOutcome, session: ClientSession) {
    return this.reservations.findOneAndUpdate(
      { _id: id, status: 'PENDING' },
      { $set: { status, updatedAt: new Date() } },
      { session, returnDocument: 'after' },
    );
  }
}
