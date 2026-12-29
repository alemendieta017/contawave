import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { DomainException, DomainExceptionKind } from '../../../domain/exceptions/domain.exception';

const KIND_TO_HTTP: Record<DomainExceptionKind, { statusCode: number; error: string }> = {
  BAD_REQUEST: { statusCode: HttpStatus.BAD_REQUEST, error: 'Bad Request' },
  UNAUTHORIZED: { statusCode: HttpStatus.UNAUTHORIZED, error: 'Unauthorized' },
  FORBIDDEN: { statusCode: HttpStatus.FORBIDDEN, error: 'Forbidden' },
  NOT_FOUND: { statusCode: HttpStatus.NOT_FOUND, error: 'Not Found' },
  CONFLICT: { statusCode: HttpStatus.CONFLICT, error: 'Conflict' },
  INTERNAL: { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, error: 'Internal Server Error' },
};

@Catch(DomainException)
export class DomainExceptionFilter implements ExceptionFilter {
  catch(exception: DomainException, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const mapped = KIND_TO_HTTP[exception.kind] ?? KIND_TO_HTTP.INTERNAL;

    response.status(mapped.statusCode).json({
      statusCode: mapped.statusCode,
      error: mapped.error,
      message: exception.message,
      ...(exception.code ? { code: exception.code } : {}),
      ...(exception.details ?? {}),
    });
  }
}
