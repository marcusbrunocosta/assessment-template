export interface EventDocument {
  _id: string;
  name: string;
  startsAt: Date;
  version: number;
}

export type SeatStatus = 'AVAILABLE' | 'HELD' | 'SOLD';

export interface SeatDocument {
  eventId: string;
  seatId: string;
  position: number;
  status: SeatStatus;
  reservationId: string | null;
}

export function createSeats(eventId: string, rows: number, seatsPerRow: number): SeatDocument[] {
  const seats: SeatDocument[] = [];

  for (let row = 0; row < rows; row++) {
    const rowLetter = String.fromCharCode(65 + row);
    for (let number = 1; number <= seatsPerRow; number++) {
      seats.push({
        eventId,
        seatId: `${rowLetter}${number}`,
        position: seats.length,
        status: 'AVAILABLE',
        reservationId: null,
      });
    }
  }

  return seats;
}
