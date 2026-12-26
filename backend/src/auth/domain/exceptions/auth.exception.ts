import { AuthErrorCode } from '@sistema-contable/shared';
import { DomainUnauthorizedException } from '../../../shared/domain/exceptions/domain.exception';

export class InvalidCurrentPasswordException extends DomainUnauthorizedException {
  constructor(message = 'Contraseña actual incorrecta') {
    super(message, AuthErrorCode.INVALID_CURRENT_PASSWORD);
  }
}

export { AuthErrorCode };
