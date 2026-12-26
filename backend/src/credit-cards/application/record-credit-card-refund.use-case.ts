import { Injectable } from '@nestjs/common';
import {
  buildCreditCardCycleWindows,
  CreditCardDetailResponse,
  PersistedStatementSnapshot,
  RecordCreditCardRefundRequest,
  RecordCreditCardRefundRequestSchema,
  resolvePeriodForDate,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { isControlAccount } from '../../ledger/application/transaction-guards';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../domain/credit-card-calculator';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class RecordCreditCardRefundUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    dto: RecordCreditCardRefundRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = RecordCreditCardRefundRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);
    let resolvedRateToBase = 1;

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }
        if (card.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'No se pueden registrar reintegros en una tarjeta archivada.',
          );
        }

        const counterpart = await this.accountRepository.findById(
          parsed.counterpartAccountId,
          userId,
        );
        if (!counterpart || !counterpart.id) {
          throw new EntityNotFoundException('Cuenta contrapartida no encontrada');
        }
        if (counterpart.status === 'INACTIVE') {
          throw new DomainValidationException(`La cuenta "${counterpart.name}" está inactiva`);
        }
        if (
          counterpart.isCashOrBank ||
          isControlAccount(counterpart) ||
          (counterpart.type !== 'EXPENSE' && counterpart.type !== 'INCOME')
        ) {
          throw new DomainValidationException(
            `La cuenta "${counterpart.name}" debe ser una categoría de Gasto o Ingreso (sin movimiento de caja).`,
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        resolvedRateToBase = rateToBase;
        const nativeAmount = roundCreditCardMoney(parsed.amount, decimals);
        const amountBase = roundCreditCardMoney(nativeAmount * rateToBase, 4);

        await this.systemAccountService.postDoubleEntry(userId, {
          accountingDate: parsed.refundedAt,
          description: parsed.description.trim(),
          debitAccountId: card.liabilityAccountId,
          creditAccountId: counterpart.id,
          amountBase,
          originModule: 'MANUAL',
          originEntityId: null,
        });

        const persistedSnapshots: PersistedStatementSnapshot[] = (card.statements || []).map(
          (st) => ({
            id: st.id,
            statementPeriod: st.statementPeriod,
            closingDate: String(st.closingDate),
            dueDate: String(st.dueDate),
            nextClosingDate: st.nextClosingDate ? String(st.nextClosingDate) : null,
            nextDueDate: st.nextDueDate ? String(st.nextDueDate) : null,
            minimumPayment: st.minimumPayment !== null ? Number(st.minimumPayment) : null,
            closingCharges: Array.isArray(st.closingChargesJson) ? st.closingChargesJson : [],
            closingChargesTransactionId: st.closingChargesTransactionId || null,
            balanceAdjustmentMeta: st.balanceAdjustmentMetaJson || null,
            balanceAdjustmentTransactionId: st.balanceAdjustmentTransactionId || null,
            balanceAdjustmentAmount: 0,
            closedAt: st.closedAt ? new Date(st.closedAt).toISOString() : null,
            closedByCatchup: Boolean(st.closedByCatchup),
            needsReview: Boolean(st.needsReview),
            lastClosedTotal: st.lastClosedTotal !== null ? Number(st.lastClosedTotal) : null,
          }),
        );
        const windows = buildCreditCardCycleWindows({
          openingDate: String(card.openingDate),
          defaultClosingDay: card.defaultClosingDay,
          defaultDueDay: card.defaultDueDay,
          todayIso,
          persistedStatements: persistedSnapshots,
          earliestMovementDate: parsed.refundedAt,
        });
        const targetPeriod = resolvePeriodForDate(parsed.refundedAt, windows);
        const affectedSt = (card.statements || []).find((s) => s.statementPeriod === targetPeriod);
        if (affectedSt && affectedSt.closedAt !== null && !affectedSt.needsReview) {
          affectedSt.needsReview = true;
          await this.creditCardRepository.saveStatement(affectedSt);
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          timezoneOffset,
          rateToBase: resolvedRateToBase,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
