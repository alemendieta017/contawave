import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  addMonthsToPeriod,
  AdjustStatementRequest,
  AdjustStatementRequestSchema,
  buildCreditCardCycleWindows,
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardClosingChargeItemDto,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { isControlAccount } from '../../../ledger/application/helpers/transaction-guards.helper';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../../domain/calculators/credit-card-calculator';
import { CreditCard, CreditCardStatement } from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { buildCardPersistedSnapshots } from '../helpers/credit-card-statement-window.helper';
import { CreditCardDueInterestService } from '../services/credit-card-due-interest.service';
import { CreditCardReadService } from '../services/credit-card-read.service';

const PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

type ParsedAdjustStatement = ReturnType<typeof AdjustStatementRequestSchema.parse>;

function validateClosingDateOrder(
  card: CreditCard,
  existingStatements: CreditCardStatement[],
  period: string,
  closingDate: string,
  todayIso: string,
): void {
  const windows = buildCreditCardCycleWindows({
    openingDate: String(card.openingDate),
    defaultClosingDay: card.defaultClosingDay,
    defaultDueDay: card.defaultDueDay,
    todayIso,
    persistedStatements: buildCardPersistedSnapshots(existingStatements),
    latestRequiredPeriod: addMonthsToPeriod(period, 1),
  });
  const currentIdx = windows.findIndex((w) => w.period === period);
  if (currentIdx > 0 && closingDate <= windows[currentIdx - 1].closingDate) {
    const prev = windows[currentIdx - 1];
    throw new DomainValidationException(
      `La fecha de cierre (${closingDate}) debe ser posterior al cierre anterior (${prev.period}: ${prev.closingDate}).`,
    );
  }
  if (
    currentIdx >= 0 &&
    currentIdx < windows.length - 1 &&
    closingDate >= windows[currentIdx + 1].closingDate
  ) {
    const next = windows[currentIdx + 1];
    throw new DomainValidationException(
      `La fecha de cierre (${closingDate}) debe ser anterior al cierre siguiente (${next.period}: ${next.closingDate}).`,
    );
  }

  for (const st of existingStatements) {
    const cmp = comparePeriods(st.statementPeriod, period);
    if (cmp < 0 && closingDate <= String(st.closingDate)) {
      throw new DomainValidationException(
        `La fecha de cierre (${closingDate}) debe ser posterior al cierre anterior (${st.statementPeriod}: ${st.closingDate}).`,
      );
    }
    if (cmp > 0 && closingDate >= String(st.closingDate)) {
      throw new DomainValidationException(
        `La fecha de cierre (${closingDate}) debe ser anterior al cierre siguiente (${st.statementPeriod}: ${st.closingDate}).`,
      );
    }
  }
}

function buildClosingChargeEntries(
  normalizedCharges: CreditCardClosingChargeItemDto[],
  liabilityAccountId: string,
  rateToBase: number,
): Array<{ accountId: string; entryType: 'DEBIT' | 'CREDIT'; amountBase: number }> {
  const entries: Array<{ accountId: string; entryType: 'DEBIT' | 'CREDIT'; amountBase: number }> =
    [];
  let totalDebitBase = 0;
  let totalCreditBase = 0;

  for (const ch of normalizedCharges) {
    const lineBase = roundCreditCardMoney(Math.abs(ch.amount) * rateToBase, 4);
    if (lineBase <= 0) continue;
    if (ch.amount > 0) {
      entries.push({ accountId: ch.expenseAccountId, entryType: 'DEBIT', amountBase: lineBase });
      totalDebitBase += lineBase;
    } else {
      entries.push({ accountId: ch.expenseAccountId, entryType: 'CREDIT', amountBase: lineBase });
      totalCreditBase += lineBase;
    }
  }

  const netCardBase = roundCreditCardMoney(totalDebitBase - totalCreditBase, 4);
  if (Math.abs(netCardBase) >= CREDIT_CARD_BALANCE_TOLERANCE) {
    entries.push({
      accountId: liabilityAccountId,
      entryType: netCardBase > 0 ? 'CREDIT' : 'DEBIT',
      amountBase: Math.abs(netCardBase),
    });
  }
  return entries;
}

