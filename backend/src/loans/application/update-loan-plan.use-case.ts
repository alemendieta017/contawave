import { Injectable } from '@nestjs/common';
import {
  LoanDto,
  UpdateLoanPlanRequest,
  UpdateLoanPlanRequestSchema,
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
import { calculateLoanInstallmentDerived, roundMoney } from '../domain/loan-calculator';
import { LoanInstallment } from '../domain/loan.model';
import { LoanRepository, SaveLoanInstallmentInput } from '../domain/repositories/loan.repository';
import { GetLoansUseCase } from './get-loans.use-case';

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

  private async validateLiquidAccount(
    userId: string,
    accountId: string,
    label: string,
  ): Promise<Account> {
    const account = await this.accountRepository.findById(accountId, userId);
    if (!account) {
      throw new EntityNotFoundException(`${label} no encontrada`);
    }
    if (account.status === 'INACTIVE') {
      throw new DomainValidationException(`La cuenta "${account.name}" está inactiva`);
    }
    if (!account.isCashOrBank || isControlAccount(account)) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" debe ser una cuenta líquida (efectivo o banco)`,
      );
    }
    return account;
  }

  private async validateExpenseAccount(userId: string, accountId: string): Promise<Account> {
    const account = await this.accountRepository.findById(accountId, userId);
    if (!account) {
      throw new EntityNotFoundException(`Categoría de gasto con ID ${accountId} no encontrada`);
    }
    if (account.status === 'INACTIVE') {
      throw new DomainValidationException(`La categoría "${account.name}" está inactiva`);
    }
    if (account.type !== 'EXPENSE' || account.isCashOrBank || isControlAccount(account)) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" debe ser una categoría de Gasto operable`,
      );
    }
    return account;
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

        const paidInstallments: LoanInstallment[] = [];
        const editableExistingById = new Map<
          string,
          {
            entity: LoanInstallment;
            paidPrincipal: number;
            hasActiveAllocations: boolean;
          }
        >();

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
        oldPendingPrincipal = roundMoney(oldPendingPrincipal, decimals);

        if (paidInstallments.length + parsed.installments.length < 1) {
          throw new DomainValidationException(
            'El préstamo debe conservar al menos 1 cuota en su plan',
          );
        }

        // Determinar columnas con historial real de pagos
        const colHasAllocations = new Map<string, boolean>();
        for (const col of existingColumns) {
          const hasAlloc = existingInstallments.some((inst) =>
            (inst.allocations || []).some(
              (a) => Number((a.allocatedChargesJson || {})[col.id] || 0) > 0,
            ),
          );
          colHasAllocations.set(col.id, hasAlloc);
        }

        // 1. Reconciliar columnas de cargo
        const clientKeyToColId = new Map<string, string>();
        const activeColumnIds = new Set<string>();
        const inputColById = new Map(
          parsed.chargeColumns.filter((c) => Boolean(c.id)).map((c) => [c.id as string, c]),
        );

        for (const existingCol of existingColumns) {
          const hasAlloc = Boolean(colHasAllocations.get(existingCol.id));
          const inputMatch = inputColById.get(existingCol.id);

          if (inputMatch) {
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
              loanId: loan.id,
              name: inputMatch.name.trim(),
              expenseAccountId: nextExpenseAccountId,
              sortOrder: inputMatch.sortOrder ?? existingCol.sortOrder,
              isActive: nextIsActive,
            });

            clientKeyToColId.set(existingCol.id, existingCol.id);
            clientKeyToColId.set(inputMatch.clientKey, existingCol.id);
            if (nextIsActive) {
              activeColumnIds.add(existingCol.id);
            }
          } else if (hasAlloc) {
            // Archivar hacia adelante sin destruir historial
            await this.loanRepository.saveChargeColumn({
              id: existingCol.id,
              loanId: loan.id,
              name: existingCol.name,
              expenseAccountId: existingCol.expenseAccountId,
              sortOrder: existingCol.sortOrder,
              isActive: false,
            });
            clientKeyToColId.set(existingCol.id, existingCol.id);
          } else {
            // Sin pagos históricos: eliminación física limpia
            await this.loanRepository.deleteChargeColumn(existingCol.id);
          }
        }

        for (let idx = 0; idx < parsed.chargeColumns.length; idx++) {
          const colInput = parsed.chargeColumns[idx];
          if (colInput.id && existingColumns.some((c) => c.id === colInput.id)) {
            continue;
          }
          await this.validateExpenseAccount(userId, colInput.expenseAccountId);
          const createdCol = await this.loanRepository.saveChargeColumn({
            loanId: loan.id,
            name: colInput.name.trim(),
            expenseAccountId: colInput.expenseAccountId,
            isActive: colInput.isActive !== false,
            sortOrder: colInput.sortOrder ?? idx,
          });
          clientKeyToColId.set(colInput.clientKey, createdCol.id);
          if (createdCol.isActive) {
            activeColumnIds.add(createdCol.id);
          }
        }

        // 2. Validar protección de cuotas PAID y cuotas con pagos parciales
        const paidIds = new Set(paidInstallments.map((p) => p.id));
        const paidNumbers = new Set(paidInstallments.map((p) => p.installmentNumber));
        const incomingEditableIds = new Set(
          parsed.installments.filter((r) => Boolean(r.id)).map((r) => r.id as string),
        );

        for (const [id, info] of editableExistingById.entries()) {
          if (info.hasActiveAllocations && !incomingEditableIds.has(id)) {
            throw new DomainValidationException(
              `La cuota #${info.entity.installmentNumber} tiene pagos registrados y no puede eliminarse.`,
            );
          }
        }

        let newPendingPrincipal = 0;
        const toSaveInstallments: SaveLoanInstallmentInput[] = [];

        for (const rowInput of parsed.installments) {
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

          const mappedCharges: Record<string, number> = {};
          for (const [key, val] of Object.entries(rowInput.charges || {})) {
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

          newPendingPrincipal += Math.max(
            0,
            roundMoney(newPrincipal - paidPrincipalOnRow, decimals),
          );

          toSaveInstallments.push({
            ...(existingInfo ? { id: existingInfo.entity.id } : {}),
            loanId: loan.id,
            installmentNumber: rowInput.installmentNumber,
            dueDate: rowInput.dueDate,
            principalAmount: newPrincipal,
            chargesJson: mappedCharges,
          });
        }

        if (toSaveInstallments.length > 0) {
          await this.loanRepository.saveInstallments(toSaveInstallments);
        }

        const idsToDelete: string[] = [];
        for (const [id, info] of editableExistingById.entries()) {
          if (!incomingEditableIds.has(id) && !info.hasActiveAllocations) {
            idsToDelete.push(id);
          }
        }
        if (idsToDelete.length > 0) {
          await this.loanRepository.deleteInstallments(idsToDelete);
        }

        newPendingPrincipal = roundMoney(newPendingPrincipal, decimals);
        const deltaPrincipal = roundMoney(newPendingPrincipal - oldPendingPrincipal, decimals);

        // 3. Si cambió el capital pendiente total, exigir contrapartida y emitir asiento de ajuste
        if (Math.abs(deltaPrincipal) > 0.0001) {
          if (!parsed.capitalAdjustment) {
            throw new DomainValidationException(
              'El capital pendiente cambió; debés seleccionar cómo reflejar el ajuste en tu Balance.',
            );
          }

          const adj = parsed.capitalAdjustment;
          const isIncrease = deltaPrincipal > 0;
          let counterpartAccountId: string;

          if (adj.type === 'CASH_TRANSFER') {
            const cashAcc = await this.validateLiquidAccount(
              userId,
              adj.cashAccountId!,
              'Cuenta bancaria / efectivo del ajuste',
            );
            counterpartAccountId = cashAcc.id!;
          } else if (adj.type === 'CATEGORY') {
            const catAcc = await this.accountRepository.findById(adj.categoryAccountId!, userId);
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
              throw new DomainValidationException(
                `Para ${isIncrease ? 'incrementos' : 'rebajas'} de deuda debés elegir una categoría de ${
                  expectedType === 'EXPENSE' ? 'Gasto' : 'Ingreso'
                }`,
              );
            }
            counterpartAccountId = catAcc.id!;
          } else {
            const capitalAcc = await this.systemAccountService.getOrCreateSystemAccount(
              userId,
              'CAPITAL',
            );
            counterpartAccountId = capitalAcc.id;
          }

          const debitAccountId = isIncrease ? counterpartAccountId : loan.liabilityAccountId;
          const creditAccountId = isIncrease ? loan.liabilityAccountId : counterpartAccountId;
          const adjAmountBase = roundMoney(Math.abs(deltaPrincipal) * rateToBase, 4);

          await this.systemAccountService.postDoubleEntry(userId, {
            accountingDate: adj.adjustmentDate,
            description: `[Préstamo] Ajuste de capital (${
              isIncrease ? 'ampliación' : 'amortización/rebaja'
            }) · ${parsed.name.trim()}`,
            debitAccountId,
            creditAccountId,
            amountBase: adjAmountBase,
            originModule: 'LOAN',
            originEntityId: loan.id,
          });
        }

        // 4. Sincronizar metadatos del préstamo y nombre de cuenta de Pasivo
        const nextName = parsed.name.trim();
        if (nextName !== loan.name && loan.liabilityAccountId) {
          const uniqueName = await this.systemAccountService.resolveUniqueAccountName(
            userId,
            nextName,
            loan.liabilityAccountId,
          );
          const liabilityAcc = await this.accountRepository.findById(
            loan.liabilityAccountId,
            userId,
          );
          if (liabilityAcc) {
            liabilityAcc.name = uniqueName;
            await this.accountRepository.save(liabilityAcc);
          }
        }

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
          defaultPaymentAccountId: nextDefaultPaymentAccountId,
          totalInstallmentsCount: nextTotalInstallmentsCount,
          status: nextStatus,
        });
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getLoansUseCase.getById(userId, loanId);
  }
}
