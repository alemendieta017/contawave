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
import { CreditCardStatement } from '../domain/credit-card.model';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { getOrCreateDefaultInterestExpenseAccount } from './credit-card-interest-account.helper';
import { buildCreditCardDetail } from './credit-card-mapper';

const PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

@Injectable()
export class CloseOrAdjustStatementUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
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
        for (const st of existingStatements) {
          if (!st.closedAt) continue;
          if (
            comparePeriods(st.statementPeriod, period) < 0 &&
            parsed.closingDate <= String(st.closingDate)
          ) {
            throw new DomainValidationException(
              `La fecha de cierre (${parsed.closingDate}) debe ser posterior al cierre anterior (${st.statementPeriod}: ${st.closingDate}).`,
            );
          }
          if (
            comparePeriods(st.statementPeriod, period) > 0 &&
            parsed.closingDate >= String(st.closingDate)
          ) {
            throw new DomainValidationException(
              `La fecha de cierre (${parsed.closingDate}) debe ser anterior al cierre siguiente (${st.statementPeriod}: ${st.closingDate}).`,
            );
          }
        }

        // 1-2. Materialize / update statement header dates & minimumPayment
        const existingStatement =
          existingStatements.find((st) => st.statementPeriod === period) || null;
        const wasClosedBefore = Boolean(existingStatement?.closedAt);
        const previousClosedTotal =
          existingStatement && existingStatement.lastClosedTotal !== null
            ? Number(existingStatement.lastClosedTotal)
            : null;

        let statement = await this.creditCardRepository.saveStatement(
          existingStatement
            ? {
                ...existingStatement,
                closingDate: parsed.closingDate,
                dueDate: parsed.dueDate,
                nextClosingDate: parsed.nextClosingDate ?? null,
                nextDueDate: parsed.nextDueDate ?? null,
                minimumPayment:
                  parsed.minimumPayment !== undefined && parsed.minimumPayment !== null
                    ? roundCreditCardMoney(parsed.minimumPayment, decimals)
                    : null,
              }
            : {
                creditCardId: card.id,
                statementPeriod: period,
                closingDate: parsed.closingDate,
                dueDate: parsed.dueDate,
                nextClosingDate: parsed.nextClosingDate ?? null,
                nextDueDate: parsed.nextDueDate ?? null,
                minimumPayment:
                  parsed.minimumPayment !== undefined && parsed.minimumPayment !== null
                    ? roundCreditCardMoney(parsed.minimumPayment, decimals)
                    : null,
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

        // 3. A1 Installment Interests for target period
        const interestOverrideMap = new Map<string, number>();
        for (const ov of parsed.installmentInterestOverrides || []) {
          interestOverrideMap.set(
            ov.installmentId,
            roundCreditCardMoney(ov.interestAmount, decimals),
          );
        }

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

        const plans = card.installmentPlans || [];
        for (const plan of plans) {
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

            const instInterest = roundCreditCardMoney(Number(inst.interestAmount || 0), decimals);
            if (instInterest > 0) {
              let interestAccId = plan.interestExpenseAccountId;
              if (interestAccId) {
                const explicitAcc = await this.accountRepository.findById(interestAccId, userId);
                if (!explicitAcc || explicitAcc.status !== 'ACTIVE') {
                  interestAccId = (await getDefaultInterestAcc()).id!;
                }
              } else {
                interestAccId = (await getDefaultInterestAcc()).id!;
              }

              const amountBase = roundCreditCardMoney(instInterest * rateToBase, 4);
              const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
                accountingDate: parsed.closingDate,
                description: `[Tarjeta] Interés cuota ${inst.installmentNumber}/${plan.installmentsCount} · ${plan.description}`,
                debitAccountId: interestAccId,
                creditAccountId: card.liabilityAccountId,
                amountBase,
                originModule: 'CREDIT_CARD',
                originEntityId: card.id,
              });
              inst.interestTransactionId = transaction.id!;
            }

            await this.creditCardRepository.saveInstallments([inst]);
          }
        }

        // 4. Dynamic Closing Charges (single compound multi-entry)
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
          const entries: Array<{
            accountId: string;
            entryType: 'DEBIT' | 'CREDIT';
            amountBase: number;
          }> = [];
          let totalDebitBase = 0;
          let totalCreditBase = 0;

          for (const ch of normalizedCharges) {
            const lineBase = roundCreditCardMoney(Math.abs(ch.amount) * rateToBase, 4);
            if (lineBase <= 0) continue;
            if (ch.amount > 0) {
              entries.push({
                accountId: ch.expenseAccountId,
                entryType: 'DEBIT',
                amountBase: lineBase,
              });
              totalDebitBase += lineBase;
            } else {
              entries.push({
                accountId: ch.expenseAccountId,
                entryType: 'CREDIT',
                amountBase: lineBase,
              });
              totalCreditBase += lineBase;
            }
          }

          const netCardBase = roundCreditCardMoney(totalDebitBase - totalCreditBase, 4);
          if (Math.abs(netCardBase) >= CREDIT_CARD_BALANCE_TOLERANCE) {
            entries.push({
              accountId: card.liabilityAccountId,
              entryType: netCardBase > 0 ? 'CREDIT' : 'DEBIT',
              amountBase: Math.abs(netCardBase),
            });
          }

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
        statement = await this.creditCardRepository.saveStatement(statement);

        // 5. Catch-up older PENDING_CLOSE periods (when catchUpOlderPending === true)
        const catchupStatementEntities: CreditCardStatement[] = [];
        if (parsed.catchUpOlderPending) {
          const preCatchupDetail = await buildCreditCardDetail(
            this.creditCardRepository,
            userId,
            card.id,
            {
              requestedPeriod: period,
              timezoneOffset,
              rateToBase,
            },
          );
          const skippedPending = preCatchupDetail.cycles.filter(
            (c) => comparePeriods(c.period, period) < 0 && c.derivedStatus === 'PENDING_CLOSE',
          );
          const hasBankAdjustment = Boolean(parsed.balanceAdjustment);

          for (const skipped of skippedPending) {
            const existingOldSt = await this.creditCardRepository.findStatement(
              card.id,
              skipped.period,
            );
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

            for (const plan of plans) {
              for (const inst of plan.installments || []) {
                if (
                  inst.targetStatementPeriod !== skipped.period ||
                  inst.status !== 'SCHEDULED' ||
                  inst.interestTransactionId
                ) {
                  continue;
                }
                if (hasBankAdjustment) {
                  // Case A: Bank total adjustment absorbs skipped unposted A1 interests cleanly
                  inst.absorbedByCatchup = true;
                  await this.creditCardRepository.saveInstallments([inst]);
                } else {
                  // Case B: Post each skipped A1 interest on that skipped cycle's closing date
                  inst.absorbedByCatchup = false;
                  const instInterest = roundCreditCardMoney(
                    Number(inst.interestAmount || 0),
                    decimals,
                  );
                  if (instInterest > 0) {
                    let interestAccId = plan.interestExpenseAccountId;
                    if (interestAccId) {
                      const explicitAcc = await this.accountRepository.findById(
                        interestAccId,
                        userId,
                      );
                      if (!explicitAcc || explicitAcc.status !== 'ACTIVE') {
                        interestAccId = (await getDefaultInterestAcc()).id!;
                      }
                    } else {
                      interestAccId = (await getDefaultInterestAcc()).id!;
                    }
                    const { transaction } = await this.systemAccountService.postDoubleEntry(
                      userId,
                      {
                        accountingDate: skipped.closingDate,
                        description: `[Tarjeta] Interés cuota ${inst.installmentNumber}/${plan.installmentsCount} · ${plan.description}`,
                        debitAccountId: interestAccId,
                        creditAccountId: card.liabilityAccountId,
                        amountBase: roundCreditCardMoney(instInterest * rateToBase, 4),
                        originModule: 'CREDIT_CARD',
                        originEntityId: card.id,
                      },
                    );
                    inst.interestTransactionId = transaction.id!;
                  }
                  await this.creditCardRepository.saveInstallments([inst]);
                }
              }
            }
          }
        }

        // 6. Optional Balance Adjustment against bankTotal
        if (statement.balanceAdjustmentTransactionId) {
          await this.systemAccountService.deleteTransactionWithBalances(
            userId,
            statement.balanceAdjustmentTransactionId,
          );
          statement.balanceAdjustmentTransactionId = null;
        }
        statement.balanceAdjustmentMetaJson = null;
        statement = await this.creditCardRepository.saveStatement(statement);

        if (parsed.balanceAdjustment) {
          const preAdjDetail = await buildCreditCardDetail(
            this.creditCardRepository,
            userId,
            card.id,
            {
              requestedPeriod: period,
              timezoneOffset,
              rateToBase,
            },
          );
          const calculatedTotal = preAdjDetail.selectedCycle.totalStatement;
          const bankTotal = roundCreditCardMoney(parsed.balanceAdjustment.bankTotal, decimals);
          const delta = roundCreditCardMoney(bankTotal - calculatedTotal, decimals);

          const counterpartAcc = await this.resolveAdjustmentCounterpart(
            userId,
            parsed.balanceAdjustment.counterpartType,
            parsed.balanceAdjustment.counterpartAccountId,
          );

          statement.balanceAdjustmentMetaJson = {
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
            statement.balanceAdjustmentTransactionId = transaction.id!;
          }
          statement = await this.creditCardRepository.saveStatement(statement);
        }

        // 7. Finalize statement total & propagate needsReview if re-editing changed the closed total
        const preFinalDetail = await buildCreditCardDetail(
          this.creditCardRepository,
          userId,
          card.id,
          {
            requestedPeriod: period,
            timezoneOffset,
            rateToBase,
          },
        );
        const finalTotal = preFinalDetail.selectedCycle.totalStatement;

        statement.closedAt = statement.closedAt ?? new Date();
        statement.closedByCatchup = false;
        statement.needsReview = false;
        statement.lastClosedTotal = finalTotal;
        await this.creditCardRepository.saveStatement(statement);

        const updatedCatchups: CreditCardStatement[] = [];
        for (const catchupSt of catchupStatementEntities) {
          const refreshed = preFinalDetail.cycles.find(
            (c) => c.period === catchupSt.statementPeriod,
          );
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
              st.closedAt !== null &&
              comparePeriods(st.statementPeriod, period) > 0 &&
              !st.needsReview,
          );
          if (toFlag.length > 0) {
            for (const st of toFlag) {
              st.needsReview = true;
            }
            await this.creditCardRepository.saveStatements(toFlag);
          }
        }

        return buildCreditCardDetail(this.creditCardRepository, userId, card.id, {
          requestedPeriod: period,
          timezoneOffset,
          rateToBase,
        });
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
