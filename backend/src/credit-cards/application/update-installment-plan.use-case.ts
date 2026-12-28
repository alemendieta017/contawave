import { Injectable } from '@nestjs/common';
import {
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardDetailResponse,
  roundCreditCardMoney,
  UpdateCreditCardInstallmentPlanRequest,
  UpdateCreditCardInstallmentPlanRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { isControlAccount } from '../../ledger/application/transaction-guards';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { getOrCreateDefaultInterestExpenseAccount } from './credit-card-interest-account.helper';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class UpdateInstallmentPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    planId: string,
    dto: UpdateCreditCardInstallmentPlanRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = UpdateCreditCardInstallmentPlanRequestSchema.parse(dto);

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }
        if (card.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'No se pueden editar planes de cuotas en una tarjeta archivada.',
          );
        }

        const plan = (card.installmentPlans || []).find((p) => p.id === planId);
        if (!plan) {
          throw new EntityNotFoundException('Plan de cuotas no encontrado');
        }
        if (plan.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'Solo se pueden editar planes de cuotas que estén en curso.',
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const closedPeriods = new Set(
          (card.statements || []).filter((s) => s.closedAt !== null).map((s) => s.statementPeriod),
        );

        const existingInstallments = plan.installments || [];
        const lockedInstallments = existingInstallments.filter(
          (inst) =>
            inst.status !== 'SCHEDULED' ||
            Boolean(inst.interestTransactionId) ||
            closedPeriods.has(inst.targetStatementPeriod),
        );
        const editableInstallments = existingInstallments.filter(
          (inst) =>
            inst.status === 'SCHEDULED' &&
            !inst.interestTransactionId &&
            !closedPeriods.has(inst.targetStatementPeriod),
        );

        if (editableInstallments.length === 0) {
          throw new DomainValidationException(
            'Todas las cuotas de este plan ya fueron facturadas y no pueden modificarse.',
          );
        }

        const originalPendingPrincipal = roundCreditCardMoney(
          editableInstallments.reduce((sum, i) => sum + Number(i.principalAmount || 0), 0),
          decimals,
        );

        const lockedPeriods = new Set(lockedInstallments.map((i) => i.targetStatementPeriod));
        const maxLockedPeriod = lockedInstallments.reduce<string | null>(
          (max, i) =>
            !max || comparePeriods(i.targetStatementPeriod, max) > 0
              ? i.targetStatementPeriod
              : max,
          null,
        );

        const seenPeriods = new Set<string>();
        const newPending = parsed.pendingInstallments;
        for (let idx = 0; idx < newPending.length; idx++) {
          const row = newPending[idx];
          const roundedPrincipal = roundCreditCardMoney(row.principalAmount, decimals);
          if (roundedPrincipal <= 0) {
            throw new DomainValidationException('El capital de cada cuota debe ser mayor a 0.');
          }
          if (closedPeriods.has(row.targetStatementPeriod)) {
            throw new DomainValidationException(
              'No se pueden asignar cuotas a un extracto ya cerrado.',
            );
          }
          if (lockedPeriods.has(row.targetStatementPeriod)) {
            throw new DomainValidationException(
              'No se pueden asignar cuotas al mismo período de una cuota ya facturada.',
            );
          }
          if (maxLockedPeriod && comparePeriods(row.targetStatementPeriod, maxLockedPeriod) < 0) {
            throw new DomainValidationException(
              'Las cuotas pendientes deben ubicarse en períodos posteriores a las cuotas facturadas.',
            );
          }
          if (seenPeriods.has(row.targetStatementPeriod)) {
            throw new DomainValidationException(
              'Cada cuota pendiente debe asignarse a un período diferente.',
            );
          }
          if (
            idx > 0 &&
            comparePeriods(row.targetStatementPeriod, newPending[idx - 1].targetStatementPeriod) <=
              0
          ) {
            throw new DomainValidationException(
              'Los períodos de las cuotas pendientes deben estar en orden cronológico ascendente.',
            );
          }
          seenPeriods.add(row.targetStatementPeriod);
        }

        const newPendingPrincipal = roundCreditCardMoney(
          newPending.reduce((sum, r) => sum + roundCreditCardMoney(r.principalAmount, decimals), 0),
          decimals,
        );
        if (
          Math.abs(newPendingPrincipal - originalPendingPrincipal) >= CREDIT_CARD_BALANCE_TOLERANCE
        ) {
          throw new DomainValidationException(
            'La suma de capital de las cuotas pendientes debe coincidir con el capital pendiente del plan.',
          );
        }

        const anyInterest =
          newPending.some((r) => roundCreditCardMoney(r.interestAmount ?? 0, decimals) > 0) ||
          lockedInstallments.some((i) => Number(i.interestAmount || 0) > 0);

        let interestExpenseAccountId =
          parsed.interestExpenseAccountId !== undefined
            ? parsed.interestExpenseAccountId
            : plan.interestExpenseAccountId;

        if (interestExpenseAccountId) {
          const intAcc = await this.accountRepository.findById(interestExpenseAccountId, userId);
          if (
            !intAcc ||
            intAcc.status === 'INACTIVE' ||
            intAcc.type !== 'EXPENSE' ||
            intAcc.isCashOrBank ||
            isControlAccount(intAcc)
          ) {
            throw new DomainValidationException(
              'La cuenta de gasto de interés debe ser un gasto operable.',
            );
          }
          interestExpenseAccountId = intAcc.id!;
        } else if (anyInterest) {
          const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
          const defaultInt = await getOrCreateDefaultInterestExpenseAccount(
            this.accountRepository,
            userId,
            userBaseCurrency.id,
          );
          interestExpenseAccountId = defaultInt.id!;
        }

        const baseNumber =
          lockedInstallments.length > 0
            ? Math.max(...lockedInstallments.map((i) => i.installmentNumber))
            : plan.startInstallmentNumber - 1;

        await this.creditCardRepository.deleteInstallmentsByIds(
          editableInstallments.map((i) => i.id),
        );

        const insertedRows = newPending.map((r, idx) => ({
          planId: plan.id,
          installmentNumber: baseNumber + idx + 1,
          targetStatementPeriod: r.targetStatementPeriod,
          principalAmount: roundCreditCardMoney(r.principalAmount, decimals),
          interestAmount: roundCreditCardMoney(r.interestAmount ?? 0, decimals),
          interestTransactionId: null,
          absorbedByCatchup: false,
          status: 'SCHEDULED' as const,
        }));
        await this.creditCardRepository.saveInstallments(insertedRows);

        await this.creditCardRepository.saveInstallmentPlan({
          id: plan.id,
          creditCardId: plan.creditCardId,
          purchaseTransactionId: plan.purchaseTransactionId,
          description:
            parsed.description !== undefined ? parsed.description.trim() : plan.description,
          categoryAccountId: plan.categoryAccountId,
          interestExpenseAccountId,
          purchaseDate: plan.purchaseDate,
          totalCapital: plan.totalCapital,
          startInstallmentNumber: plan.startInstallmentNumber,
          installmentsCount: baseNumber + newPending.length,
          withInterest: anyInterest,
          isPreexisting: plan.isPreexisting,
          status: plan.status,
          terminatedAtDate: plan.terminatedAtDate,
          terminatedStatementPeriod: plan.terminatedStatementPeriod,
          acceleratedCapitalAmount: plan.acceleratedCapitalAmount,
          refundedBilledCapital: plan.refundedBilledCapital,
          decayFeeTransactionId: plan.decayFeeTransactionId,
          refundTransactionId: plan.refundTransactionId,
          terminationSnapshotJson: plan.terminationSnapshotJson,
        });
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
