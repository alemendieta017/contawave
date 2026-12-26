import { Injectable } from '@nestjs/common';
import {
  EnsurePeriodRequest,
  EnsurePeriodRequestSchema,
  EnsurePeriodResponse,
} from '@sistema-contable/shared';
import { getFriendlyPeriodName } from '../../shared/domain/date.utils';
import { DomainValidationException } from '../../shared/domain/exceptions/domain.exception';
import { AccountPeriodBalance, Period } from '../domain/period.model';
import { AccountPeriodBalanceRepository } from '../domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '../domain/repositories/period.repository';
import { PeriodBalanceQueryPort } from './ports/period-balance-query.port';

@Injectable()
export class EnsurePeriodService {
  constructor(
    private readonly periodRepository: PeriodRepository,
    private readonly balanceRepository: AccountPeriodBalanceRepository,
    private readonly periodBalanceQuery: PeriodBalanceQueryPort,
  ) {}

  private normalizePeriod(periodInput: string): string {
    if (!periodInput) {
      throw new DomainValidationException('Period is required');
    }
    const normalized = periodInput.length >= 7 ? periodInput.substring(0, 7) : periodInput;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(normalized)) {
      throw new DomainValidationException(`Period '${periodInput}' must be in YYYY-MM format`);
    }
    return normalized;
  }

  private getNextMonth(year: number, month: number): { year: number; month: number } {
    if (month === 12) {
      return { year: year + 1, month: 1 };
    }
    return { year, month: month + 1 };
  }

  private getMonthsSequence(
    startYear: number,
    startMonth: number,
    endYear: number,
    endMonth: number,
  ): string[] {
    const months: string[] = [];
    let y = startYear;
    let m = startMonth;
    while (y < endYear || (y === endYear && m <= endMonth)) {
      months.push(`${y}-${String(m).padStart(2, '0')}`);
      const next = this.getNextMonth(y, m);
      y = next.year;
      m = next.month;
    }
    return months;
  }

  async ensurePeriod(userId: string, periodInput: string): Promise<Period> {
    const targetMonthStr = this.normalizePeriod(periodInput);

    // 1. Check if target period already exists
    const existingTarget = await this.periodRepository.findByUserAndName(userId, targetMonthStr);
    if (existingTarget) {
      return existingTarget;
    }

    // 2. Identify gap filling sequence
    const [targetYear, targetMonth] = targetMonthStr.split('-').map(Number);

    // Find the latest existing period prior to targetMonthStr
    const priorPeriod = await this.periodRepository.findLatestPriorByName(userId, targetMonthStr);

    let sequenceToCreate: string[] = [];
    if (priorPeriod) {
      const [priorYear, priorMonth] = priorPeriod.name.split('-').map(Number);
      const nextAfterPrior = this.getNextMonth(priorYear, priorMonth);
      sequenceToCreate = this.getMonthsSequence(
        nextAfterPrior.year,
        nextAfterPrior.month,
        targetYear,
        targetMonth,
      );
    } else {
      sequenceToCreate = [targetMonthStr];
    }

    // 3. Sequentially create all periods in sequence with initial balance snapshots
    const accounts = await this.periodBalanceQuery.findUserAccounts(userId);
    let createdTargetPeriod: Period | null = null;

    for (const monthStr of sequenceToCreate) {
      const [y, m] = monthStr.split('-').map(Number);
      const startDate = `${monthStr}-01`;
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const endDate = `${monthStr}-${String(lastDay).padStart(2, '0')}`;

      let currentPeriod = await this.periodRepository.findByUserAndName(userId, monthStr);

      if (!currentPeriod) {
        currentPeriod = await this.periodRepository.save(
          new Period(undefined, userId, monthStr, startDate, endDate, 'OPEN'),
        );
      }

      if (monthStr === targetMonthStr) {
        createdTargetPeriod = currentPeriod;
      }

      const periodId = currentPeriod.id!;

      // Ensure default budget envelope
      const friendlyName = getFriendlyPeriodName(monthStr);
      await this.periodBalanceQuery.ensureDefaultBudget(userId, periodId, friendlyName);

      // Initial balance snapshots for accounts
      const prevPeriod = await this.periodRepository.findLatestBeforeStartDate(userId, startDate);

      const prevBalanceMap = new Map<string, number>();
      if (prevPeriod?.id) {
        const prevBalances = await this.balanceRepository.findByPeriod(prevPeriod.id);
        for (const bal of prevBalances) {
          prevBalanceMap.set(bal.accountId, Number(bal.closingBalance));
        }
      }

      const existingBalances = await this.balanceRepository.findByPeriod(periodId);
      const existingAccountIds = new Set(existingBalances.map((b) => b.accountId));
      const balancesToCreate: AccountPeriodBalance[] = [];

      for (const account of accounts) {
        if (!existingAccountIds.has(account.id)) {
          const isTemporary = Period.isTemporaryAccount(account.type);
          const inherited = isTemporary ? 0 : (prevBalanceMap.get(account.id) ?? 0);

          balancesToCreate.push(
            new AccountPeriodBalance(undefined, account.id, periodId, inherited, 0, 0, inherited),
          );
        }
      }

      if (balancesToCreate.length > 0) {
        await this.balanceRepository.saveMany(balancesToCreate);
      }
    }

    return createdTargetPeriod!;
  }

  async execute(userId: string, dto: EnsurePeriodRequest): Promise<EnsurePeriodResponse> {
    const parsed = EnsurePeriodRequestSchema.parse(dto);
    const period = await this.ensurePeriod(userId, parsed.period);
    return {
      id: period.id!,
      name: period.name,
      startDate: period.startDate,
      endDate: period.endDate,
      status: period.status,
      userId: period.userId,
      created: true,
    };
  }
}
