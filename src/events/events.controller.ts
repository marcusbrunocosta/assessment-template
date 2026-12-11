import { Body, Controller, Get, Headers, Param, Patch, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { validateBody } from '../http/validate-body';
import { EventsService } from './events.service';
import { eventCreate, eventPatch, readIfMatch } from './events.validation';

@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Post()
  async create(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const event = await this.events.create(validateBody(eventCreate, body));
    response.setHeader('ETag', `"${event.version}"`);
    return event;
  }

  @Get(':eventId')
  async get(@Param('eventId') eventId: string, @Res({ passthrough: true }) response: Response) {
    const event = await this.events.get(eventId);
    response.setHeader('ETag', `"${event.version}"`);
    return event;
  }

  @Patch(':eventId')
  async update(
    @Param('eventId') eventId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const version = readIfMatch(ifMatch);
    const event = await this.events.update(eventId, version, validateBody(eventPatch, body));
    response.setHeader('ETag', `"${event.version}"`);
    return event;
  }

  @Get(':eventId/seats')
  listSeats(@Param('eventId') eventId: string) {
    return this.events.listSeats(eventId);
  }
}
