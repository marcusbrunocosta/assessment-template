import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RabbitMqService } from '../messaging/rabbitmq.service';
import { MongoService } from '../mongo/mongo.service';

@Controller('health')
export class HealthController {
  constructor(private readonly mongo: MongoService, private readonly rabbit: RabbitMqService) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(@Res() response: Response): Promise<void> {
    try {
      await this.mongo.db.command({ ping: 1 }, { timeoutMS: 1_000 });
      if (this.rabbit.isReady()) {
        response.status(200).json({ status: 'ok' });
        return;
      }
    } catch {
      // A API está viva, mas não deve receber tráfego sem as dependências.
    }
    response.status(503).json({ status: 'not_ready' });
  }
}
