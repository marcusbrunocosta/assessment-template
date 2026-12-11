import './telemetry/start';
import { Logger } from '@nestjs/common';
import { createApp } from './app';

async function bootstrap(): Promise<void> {
  const port = Number(process.env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT deve ser um número inteiro entre 1 e 65535');
  }

  const app = await createApp();
  await app.listen(port, '0.0.0.0');
}

bootstrap().catch((error: unknown) => {
  Logger.error(error, undefined, 'Bootstrap');
  process.exit(1);
});
