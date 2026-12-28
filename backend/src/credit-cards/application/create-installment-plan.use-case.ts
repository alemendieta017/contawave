import { Injectable } from '@nestjs/common';
import {
  addMonthsToPeriod,
  buildCreditCardCycleWindows,
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreateCreditCardInstallmentPlanRequest,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreditCardDetailResponse,
  resolvePeriodForDate,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { Account } from '../../accounts/domain/account.model';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { isControlAccount } from '../../ledger/application/transaction-guards';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { distributeInstallmentPrincipals } from '../domain/credit-card-calculator';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { getOrCreateDefaultInterestExpenseAccount } from './credit-card-interest-account.helper';
import { buildCreditCardDetail, isUntouchedOnboardingStatement } from './credit-card-mapper';

@Injectable()
export class CreateInstallmentPlanUseCase {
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

        const hasExplicitRows = Boolean(parsed.installments && parsed.installments.length > 0);
        const totalCapital = roundCreditCardMoney(parsed.totalCapital, decimals);

        let preparedRows: Array<{
          installmentNumber: number;
          targetStatementPeriod: string;
          principalAmount: number;
          interestAmount: number;
        }>;

        if (hasExplicitRows) {
          const explicit = parsed.installments!;
          const seenPeriods = new Set<string>();
          for (let i = 0; i < explicit.length; i++) {
            const row = explicit[i];
            if (seenPeriods.has(row.targetStatementPeriod)) {
              throw new DomainValidationException(
                'Cada cuota debe tener un período de extracto único.',
              );
            }
            if (
              i > 0 &&
              comparePeriods(row.targetStatementPeriod, explicit[i - 1].targetStatementPeriod) <= 0
            ) {
              throw new DomainValidationException(
                'Los períodos de las cuotas deben estar en orden ascendente.',
              );
            }
            seenPeriods.add(row.targetStatementPeriod);
          }

          const rowsCapitalSum = roundCreditCardMoney(
            explicit.reduce((s, r) => s + roundCreditCardMoney(r.principalAmount, decimals), 0),
            decimals,
          );
          if (Math.abs(rowsCapitalSum - totalCapital) >= CREDIT_CARD_BALANCE_TOLERANCE) {
            throw new DomainValidationException(
              'La suma de capital de las cuotas debe coincidir con el capital total del plan.',
            );
          }

          preparedRows = explicit.map((r, idx) => ({
            installmentNumber: parsed.startInstallmentNumber + idx,
            targetStatementPeriod: r.targetStatementPeriod,
            principalAmount: roundCreditCardMoney(r.principalAmount, decimals),
            interestAmount: roundCreditCardMoney(r.interestAmount ?? 0, decimals),
          }));
        } else {
          const remainingCount = parsed.installmentsCount - parsed.startInstallmentNumber + 1;
          if (remainingCount < 1) {
            throw new DomainValidationException(
              'La cantidad de cuotas restantes debe ser al menos 1.',
            );
          }

          const principals = distributeInstallmentPrincipals(
            totalCapital,
            remainingCount,
            decimals,
          );

          if (parsed.withInterest && parsed.interestInputMode === 'TOTAL_INSTALLMENT_AMOUNT') {
            if (parsed.totalInstallmentAmount === undefined) {
              throw new DomainValidationException('Debe indicar el monto de cada cuota.');
            }
            const avgPrincipal = totalCapital / remainingCount;
            if (parsed.totalInstallmentAmount + 0.0001 < avgPrincipal) {
              throw new DomainValidationException(
                'El monto de cuota con interés no puede ser menor al capital por cuota.',
              );
            }
          }

          preparedRows = Array.from({ length: remainingCount }, (_, idx) => {
            const principalAmount = principals[idx];
            let interestAmount = 0;
            if (parsed.withInterest) {
              if (
                parsed.interestInputMode === 'TOTAL_INSTALLMENT_AMOUNT' &&
                parsed.totalInstallmentAmount !== undefined
              ) {
                interestAmount = Math.max(
                  0,
                  roundCreditCardMoney(parsed.totalInstallmentAmount - principalAmount, decimals),
                );
              } else {
                interestAmount = roundCreditCardMoney(
                  parsed.interestAmountPerInstallment ?? 0,
                  decimals,
                );
              }
            }
            return {
              installmentNumber: parsed.startInstallmentNumber + idx,
              targetStatementPeriod: addMonthsToPeriod(parsed.firstStatementPeriod, idx),
              principalAmount,
              interestAmount,
            };
          });
        }

        const effectiveWithInterest =
          Boolean(parsed.withInterest) || preparedRows.some((r) => r.interestAmount > 0);

        let categoryAccount: Pick<Account, 'id' | 'name'>;
        if (parsed.isPreexisting && !parsed.categoryAccountId) {
          categoryAccount = await this.systemAccountService.getOrCreateSystemAccount(
            userId,
            'CAPITAL',
          );
        } else {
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
          categoryAccount = found;
        }

        let interestExpenseAccountId: string | null = null;
        if (effectiveWithInterest) {
          if (parsed.interestExpenseAccountId) {
            const intAcc = await this.accountRepository.findById(
              parsed.interestExpenseAccountId,
              userId,
            );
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
          } else {
            const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
            const defaultInt = await getOrCreateDefaultInterestExpenseAccount(
              this.accountRepository,
              userId,
              userBaseCurrency.id,
            );
            interestExpenseAccountId = defaultInt.id!;
          }
        }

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

        // Atomic reclassification from opening balance (preserves original date & historical FX rate)
        if (parsed.isPreexisting && parsed.reclassifyFromOpeningBalance) {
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

          const openingBalanceRemaining = roundCreditCardMoney(
            liabEntries.reduce(
              (s, e) => s + (e.entryType === 'CREDIT' ? Number(e.amount) : -Number(e.amount)),
              0,
            ),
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
          const openingCounterpartId = counterpartEntry?.accountId || categoryAccount.id!;

          const newOpeningNative = roundCreditCardMoney(
            Math.max(0, openingBalanceRemaining - totalCapital),
            decimals,
          );
          purchaseAmountBase =
            newOpeningNative < CREDIT_CARD_BALANCE_TOLERANCE
              ? originalOpeningBase
              : roundCreditCardMoney(totalCapital * historicalRate, 4);
          const newOpeningBase = roundCreditCardMoney(
            Math.max(0, originalOpeningBase - purchaseAmountBase),
            4,
          );

          purchaseAccountingDate = originalAccountingDate;
          purchaseCounterpartId = openingCounterpartId;
          purchaseEntryOverrides = {
            credit: { amount: totalCapital, rateAtDate: historicalRate },
          };

          const existingOverride = await this.creditCardRepository.findCycleOverride(
            card.id,
            card.openingTransactionId,
          );
          const openingPeriod =
            existingOverride?.targetStatementPeriod || originalAccountingDate.substring(0, 7);
          const openingSt = await this.creditCardRepository.findStatement(card.id, openingPeriod);
          if (openingSt?.closedAt) {
            closedReclassPeriod = openingPeriod;
          }

          const prevOpeningTxId = card.openingTransactionId;
          await this.systemAccountService.deleteTransactionWithBalances(userId, prevOpeningTxId);
          if (existingOverride) {
            await this.creditCardRepository.deleteCycleOverride(existingOverride.id);
          }

          const isOpeningStUntouched = openingSt
            ? isUntouchedOnboardingStatement(
                openingSt,
                card,
                openingPeriod,
                card.installmentPlans || [],
              )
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
                  .filter(
                    (i) => i.targetStatementPeriod === openingPeriod && i.status === 'SCHEDULED',
                  )
                  .reduce((is, i) => is + Number(i.principalAmount || 0), 0),
              0,
            ),
            decimals,
          );

          if (newOpeningNative >= CREDIT_CARD_BALANCE_TOLERANCE) {
            const { transaction: newOpeningTx } = await this.systemAccountService.postDoubleEntry(
              userId,
              {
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
              },
            );
            card.openingTransactionId = newOpeningTx.id!;
            await this.creditCardRepository.saveCard({
              id: card.id,
              userId: card.userId,
              name: card.name,
              currencyId: card.currencyId,
              liabilityAccountId: card.liabilityAccountId,
              defaultClosingDay: card.defaultClosingDay,
              defaultDueDay: card.defaultDueDay,
              creditLimit: card.creditLimit,
              openingDate: card.openingDate,
              openingTransactionId: newOpeningTx.id!,
              status: card.status,
            });
            if (existingOverride) {
              await this.creditCardRepository.saveCycleOverride({
                creditCardId: card.id,
                transactionId: newOpeningTx.id!,
                targetStatementPeriod: existingOverride.targetStatementPeriod,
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
          } else {
            card.openingTransactionId = null;
            await this.creditCardRepository.saveCard({
              id: card.id,
              userId: card.userId,
              name: card.name,
              currencyId: card.currencyId,
              liabilityAccountId: card.liabilityAccountId,
              defaultClosingDay: card.defaultClosingDay,
              defaultDueDay: card.defaultDueDay,
              creditLimit: card.creditLimit,
              openingDate: card.openingDate,
              openingTransactionId: null,
              status: card.status,
            });

            if (openingSt && openingSt.closedAt !== null) {
              const allCardTxs = await this.creditCardRepository.loadCardTransactions(
                userId,
                card.liabilityAccountId,
              );
              const overrides = await this.creditCardRepository.loadCycleOverridesForCard(card.id);
              const windows = buildCreditCardCycleWindows({
                openingDate: String(card.openingDate),
                defaultClosingDay: card.defaultClosingDay,
                defaultDueDay: card.defaultDueDay,
                todayIso: String(openingSt.closingDate),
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
              const hasOtherTx = allCardTxs.some((t) => {
                const effectivePeriod =
                  overrides.get(t.id) || resolvePeriodForDate(String(t.accountingDate), windows);
                return effectivePeriod === openingPeriod;
              });

              if (isOpeningStUntouched) {
                if (
                  reclassifiedInOpeningPeriod > CREDIT_CARD_BALANCE_TOLERANCE ||
                  existingInOpeningPeriod > CREDIT_CARD_BALANCE_TOLERANCE
                ) {
                  openingSt.lastClosedTotal = roundCreditCardMoney(
                    reclassifiedInOpeningPeriod + existingInOpeningPeriod,
                    decimals,
                  );
                  await this.creditCardRepository.saveStatement(openingSt);
                } else if (!hasOtherTx) {
                  await this.creditCardRepository.deleteStatement(openingSt.id);
                } else {
                  openingSt.needsReview = true;
                  await this.creditCardRepository.saveStatement(openingSt);
                }
              } else {
                openingSt.needsReview = true;
                await this.creditCardRepository.saveStatement(openingSt);
              }
            }
          }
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

        const instRows = preparedRows.map((row) => ({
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
        }));
        await this.creditCardRepository.saveInstallments(instRows);

        const targetPeriods = preparedRows.map((r) => r.targetStatementPeriod);
        // Only flag closed statements when NOT reclassifying from opening balance (already handled above)
        if (!parsed.reclassifyFromOpeningBalance && targetPeriods.length > 0) {
          const affectedClosed = await this.creditCardRepository.findStatementsByPeriods(
            card.id,
            Array.from(new Set(targetPeriods)),
          );
          const toFlag = (affectedClosed || []).filter(
            (st) => st.closedAt !== null && !st.needsReview,
          );
          if (toFlag.length > 0) {
            for (const st of toFlag) {
              st.needsReview = true;
            }
            await this.creditCardRepository.saveStatements(toFlag);
          }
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
