import { ArgumentsHost, HttpStatus } from '@nestjs/common';
import {
  DomainConflictException,
  DomainException,
  DomainExceptionKind,
  DomainForbiddenException,
  DomainInternalException,
  DomainUnauthorizedException,
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';
import { DomainExceptionFilter } from '@/shared/infrastructure/http/filters/domain-exception.filter';

describe('DomainExceptionFilter', () => {
  let filter: DomainExceptionFilter;
  let jsonMock: jest.Mock;
  let statusMock: jest.Mock;
  let hostMock: ArgumentsHost;

  beforeEach(() => {
    filter = new DomainExceptionFilter();
    jsonMock = jest.fn();
    statusMock = jest.fn().mockReturnValue({ json: jsonMock });
    hostMock = {
      switchToHttp: () => ({
        getResponse: () => ({ status: statusMock }),
      }),
    } as unknown as ArgumentsHost;
  });

  it.each([
    [new DomainValidationException('Bad input'), HttpStatus.BAD_REQUEST, 'Bad Request'],
    [new DomainUnauthorizedException('Unauthorized'), HttpStatus.UNAUTHORIZED, 'Unauthorized'],
    [new DomainForbiddenException('Forbidden'), HttpStatus.FORBIDDEN, 'Forbidden'],
    [new EntityNotFoundException('Not found'), HttpStatus.NOT_FOUND, 'Not Found'],
    [new DomainConflictException('Conflict'), HttpStatus.CONFLICT, 'Conflict'],
    [
      new DomainInternalException('Internal error'),
      HttpStatus.INTERNAL_SERVER_ERROR,
      'Internal Server Error',
    ],
  ])('maps %s to HTTP %i (%s)', (exception, expectedStatus, expectedError) => {
    filter.catch(exception, hostMock);

    expect(statusMock).toHaveBeenCalledWith(expectedStatus);
    expect(jsonMock).toHaveBeenCalledWith({
      statusCode: expectedStatus,
      error: expectedError,
      message: exception.message,
    });
  });

  it('includes optional code and spreads details into the response JSON payload', () => {
    const exception = new DomainValidationException('Invalid field', 'VALIDATION_ERR', {
      field: 'email',
      retryable: false,
    });

    filter.catch(exception, hostMock);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonMock).toHaveBeenCalledWith({
      statusCode: HttpStatus.BAD_REQUEST,
      error: 'Bad Request',
      message: 'Invalid field',
      code: 'VALIDATION_ERR',
      field: 'email',
      retryable: false,
    });
  });

  it('falls back to 500 Internal Server Error for unrecognized exception kinds', () => {
    const unknownKindException = new DomainException(
      'UNKNOWN_KIND' as DomainExceptionKind,
      'Unexpected failure',
    );

    filter.catch(unknownKindException, hostMock);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(jsonMock).toHaveBeenCalledWith({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Unexpected failure',
    });
  });
});
