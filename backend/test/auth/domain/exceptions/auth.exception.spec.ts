import { AuthErrorCode } from '@sistema-contable/shared';
import { InvalidCurrentPasswordException } from '@/auth/domain/exceptions/auth.exception';
import {
  DomainException,
  DomainUnauthorizedException,
} from '@/shared/domain/exceptions/domain.exception';

describe('InvalidCurrentPasswordException', () => {
  it('uses UNAUTHORIZED kind, default Spanish message, and INVALID_CURRENT_PASSWORD code', () => {
    const ex = new InvalidCurrentPasswordException();

    expect(ex).toBeInstanceOf(Error);
    expect(ex).toBeInstanceOf(DomainException);
    expect(ex).toBeInstanceOf(DomainUnauthorizedException);
    expect(ex).toBeInstanceOf(InvalidCurrentPasswordException);
    expect(ex.kind).toBe('UNAUTHORIZED');
    expect(ex.message).toBe('Contraseña actual incorrecta');
    expect(ex.code).toBe(AuthErrorCode.INVALID_CURRENT_PASSWORD);
  });

  it('supports overriding the default message', () => {
    const ex = new InvalidCurrentPasswordException('Custom mismatch message');
    expect(ex.message).toBe('Custom mismatch message');
    expect(ex.code).toBe(AuthErrorCode.INVALID_CURRENT_PASSWORD);
  });
});
