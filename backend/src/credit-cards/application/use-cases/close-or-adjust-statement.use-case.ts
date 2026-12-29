import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  addMonthsToPeriod,
  CloseOrAdjustStatementRequest,
  CloseOrAdjustStatementRequestSchema,
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardClosingChargeItemDto,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { isControlAccount } from '../../../ledger/application/helpers/transaction-guards.helper';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  CreditCard,
  CreditCardInstallmentPlan,
  CreditCardStatement,
} from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { getOrCreateDefaultInterestExpenseAccount } from '../helpers/credit-card-interest-account.helper';
import { CreditCardReadService } from '../services/credit-card-read.service';

const PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

type ParsedCloseOrAdjust = ReturnType<typeof CloseOrAdjustStatementRequestSchema.parse>;

function validateClosingDateOrder(
  existingStatements: CreditCardStatement[],
  period: string,
  closingDate: string,
): void {
  for (const st of existingStatements) {
    if (!st.closedAt) continue;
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
export class CloseOrAdjustStatementUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly creditCardReadService: CreditCardReadService,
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
        'Debe seleccionar una cuenta contrapartida para el ajuste',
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
        'Para pago/transferencia debe seleccionar una cuenta de Caja o Banco',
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

  private async resolveInterestAccountId(
    userId: string,
    planInterestAccountId: string | null | undefined,
    getDefaultInterestAcc: () => Promise<Account>,
  ): Promise<string> {
    if (planInterestAccountId) {
      const explicitAcc = await this.accountRepository.findById(planInterestAccountId, userId);
      if (explicitAcc && explicitAcc.status === 'ACTIVE') {
        return explicitAcc.id!;
      }
    }
    return (await getDefaultInterestAcc()).id!;
  }

  private async postInstallmentInterest(params: {
    userId: string;
    card: CreditCard;
    plan: CreditCardInstallmentPlan;
    inst: NonNullable<CreditCardInstallmentPlan['installments']>[number];
    accountingDate: string;
    decimals: number;
    rateToBase: number;
    getDefaultInterestAcc: () => Promise<Account>;
  }): Promise<void> {
    const {
      userId,
      card,
      plan,
      inst,
      accountingDate,
      decimals,
      rateToBase,
      getDefaultInterestAcc,
    } = params;
    const instInterest = roundCreditCardMoney(Number(inst.interestAmount || 0), decimals);
    if (instInterest <= 0) return;

    const interestAccId = await this.resolveInterestAccountId(
      userId,
      plan.interestExpenseAccountId,
      getDefaultInterestAcc,
    );
    const amountBase = roundCreditCardMoney(instInterest * rateToBase, 4);
    const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
      accountingDate,
      description: `[Tarjeta] Interés cuota ${inst.installmentNumber}/${plan.installmentsCount} · ${plan.description}`,
      debitAccountId: interestAccId,
      creditAccountId: card.liabilityAccountId,
      amountBase,
      originModule: 'CREDIT_CARD',
      originEntityId: card.id,
    });
    inst.interestTransactionId = transaction.id!;
  }

  private async upsertStatementHeader(
    cardId: string,
    period: string,
    parsed: ParsedCloseOrAdjust,
    existingStatements: CreditCardStatement[],
    decimals: number,
  ): Promise<{
    statement: CreditCardStatement;
    wasClosedBefore: boolean;
    previousClosedTotal: number | null;
  }> {
    const existingStatement =
      existingStatements.find((st) => st.statementPeriod === period) || null;
    const wasClosedBefore = Boolean(existingStatement?.closedAt);
    const previousClosedTotal =
      existingStatement && existingStatement.lastClosedTotal !== null
        ? Number(existingStatement.lastClosedTotal)
        : null;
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
            closedAt: null,
            closedByCatchup: false,
            needsReview: false,
            lastClosedTotal: null,
          },
    );

    if (parsed.nextClosingDate || parsed.nextDueDate) {
      const nextPeriod = addMonthsToPeriod(period, 1);
      const nextStatement = existingStatements.find((st) => st.statementPeriod === nextPeriod);
      if (nextStatement && !nextStatement.closedAt) {
        if (parsed.nextClosingDate) nextStatement.closingDate = parsed.nextClosingDate;
        if (parsed.nextDueDate) nextStatement.dueDate = parsed.nextDueDate;
        await this.creditCardRepository.saveStatement(nextStatement);
      }
    }

    return { statement, wasClosedBefore, previousClosedTotal };
  }

  private async processPeriodInstallmentInterests(params: {
    userId: string;
    card: CreditCard;
    period: string;
    parsed: ParsedCloseOrAdjust;
    decimals: number;
    rateToBase: number;
    getDefaultInterestAcc: () => Promise<Account>;
  }): Promise<void> {
    const { userId, card, period, parsed, decimals, rateToBase, getDefaultInterestAcc } = params;
    const interestOverrideMap = new Map<string, number>();
    for (const ov of parsed.installmentInterestOverrides || []) {
      interestOverrideMap.set(ov.installmentId, roundCreditCardMoney(ov.interestAmount, decimals));
    }

    for (const plan of card.installmentPlans || []) {
      for (const inst of plan.installments || []) {
        if (inst.targetStatementPeriod !== period || inst.status !== 'SCHEDULED') continue;

        if (interestOverrideMap.has(inst.id)) {
          inst.interestAmount = interestOverrideMap.get(inst.id)!;
        }
        if (inst.interestTransactionId) {
          await this.systemAccountService.deleteTransactionWithBalances(
            userId,
            inst.interestTransactionId,
          );
          inst.interestTransactionId = null;
        }
        inst.absorbedByCatchup = false;

        await this.postInstallmentInterest({
          userId,
          card,
          plan,
          inst,
          accountingDate: parsed.closingDate,
          decimals,
          rateToBase,
          getDefaultInterestAcc,
        });
        await this.creditCardRepository.saveInstallments([inst]);
      }
    }
  }

  private async processClosingCharges(params: {
    userId: string;
    card: CreditCard;
    statement: CreditCardStatement;
    period: string;
    parsed: ParsedCloseOrAdjust;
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
          'Cada cargo del cierre debe asociarse a una cuenta de Gasto activa.',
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
          description: `[Tarjeta] Cargos de cierre · ${card.name} (${period})`,
          originModule: 'CREDIT_CARD',
          originEntityId: card.id,
          entries,
        });
        statement.closingChargesTransactionId = transaction.id!;
      }
    }
    return this.creditCardRepository.saveStatement(statement);
  }

  private async processCatchupPendingStatements(params: {
    userId: string;
    card: CreditCard;
    period: string;
    parsed: ParsedCloseOrAdjust;
    decimals: number;
    rateToBase: number;
    timezoneOffset?: number;
    getDefaultInterestAcc: () => Promise<Account>;
  }): Promise<CreditCardStatement[]> {
    const {
      userId,
      card,
      period,
      parsed,
      decimals,
      rateToBase,
      timezoneOffset,
      getDefaultInterestAcc,
    } = params;
    if (!parsed.catchUpOlderPending) return [];

    const preCatchupDetail = await this.creditCardReadService.getCardDetail(userId, card.id, {
      requestedPeriod: period,
      timezoneOffset,
      rateToBase,
    });
    const skippedPending = preCatchupDetail.cycles.filter(
      (c) => comparePeriods(c.period, period) < 0 && c.derivedStatus === 'PENDING_CLOSE',
    );
    const hasBankAdjustment = Boolean(parsed.balanceAdjustment);
    const catchupStatementEntities: CreditCardStatement[] = [];

    for (const skipped of skippedPending) {
      const existingOldSt = await this.creditCardRepository.findStatement(card.id, skipped.period);
      const savedOldSt = await this.creditCardRepository.saveStatement(
        existingOldSt
          ? {
              ...existingOldSt,
              closedAt: existingOldSt.closedAt ?? new Date(),
              closedByCatchup: true,
              needsReview: false,
              lastClosedTotal: skipped.totalStatement,
            }
          : {
              creditCardId: card.id,
              statementPeriod: skipped.period,
              closingDate: skipped.closingDate,
              dueDate: skipped.dueDate,
              nextClosingDate: null,
              nextDueDate: null,
              minimumPayment: null,
              closingChargesJson: [],
              closingChargesTransactionId: null,
              balanceAdjustmentMetaJson: null,
              balanceAdjustmentTransactionId: null,
              closedAt: new Date(),
              closedByCatchup: true,
              needsReview: false,
              lastClosedTotal: skipped.totalStatement,
            },
      );
      catchupStatementEntities.push(savedOldSt);

      await this.processCatchupInterestsForPeriod({
        userId,
        card,
        skippedPeriod: skipped.period,
        skippedClosingDate: skipped.closingDate,
        hasBankAdjustment,
        decimals,
        rateToBase,
        getDefaultInterestAcc,
      });
    }

    return catchupStatementEntities;
  }

  private async processCatchupInterestsForPeriod(params: {
    userId: string;
    card: CreditCard;
    skippedPeriod: string;
    skippedClosingDate: string;
    hasBankAdjustment: boolean;
    decimals: number;
    rateToBase: number;
    getDefaultInterestAcc: () => Promise<Account>;
  }): Promise<void> {
    const {
      userId,
      card,
      skippedPeriod,
      skippedClosingDate,
      hasBankAdjustment,
      decimals,
      rateToBase,
      getDefaultInterestAcc,
    } = params;
    for (const plan of card.installmentPlans || []) {
      for (const inst of plan.installments || []) {
        if (
          inst.targetStatementPeriod !== skippedPeriod ||
          inst.status !== 'SCHEDULED' ||
          inst.interestTransactionId
        ) {
          continue;
        }
        if (hasBankAdjustment) {
          inst.absorbedByCatchup = true;
        } else {
          inst.absorbedByCatchup = false;
          await this.postInstallmentInterest({
            userId,
            card,
            plan,
            inst,
            accountingDate: skippedClosingDate,
            decimals,
            rateToBase,
            getDefaultInterestAcc,
          });
        }
        await this.creditCardRepository.saveInstallments([inst]);
      }
    }
  }

  private async processBalanceAdjustment(params: {
    userId: string;
    card: CreditCard;
    statement: CreditCardStatement;
    period: string;
    parsed: ParsedCloseOrAdjust;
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
        description: `[Tarjeta] Ajuste de saldo al cierre · ${card.name} (${period})`,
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

  private async finalizeAndPropagateReview(params: {
    userId: string;
    card: CreditCard;
    statement: CreditCardStatement;
    period: string;
    catchupStatementEntities: CreditCardStatement[];
    wasClosedBefore: boolean;
    previousClosedTotal: number | null;
    rateToBase: number;
    timezoneOffset?: number;
  }): Promise<void> {
    const {
      userId,
      card,
      statement,
      period,
      catchupStatementEntities,
      wasClosedBefore,
      previousClosedTotal,
      rateToBase,
      timezoneOffset,
    } = params;
    const preFinalDetail = await this.creditCardReadService.getCardDetail(userId, card.id, {
      requestedPeriod: period,
      timezoneOffset,
      rateToBase,
    });
    const finalTotal = preFinalDetail.selectedCycle.totalStatement;

    statement.closedAt = new Date();
    statement.closedByCatchup = false;
    statement.needsReview = false;
    statement.lastClosedTotal = finalTotal;
    await this.creditCardRepository.saveStatement(statement);

    const updatedCatchups: CreditCardStatement[] = [];
    for (const catchupSt of catchupStatementEntities) {
      const refreshed = preFinalDetail.cycles.find((c) => c.period === catchupSt.statementPeriod);
      if (refreshed) {
        catchupSt.lastClosedTotal = refreshed.totalStatement;
        updatedCatchups.push(catchupSt);
      }
    }
    if (updatedCatchups.length > 0) {
      await this.creditCardRepository.saveStatements(updatedCatchups);
    }

    if (
      wasClosedBefore &&
      previousClosedTotal !== null &&
      Math.abs(finalTotal - previousClosedTotal) >= CREDIT_CARD_BALANCE_TOLERANCE
    ) {
      const laterClosed = await this.creditCardRepository.findStatementsByCard(card.id);
      const toFlag = laterClosed.filter(
        (st) =>
          st.closedAt !== null && comparePeriods(st.statementPeriod, period) > 0 && !st.needsReview,
      );
      if (toFlag.length > 0) {
        for (const st of toFlag) {
          st.needsReview = true;
        }
        await this.creditCardRepository.saveStatements(toFlag);
      }
    }
  }

  async execute(
    userId: string,
    cardId: string,
    period: string,
    dto: CloseOrAdjustStatementRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    if (!PERIOD_REGEX.test(period)) {
      throw new DomainValidationException('El período debe tener formato YYYY-MM');
    }
    const parsed = CloseOrAdjustStatementRequestSchema.parse(dto);

    return this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }
        if (card.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'No se pueden cerrar extractos de una tarjeta archivada.',
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        const existingStatements = card.statements || [];
        validateClosingDateOrder(existingStatements, period, parsed.closingDate);

        const header = await this.upsertStatementHeader(
          card.id,
          period,
          parsed,
          existingStatements,
          decimals,
        );

        let defaultInterestAcc: Account | null = null;
        const getDefaultInterestAcc = async (): Promise<Account> => {
          if (!defaultInterestAcc) {
            const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
            defaultInterestAcc = await getOrCreateDefaultInterestExpenseAccount(
              this.accountRepository,
              userId,
              userBaseCurrency.id,
            );
          }
          return defaultInterestAcc;
        };

        await this.processPeriodInstallmentInterests({
          userId,
          card,
          period,
          parsed,
          decimals,
          rateToBase,
          getDefaultInterestAcc,
        });

        let statement = await this.processClosingCharges({
          userId,
          card,
          statement: header.statement,
          period,
          parsed,
          decimals,
          rateToBase,
        });

        const catchupStatementEntities = await this.processCatchupPendingStatements({
          userId,
          card,
          period,
          parsed,
          decimals,
          rateToBase,
          timezoneOffset,
          getDefaultInterestAcc,
        });

        statement = await this.processBalanceAdjustment({
          userId,
          card,
          statement,
          period,
          parsed,
          decimals,
          rateToBase,
          timezoneOffset,
        });

        await this.finalizeAndPropagateReview({
          userId,
          card,
          statement,
          period,
          catchupStatementEntities,
          wasClosedBefore: header.wasClosedBefore,
          previousClosedTotal: header.previousClosedTotal,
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
