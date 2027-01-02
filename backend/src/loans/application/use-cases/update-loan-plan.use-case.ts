import { Injectable } from '@nestjs/common';
import {
  LoanDto,
  UpdateLoanPlanRequest,
  UpdateLoanPlanRequestSchema,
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
  calculateLoanInstallmentDerived,
  roundMoney,
} from '../../domain/calculators/loan-calculator';
import { Loan, LoanChargeColumn, LoanInstallment } from '../../domain/models/loan.model';
import {
  LoanRepository,
  SaveLoanInstallmentInput,
} from '../../domain/repositories/loan.repository';
import { GetLoansUseCase } from './get-loans.use-case';
import {
  validateExpenseLoanAccount,
  validateLiquidLoanAccount,
} from '../helpers/loan-account-validator.helper';

interface EditableInstallmentInfo {
  entity: LoanInstallment;
  paidPrincipal: number;
  hasActiveAllocations: boolean;
}

@Injectable()
export class UpdateLoanPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly loanRepository: LoanRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getLoansUseCase: GetLoansUseCase,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private validateLiquidAccount(
    userId: string,
    accountId: string,
    label: string,
  ): Promise<Account> {
    return validateLiquidLoanAccount(this.accountRepository, userId, accountId, label);
  }

  private validateExpenseAccount(userId: string, accountId: string): Promise<Account> {
    return validateExpenseLoanAccount(this.accountRepository, userId, accountId);
  }

  async execute(userId: string, loanId: string, dto: UpdateLoanPlanRequest): Promise<LoanDto> {
    const parsed = UpdateLoanPlanRequestSchema.parse(dto);

    await this.txManager.runInTransaction(
      async () => {
        const loan = await this.loanRepository.findById(loanId, userId);
        if (!loan) {
          throw new EntityNotFoundException(`Préstamo con ID ${loanId} no encontrado`);
        }

        if (parsed.defaultPaymentAccountId) {
          await this.validateLiquidAccount(
            userId,
            parsed.defaultPaymentAccountId,
            'Cuenta habitual de pago',
          );
        }

        const decimals = loan.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, loan.currencyId);
        const existingColumns = loan.chargeColumns || [];
        const existingInstallments = loan.installments || [];

        const { paidInstallments, editableExistingById, oldPendingPrincipal } =
          this.partitionInstallments(existingInstallments, existingColumns, decimals);

        if (paidInstallments.length + parsed.installments.length < 1) {
          throw new DomainValidationException(
            'El préstamo debe conservar al menos 1 cuota en su plan',
          );
        }

        const { clientKeyToColId, activeColumnIds } = await this.reconcileChargeColumns(
          userId,
          loan.id,
          existingColumns,
          existingInstallments,
          parsed.chargeColumns,
        );

        const newPendingPrincipal = await this.syncInstallments(
          loan.id,
          existingColumns,
          paidInstallments,
          editableExistingById,
          parsed.installments,
          clientKeyToColId,
          activeColumnIds,
          decimals,
        );

        const nextName = parsed.name.trim();
        const deltaPrincipal = roundMoney(newPendingPrincipal - oldPendingPrincipal, decimals);
        let initialPrincipalPatch: number | undefined;
        let initialTransactionIdPatch: string | undefined;
        if (Math.abs(deltaPrincipal) > 0.0001) {
          const replacement = await this.postCapitalAdjustment(
            userId,
            loan,
            paidInstallments.length === 0,
            newPendingPrincipal,
            deltaPrincipal,
            rateToBase,
            parsed.capitalAdjustment,
            nextName,
          );
          if (replacement) {
            initialPrincipalPatch = replacement.initialPrincipal;
            initialTransactionIdPatch = replacement.initialTransactionId;
          }
        }

        await this.syncLiabilityAccountName(userId, loan, nextName);

        const nextDefaultPaymentAccountId =
          parsed.defaultPaymentAccountId !== undefined
            ? parsed.defaultPaymentAccountId
            : loan.defaultPaymentAccountId;
        const nextTotalInstallmentsCount = Math.max(
          1,
          loan.startInstallmentNumber - 1 + paidInstallments.length + parsed.installments.length,
        );
        const nextStatus = newPendingPrincipal <= 0.0001 ? 'SETTLED' : 'ACTIVE';

        await this.loanRepository.updateLoan(loan.id, userId, {
          name: nextName,
          annualRate: roundMoney(parsed.annualRate, 4),
          ...(parsed.isEstimated !== undefined ? { isEstimated: parsed.isEstimated } : {}),
          ...(parsed.calculatorMeta !== undefined
            ? { calculatorMetaJson: parsed.calculatorMeta }
            : {}),
          ...(initialPrincipalPatch !== undefined
            ? { initialPrincipal: initialPrincipalPatch }
            : {}),
          ...(initialTransactionIdPatch !== undefined
            ? { initialTransactionId: initialTransactionIdPatch }
            : {}),
          defaultPaymentAccountId: nextDefaultPaymentAccountId,
          totalInstallmentsCount: nextTotalInstallmentsCount,
          status: nextStatus,
        });
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getLoansUseCase.getById(userId, loanId);
  }

  private partitionInstallments(
    existingInstallments: LoanInstallment[],
    existingColumns: LoanChargeColumn[],
    decimals: number,
  ): {
    paidInstallments: LoanInstallment[];
    editableExistingById: Map<string, EditableInstallmentInfo>;
    oldPendingPrincipal: number;
  } {
    const paidInstallments: LoanInstallment[] = [];
    const editableExistingById = new Map<string, EditableInstallmentInfo>();
    let oldPendingPrincipal = 0;

    for (const inst of existingInstallments) {
      const derived = calculateLoanInstallmentDerived(inst, existingColumns);
      if (derived.status === 'PAID') {
        paidInstallments.push(inst);
      } else {
        oldPendingPrincipal += derived.pendingPrincipal;
        editableExistingById.set(inst.id, {
          entity: inst,
          paidPrincipal: derived.paidPrincipal,
          hasActiveAllocations: derived.activeAllocations.length > 0,
        });
      }
    }

    return {
      paidInstallments,
      editableExistingById,
      oldPendingPrincipal: roundMoney(oldPendingPrincipal, decimals),
    };
  }

  private async reconcileChargeColumns(
    userId: string,
    loanId: string,
    existingColumns: LoanChargeColumn[],
    existingInstallments: LoanInstallment[],
    inputColumns: UpdateLoanPlanRequest['chargeColumns'],
  ): Promise<{ clientKeyToColId: Map<string, string>; activeColumnIds: Set<string> }> {
    const colHasAllocations = new Map<string, boolean>();
    for (const col of existingColumns) {
      const hasAlloc = existingInstallments.some((inst) =>
        (inst.allocations || []).some(
          (a) => Number((a.allocatedChargesJson || {})[col.id] || 0) > 0,
        ),
      );
      colHasAllocations.set(col.id, hasAlloc);
    }

    const clientKeyToColId = new Map<string, string>();
    const activeColumnIds = new Set<string>();
    const inputColById = new Map(
      inputColumns.filter((c) => Boolean(c.id)).map((c) => [c.id as string, c]),
    );

    for (const existingCol of existingColumns) {
      await this.reconcileExistingColumn(
        userId,
        loanId,
        existingCol,
        Boolean(colHasAllocations.get(existingCol.id)),
        inputColById.get(existingCol.id),
        clientKeyToColId,
        activeColumnIds,
      );
    }

    for (let idx = 0; idx < inputColumns.length; idx++) {
      const colInput = inputColumns[idx];
      if (colInput.id && existingColumns.some((c) => c.id === colInput.id)) {
        continue;
      }
      await this.validateExpenseAccount(userId, colInput.expenseAccountId);
      const createdCol = await this.loanRepository.saveChargeColumn({
        loanId,
        name: colInput.name.trim(),
        expenseAccountId: colInput.expenseAccountId,
        isActive: colInput.isActive !== false,
        sortOrder: colInput.sortOrder ?? idx,
        chargeKind: colInput.chargeKind ?? 'fixed',
        ruleValue: roundMoney(colInput.ruleValue ?? 0, 4),
        includedInPayment: Boolean(colInput.includedInPayment),
      });
      clientKeyToColId.set(colInput.clientKey, createdCol.id);
      if (createdCol.isActive) {
        activeColumnIds.add(createdCol.id);
      }
    }

    return { clientKeyToColId, activeColumnIds };
  }

  private async reconcileExistingColumn(
    userId: string,
    loanId: string,
    existingCol: LoanChargeColumn,
    hasAlloc: boolean,
    inputMatch: UpdateLoanPlanRequest['chargeColumns'][number] | undefined,
    clientKeyToColId: Map<string, string>,
    activeColumnIds: Set<string>,
  ): Promise<void> {
    if (!inputMatch) {
      if (hasAlloc) {
        // Archivar hacia adelante sin destruir historial
        await this.loanRepository.saveChargeColumn({
          id: existingCol.id,
          loanId,
          name: existingCol.name,
          expenseAccountId: existingCol.expenseAccountId,
          sortOrder: existingCol.sortOrder,
          isActive: false,
          chargeKind: existingCol.chargeKind ?? 'fixed',
          ruleValue: existingCol.ruleValue ?? 0,
          includedInPayment: Boolean(existingCol.includedInPayment),
        });
        clientKeyToColId.set(existingCol.id, existingCol.id);
      } else {
        // Sin pagos históricos: eliminación física limpia
        await this.loanRepository.deleteChargeColumn(existingCol.id);
      }
      return;
    }

    if (hasAlloc && inputMatch.expenseAccountId !== existingCol.expenseAccountId) {
      throw new DomainValidationException(
        `La columna "${existingCol.name}" ya tiene pagos imputados y no puede cambiar su categoría de gasto.`,
      );
    }

    let nextExpenseAccountId = existingCol.expenseAccountId;
    if (!hasAlloc && inputMatch.expenseAccountId !== existingCol.expenseAccountId) {
      await this.validateExpenseAccount(userId, inputMatch.expenseAccountId);
      nextExpenseAccountId = inputMatch.expenseAccountId;
    }

    const nextIsActive = inputMatch.isActive !== false;
    await this.loanRepository.saveChargeColumn({
      id: existingCol.id,
      loanId,
      name: inputMatch.name.trim(),
      expenseAccountId: nextExpenseAccountId,
      sortOrder: inputMatch.sortOrder ?? existingCol.sortOrder,
      isActive: nextIsActive,
      chargeKind: inputMatch.chargeKind ?? existingCol.chargeKind ?? 'fixed',
      ruleValue: roundMoney(inputMatch.ruleValue ?? existingCol.ruleValue ?? 0, 4),
      includedInPayment:
        inputMatch.includedInPayment !== undefined
          ? Boolean(inputMatch.includedInPayment)
          : Boolean(existingCol.includedInPayment),
    });

    clientKeyToColId.set(existingCol.id, existingCol.id);
    clientKeyToColId.set(inputMatch.clientKey, existingCol.id);
    if (nextIsActive) {
      activeColumnIds.add(existingCol.id);
    }
  }

  private async syncInstallments(
    loanId: string,
    existingColumns: LoanChargeColumn[],
    paidInstallments: LoanInstallment[],
    editableExistingById: Map<string, EditableInstallmentInfo>,
    inputInstallments: UpdateLoanPlanRequest['installments'],
    clientKeyToColId: Map<string, string>,
    activeColumnIds: Set<string>,
    decimals: number,
  ): Promise<number> {
    const paidIds = new Set(paidInstallments.map((p) => p.id));
    const paidNumbers = new Set(paidInstallments.map((p) => p.installmentNumber));
    const incomingEditableIds = new Set(
      inputInstallments.filter((r) => Boolean(r.id)).map((r) => r.id as string),
    );

    this.assertAllocatedInstallmentsPreserved(editableExistingById, incomingEditableIds);

    let newPendingPrincipal = 0;
    const toSaveInstallments: SaveLoanInstallmentInput[] = [];

    for (const rowInput of inputInstallments) {
      const prepared = this.prepareInstallmentSaveInput(
        loanId,
        rowInput,
        paidIds,
        paidNumbers,
        editableExistingById,
        existingColumns,
        clientKeyToColId,
        activeColumnIds,
        decimals,
      );
      newPendingPrincipal += prepared.pendingPrincipal;
      toSaveInstallments.push(prepared.input);
    }

    if (toSaveInstallments.length > 0) {
      await this.loanRepository.saveInstallments(toSaveInstallments);
    }

    const idsToDelete = [...editableExistingById.entries()]
      .filter(([id, info]) => !incomingEditableIds.has(id) && !info.hasActiveAllocations)
      .map(([id]) => id);
    if (idsToDelete.length > 0) {
      await this.loanRepository.deleteInstallments(idsToDelete);
    }

    return roundMoney(newPendingPrincipal, decimals);
  }

  private assertAllocatedInstallmentsPreserved(
    editableExistingById: Map<string, EditableInstallmentInfo>,
    incomingEditableIds: Set<string>,
  ): void {
    for (const [id, info] of editableExistingById.entries()) {
      if (info.hasActiveAllocations && !incomingEditableIds.has(id)) {
        throw new DomainValidationException(
          `La cuota #${info.entity.installmentNumber} tiene pagos registrados y no puede eliminarse.`,
        );
      }
    }
  }

  private prepareInstallmentSaveInput(
    loanId: string,
    rowInput: UpdateLoanPlanRequest['installments'][number],
    paidIds: Set<string>,
    paidNumbers: Set<number>,
    editableExistingById: Map<string, EditableInstallmentInfo>,
    existingColumns: LoanChargeColumn[],
    clientKeyToColId: Map<string, string>,
    activeColumnIds: Set<string>,
    decimals: number,
  ): { input: SaveLoanInstallmentInput; pendingPrincipal: number } {
    if (rowInput.id && paidIds.has(rowInput.id)) {
      throw new DomainValidationException('Las cuotas ya pagadas no pueden modificarse');
    }
    if (paidNumbers.has(rowInput.installmentNumber)) {
      throw new DomainValidationException(
        `El número de cuota #${rowInput.installmentNumber} ya corresponde a una cuota pagada`,
      );
    }

    const existingInfo = rowInput.id ? editableExistingById.get(rowInput.id) : undefined;
    const paidPrincipalOnRow = existingInfo ? existingInfo.paidPrincipal : 0;
    const newPrincipal = roundMoney(Number(rowInput.principalAmount), decimals);

    if (newPrincipal + 0.0001 < paidPrincipalOnRow) {
      throw new DomainValidationException(
        `El capital de la cuota #${rowInput.installmentNumber} no puede ser menor a lo ya pagado (${paidPrincipalOnRow}).`,
      );
    }

    const mappedCharges = this.mapRowCharges(
      rowInput.charges,
      existingColumns,
      clientKeyToColId,
      activeColumnIds,
      decimals,
    );

    return {
      pendingPrincipal: Math.max(0, roundMoney(newPrincipal - paidPrincipalOnRow, decimals)),
      input: {
        ...(existingInfo ? { id: existingInfo.entity.id } : {}),
        loanId,
        installmentNumber: rowInput.installmentNumber,
        dueDate: rowInput.dueDate,
        principalAmount: newPrincipal,
        chargesJson: mappedCharges,
        manualOverridesJson: Array.isArray(rowInput.manualOverrides)
          ? rowInput.manualOverrides.map((key) => clientKeyToColId.get(key) ?? key)
          : (existingInfo?.entity.manualOverridesJson ?? []),
      },
    };
  }

  private mapRowCharges(
    rawCharges: Record<string, number> | undefined,
    existingColumns: LoanChargeColumn[],
    clientKeyToColId: Map<string, string>,
    activeColumnIds: Set<string>,
    decimals: number,
  ): Record<string, number> {
    const mappedCharges: Record<string, number> = {};
    for (const [key, val] of Object.entries(rawCharges || {})) {
      const colId = clientKeyToColId.get(key);
      if (colId && activeColumnIds.has(colId)) {
        mappedCharges[colId] = roundMoney(Number(val || 0), decimals);
      }
    }
    for (const col of existingColumns) {
      if (!activeColumnIds.has(col.id)) {
        mappedCharges[col.id] = 0;
      }
    }
    return mappedCharges;
  }

  private async postCapitalAdjustment(
    userId: string,
    loan: Loan,
    hasNoPaidInstallments: boolean,
    newPendingPrincipal: number,
    deltaPrincipal: number,
    rateToBase: number,
    adjustment: UpdateLoanPlanRequest['capitalAdjustment'],
    nextName: string,
  ): Promise<{ initialPrincipal: number; initialTransactionId: string } | null> {
    if (!adjustment) {
      throw new DomainValidationException(
        'El capital pendiente cambió; debés seleccionar cómo reflejar el ajuste en tu Balance.',
      );
    }

    if (adjustment.type === 'ESTIMATE_CORRECTION') {
      const capitalAcc = await this.systemAccountService.getOrCreateSystemAccount(
        userId,
        'CAPITAL',
      );
      const initialEntries = loan.initialTransaction?.entries || [];
      const openedAgainstCapital =
        initialEntries.length > 0 && initialEntries.some((e) => e.accountId === capitalAcc.id);

      if (hasNoPaidInstallments && openedAgainstCapital && loan.initialTransactionId) {
        const replacementAmountBase = roundMoney(Math.max(0, newPendingPrincipal) * rateToBase, 4);
        const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
          accountingDate: loan.openingDate,
          description: `[Préstamo] Apertura estimada · ${nextName}`,
          debitAccountId: capitalAcc.id,
          creditAccountId: loan.liabilityAccountId,
          amountBase: replacementAmountBase,
          originModule: 'LOAN',
          originEntityId: loan.id,
        });
        await this.loanRepository.updateLoan(loan.id, userId, {
          initialPrincipal: newPendingPrincipal,
          initialTransactionId: transaction.id!,
        });
        await this.systemAccountService.deleteTransactionWithBalances(
          userId,
          loan.initialTransactionId,
        );
        return {
          initialPrincipal: newPendingPrincipal,
          initialTransactionId: transaction.id!,
        };
      }

      const isIncrease = deltaPrincipal > 0;
      const debitAccountId = isIncrease ? capitalAcc.id : loan.liabilityAccountId;
      const creditAccountId = isIncrease ? loan.liabilityAccountId : capitalAcc.id;
      const adjAmountBase = roundMoney(Math.abs(deltaPrincipal) * rateToBase, 4);
      await this.systemAccountService.postDoubleEntry(userId, {
        accountingDate: adjustment.adjustmentDate,
        description: `[Préstamo] Corrección de estimación · ${nextName}`,
        debitAccountId,
        creditAccountId,
        amountBase: adjAmountBase,
        originModule: 'LOAN',
        originEntityId: loan.id,
      });
      return null;
    }

    const isIncrease = deltaPrincipal > 0;
    const counterpartAccountId = await this.resolveAdjustmentCounterpart(
      userId,
      adjustment,
      isIncrease,
    );
    const debitAccountId = isIncrease ? counterpartAccountId : loan.liabilityAccountId;
    const creditAccountId = isIncrease ? loan.liabilityAccountId : counterpartAccountId;
    const adjAmountBase = roundMoney(Math.abs(deltaPrincipal) * rateToBase, 4);

    await this.systemAccountService.postDoubleEntry(userId, {
      accountingDate: adjustment.adjustmentDate,
      description: `[Préstamo] Ajuste de capital (${
        isIncrease ? 'ampliación' : 'amortización/rebaja'
      }) · ${nextName}`,
      debitAccountId,
      creditAccountId,
      amountBase: adjAmountBase,
      originModule: 'LOAN',
      originEntityId: loan.id,
    });
    return null;
  }

  private async resolveAdjustmentCounterpart(
    userId: string,
    adj: NonNullable<UpdateLoanPlanRequest['capitalAdjustment']>,
    isIncrease: boolean,
  ): Promise<string> {
    if (adj.type === 'CASH_TRANSFER') {
      const cashAcc = await this.validateLiquidAccount(
        userId,
        adj.cashAccountId!,
        'Cuenta bancaria / efectivo del ajuste',
      );
      return cashAcc.id!;
    }

    if (adj.type === 'CATEGORY') {
      return this.resolveCategoryAdjustmentCounterpart(userId, adj.categoryAccountId!, isIncrease);
    }

    const capitalAcc = await this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL');
    return capitalAcc.id;
  }

  private async resolveCategoryAdjustmentCounterpart(
    userId: string,
    categoryAccountId: string,
    isIncrease: boolean,
  ): Promise<string> {
    const catAcc = await this.accountRepository.findById(categoryAccountId, userId);
    if (!catAcc) {
      throw new EntityNotFoundException('Categoría del ajuste no encontrada');
    }
    if (catAcc.status === 'INACTIVE') {
      throw new DomainValidationException(`La categoría "${catAcc.name}" está inactiva`);
    }
    if (catAcc.isCashOrBank || isControlAccount(catAcc)) {
      throw new DomainValidationException(
        `La cuenta "${catAcc.name}" debe ser una categoría operable`,
      );
    }
    const expectedType = isIncrease ? 'EXPENSE' : 'INCOME';
    if (catAcc.type !== expectedType) {
      const actionLabel = isIncrease ? 'incrementos' : 'rebajas';
      const typeLabel = expectedType === 'EXPENSE' ? 'Gasto' : 'Ingreso';
      throw new DomainValidationException(
        `Para ${actionLabel} de deuda debés elegir una categoría de ${typeLabel}`,
      );
    }
    return catAcc.id!;
  }

  private async syncLiabilityAccountName(
    userId: string,
    loan: Loan,
    nextName: string,
  ): Promise<void> {
    if (nextName === loan.name || !loan.liabilityAccountId) {
      return;
    }
    const uniqueName = await this.systemAccountService.resolveUniqueAccountName(
      userId,
      nextName,
      loan.liabilityAccountId,
    );
    const liabilityAcc = await this.accountRepository.findById(loan.liabilityAccountId, userId);
    if (liabilityAcc) {
      liabilityAcc.name = uniqueName;
      await this.accountRepository.save(liabilityAcc);
    }
  }
}
