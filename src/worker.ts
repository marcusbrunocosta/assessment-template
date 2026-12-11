import './telemetry/start';
import { Logger } from '@nestjs/common';
import { createWorker } from './payments/worker-app';

createWorker().catch((error: unknown) => {
  Logger.error(error, undefined, 'Worker');
  process.exit(1);
});
