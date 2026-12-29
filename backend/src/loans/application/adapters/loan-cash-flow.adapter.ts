import { Injectable } from '@nestjs/common';
import { CashFlowCommitmentSource, ScheduledCashFlowItem } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import {
  calculateLoanInstallmentDerived,
  roundMoney,
} from '../../domain/calculators/loan-calculator';
import { LoanRepository } from '../../domain/repositories/loan.repository';

@Injectable()
export class LoanCashFlowAdapter implements CashFlowCommitmentSource {
  constructor(
    private readonly loanRepository: LoanRepository,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async getScheduledCashFlowItems(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<ScheduledCashFlowItem[]> {
    const installments = await this.loanRepository.findActiveCashFlowInstallments(
      userId,
      startDate,
      endDate,
    );

    const items: ScheduledCashFlowItem[] = [];
    const rateMap =
      installments.length > 0 ? await this.userCurrencyService.getRateMapForUser(userId) : null;

    for (const inst of installments) {
      items.push(...this.buildInstallmentCashFlowItems(inst, rateMap));
    }

    return items;
  }

  private buildInstallmentCashFlowItems(
    inst: Awaited<ReturnType<LoanRepository['findActiveCashFlowInstallments']>>[number],
    rateMap: Map<string, number> | null,
  ): ScheduledCashFlowItem[] {
    const loan = inst.loan;
    if (!loan) {
      return [];
    }

    const chargeColumns = loan.chargeColumns || [];
    const derived = calculateLoanInstallmentDerived(inst, chargeColumns);
    if (derived.pendingPrincipal <= 0) {
      return [];
    }

    const rateToBase = rateMap?.get(loan.currencyId) ?? 1;
    const dueDateStr = String(inst.dueDate);
    const periodName = dueDateStr.substring(0, 7);
    const items: ScheduledCashFlowItem[] = [];

    // 1. Capital pendiente -> Cuenta de Pasivo dedicada del préstamo (Cuadrante 4)
    const principalBase = roundMoney(derived.pendingPrincipal * rateToBase);
    if (principalBase > 0) {
      items.push({
        dueDate: dueDateStr,
        periodName,
        amount: principalBase,
        direction: 'OUTFLOW',
        categoryAccountId: loan.liabilityAccountId,
        controlAccountId: loan.liabilityAccountId,
        sourceType: 'LOAN',
        sourceId: inst.id,
        loanId: loan.id,
        label: `${loan.name} · Capital (Cuota #${inst.installmentNumber})`,
      });
    }

    // 2. Rubros de cargo pendientes agrupados por cuenta de gasto (Cuadrante 2 / P&L)
    const groupedPendingByExpense = this.groupPendingChargesByExpense(
      chargeColumns,
      derived.pendingCharges,
    );

    for (const [expenseAccountId, pendingAmt] of groupedPendingByExpense.entries()) {
      const amountBase = roundMoney(pendingAmt * rateToBase);
      if (amountBase <= 0) continue;
      items.push({
        dueDate: dueDateStr,
        periodName,
        amount: amountBase,
        direction: 'OUTFLOW',
        categoryAccountId: expenseAccountId,
        sourceType: 'LOAN',
        sourceId: inst.id,
        loanId: loan.id,
        label: `${loan.name} · Cargos (Cuota #${inst.installmentNumber})`,
      });
    }

    return items;
  }

  private groupPendingChargesByExpense(
    chargeColumns: Array<{ id: string; expenseAccountId: string; isActive?: boolean }>,
    pendingCharges: Record<string, number>,
  ): Map<string, number> {
    const grouped = new Map<string, number>();
    for (const col of chargeColumns) {
      if (col.isActive === false) continue;
      const pendingCol = Math.max(0, Number(pendingCharges[col.id] || 0));
      if (pendingCol <= 0) continue;
      grouped.set(
        col.expenseAccountId,
        roundMoney((grouped.get(col.expenseAccountId) || 0) + pendingCol),
      );
    }
    return grouped;
  }
}
