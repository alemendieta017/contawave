import { Injectable } from '@nestjs/common';
import {
  buildCreditCardCycleWindows,
  comparePeriods,
  CreditCardDetailResponse,
  roundCreditCardMoney,
  UpdateCreditCardInstallmentPlanRequest,
  UpdateCreditCardInstallmentPlanRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../../domain/calculators/credit-card-calculator';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import {
  assertInstallmentCapitalMatchesTotal,
  resolveInterestExpenseAccountId,
  validateAscendingUniqueInstallmentPeriods,
} from '../helpers/credit-card-installment.helper';
import { buildCardPersistedSnapshots } from '../helpers/credit-card-statement-window.helper';
import { CreditCardReadService } from '../services/credit-card-read.service';

@Injectable()
export class UpdateInstallmentPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly creditCardReadService: CreditCardReadService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    planId: string,
    dto: UpdateCreditCardInstallmentPlanRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = UpdateCreditCardInstallmentPlanRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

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
        const existingInstallments = plan.installments || [];
        const latestPeriod = [
          ...existingInstallments.map((i) => i.targetStatementPeriod),
          ...parsed.pendingInstallments.map((r) => r.targetStatementPeriod),
        ].reduce<string | null>((max, p) => (!max || comparePeriods(p, max) > 0 ? p : max), null);

        const windows = buildCreditCardCycleWindows({
          openingDate: String(card.openingDate),
          defaultClosingDay: card.defaultClosingDay,
          defaultDueDay: card.defaultDueDay,
          todayIso,
          persistedStatements: buildCardPersistedSnapshots(card.statements || []),
          latestRequiredPeriod: latestPeriod,
        });
        const closedPeriods = new Set(
          windows.filter((w) => w.closingDate < todayIso).map((w) => w.period),
        );

        const lockedInstallments = existingInstallments.filter(
          (inst) =>
            inst.status !== 'SCHEDULED' ||
            inst.interestPostingState === 'POSTED' ||
            closedPeriods.has(inst.targetStatementPeriod),
        );
        const editableInstallments = existingInstallments.filter(
          (inst) =>
            inst.status === 'SCHEDULED' &&
            inst.interestPostingState !== 'POSTED' &&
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

        const newPending = parsed.pendingInstallments;
        validateAscendingUniqueInstallmentPeriods(newPending, {
          uniqueMessage: 'Cada cuota pendiente debe asignarse a un período diferente.',
          orderMessage:
            'Los períodos de las cuotas pendientes deben estar en orden cronológico ascendente.',
          onRow: (_row, idx) => {
            const row = newPending[idx];
            const roundedPrincipal = roundCreditCardMoney(row.principalAmount, decimals);
            if (roundedPrincipal <= 0) {
              throw new DomainValidationException('El capital de cada cuota debe ser mayor a 0.');
            }
            if (closedPeriods.has(row.targetStatementPeriod)) {
              throw new DomainValidationException(
                'No se pueden asignar cuotas a un resumen ya cerrado.',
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
          },
        });

        assertInstallmentCapitalMatchesTotal(
          newPending,
          originalPendingPrincipal,
          decimals,
          'La suma de capital de las cuotas pendientes debe coincidir con el capital pendiente del plan.',
        );

        const anyInterest =
          newPending.some((r) => roundCreditCardMoney(r.interestAmount ?? 0, decimals) > 0) ||
          lockedInstallments.some((i) => Number(i.interestAmount || 0) > 0);

        const interestExpenseAccountId = await resolveInterestExpenseAccountId({
          accountRepository: this.accountRepository,
          userCurrencyService: this.userCurrencyService,
          userId,
          requestedAccountId:
            parsed.interestExpenseAccountId !== undefined
              ? parsed.interestExpenseAccountId
              : plan.interestExpenseAccountId,
          requireAccount: anyInterest,
        });

        const baseNumber =
          lockedInstallments.length > 0
            ? Math.max(...lockedInstallments.map((i) => i.installmentNumber))
            : plan.startInstallmentNumber - 1;

        await this.creditCardRepository.deleteInstallmentsByIds(
          editableInstallments.map((i) => i.id),
        );

        const insertedRows = newPending.map((r, idx) => {
          const interestAmount = roundCreditCardMoney(r.interestAmount ?? 0, decimals);
          return {
            planId: plan.id,
            installmentNumber: baseNumber + idx + 1,
            targetStatementPeriod: r.targetStatementPeriod,
            principalAmount: roundCreditCardMoney(r.principalAmount, decimals),
            interestAmount,
            interestTransactionId: null,
            interestPostingState: (interestAmount > 0 ? 'PENDING' : 'SKIPPED') as
              'PENDING' | 'SKIPPED',
            status: 'SCHEDULED' as const,
          };
        });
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
        });
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        this.creditCardReadService.getCardDetail(userId, cardId, {
          timezoneOffset,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
