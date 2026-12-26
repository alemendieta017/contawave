import { Injectable } from '@nestjs/common';
import {
  buildCreditCardCycleWindows,
  CreditCardDetailResponse,
  PersistedStatementSnapshot,
  RecordCreditCardPaymentRequest,
  RecordCreditCardPaymentRequestSchema,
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
export class RecordCreditCardPaymentUseCase {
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
    dto: RecordCreditCardPaymentRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = RecordCreditCardPaymentRequestSchema.parse(dto);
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
            'No se pueden registrar pagos en una tarjeta archivada.',
          );
        }

        const cashAccount = await this.accountRepository.findById(parsed.cashAccountId, userId);
        if (!cashAccount || !cashAccount.id) {
          throw new EntityNotFoundException('Cuenta bancaria o de efectivo no encontrada');
        }
        if (cashAccount.status === 'INACTIVE') {
          throw new DomainValidationException(`La cuenta "${cashAccount.name}" está inactiva`);
        }
        if (!cashAccount.isCashOrBank || isControlAccount(cashAccount)) {
          throw new DomainValidationException(
            `La cuenta "${cashAccount.name}" debe ser una cuenta líquida (efectivo o banco).`,
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        resolvedRateToBase = rateToBase;
        const nativeAmount = roundCreditCardMoney(parsed.amount, decimals);
        const amountBase = roundCreditCardMoney(nativeAmount * rateToBase, 4);

        const description =
          parsed.description?.trim() || `Pago tarjeta ${card.name} (${cashAccount.name})`;

        await this.systemAccountService.postDoubleEntry(userId, {
          accountingDate: parsed.paidAt,
          description,
          debitAccountId: card.liabilityAccountId,
          creditAccountId: cashAccount.id,
          amountBase,
          originModule: 'MANUAL',
          originEntityId: null,
        });

        // If payment lands in an already-closed statement, mark needsReview = true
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
          earliestMovementDate: parsed.paidAt,
        });
        const targetPeriod = resolvePeriodForDate(parsed.paidAt, windows);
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
