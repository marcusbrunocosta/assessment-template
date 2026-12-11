import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { validateBody } from '../http/validate-body';
import { ReservationsService } from './reservations.service';
import { readIdempotencyKey, reservationCreate } from './reservations.validation';

@Controller()
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Post('events/:eventId/reservations')
  create(
    @Param('eventId') eventId: string,
    @Headers('idempotency-key') header: string | undefined,
    @Body() body: unknown,
  ) {
    const key = readIdempotencyKey(header);
    const { seatIds } = validateBody(reservationCreate, body);
    return this.reservations.create({ eventId, seatIds }, key);
  }

  @Get('reservations/:reservationId')
  get(@Param('reservationId') reservationId: string) {
    return this.reservations.get(reservationId);
  }
}
