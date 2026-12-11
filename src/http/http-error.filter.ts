import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { ApiError } from './api-error';

const codesByStatus: Partial<Record<number, string>> = {
  400: 'VALIDATION_ERROR',
  404: 'NOT_FOUND',
};

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (error instanceof ApiError) {
      response.locals.errorCode = error.code;
      response.status(error.getStatus()).json(error.getResponse());
      return;
    }

    if (error instanceof HttpException && error.getStatus() < 500) {
      const status = error.getStatus();
      const code = codesByStatus[status] ?? 'HTTP_ERROR';
      response.locals.errorCode = code;
      const message = status === 400 ? 'Requisição inválida' : error.message;
      response.status(status).json({ code, message });
      return;
    }

    this.logger.error(error);
    response.locals.errorCode = 'INTERNAL_ERROR';
    response.status(500).json({ code: 'INTERNAL_ERROR', message: 'Erro interno' });
  }
}
