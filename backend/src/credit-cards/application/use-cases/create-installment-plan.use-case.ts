import { Injectable } from '@nestjs/common';
import {
  addMonthsToPeriod,
  buildCreditCardCycleWindows,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreateCreditCardInstallmentPlanRequest,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreditCardDetailResponse,
  resolvePeriodForDate,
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
import { distributeInstallmentPrincipals } from '../../domain/calculators/credit-card-calculator';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import {
  assertInstallmentCapitalMatchesTotal,
  resolveInterestExpenseAccountId,
  validateAscendingUniqueInstallmentPeriods,
} from '../helpers/credit-card-installment.helper';
import {
  computeOpeningBalanceRemaining,
  isUntouchedOnboardingStatement,
} from '../../domain/calculators/credit-card-statement-calculator';
import { CreditCard } from '../../domain/models/credit-card.model';
import { CreditCardReadService } from '../services/credit-card-read.service';

type ParsedCreatePlan = ReturnType<typeof CreateCreditCardInstallmentPlanRequestSchema.parse>;

interface PreparedInstallmentRow {
  installmentNumber: number;
  targetStatementPeriod: string;
  principalAmount: number;
  interestAmount: number;
}

function buildPreparedInstallmentRows(
  parsed: ParsedCreatePlan,
  totalCapital: number,
  decimals: number,
): PreparedInstallmentRow[] {
  if (parsed.installments && parsed.installments.length > 0) {
    const explicit = parsed.installments;
    validateAscendingUniqueInstallmentPeriods(explicit);
    assertInstallmentCapitalMatchesTotal(explicit, totalCapital, decimals);
    return explicit.map((r, idx) => ({
      installmentNumber: parsed.startInstallmentNumber + idx,
      targetStatementPeriod: r.targetStatementPeriod,
      principalAmount: roundCreditCardMoney(r.principalAmount, decimals),
      interestAmount: roundCreditCardMoney(r.interestAmount ?? 0, decimals),
    }));
  }

  const remainingCount = parsed.installmentsCount - parsed.startInstallmentNumber + 1;
  if (remainingCount < 1) {
    throw new DomainValidationException('La cantidad de cuotas restantes debe ser al menos 1.');
  }
  if (parsed.withInterest && parsed.interestInputMode === 'TOTAL_INSTALLMENT_AMOUNT') {
    if (parsed.totalInstallmentAmount === undefined) {
      throw new DomainValidationException('Debe indicar el monto de cada cuota.');
    }
    const avgPrincipal = totalCapital / remainingCount;
    if (parsed.totalInstallmentAmount + CREDIT_CARD_BALANCE_TOLERANCE < avgPrincipal) {
      throw new DomainValidationException(
        'El monto de cuota con interés no puede ser menor al capital por cuota.',
      );
    }
  }

  const principals = distributeInstallmentPrincipals(totalCapital, remainingCount, decimals);
  return Array.from({ length: remainingCount }, (_, idx) => {
    const principalAmount = principals[idx];
    const interestAmount = computeInstallmentInterest(parsed, principalAmount, decimals);
    return {
      installmentNumber: parsed.startInstallmentNumber + idx,
      targetStatementPeriod: addMonthsToPeriod(parsed.firstStatementPeriod, idx),
      principalAmount,
      interestAmount,
    };
  });
}

function computeInstallmentInterest(
  parsed: ParsedCreatePlan,
  principalAmount: number,
  decimals: number,
): number {
  if (!parsed.withInterest) return 0;
  if (
    parsed.interestInputMode === 'TOTAL_INSTALLMENT_AMOUNT' &&
    parsed.totalInstallmentAmount !== undefined
  ) {
    return Math.max(
      0,
      roundCreditCardMoney(parsed.totalInstallmentAmount - principalAmount, decimals),
    );
  }
  return roundCreditCardMoney(parsed.interestAmountPerInstallment ?? 0, decimals);
}

@Injectable()
export class CreateInstallmentPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly creditCardReadService: CreditCardReadService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    dto: CreateCreditCardInstallmentPlanRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = CreateCreditCardInstallmentPlanRequestSchema.parse(dto);
    let resolvedRateToBase = 1;

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }
        if (card.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'No se pueden registrar cuotas en una tarjeta archivada.',
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        resolvedRateToBase = rateToBase;

        const totalCapital = roundCreditCardMoney(parsed.totalCapital, decimals);
        const preparedRows = buildPreparedInstallmentRows(parsed, totalCapital, decimals);
        const effectiveWithInterest =
          Boolean(parsed.withInterest) || preparedRows.some((r) => r.interestAmount > 0);
        const categoryAccount = await this.resolveCategoryAccount(userId, parsed);
        const interestExpenseAccountId = effectiveWithInterest
          ? await resolveInterestExpenseAccountId({
              accountRepository: this.accountRepository,
              userCurrencyService: this.userCurrencyService,
              userId,
              requestedAccountId: parsed.interestExpenseAccountId,
              requireAccount: true,
            })
          : null;

        let purchaseAccountingDate = parsed.purchaseDate;
        let purchaseAmountBase = roundCreditCardMoney(totalCapital * rateToBase, 4);
        let purchaseEntryOverrides:
          | {
              debit?: { amount: number; rateAtDate: number };
              credit?: { amount: number; rateAtDate: number };
            }
          | undefined;
        let purchaseCounterpartId = categoryAccount.id!;
        let closedReclassPeriod: string | null = null;

        if (parsed.isPreexisting && parsed.reclassifyFromOpeningBalance) {
          const reclass = await this.reclassifyFromOpeningBalance({
            userId,
            card,
            categoryAccountId: categoryAccount.id!,
            preparedRows,
            totalCapital,
            decimals,
            rateToBase,
          });
          purchaseAccountingDate = reclass.purchaseAccountingDate;
          purchaseAmountBase = reclass.purchaseAmountBase;
          purchaseEntryOverrides = reclass.purchaseEntryOverrides;
          purchaseCounterpartId = reclass.purchaseCounterpartId;
          closedReclassPeriod = reclass.closedReclassPeriod;
        }

        const effectiveInstallmentsCount = Math.max(
          parsed.installmentsCount,
          parsed.startInstallmentNumber + preparedRows.length - 1,
        );

        const { transaction: purchaseTx } = await this.systemAccountService.postDoubleEntry(
          userId,
          {
            accountingDate: purchaseAccountingDate,
            description: parsed.isPreexisting
              ? `[Tarjeta] Cuotas vigentes · ${parsed.description.trim()}`
              : `[Tarjeta] Compra en ${effectiveInstallmentsCount} cuotas · ${parsed.description.trim()}`,
            debitAccountId: purchaseCounterpartId,
            creditAccountId: card.liabilityAccountId,
            amountBase: purchaseAmountBase,
            originModule: 'CREDIT_CARD',
            originEntityId: card.id,
            entryOverrides: purchaseEntryOverrides,
          },
        );

        const savedPlan = await this.creditCardRepository.saveInstallmentPlan({
          creditCardId: card.id,
          purchaseTransactionId: purchaseTx.id!,
          description: parsed.description.trim(),
          categoryAccountId: purchaseCounterpartId,
          interestExpenseAccountId,
          purchaseDate: purchaseAccountingDate,
          totalCapital,
          startInstallmentNumber: parsed.startInstallmentNumber,
          installmentsCount: effectiveInstallmentsCount,
          withInterest: effectiveWithInterest,
          isPreexisting: Boolean(parsed.isPreexisting),
          status: 'ACTIVE',
          terminatedAtDate: null,
          terminatedStatementPeriod: null,
          acceleratedCapitalAmount: null,
          refundedBilledCapital: null,
          decayFeeTransactionId: null,
          refundTransactionId: null,
          terminationSnapshotJson: null,
        });

        await this.creditCardRepository.saveInstallments(
          preparedRows.map((row) => ({
            planId: savedPlan.id,
            installmentNumber: row.installmentNumber,
            targetStatementPeriod: row.targetStatementPeriod,
            principalAmount: row.principalAmount,
            interestAmount: effectiveWithInterest ? row.interestAmount : 0,
            interestTransactionId: null,
            absorbedByCatchup: Boolean(
              parsed.reclassifyFromOpeningBalance &&
              closedReclassPeriod &&
              row.targetStatementPeriod === closedReclassPeriod,
            ),
            status: 'SCHEDULED' as const,
          })),
        );

        if (!parsed.reclassifyFromOpeningBalance && preparedRows.length > 0) {
          await this.flagAffectedClosedStatements(
            card.id,
            preparedRows.map((r) => r.targetStatementPeriod),
          );
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        this.creditCardReadService.getCardDetail(userId, cardId, {
          timezoneOffset,
          rateToBase: resolvedRateToBase,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }

  private async resolveCategoryAccount(
    userId: string,
    parsed: ParsedCreatePlan,
  ): Promise<Pick<Account, 'id' | 'name'>> {
    if (parsed.isPreexisting && !parsed.categoryAccountId) {
      return this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL');
    }
    const found = await this.accountRepository.findById(parsed.categoryAccountId!, userId);
    if (!found) {
      throw new EntityNotFoundException('Categoría contable no encontrada');
    }
    if (found.status === 'INACTIVE') {
      throw new DomainValidationException(`La cuenta "${found.name}" está inactiva`);
    }
    if (found.isCashOrBank || isControlAccount(found)) {
      throw new DomainValidationException(
        `La cuenta "${found.name}" debe ser una categoría o cuenta no líquida.`,
      );
    }
    if (!parsed.isPreexisting && found.type !== 'EXPENSE' && found.type !== 'ASSET') {
      throw new DomainValidationException(
        `La cuenta "${found.name}" debe ser una categoría de Gasto o Activo.`,
      );
    }
    return found;
  }

  private async reclassifyFromOpeningBalance(params: {
    userId: string;
    card: CreditCard;
    categoryAccountId: string;
    preparedRows: PreparedInstallmentRow[];
    totalCapital: number;
    decimals: number;
    rateToBase: number;
  }): Promise<{
    purchaseAccountingDate: string;
    purchaseAmountBase: number;
    purchaseEntryOverrides: { credit: { amount: number; rateAtDate: number } };
    purchaseCounterpartId: string;
    closedReclassPeriod: string | null;
  }> {
    const { userId, card, categoryAccountId, preparedRows, totalCapital, decimals, rateToBase } =
      params;
    if (!card.openingTransactionId) {
      throw new DomainValidationException(
        'Esta tarjeta no tiene saldo inicial disponible para detallar.',
      );
    }

    const originalOpeningTx = await this.creditCardRepository.findTransactionById(
      card.openingTransactionId,
      userId,
    );
    if (!originalOpeningTx) {
      throw new DomainValidationException(
        'No se encontró el asiento de saldo inicial para reclasificar.',
      );
    }

    const liabEntries = (originalOpeningTx.entries || []).filter(
      (e) => e.accountId === card.liabilityAccountId,
    );
    const counterpartEntry = (originalOpeningTx.entries || []).find(
      (e) => e.accountId !== card.liabilityAccountId,
    );
    const openingBalanceRemaining = computeOpeningBalanceRemaining(
      card,
      new Map([[originalOpeningTx.id, originalOpeningTx]]),
      decimals,
    );

    if (totalCapital > openingBalanceRemaining + CREDIT_CARD_BALANCE_TOLERANCE) {
      throw new DomainValidationException(
        'El capital de las cuotas supera el saldo inicial disponible para detallar.',
      );
    }

    const originalOpeningBase = roundCreditCardMoney(
      liabEntries.reduce(
        (s, e) =>
          s +
          (e.entryType === 'CREDIT'
            ? Number(e.amountBase ?? e.amount * rateToBase)
            : -Number(e.amountBase ?? e.amount * rateToBase)),
        0,
      ),
      4,
    );
    const historicalRate =
      openingBalanceRemaining > 0
        ? originalOpeningBase / openingBalanceRemaining
        : Number(liabEntries[0]?.rateAtDate || rateToBase || 1);
    const originalAccountingDate = String(originalOpeningTx.accountingDate);
    const openingCounterpartId = counterpartEntry?.accountId || categoryAccountId;

    const newOpeningNative = roundCreditCardMoney(
      Math.max(0, openingBalanceRemaining - totalCapital),
      decimals,
    );
    const purchaseAmountBase =
      newOpeningNative < CREDIT_CARD_BALANCE_TOLERANCE
        ? originalOpeningBase
        : roundCreditCardMoney(totalCapital * historicalRate, 4);
    const newOpeningBase = roundCreditCardMoney(
      Math.max(0, originalOpeningBase - purchaseAmountBase),
      4,
    );

    const existingOverride = await this.creditCardRepository.findCycleOverride(
      card.id,
      card.openingTransactionId,
    );
    const windows = buildCreditCardCycleWindows({
      openingDate: String(card.openingDate),
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      todayIso: originalAccountingDate,
      persistedStatements: (card.statements || []).map((st) => ({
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
      })),
    });
    const openingPeriod =
      existingOverride?.targetStatementPeriod ||
      resolvePeriodForDate(originalAccountingDate, windows);
    const openingSt = await this.creditCardRepository.findStatement(card.id, openingPeriod);
    const closedReclassPeriod = openingSt?.closedAt ? openingPeriod : null;

    await this.systemAccountService.deleteTransactionWithBalances(
      userId,
      card.openingTransactionId,
    );
    if (existingOverride) {
      await this.creditCardRepository.deleteCycleOverride(existingOverride.id);
    }

    const isOpeningStUntouched = openingSt
      ? isUntouchedOnboardingStatement(openingSt, card, openingPeriod, card.installmentPlans || [])
      : false;
    const reclassifiedInOpeningPeriod = roundCreditCardMoney(
      preparedRows
        .filter((r) => r.targetStatementPeriod === openingPeriod)
        .reduce((s, r) => s + r.principalAmount, 0),
      decimals,
    );
    const existingInOpeningPeriod = roundCreditCardMoney(
      (card.installmentPlans || []).reduce(
        (sum, p) =>
          sum +
          (p.installments || [])
            .filter((i) => i.targetStatementPeriod === openingPeriod && i.status === 'SCHEDULED')
            .reduce((is, i) => is + Number(i.principalAmount || 0), 0),
        0,
      ),
      decimals,
    );

    if (newOpeningNative >= CREDIT_CARD_BALANCE_TOLERANCE) {
      await this.replacePartialOpeningTransaction({
        userId,
        card,
        originalAccountingDate,
        openingCounterpartId,
        newOpeningBase,
        newOpeningNative,
        historicalRate,
        existingOverrideTarget: existingOverride?.targetStatementPeriod ?? null,
        openingSt,
        isOpeningStUntouched,
        reclassifiedInOpeningPeriod,
        existingInOpeningPeriod,
        decimals,
      });
    } else {
      await this.clearExhaustedOpeningTransaction({
        userId,
        card,
        openingPeriod,
        windows,
        openingSt,
        isOpeningStUntouched,
        reclassifiedInOpeningPeriod,
        existingInOpeningPeriod,
        decimals,
      });
    }

    return {
      purchaseAccountingDate: originalAccountingDate,
      purchaseAmountBase,
      purchaseEntryOverrides: { credit: { amount: totalCapital, rateAtDate: historicalRate } },
      purchaseCounterpartId: openingCounterpartId,
      closedReclassPeriod,
    };
  }

  private async replacePartialOpeningTransaction(params: {
    userId: string;
    card: CreditCard;
    originalAccountingDate: string;
    openingCounterpartId: string;
    newOpeningBase: number;
    newOpeningNative: number;
    historicalRate: number;
    existingOverrideTarget: string | null;
    openingSt: Awaited<ReturnType<CreditCardRepository['findStatement']>>;
    isOpeningStUntouched: boolean;
    reclassifiedInOpeningPeriod: number;
    existingInOpeningPeriod: number;
    decimals: number;
  }): Promise<void> {
    const {
      userId,
      card,
      originalAccountingDate,
      openingCounterpartId,
      newOpeningBase,
      newOpeningNative,
      historicalRate,
      existingOverrideTarget,
      openingSt,
      isOpeningStUntouched,
      reclassifiedInOpeningPeriod,
      existingInOpeningPeriod,
      decimals,
    } = params;

    const { transaction: newOpeningTx } = await this.systemAccountService.postDoubleEntry(userId, {
      accountingDate: originalAccountingDate,
      description: `[Tarjeta] Saldo inicial · ${card.name}`,
      debitAccountId: openingCounterpartId,
      creditAccountId: card.liabilityAccountId,
      amountBase: newOpeningBase,
      originModule: 'CREDIT_CARD',
      originEntityId: card.id,
      entryOverrides: {
        credit: { amount: newOpeningNative, rateAtDate: historicalRate },
      },
    });
    card.openingTransactionId = newOpeningTx.id!;
    await this.saveCardSnapshot(card, newOpeningTx.id!);

    if (existingOverrideTarget) {
      await this.creditCardRepository.saveCycleOverride({
        creditCardId: card.id,
        transactionId: newOpeningTx.id!,
        targetStatementPeriod: existingOverrideTarget,
      });
    }
    if (openingSt && openingSt.closedAt !== null) {
      if (isOpeningStUntouched) {
        openingSt.lastClosedTotal = roundCreditCardMoney(
          newOpeningNative + reclassifiedInOpeningPeriod + existingInOpeningPeriod,
          decimals,
        );
      } else {
        openingSt.needsReview = true;
      }
      await this.creditCardRepository.saveStatement(openingSt);
    }
  }

  private async clearExhaustedOpeningTransaction(params: {
    userId: string;
    card: CreditCard;
    openingPeriod: string;
    windows: ReturnType<typeof buildCreditCardCycleWindows>;
    openingSt: Awaited<ReturnType<CreditCardRepository['findStatement']>>;
    isOpeningStUntouched: boolean;
    reclassifiedInOpeningPeriod: number;
    existingInOpeningPeriod: number;
    decimals: number;
  }): Promise<void> {
    const {
      userId,
      card,
      openingPeriod,
      windows,
      openingSt,
      isOpeningStUntouched,
      reclassifiedInOpeningPeriod,
      existingInOpeningPeriod,
      decimals,
    } = params;

    card.openingTransactionId = null;
    await this.saveCardSnapshot(card, null);

    if (!openingSt || openingSt.closedAt === null) return;

    if (!isOpeningStUntouched) {
      openingSt.needsReview = true;
      await this.creditCardRepository.saveStatement(openingSt);
      return;
    }

    if (
      reclassifiedInOpeningPeriod > CREDIT_CARD_BALANCE_TOLERANCE ||
      existingInOpeningPeriod > CREDIT_CARD_BALANCE_TOLERANCE
    ) {
      openingSt.lastClosedTotal = roundCreditCardMoney(
        reclassifiedInOpeningPeriod + existingInOpeningPeriod,
        decimals,
      );
      await this.creditCardRepository.saveStatement(openingSt);
      return;
    }

    const allCardTxs = await this.creditCardRepository.loadCardTransactions(
      userId,
      card.liabilityAccountId,
    );
    const overrides = await this.creditCardRepository.loadCycleOverridesForCard(card.id);
    const hasOtherTx = allCardTxs.some((t) => {
      const effectivePeriod =
        overrides.get(t.id) || resolvePeriodForDate(String(t.accountingDate), windows);
      return effectivePeriod === openingPeriod;
    });
    if (!hasOtherTx) {
      await this.creditCardRepository.deleteStatement(openingSt.id);
    } else {
      openingSt.needsReview = true;
      await this.creditCardRepository.saveStatement(openingSt);
    }
  }

  private saveCardSnapshot(card: CreditCard, openingTransactionId: string | null) {
    return this.creditCardRepository.saveCard({
      id: card.id,
      userId: card.userId,
      name: card.name,
      currencyId: card.currencyId,
      liabilityAccountId: card.liabilityAccountId,
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      creditLimit: card.creditLimit,
      openingDate: card.openingDate,
      openingTransactionId,
      status: card.status,
    });
  }

  private async flagAffectedClosedStatements(
    cardId: string,
    targetPeriods: string[],
  ): Promise<void> {
    const affectedClosed = await this.creditCardRepository.findStatementsByPeriods(
      cardId,
      Array.from(new Set(targetPeriods)),
    );
    const toFlag = (affectedClosed || []).filter((st) => st.closedAt !== null && !st.needsReview);
    if (toFlag.length > 0) {
      for (const st of toFlag) {
        st.needsReview = true;
      }
      await this.creditCardRepository.saveStatements(toFlag);
    }
  }
}
