import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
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
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { getOrCreateDefaultInterestExpenseAccount } from '../../domain/credit-cards/credit-card-calculator';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { isControlAccount } from '../ledger/transaction-guards';
import { buildCreditCardDetail } from './credit-card-mapper';

const PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

@Injectable()
export class CloseOrAdjustStatementUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private async resolveAdjustmentCounterpart(
    em: EntityManager,
    userId: string,
    counterpartType: CreditCardCounterpartType,
    counterpartAccountId?: string | null,
  ): Promise<AccountEntity> {
    if (counterpartType === 'CAPITAL_ADJUSTMENT') {
      return this.systemAccountService.getOrCreateSystemAccount(em, userId, 'CAPITAL');
    }
    if (!counterpartAccountId) {
      throw new BadRequestException('Debe seleccionar una cuenta contrapartida para el ajuste');
    }
    const account = await em.findOne(AccountEntity, {
      where: { id: counterpartAccountId, userId },
    });
    if (!account) {
      throw new NotFoundException('Cuenta contrapartida no encontrada');
    }
    if (account.status !== 'ACTIVE' || isControlAccount(account)) {
      throw new BadRequestException(
        `La cuenta "${account.name}" no está disponible como contrapartida de ajuste.`,
      );
    }
    if (counterpartType === 'CASH_TRANSFER' && !account.isCashOrBank) {
      throw new BadRequestException(
        'Para pago/transferencia debe seleccionar una cuenta de Caja o Banco',
      );
    }
    if (
      counterpartType === 'CATEGORY' &&
      (account.isCashOrBank || (account.type !== 'EXPENSE' && account.type !== 'INCOME'))
    ) {
      throw new BadRequestException(
        'Para cargo o descuento debe seleccionar una categoría de Gasto o Ingreso.',
      );
    }
    return account;
  }

  async execute(
    userId: string,
    cardId: string,
    period: string,
    dto: CloseOrAdjustStatementRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    if (!PERIOD_REGEX.test(period)) {
      throw new BadRequestException('El período debe tener formato YYYY-MM');
    }
    const parsed = CloseOrAdjustStatementRequestSchema.parse(dto);

    return this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['currency', 'statements', 'installmentPlans', 'installmentPlans.installments'],
      });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }
      if (card.status !== 'ACTIVE') {
        throw new BadRequestException('No se pueden cerrar extractos de una tarjeta archivada.');
      }

      const decimals = card.currency?.decimalPlaces ?? 0;
      const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId, em);

      const existingStatements = card.statements || [];
      for (const st of existingStatements) {
        if (!st.closedAt) continue;
        if (
          comparePeriods(st.statementPeriod, period) < 0 &&
          parsed.closingDate <= String(st.closingDate)
        ) {
          throw new BadRequestException(
            `La fecha de cierre (${parsed.closingDate}) debe ser posterior al cierre anterior (${st.statementPeriod}: ${st.closingDate}).`,
          );
        }
        if (
          comparePeriods(st.statementPeriod, period) > 0 &&
          parsed.closingDate >= String(st.closingDate)
        ) {
          throw new BadRequestException(
            `La fecha de cierre (${parsed.closingDate}) debe ser anterior al cierre siguiente (${st.statementPeriod}: ${st.closingDate}).`,
          );
        }
      }

      // 1-2. Materialize / update statement header dates & minimumPayment
      let statement = existingStatements.find((st) => st.statementPeriod === period) || null;
      const wasClosedBefore = Boolean(statement?.closedAt);
      const previousClosedTotal =
        statement && statement.lastClosedTotal !== null ? Number(statement.lastClosedTotal) : null;

      if (!statement) {
        statement = em.create(CreditCardStatementEntity, {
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
        });
      } else {
        statement.closingDate = parsed.closingDate;
        statement.dueDate = parsed.dueDate;
        statement.nextClosingDate = parsed.nextClosingDate ?? null;
        statement.nextDueDate = parsed.nextDueDate ?? null;
        statement.minimumPayment =
          parsed.minimumPayment !== undefined && parsed.minimumPayment !== null
            ? roundCreditCardMoney(parsed.minimumPayment, decimals)
            : null;
      }
      statement = await em.save(CreditCardStatementEntity, statement);

      if (parsed.nextClosingDate || parsed.nextDueDate) {
        const nextPeriod = addMonthsToPeriod(period, 1);
        const nextStatement = existingStatements.find((st) => st.statementPeriod === nextPeriod);
        if (nextStatement && !nextStatement.closedAt) {
          if (parsed.nextClosingDate) nextStatement.closingDate = parsed.nextClosingDate;
          if (parsed.nextDueDate) nextStatement.dueDate = parsed.nextDueDate;
          await em.save(CreditCardStatementEntity, nextStatement);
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

      let defaultInterestAcc: AccountEntity | null = null;
      const getDefaultInterestAcc = async (): Promise<AccountEntity> => {
        if (!defaultInterestAcc) {
          const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId, em);
          defaultInterestAcc = await getOrCreateDefaultInterestExpenseAccount(
            em,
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
              em,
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
              const explicitAcc = await em.findOne(AccountEntity, {
                where: { id: interestAccId, userId },
              });
              if (!explicitAcc || explicitAcc.status !== 'ACTIVE') {
                interestAccId = (await getDefaultInterestAcc()).id;
              }
            } else {
              interestAccId = (await getDefaultInterestAcc()).id;
            }

            const amountBase = roundCreditCardMoney(instInterest * rateToBase, 4);
            const { transaction } = await this.systemAccountService.postDoubleEntry(em, userId, {
              accountingDate: parsed.closingDate,
              description: `[Tarjeta] Interés cuota ${inst.installmentNumber}/${plan.installmentsCount} · ${plan.description}`,
              debitAccountId: interestAccId,
              creditAccountId: card.liabilityAccountId,
              amountBase,
              originModule: 'CREDIT_CARD',
              originEntityId: card.id,
            });
            inst.interestTransactionId = transaction.id;
          }

          await em.save(CreditCardInstallmentEntity, inst);
        }
      }

      // 4. Dynamic Closing Charges (single compound multi-entry)
      if (statement.closingChargesTransactionId) {
        await this.systemAccountService.deleteTransactionWithBalances(
          em,
          userId,
          statement.closingChargesTransactionId,
        );
        statement.closingChargesTransactionId = null;
      }

      const normalizedCharges: CreditCardClosingChargeItemDto[] = [];
      for (const rawCharge of parsed.closingCharges || []) {
        const roundedAmt = roundCreditCardMoney(rawCharge.amount, decimals);
        if (Math.abs(roundedAmt) < CREDIT_CARD_BALANCE_TOLERANCE) continue;

        const expAcc = await em.findOne(AccountEntity, {
          where: { id: rawCharge.expenseAccountId, userId },
        });
        if (
          !expAcc ||
          expAcc.status !== 'ACTIVE' ||
          expAcc.type !== 'EXPENSE' ||
          isControlAccount(expAcc)
        ) {
          throw new BadRequestException(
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
          const { transaction } = await this.systemAccountService.postMultiEntry(em, userId, {
            accountingDate: parsed.closingDate,
            description: `[Tarjeta] Cargos de cierre · ${card.name} (${period})`,
            originModule: 'CREDIT_CARD',
            originEntityId: card.id,
            entries,
          });
          statement.closingChargesTransactionId = transaction.id;
        }
      }
      statement = await em.save(CreditCardStatementEntity, statement);

      // 5. Catch-up older PENDING_CLOSE periods (when catchUpOlderPending === true)
      const catchupStatementEntities: CreditCardStatementEntity[] = [];
      if (parsed.catchUpOlderPending) {
        const preCatchupDetail = await buildCreditCardDetail(em, userId, card.id, {
          requestedPeriod: period,
          timezoneOffset,
          rateToBase,
        });
        const skippedPending = preCatchupDetail.cycles.filter(
          (c) => comparePeriods(c.period, period) < 0 && c.derivedStatus === 'PENDING_CLOSE',
        );
        const hasBankAdjustment = Boolean(parsed.balanceAdjustment);

        for (const skipped of skippedPending) {
          let oldSt = await em.findOne(CreditCardStatementEntity, {
            where: { creditCardId: card.id, statementPeriod: skipped.period },
          });
          if (!oldSt) {
            oldSt = em.create(CreditCardStatementEntity, {
              creditCardId: card.id,
              statementPeriod: skipped.period,
              closingDate: skipped.closingDate,
              dueDate: skipped.dueDate,
              closingChargesJson: [],
              closedAt: new Date(),
              closedByCatchup: true,
              needsReview: false,
              lastClosedTotal: skipped.totalStatement,
            });
          } else {
            oldSt.closedAt = oldSt.closedAt ?? new Date();
            oldSt.closedByCatchup = true;
            oldSt.needsReview = false;
            oldSt.lastClosedTotal = skipped.totalStatement;
          }
          oldSt = await em.save(CreditCardStatementEntity, oldSt);
          catchupStatementEntities.push(oldSt);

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
                await em.save(CreditCardInstallmentEntity, inst);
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
                    const explicitAcc = await em.findOne(AccountEntity, {
                      where: { id: interestAccId, userId },
                    });
                    if (!explicitAcc || explicitAcc.status !== 'ACTIVE') {
                      interestAccId = (await getDefaultInterestAcc()).id;
                    }
                  } else {
                    interestAccId = (await getDefaultInterestAcc()).id;
                  }
                  const { transaction } = await this.systemAccountService.postDoubleEntry(
                    em,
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
                  inst.interestTransactionId = transaction.id;
                }
                await em.save(CreditCardInstallmentEntity, inst);
              }
            }
          }
        }
      }

      // 6. Optional Balance Adjustment against bankTotal
      if (statement.balanceAdjustmentTransactionId) {
        await this.systemAccountService.deleteTransactionWithBalances(
          em,
          userId,
          statement.balanceAdjustmentTransactionId,
        );
        statement.balanceAdjustmentTransactionId = null;
      }
      statement.balanceAdjustmentMetaJson = null;
      statement = await em.save(CreditCardStatementEntity, statement);

      if (parsed.balanceAdjustment) {
        const preAdjDetail = await buildCreditCardDetail(em, userId, card.id, {
          requestedPeriod: period,
          timezoneOffset,
          rateToBase,
        });
        const calculatedTotal = preAdjDetail.selectedCycle.totalStatement;
        const bankTotal = roundCreditCardMoney(parsed.balanceAdjustment.bankTotal, decimals);
        const delta = roundCreditCardMoney(bankTotal - calculatedTotal, decimals);

        const counterpartAcc = await this.resolveAdjustmentCounterpart(
          em,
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
          const { transaction } = await this.systemAccountService.postDoubleEntry(em, userId, {
            accountingDate: parsed.closingDate,
            description: `[Tarjeta] Ajuste de saldo al cierre · ${card.name} (${period})`,
            debitAccountId: delta > 0 ? counterpartAcc.id : card.liabilityAccountId,
            creditAccountId: delta > 0 ? card.liabilityAccountId : counterpartAcc.id,
            amountBase,
            originModule: 'CREDIT_CARD',
            originEntityId: card.id,
          });
          statement.balanceAdjustmentTransactionId = transaction.id;
        }
        statement = await em.save(CreditCardStatementEntity, statement);
      }

      // 7. Finalize statement total & propagate needsReview if re-editing changed the closed total
      const preFinalDetail = await buildCreditCardDetail(em, userId, card.id, {
        requestedPeriod: period,
        timezoneOffset,
        rateToBase,
      });
      const finalTotal = preFinalDetail.selectedCycle.totalStatement;

      statement.closedAt = statement.closedAt ?? new Date();
      statement.closedByCatchup = false;
      statement.needsReview = false;
      statement.lastClosedTotal = finalTotal;
      await em.save(CreditCardStatementEntity, statement);

      for (const catchupSt of catchupStatementEntities) {
        const refreshed = preFinalDetail.cycles.find((c) => c.period === catchupSt.statementPeriod);
        if (refreshed) {
          catchupSt.lastClosedTotal = refreshed.totalStatement;
          await em.save(CreditCardStatementEntity, catchupSt);
        }
      }

      if (
        wasClosedBefore &&
        previousClosedTotal !== null &&
        Math.abs(finalTotal - previousClosedTotal) >= CREDIT_CARD_BALANCE_TOLERANCE
      ) {
        const laterClosed = await em.find(CreditCardStatementEntity, {
          where: { creditCardId: card.id },
        });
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
          await em.save(CreditCardStatementEntity, toFlag);
        }
      }

      return buildCreditCardDetail(em, userId, card.id, {
        requestedPeriod: period,
        timezoneOffset,
        rateToBase,
      });
    });
  }
}
