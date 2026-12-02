import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  getNextPayableLoanInstallment,
  LoanDto,
  PayLoanInstallmentRequest,
  PayLoanInstallmentRequestSchema,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { LoanEntity } from '../../infrastructure/database/entities/loan.entity';
import { LoanInstallmentEntity } from '../../infrastructure/database/entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from '../../infrastructure/database/entities/loan-payment-allocation.entity';
import { calculateLoanInstallmentDerived, roundMoney } from '../../domain/loans/loan-calculator';
import { MultiEntryItem, SystemAccountService } from '../commitments/system-account.service';
import { isControlAccount } from '../ledger/transaction-guards';
import { GetLoansUseCase } from './get-loans.use-case';

@Injectable()
export class PayLoanInstallmentUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly getLoansUseCase: GetLoansUseCase,
  ) {}

  async execute(
    userId: string,
    installmentId: string,
    dto: PayLoanInstallmentRequest,
  ): Promise<LoanDto> {
    const parsed = PayLoanInstallmentRequestSchema.parse(dto);

    const loanId = await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const installment = await em.findOne(LoanInstallmentEntity, {
        where: { id: installmentId },
        relations: [
          'loan',
          'loan.currency',
          'loan.chargeColumns',
          'allocations',
          'allocations.transaction',
        ],
      });

      if (!installment || installment.loan?.userId !== userId) {
        throw new NotFoundException(`Cuota con ID ${installmentId} no encontrada`);
      }

      const loan = installment.loan;
      const chargeColumns = loan.chargeColumns || [];
      const allInstallments = (await em.find(LoanInstallmentEntity, {
        where: { loanId: loan.id },
        relations: ['allocations', 'allocations.transaction'],
      })) || [installment];

      const derivedWithEntity = allInstallments.map((inst) => ({
        id: inst.id,
        installmentNumber: inst.installmentNumber,
        dueDate: String(inst.dueDate),
        entity: inst,
        derived: calculateLoanInstallmentDerived(inst, chargeColumns),
      }));

      const targetItem = derivedWithEntity.find((item) => item.id === installment.id) || {
        id: installment.id,
        installmentNumber: installment.installmentNumber,
        dueDate: String(installment.dueDate),
        entity: installment,
        derived: calculateLoanInstallmentDerived(installment, chargeColumns),
      };

      const derived = targetItem.derived;
      if (derived.status === 'PAID') {
        throw new BadRequestException('Esta cuota ya fue pagada en su totalidad');
      }

      // Regla FIFO estricta: solo se puede pagar la próxima cuota exigible más antigua
      const nextPayable = getNextPayableLoanInstallment(
        derivedWithEntity.map((item) => ({
          id: item.id,
          dueDate: item.dueDate,
          installmentNumber: item.installmentNumber,
          status: item.derived.status,
        })),
      );
      if (nextPayable && nextPayable.id !== installment.id) {
        throw new BadRequestException(
          `Solo podés pagar la próxima cuota exigible (#${nextPayable.installmentNumber}). Para adelantos de capital usá "Editar préstamo".`,
        );
      }

      const decimals = Math.max(0, Math.min(4, loan.currency?.decimalPlaces ?? 0));
      const minUnit = 1 / Math.pow(10, decimals);
      const allocatedPrincipal = roundMoney(parsed.allocatedPrincipal);
      const markSettled = Boolean(parsed.markInstallmentSettled);

      const principalAdjustmentsJson: Array<{ installmentId: string; deltaPrincipal: number }> = [];
      let unabsorbedPrincipalDelta = 0;

      if (!markSettled) {
        if (allocatedPrincipal > derived.pendingPrincipal + 0.0001) {
          throw new BadRequestException(
            'El capital pagado no puede superar el capital pendiente de la cuota. Marcá la cuota como saldada para ajustar una diferencia leve del banco, o usá "Editar préstamo" para adelantos.',
          );
        }
      } else {
        if (allocatedPrincipal <= 0) {
          throw new BadRequestException(
            'Para saldar la cuota ajustando el capital, el capital amortizado debe ser mayor a 0',
          );
        }

        const delta = roundMoney(allocatedPrincipal - derived.pendingPrincipal);
        if (Math.abs(delta) > 0.0001) {
          const otherPending = derivedWithEntity
            .filter((item) => item.id !== installment.id && item.derived.status !== 'PAID')
            .sort(
              (a, b) =>
                a.dueDate.localeCompare(b.dueDate) || a.installmentNumber - b.installmentNumber,
            );

          if (otherPending.length === 0) {
            // Última cuota pendiente del préstamo: la cuota adopta el capital real y la diferencia residual se concilia contra Capital
            const newTargetPrincipal = roundMoney(derived.paidPrincipal + allocatedPrincipal);
            targetItem.entity.principalAmount = newTargetPrincipal;
            installment.principalAmount = newTargetPrincipal;
            await em.save(LoanInstallmentEntity, targetItem.entity);
            principalAdjustmentsJson.push({
              installmentId: installment.id,
              deltaPrincipal: delta,
            });
            unabsorbedPrincipalDelta = delta;
          } else if (delta < 0) {
            // El banco amortizó un poco menos de capital en esta cuota: el remanente no amortizado pasa a la última cuota pendiente
            const remainder = Math.abs(delta);
            const newTargetPrincipal = roundMoney(derived.paidPrincipal + allocatedPrincipal);
            targetItem.entity.principalAmount = newTargetPrincipal;
            installment.principalAmount = newTargetPrincipal;
            await em.save(LoanInstallmentEntity, targetItem.entity);
            principalAdjustmentsJson.push({
              installmentId: installment.id,
              deltaPrincipal: delta,
            });

            const absorber = otherPending[otherPending.length - 1];
            absorber.entity.principalAmount = roundMoney(
              Number(absorber.entity.principalAmount) + remainder,
            );
            await em.save(LoanInstallmentEntity, absorber.entity);
            principalAdjustmentsJson.push({
              installmentId: absorber.id,
              deltaPrincipal: remainder,
            });
          } else {
            // delta > 0: el banco amortizó un poco más de capital en esta cuota, absorbiendo desde la última cuota pendiente hacia atrás
            const maxAbsorbable = roundMoney(
              otherPending.reduce((sum, item) => {
                const floorVal = Math.max(minUnit, item.derived.paidPrincipal);
                return (
                  sum + Math.max(0, roundMoney(Number(item.entity.principalAmount) - floorVal))
                );
              }, 0),
            );

            if (delta > maxAbsorbable + 0.0001) {
              throw new BadRequestException(
                'La diferencia de capital supera el saldo absorbible por las cuotas restantes. Usá "Editar préstamo" para reestructurar el plan.',
              );
            }

            const newTargetPrincipal = roundMoney(derived.paidPrincipal + allocatedPrincipal);
            targetItem.entity.principalAmount = newTargetPrincipal;
            installment.principalAmount = newTargetPrincipal;
            await em.save(LoanInstallmentEntity, targetItem.entity);
            principalAdjustmentsJson.push({
              installmentId: installment.id,
              deltaPrincipal: delta,
            });

            let remainingToAbsorb = delta;
            for (let idx = otherPending.length - 1; idx >= 0 && remainingToAbsorb > 0.0001; idx--) {
              const candidate = otherPending[idx];
              const floorVal = Math.max(minUnit, candidate.derived.paidPrincipal);
              const available = Math.max(
                0,
                roundMoney(Number(candidate.entity.principalAmount) - floorVal),
              );
              if (available <= 0.0001) continue;
              const deduct = roundMoney(Math.min(available, remainingToAbsorb));
              candidate.entity.principalAmount = roundMoney(
                Number(candidate.entity.principalAmount) - deduct,
              );
              await em.save(LoanInstallmentEntity, candidate.entity);
              principalAdjustmentsJson.push({
                installmentId: candidate.id,
                deltaPrincipal: -deduct,
              });
              remainingToAbsorb = roundMoney(remainingToAbsorb - deduct);
            }
          }
        }
      }

      const paymentAccount = await em.findOne(AccountEntity, {
        where: { id: parsed.paymentAccountId, userId },
      });
      if (!paymentAccount) {
        throw new NotFoundException('Cuenta de pago no encontrada');
      }
      if (paymentAccount.status === 'INACTIVE') {
        throw new BadRequestException(`La cuenta "${paymentAccount.name}" está inactiva`);
      }
      if (!paymentAccount.isCashOrBank || isControlAccount(paymentAccount)) {
        throw new BadRequestException(
          `La cuenta "${paymentAccount.name}" debe ser una cuenta líquida (efectivo o banco)`,
        );
      }

      const colById = new Map(chargeColumns.map((c) => [c.id, c]));
      const rateToBase =
        Number(loan.currency?.rateToBase || 1) > 0 ? Number(loan.currency.rateToBase) : 1;

      const entries: MultiEntryItem[] = [];
      const allocatedChargesJson: Record<string, number> = {};
      const extraChargesJson: Array<{
        label: string;
        expenseAccountId: string;
        amount: number;
      }> = [];

      const liabilityPrincipal = roundMoney(allocatedPrincipal - unabsorbedPrincipalDelta);
      const liabilityBase = roundMoney(liabilityPrincipal * rateToBase);
      if (liabilityBase > 0) {
        entries.push({
          accountId: loan.liabilityAccountId,
          entryType: 'DEBIT',
          amountBase: liabilityBase,
        });
      }

      if (Math.abs(unabsorbedPrincipalDelta) > 0.0001) {
        const capitalAcc = await this.systemAccountService.getOrCreateSystemAccount(
          em,
          userId,
          'CAPITAL',
        );
        const capDeltaBase = roundMoney(Math.abs(unabsorbedPrincipalDelta) * rateToBase);
        if (capDeltaBase > 0) {
          entries.push({
            accountId: capitalAcc.id,
            entryType: unabsorbedPrincipalDelta > 0 ? 'DEBIT' : 'CREDIT',
            amountBase: capDeltaBase,
          });
        }
      }

      for (const [colId, rawVal] of Object.entries(parsed.allocatedCharges || {})) {
        const val = roundMoney(Number(rawVal || 0));
        if (val <= 0) continue;
        const col = colById.get(colId);
        if (!col) {
          throw new BadRequestException(`Columna de cargo desconocida: ${colId}`);
        }
        allocatedChargesJson[colId] = val;
        const chargeBase = roundMoney(val * rateToBase);
        if (chargeBase > 0) {
          entries.push({
            accountId: col.expenseAccountId,
            entryType: 'DEBIT',
            amountBase: chargeBase,
          });
        }
      }

      for (const extra of parsed.extraCharges || []) {
        const val = roundMoney(Number(extra.amount || 0));
        if (val <= 0) continue;
        const expAcc = await em.findOne(AccountEntity, {
          where: { id: extra.expenseAccountId, userId },
        });
        if (!expAcc) {
          throw new NotFoundException(
            `Categoría de gasto con ID ${extra.expenseAccountId} no encontrada`,
          );
        }
        if (expAcc.status === 'INACTIVE') {
          throw new BadRequestException(`La categoría "${expAcc.name}" está inactiva`);
        }
        if (expAcc.type !== 'EXPENSE' || expAcc.isCashOrBank || isControlAccount(expAcc)) {
          throw new BadRequestException(
            `La cuenta "${expAcc.name}" debe ser una categoría de Gasto operable`,
          );
        }
        const trimmedLabel = extra.label.trim();
        extraChargesJson.push({
          label: trimmedLabel,
          expenseAccountId: expAcc.id,
          amount: val,
        });
        const extraBase = roundMoney(val * rateToBase);
        if (extraBase > 0) {
          entries.push({
            accountId: expAcc.id,
            entryType: 'DEBIT',
            amountBase: extraBase,
          });
        }
      }

      const debitSumBase = roundMoney(
        entries.reduce((sum, e) => sum + (e.entryType === 'DEBIT' ? e.amountBase : 0), 0),
      );
      const nonBankCreditSumBase = roundMoney(
        entries.reduce((sum, e) => sum + (e.entryType === 'CREDIT' ? e.amountBase : 0), 0),
      );
      const totalBankCreditBase = roundMoney(debitSumBase - nonBankCreditSumBase);

      if (totalBankCreditBase <= 0 || entries.length === 0) {
        throw new BadRequestException('El monto total del pago debe ser mayor a 0');
      }

      entries.push({
        accountId: paymentAccount.id,
        entryType: 'CREDIT',
        amountBase: totalBankCreditBase,
      });

      const txDesc = `[Préstamo] Pago cuota #${installment.installmentNumber} · ${loan.name}`;
      const posted = await this.systemAccountService.postMultiEntry(em, userId, {
        accountingDate: parsed.paidAt,
        description: txDesc,
        entries,
        originModule: 'LOAN',
        originEntityId: loan.id,
      });

      const principalEntry =
        liabilityBase > 0
          ? posted.entries.find(
              (e) => e.accountId === loan.liabilityAccountId && e.entryType === 'DEBIT',
            ) || null
          : null;

      const savedAllocation = await em.save(
        LoanPaymentAllocationEntity,
        em.create(LoanPaymentAllocationEntity, {
          installmentId: installment.id,
          transactionId: posted.transaction.id,
          principalJournalEntryId: principalEntry ? principalEntry.id : null,
          allocatedPrincipal,
          allocatedChargesJson,
          extraChargesJson,
          principalAdjustmentsJson,
          paidAt: parsed.paidAt,
        }),
      );

      // Recalcular si todo el capital del préstamo quedó en 0 -> SETTLED
      let totalPendingPrincipal = 0;
      for (const item of derivedWithEntity) {
        const inst = item.entity;
        const allocs = [...(inst.allocations || [])];
        if (inst.id === installment.id && !allocs.some((a) => a.id === savedAllocation.id)) {
          allocs.push({ ...savedAllocation, transaction: posted.transaction });
        }
        const instDerived = calculateLoanInstallmentDerived(
          { ...inst, allocations: allocs },
          chargeColumns,
        );
        totalPendingPrincipal += instDerived.pendingPrincipal;
      }

      const nextStatus = roundMoney(totalPendingPrincipal) <= 0.0001 ? 'SETTLED' : 'ACTIVE';
      if (loan.status !== nextStatus) {
        loan.status = nextStatus;
        await em.save(LoanEntity, loan);
      }

      return loan.id;
    });

    return this.getLoansUseCase.getById(userId, loanId);
  }
}
