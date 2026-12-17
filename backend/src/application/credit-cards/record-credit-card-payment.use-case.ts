import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  buildCreditCardCycleWindows,
  CreditCardDetailResponse,
  PersistedStatementSnapshot,
  RecordCreditCardPaymentRequest,
  RecordCreditCardPaymentRequestSchema,
  resolvePeriodForDate,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { isControlAccount } from '../ledger/transaction-guards';
import { resolveTodayIso } from '../../domain/credit-cards/credit-card-calculator';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class RecordCreditCardPaymentUseCase {
  constructor(
    private readonly dataSource: DataSource,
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

    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['currency', 'statements'],
      });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }
      if (card.status !== 'ACTIVE') {
        throw new BadRequestException('No se pueden registrar pagos en una tarjeta archivada.');
      }

      const cashAccount = await em.findOne(AccountEntity, {
        where: { id: parsed.cashAccountId, userId },
      });
      if (!cashAccount) {
        throw new NotFoundException('Cuenta bancaria o de efectivo no encontrada');
      }
      if (cashAccount.status === 'INACTIVE') {
        throw new BadRequestException(`La cuenta "${cashAccount.name}" está inactiva`);
      }
      if (!cashAccount.isCashOrBank || isControlAccount(cashAccount)) {
        throw new BadRequestException(
          `La cuenta "${cashAccount.name}" debe ser una cuenta líquida (efectivo o banco).`,
        );
      }

      const decimals = card.currency?.decimalPlaces ?? 0;
      const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId, em);
      resolvedRateToBase = rateToBase;
      const nativeAmount = roundCreditCardMoney(parsed.amount, decimals);
      const amountBase = roundCreditCardMoney(nativeAmount * rateToBase, 4);

      const description =
        parsed.description?.trim() || `Pago tarjeta ${card.name} (${cashAccount.name})`;

      await this.systemAccountService.postDoubleEntry(em, userId, {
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
        await em.save(CreditCardStatementEntity, affectedSt);
      }
    });

    return this.dataSource.transaction('READ COMMITTED', async (em) =>
      buildCreditCardDetail(em, userId, cardId, {
        timezoneOffset,
        rateToBase: resolvedRateToBase,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
