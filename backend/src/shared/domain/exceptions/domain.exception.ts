export type DomainExceptionKind =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INTERNAL';

export class DomainException extends Error {
  constructor(
    public readonly kind: DomainExceptionKind,
    message: string,
    public readonly code?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class DomainValidationException extends DomainException {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super('BAD_REQUEST', message, code, details);
  }
}

export class DomainUnauthorizedException extends DomainException {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super('UNAUTHORIZED', message, code, details);
  }
}

export class DomainForbiddenException extends DomainException {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super('FORBIDDEN', message, code, details);
  }
}

export class EntityNotFoundException extends DomainException {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super('NOT_FOUND', message, code, details);
  }
}

export class DomainConflictException extends DomainException {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super('CONFLICT', message, code, details);
  }
}

export class DomainInternalException extends DomainException {
  constructor(message: string, code?: string, details?: Record<string, unknown>) {
    super('INTERNAL', message, code, details);
  }
}
