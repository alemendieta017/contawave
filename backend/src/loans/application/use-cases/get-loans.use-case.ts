import { Injectable } from '@nestjs/common';
import { LoanDto, LoansListResponse } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { computeLoansKpis, getTodayIsoDate } from '../../domain/calculators/loan-calculator';
import { Loan, LoanTransactionRef } from '../../domain/models/loan.model';
import { LoanRepository } from '../../domain/repositories/loan.repository';
import { mapLoanToDto } from '../mappers/loan.mapper';

@Injectable()
export class GetLoansUseCase {
  constructor(
    private readonly loanRepository: LoanRepository,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private buildLoanTransactionMeta(
    loan: Loan,
    loanTransactions: LoanTransactionRef[],
  ): { capitalAdjustmentsCount: number } {
    const allocationTxIds = new Set<string>();
    for (const inst of loan.installments || []) {
      for (const alloc of inst.allocations || []) {
        allocationTxIds.add(alloc.transactionId);
      }
    }

    const capitalAdjustmentsCount = loanTransactions.filter(
      (tx) =>
        tx.originEntityId === loan.id &&
        tx.id !== loan.initialTransactionId &&
        !allocationTxIds.has(tx.id),
    ).length;

    return {
      capitalAdjustmentsCount,
    };
  }

  async list(userId: string, timezoneOffset?: number): Promise<LoansListResponse> {
    const todayIso = getTodayIsoDate(timezoneOffset);
    const loansData = await this.loanRepository.findByUser(userId);

    const loanTransactions =
      loansData.length > 0 ? await this.loanRepository.findLoanTransactionRefs(userId) : [];

    const rateMap =
      loansData.length > 0
        ? await this.userCurrencyService.getRateMapForUser(userId)
        : new Map<string, number>();

    const loans = loansData.map((loan) =>
      mapLoanToDto(loan, todayIso, {
        ...this.buildLoanTransactionMeta(loan, loanTransactions),
        rateToBase: rateMap.get(loan.currencyId) ?? 1,
      }),
    );
    const kpis = computeLoansKpis(loans);

    return { kpis, loans };
  }

  async getById(userId: string, loanId: string, timezoneOffset?: number): Promise<LoanDto> {
    const loan = await this.loanRepository.findById(loanId, userId);

    if (!loan) {
      throw new EntityNotFoundException(`Préstamo con ID ${loanId} no encontrado`);
    }

    const loanTransactions = await this.loanRepository.findLoanTransactionRefs(userId, loanId);
    const rateToBase = await this.userCurrencyService.getRateToBase(userId, loan.currencyId);

    return mapLoanToDto(loan, getTodayIsoDate(timezoneOffset), {
      ...this.buildLoanTransactionMeta(loan, loanTransactions),
      rateToBase,
    });
  }
}