@Injectable()
export class AdjustStatementUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly creditCardReadService: CreditCardReadService,
    private readonly dueInterestService: CreditCardDueInterestService,
  ) {}

  private async resolveAdjustmentCounterpart(
    userId: string,
    counterpartType: CreditCardCounterpartType,
    counterpartAccountId?: string | null,
  ): Promise<{ id: string; name: string }> {
    if (counterpartType === 'CAPITAL_ADJUSTMENT') {
      return this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL');
    }
    if (!counterpartAccountId) {
      throw new DomainValidationException(
        'Debe seleccionar una cuenta contrapartida para el ajuste.',
      );
    }
    const account = await this.accountRepository.findById(counterpartAccountId, userId);
    if (!account || !account.id) {
      throw new EntityNotFoundException('Cuenta contrapartida no encontrada');
    }
    if (account.status !== 'ACTIVE' || isControlAccount(account)) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" no está disponible como contrapartida de ajuste.`,
      );
    }
    if (counterpartType === 'CASH_TRANSFER' && !account.isCashOrBank) {
      throw new DomainValidationException(
        'Para pago o transferencia debe seleccionar una cuenta de Caja o Banco.',
      );
    }
    if (
      counterpartType === 'CATEGORY' &&
      (account.isCashOrBank || (account.type !== 'EXPENSE' && account.type !== 'INCOME'))
    ) {
      throw new DomainValidationException(
        'Para cargo o descuento debe seleccionar una categoría de Gasto o Ingreso.',
      );
    }
    return { id: account.id, name: account.name };
  }

  private async upsertStatementHeader(
    cardId: string,
    period: string,
    parsed: ParsedAdjustStatement,
    existingStatements: CreditCardStatement[],
    decimals: number,
    todayIso: string,
  ): Promise<CreditCardStatement> {
    const existingStatement =
      existingStatements.find((st) => st.statementPeriod === period) || null;
    const minimumPayment =
      parsed.minimumPayment !== undefined && parsed.minimumPayment !== null
        ? roundCreditCardMoney(parsed.minimumPayment, decimals)
        : null;

    const statement = await this.creditCardRepository.saveStatement(
      existingStatement
        ? {
            ...existingStatement,
            closingDate: parsed.closingDate,
            dueDate: parsed.dueDate,
            nextClosingDate: parsed.nextClosingDate ?? null,
            nextDueDate: parsed.nextDueDate ?? null,
            minimumPayment,
          }
        : {
            creditCardId: cardId,
            statementPeriod: period,
            closingDate: parsed.closingDate,
            dueDate: parsed.dueDate,
            nextClosingDate: parsed.nextClosingDate ?? null,
            nextDueDate: parsed.nextDueDate ?? null,
            minimumPayment,
            closingChargesJson: [],
            closingChargesTransactionId: null,
            balanceAdjustmentMetaJson: null,
            balanceAdjustmentTransactionId: null,
          },
    );

    if (parsed.nextClosingDate || parsed.nextDueDate) {
      const nextPeriod = addMonthsToPeriod(period, 1);
      const nextStatement = existingStatements.find((st) => st.statementPeriod === nextPeriod);
      if (nextStatement && String(nextStatement.closingDate) >= todayIso) {
        if (parsed.nextClosingDate) nextStatement.closingDate = parsed.nextClosingDate;
        if (parsed.nextDueDate) nextStatement.dueDate = parsed.nextDueDate;
        await this.creditCardRepository.saveStatement(nextStatement);
      }
    }

    return statement;
  }

  private async processClosingCharges(params: {
    userId: string;
    card: CreditCard;
    statement: CreditCardStatement;
    period: string;
    parsed: ParsedAdjustStatement;
    decimals: number;
    rateToBase: number;
  }): Promise<CreditCardStatement> {
    const { userId, card, statement, period, parsed, decimals, rateToBase } = params;
    if (statement.closingChargesTransactionId) {
      await this.systemAccountService.deleteTransactionWithBalances(
        userId,
        statement.closingChargesTransactionId,
      );
      statement.closingChargesTransactionId = null;
    }

    const normalizedCharges: CreditCardClosingChargeItemDto[] = [];
    for (const rawCharge of parsed.closingCharges || []) {
      const roundedAmt = roundCreditCardMoney(rawCharge.amount, decimals);
      if (Math.abs(roundedAmt) < CREDIT_CARD_BALANCE_TOLERANCE) continue;

      const expAcc = await this.accountRepository.findById(rawCharge.expenseAccountId, userId);
      if (
        !expAcc ||
        !expAcc.id ||
        expAcc.status !== 'ACTIVE' ||
        expAcc.type !== 'EXPENSE' ||
        isControlAccount(expAcc)
      ) {
        throw new DomainValidationException(
          'Cada cargo del resumen debe asociarse a una categoría de Gasto activa.',
        );
      }
      normalizedCharges.push({
        id: rawCharge.id || randomUUID(),
        concept: rawCharge.concept.trim(),
        expenseAccountId: expAcc.id,
        expenseAccountName: expAcc.name,
        amount: roundedAmt,
      });
    }

    statement.closingChargesJson = normalizedCharges;
    if (normalizedCharges.length > 0) {
      const entries = buildClosingChargeEntries(
        normalizedCharges,
        card.liabilityAccountId,
        rateToBase,
      );
      if (entries.length >= 2) {
        const { transaction } = await this.systemAccountService.postMultiEntry(userId, {
          accountingDate: parsed.closingDate,
          description: `Cargos del resumen · ${card.name} (${period})`,
          originModule: 'CREDIT_CARD',
          originEntityId: card.id,
          entries,
        });
        statement.closingChargesTransactionId = transaction.id!;
      }
    }
    return this.creditCardRepository.saveStatement(statement);
  }

  private async processBalanceAdjustment(params: {
    userId: string;
    card: CreditCard;
    statement: CreditCardStatement;
    period: string;
    parsed: ParsedAdjustStatement;
    decimals: number;
    rateToBase: number;
    timezoneOffset?: number;
  }): Promise<CreditCardStatement> {
    const { userId, card, statement, period, parsed, decimals, rateToBase, timezoneOffset } =
      params;
    if (statement.balanceAdjustmentTransactionId) {
      await this.systemAccountService.deleteTransactionWithBalances(
        userId,
        statement.balanceAdjustmentTransactionId,
      );
      statement.balanceAdjustmentTransactionId = null;
    }
    statement.balanceAdjustmentMetaJson = null;
    const cleared = await this.creditCardRepository.saveStatement(statement);

    if (!parsed.balanceAdjustment) return cleared;

    const preAdjDetail = await this.creditCardReadService.getCardDetail(userId, card.id, {
      requestedPeriod: period,
      timezoneOffset,
      rateToBase,
    });
    const calculatedTotal = preAdjDetail.selectedCycle.totalStatement;
    const bankTotal = roundCreditCardMoney(parsed.balanceAdjustment.bankTotal, decimals);
    const delta = roundCreditCardMoney(bankTotal - calculatedTotal, decimals);

    const counterpartAcc = await this.resolveAdjustmentCounterpart(
      userId,
      parsed.balanceAdjustment.counterpartType,
      parsed.balanceAdjustment.counterpartAccountId,
    );

    cleared.balanceAdjustmentMetaJson = {
      bankTotal,
      calculatedTotal,
      delta,
      counterpartType: parsed.balanceAdjustment.counterpartType,
      counterpartAccountId: counterpartAcc.id,
      counterpartAccountName: counterpartAcc.name,
    };

    if (Math.abs(delta) >= CREDIT_CARD_BALANCE_TOLERANCE) {
      const amountBase = roundCreditCardMoney(Math.abs(delta) * rateToBase, 4);
      const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
        accountingDate: parsed.closingDate,
        description: `Ajuste de saldo del resumen · ${card.name} (${period})`,
        debitAccountId: delta > 0 ? counterpartAcc.id : card.liabilityAccountId,
        creditAccountId: delta > 0 ? card.liabilityAccountId : counterpartAcc.id,
        amountBase,
        originModule: 'CREDIT_CARD',
        originEntityId: card.id,
      });
      cleared.balanceAdjustmentTransactionId = transaction.id!;
    }
    return this.creditCardRepository.saveStatement(cleared);
  }

  async execute(
    userId: string,
    cardId: string,
    period: string,
    dto: AdjustStatementRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    if (!PERIOD_REGEX.test(period)) {
      throw new DomainValidationException('El período debe tener formato YYYY-MM');
    }
    const parsed = AdjustStatementRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    return this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }
        if (card.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'No se pueden ajustar resúmenes de una tarjeta archivada.',
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        const existingStatements = card.statements || [];
        validateClosingDateOrder(card, existingStatements, period, parsed.closingDate, todayIso);

        // 1. Save statement dates and minimum payment
        const headerStatement = await this.upsertStatementHeader(
          card.id,
          period,
          parsed,
          existingStatements,
          decimals,
          todayIso,
        );

        // 2. Materialize any installment interests that became due (closingDate <= todayIso)
        const cardAfterHeader = await this.creditCardRepository.findById(card.id, userId);
        if (cardAfterHeader) {
          await this.dueInterestService.materializeDueInterestsForCardInCurrentTx({
            userId,
            card: cardAfterHeader,
            todayIso,
            rateToBase,
          });
        }

        // 3. Replace bank closing charges and optional balance adjustment
        const afterCharges = await this.processClosingCharges({
          userId,
          card,
          statement: headerStatement,
          period,
          parsed,
          decimals,
          rateToBase,
        });

        await this.processBalanceAdjustment({
          userId,
          card,
          statement: afterCharges,
          period,
          parsed,
          decimals,
          rateToBase,
          timezoneOffset,
        });

        return this.creditCardReadService.getCardDetail(userId, card.id, {
          requestedPeriod: period,
          timezoneOffset,
          rateToBase,
        });
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
