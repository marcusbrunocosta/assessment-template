import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ClientSession } from 'mongodb';
import { MongoService } from '../mongo/mongo.service';
import type { EventDocument, SeatDocument, SeatStatus } from './events.domain';

export type EventChanges = Partial<Pick<EventDocument, 'name' | 'startsAt'>>;

@Injectable()
export class EventsRepository implements OnModuleInit {
  constructor(private readonly mongo: MongoService) {}

  private get events() {
    return this.mongo.db.collection<EventDocument>('events');
  }

  private get seats() {
    return this.mongo.db.collection<SeatDocument>('seats');
  }

  async onModuleInit(): Promise<void> {
    await this.seats.createIndex({ eventId: 1, seatId: 1 }, { unique: true });
  }

  async create(event: EventDocument, seats: SeatDocument[]): Promise<void> {
    await this.mongo.transaction(async (session) => {
      await this.events.insertOne(event, { session });
      await this.seats.insertMany(seats, { session });
    });
  }

  find(id: string, session?: ClientSession) {
    return this.events.findOne({ _id: id }, { session });
  }

  update(id: string, version: number, changes: EventChanges) {
    return this.events.findOneAndUpdate(
      { _id: id, version },
      { $set: changes, $inc: { version: 1 } },
      { returnDocument: 'after' },
    );
  }

  listSeats(eventId: string) {
    return this.seats.find({ eventId }).sort({ position: 1 }).toArray();
  }

  findSeats(eventId: string, seatIds: string[], session: ClientSession) {
    return this.seats.find({ eventId, seatId: { $in: seatIds } }, { session }).toArray();
  }

  holdSeats(eventId: string, seatIds: string[], reservationId: string, session: ClientSession) {
    return this.seats.updateMany(
      { eventId, seatId: { $in: seatIds }, status: 'AVAILABLE' },
      { $set: { status: 'HELD', reservationId } },
      { session },
    );
  }

  settleSeats(eventId: string, seatIds: string[], reservationId: string, sold: boolean, session: ClientSession) {
    return this.seats.updateMany(
      { eventId, seatId: { $in: seatIds }, status: 'HELD', reservationId },
      { $set: sold ? { status: 'SOLD' } : { status: 'AVAILABLE', reservationId: null } },
      { session },
    );
  }

  countSeatsByStatus(eventId: string) {
    return this.seats.aggregate<{ _id: SeatStatus; count: number }>([
      { $match: { eventId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]).toArray();
  }
}
