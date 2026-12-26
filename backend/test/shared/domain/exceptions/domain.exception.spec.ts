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

describe('DomainException hierarchy', () => {
  it('stores kind, message, code, details and preserves prototype chain', () => {
    const details = { field: 'amount', min: 0 };
    const ex = new DomainException('BAD_REQUEST', 'Invalid input', 'INVALID_AMOUNT', details);

    expect(ex).toBeInstanceOf(Error);
    expect(ex).toBeInstanceOf(DomainException);
    expect(ex.name).toBe('DomainException');
    expect(ex.kind).toBe('BAD_REQUEST');
    expect(ex.message).toBe('Invalid input');
    expect(ex.code).toBe('INVALID_AMOUNT');
    expect(ex.details).toEqual(details);
  });

  it.each<{
    label: string;
    Ctor: new (
      message: string,
      code?: string,
      details?: Record<string, unknown>,
    ) => DomainException;
    expectedKind: DomainExceptionKind;
  }>([
    {
      label: 'DomainValidationException',
      Ctor: DomainValidationException,
      expectedKind: 'BAD_REQUEST',
    },
    {
      label: 'DomainUnauthorizedException',
      Ctor: DomainUnauthorizedException,
      expectedKind: 'UNAUTHORIZED',
    },
    {
      label: 'DomainForbiddenException',
      Ctor: DomainForbiddenException,
      expectedKind: 'FORBIDDEN',
    },
    {
      label: 'EntityNotFoundException',
      Ctor: EntityNotFoundException,
      expectedKind: 'NOT_FOUND',
    },
    {
      label: 'DomainConflictException',
      Ctor: DomainConflictException,
      expectedKind: 'CONFLICT',
    },
    {
      label: 'DomainInternalException',
      Ctor: DomainInternalException,
      expectedKind: 'INTERNAL',
    },
  ])(
    '$label maps to kind $expectedKind and preserves instanceof',
    ({ label, Ctor, expectedKind }) => {
      const ex = new Ctor('Failure message', 'ERR_CODE', { extra: 42 });

      expect(ex).toBeInstanceOf(Error);
      expect(ex).toBeInstanceOf(DomainException);
      expect(ex).toBeInstanceOf(Ctor);
      expect(ex.name).toBe(label);
      expect(ex.kind).toBe(expectedKind);
      expect(ex.message).toBe('Failure message');
      expect(ex.code).toBe('ERR_CODE');
      expect(ex.details).toEqual({ extra: 42 });
    },
  );
});
