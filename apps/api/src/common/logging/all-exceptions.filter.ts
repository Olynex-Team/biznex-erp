import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import {
  BiznexLogger,
  sanitizeSingleLine,
  sanitizeUrl,
} from '@biznex/logger';
import type { Response } from 'express';
import type { RequestWithObservability } from './http-request-logger.middleware';

@Catch()
@Injectable()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly filterLogger: BiznexLogger;

  constructor(logger: BiznexLogger) {
    this.filterLogger = logger.child('ExceptionsFilter');
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<RequestWithObservability>();
    const res = ctx.getResponse<Response>();

    const path = sanitizeUrl(req?.originalUrl || req?.url || '/');
    const requestId = req?.requestId;

    const isHttp = exception instanceof HttpException;
    const status = isHttp
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    let message: string | string[] = 'Internal server error';
    let errorLabel = 'Internal Server Error';
    let extraFields: Record<string, unknown> = {};

    if (isHttp) {
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
        errorLabel = exception.name;
      } else if (typeof response === 'object' && response !== null) {
        const obj = response as Record<string, unknown>;
        if (typeof obj.message === 'string' || Array.isArray(obj.message)) {
          message = obj.message as string | string[];
        } else {
          message = exception.message;
        }
        if (typeof obj.error === 'string') {
          errorLabel = obj.error;
        } else {
          errorLabel = exception.name;
        }
        const {
          statusCode: _sc,
          message: _msg,
          error: _err,
          ...rest
        } = obj;
        extraFields = rest;
      }
    }

    const summaryText = Array.isArray(message)
      ? message.join('; ')
      : isHttp
        ? message
        : exception instanceof Error
          ? exception.message || exception.name
          : String(exception);

    if (res && !res.locals) {
      (res as unknown as { locals: Record<string, unknown> }).locals = {};
    }
    if (res?.locals) {
      res.locals.errorSummary = sanitizeSingleLine(summaryText, 200);
    }

    if (status >= 500 || !isHttp) {
      this.filterLogger.error(
        `Unhandled exception on ${req?.method ?? 'HTTP'} ${path} (${status})`,
        exception,
        { statusCode: status },
      );
    }

    if (res?.headersSent) {
      return;
    }

    res.status(status).json({
      statusCode: status,
      error: errorLabel,
      message,
      ...extraFields,
      requestId,
      path,
      timestamp: new Date().toISOString(),
    });
  }
}
