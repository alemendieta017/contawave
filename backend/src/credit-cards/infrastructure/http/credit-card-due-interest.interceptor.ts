import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { CreditCardDueInterestService } from '../../application/services/credit-card-due-interest.service';

const FINANCIAL_PATH_PREFIXES = [
  '/api/credit-cards',
  '/api/dashboard',
  '/api/reports',
  '/api/accounts',
  '/api/transactions',
  '/api/v1/accounts',
  '/api/v1/transactions',
];

interface AuthenticatedRequestLike {
  user?: { id?: string };
  path?: string;
  url?: string;
  query?: Record<string, unknown>;
}

function isFinancialPath(rawPath: string): boolean {
  const pathOnly = rawPath.split('?')[0] || '';
  return FINANCIAL_PATH_PREFIXES.some(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
  );
}

function parseTimezoneOffset(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

@Injectable()
export class CreditCardDueInterestInterceptor implements NestInterceptor {
  constructor(private readonly dueInterestService: CreditCardDueInterestService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const req = context.switchToHttp().getRequest<AuthenticatedRequestLike | undefined>();
    const userId = req?.user?.id;
    const rawPath = req?.path ?? req?.url ?? '';

    if (!userId || !isFinancialPath(rawPath)) {
      return next.handle();
    }

    const timezoneOffset = parseTimezoneOffset(req?.query?.timezoneOffset);
    await this.dueInterestService.ensureUpToDateForUser(userId, timezoneOffset);
    return next.handle();
  }
}
