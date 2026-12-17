import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LoanDto, LoansListResponse } from '@sistema-contable/shared';
import { LoanEntity } from '../../infrastructure/database/entities/loan.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { computeLoansKpis, getTodayIsoDate } from '../../domain/loans/loan-calculator';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { mapLoanToDto } from './loan-mapper';

const LOAN_RELATIONS = [
  'currency',
  'liabilityAccount',
  'defaultPaymentAccount',
  'initialTransaction',
  'initialTransaction.entries',
  'initialTransaction.entries.account',
  'chargeColumns',
  'chargeColumns.expenseAccount',
  'installments',
  'installments.allocations',
  'installments.allocations.transaction',
  'installments.allocations.transaction.entries',
  'installments.allocations.transaction.entries.account',
];

@Injectable()
export class GetLoansUseCase {
  constructor(
    @InjectRepository(LoanEntity)
    private readonly loanRepository: Repository<LoanEntity>,
    @InjectRepository(TransactionEntity)
    private readonly transactionRepository: Repository<TransactionEntity>,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private buildLoanTransactionMeta(
    loan: LoanEntity,
    loanTransactions: TransactionEntity[],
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
    const entities = await this.loanRepository.find({
      where: { userId },
      relations: LOAN_RELATIONS,
      order: { createdAt: 'DESC' },
    });

    const loanTransactions =
      entities.length > 0
        ? (await this.transactionRepository.find({
            where: { userId, originModule: 'LOAN' },
          })) || []
        : [];

    const rateMap =
      entities.length > 0
        ? await this.userCurrencyService.getRateMapForUser(userId)
        : new Map<string, number>();

    const loans = entities.map((entity) =>
      mapLoanToDto(entity, todayIso, {
        ...this.buildLoanTransactionMeta(entity, loanTransactions),
        rateToBase: rateMap.get(entity.currencyId) ?? 1,
      }),
    );
    const kpis = computeLoansKpis(loans);

    return { kpis, loans };
  }

  async getById(userId: string, loanId: string, timezoneOffset?: number): Promise<LoanDto> {
    const entity = await this.loanRepository.findOne({
      where: { id: loanId, userId },
      relations: LOAN_RELATIONS,
    });

    if (!entity) {
      throw new NotFoundException(`Préstamo con ID ${loanId} no encontrado`);
    }

    const loanTransactions =
      (await this.transactionRepository.find({
        where: { userId, originModule: 'LOAN', originEntityId: loanId },
      })) || [];

    const rateToBase = await this.userCurrencyService.getRateToBase(userId, entity.currencyId);

    return mapLoanToDto(entity, getTodayIsoDate(timezoneOffset), {
      ...this.buildLoanTransactionMeta(entity, loanTransactions),
      rateToBase,
    });
  }
}
