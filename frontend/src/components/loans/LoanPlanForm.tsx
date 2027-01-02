'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE,
  type CreateLoanRequest,
  type LoanCapitalAdjustmentType,
  type LoanChargeColumnInput,
  type LoanDto,
  type LoanInstallmentInput,
  type PlanCellOverrideMap,
  type PlanChargeRule,
  type UpdateLoanPlanRequest,
} from '@sistema-contable/shared';
import { ArrowLeft, Lock } from 'lucide-react';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { CC_INPUT_CLASS } from '../credit-cards/credit-card-ui';
import {
  PlanField,
  PlanSegmented,
  UnifiedPlanCalculator,
  createEmptyUnifiedPlanState,
  useUnifiedPlanState,
  type UnifiedPlanState,
} from '../installment-calculator';
import { getTodayLocalIso, pickDefaultInterestExpenseAccount } from './loan-ui';

export interface CurrencyItem extends CurrencyInfo {
  id: string;
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
  isBase?: boolean;
}

interface LoanPlanFormProps {
  mode: 'create' | 'edit';
  initialLoan?: LoanDto;
  initialIntent?: 'prepay';
  accounts: AccountOption[];
  currencies: CurrencyItem[];
  onAccountsChanged?: (accounts: AccountOption[]) => void;
}

function resolveInitialCurrency(
  mode: 'create' | 'edit',
  initialLoan: LoanDto | undefined,
  currencies: CurrencyItem[],
): CurrencyItem {
  if (mode === 'edit' && initialLoan) {
    const found = currencies.find((c) => c.id === initialLoan.currencyId);
    if (found) return found;
    return {
      id: initialLoan.currencyId,
      code: initialLoan.currencyCode,
      name: initialLoan.currencyCode,
      symbol: initialLoan.currencySymbol,
      decimalPlaces: initialLoan.decimalPlaces,
    };
  }
  return (
    currencies.find((c) => c.isBase) ??
    currencies[0] ?? {
      id: '',
      code: 'PYG',
      name: 'Guaraní Paraguayo',
      symbol: '₲',
      decimalPlaces: 0,
    }
  );
}

function buildEditInitialState(loan: LoanDto): {
  initialState: UnifiedPlanState;
  lockedPaidCount: number;
  lockedPaidPrincipal: number;
  originalPendingPrincipal: number;
  interestColumnId: string | null;
} {
  const paidInstallments = loan.installments.filter((i) => i.status === 'PAID');
  const pendingInstallments = loan.installments.filter((i) => i.status !== 'PAID');
  const activeColumns = loan.chargeColumns.filter((c) => c.isActive);
  const interestCol =
    activeColumns.find(
      (c) => c.chargeKind === 'calc' || c.name.trim().toLowerCase().includes('inter'),
    ) ?? null;

  const customCharges: PlanChargeRule[] = activeColumns
    .filter((c) => c.id !== interestCol?.id)
    .map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.chargeKind && c.chargeKind !== 'calc' ? c.chargeKind : 'fixed',
      value: Number(c.ruleValue ?? 0),
      included: Boolean(c.includedInPayment),
      expenseAccountId: c.expenseAccountId,
    }));

  const overrides: PlanCellOverrideMap = {};
  pendingInstallments.forEach((inst, idx) => {
    const rowOverride: Record<string, number | string> = {};
    const marks = inst.manualOverrides ?? [];
    if (marks.includes('date')) rowOverride.date = inst.dueDate;
    if (marks.includes('principal')) rowOverride.principal = inst.principalAmount;
    if (interestCol && marks.includes('interest')) {
      rowOverride.interest = inst.charges[interestCol.id] ?? 0;
    }
    for (const c of customCharges) {
      if (marks.includes(c.id)) {
        rowOverride[c.id] = inst.charges[c.id] ?? 0;
      }
    }
    if (Object.keys(rowOverride).length > 0) {
      overrides[idx] = rowOverride;
    }
  });

  const pendingPrincipal = pendingInstallments.reduce((s, i) => s + i.pendingPrincipal, 0);
  const firstPending = pendingInstallments[0];
  const firstInterest =
    interestCol && firstPending ? Number(firstPending.charges[interestCol.id] ?? 0) : 0;
  const firstIncludedCharges = firstPending
    ? customCharges
        .filter((c) => c.included)
        .reduce((sum, c) => sum + Number(firstPending.charges[c.id] ?? 0), 0)
    : 0;
  const firstTotal = firstPending
    ? firstPending.principalAmount + firstInterest + firstIncludedCharges
    : 0;
  const meta = loan.calculatorMeta;

  return {
    initialState: {
      isNew: false,
      name: loan.name,
      accountId: loan.defaultPaymentAccountId ?? '',
      eventDate: loan.openingDate,
      statementPeriod: (firstPending?.dueDate ?? getTodayLocalIso()).slice(0, 7),
      firstDue: firstPending?.dueDate ?? getTodayLocalIso(),
      startNumber: String(firstPending?.installmentNumber ?? loan.startInstallmentNumber),
      count: Math.max(1, pendingInstallments.length),
      pmt: firstTotal,
      capital: pendingPrincipal,
      rate: Number(loan.annualRate ?? DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE),
      solve: meta?.solve ?? 'rate',
      typed: meta?.typed ?? { pmt: true, capital: true, rate: !loan.isEstimated },
      charges: customCharges,
      overrides,
      rowIds: pendingInstallments.map((i) => i.id),
    },
    lockedPaidCount: paidInstallments.length,
    lockedPaidPrincipal: paidInstallments.reduce((s, i) => s + i.paidPrincipal, 0),
    originalPendingPrincipal: pendingPrincipal,
    interestColumnId: interestCol?.id ?? null,
  };
}

function validateLoanSubmit(params: {
  mode: 'create' | 'edit';
  name: string;
  planReady: boolean;
  rows: ReadonlyArray<{ principal: number }>;
  skipDisbursement: boolean;
  isNew: boolean;
  disbursementAccountId: string;
  needsAdjustment: boolean;
  adjustmentType: LoanCapitalAdjustmentType | '';
  adjustmentCashAccountId: string;
  adjustmentCategoryAccountId: string;
}): string | null {
  if (!params.name.trim()) return 'Ingresá un nombre para el préstamo.';
  if (!params.planReady || params.rows.length === 0) {
    return 'Completá la cuota o el capital para generar el plan.';
  }
  if (params.rows.some((r) => r.principal <= 0)) {
    return 'El capital de cada cuota debe ser mayor a 0.';
  }
  if (
    params.mode === 'create' &&
    params.isNew &&
    !params.skipDisbursement &&
    !params.disbursementAccountId
  ) {
    return 'Elegí la cuenta donde entró el desembolso.';
  }
  if (!params.needsAdjustment) return null;
  if (!params.adjustmentType) return 'Elegí cómo registrar el cambio de capital.';
  if (params.adjustmentType === 'CASH_TRANSFER' && !params.adjustmentCashAccountId) {
    return 'Elegí la cuenta bancaria o de efectivo del movimiento.';
  }
  if (params.adjustmentType === 'CATEGORY' && !params.adjustmentCategoryAccountId) {
    return 'Elegí la categoría del ajuste.';
  }
  return null;
}

function buildCapitalAdjustmentPayload(params: {
  needsAdjustment: boolean;
  adjustmentType: LoanCapitalAdjustmentType | '';
  adjustmentCashAccountId: string;
  adjustmentCategoryAccountId: string;
  adjustmentDate: string;
}): UpdateLoanPlanRequest['capitalAdjustment'] {
  if (!params.needsAdjustment || !params.adjustmentType) return null;
  return {
    type: params.adjustmentType,
    cashAccountId:
      params.adjustmentType === 'CASH_TRANSFER' ? params.adjustmentCashAccountId : null,
    categoryAccountId:
      params.adjustmentType === 'CATEGORY' ? params.adjustmentCategoryAccountId : null,
    adjustmentDate: params.adjustmentDate,
  };
}

function resolveDisbursementField(
  mode: 'create' | 'edit',
  isNew: boolean,
  skipDisbursement: boolean,
  disbursementAccountId: string,
): string | null {
  return mode === 'create' && isNew && !skipDisbursement ? disbursementAccountId : null;
}

function AdjustmentSection({
  isEstimated,
  deltaPrincipal,
  currency,
  accounts,
  adjustmentType,
  onTypeChange,
  adjustmentCashAccountId,
  onCashAccountChange,
  adjustmentCategoryAccountId,
  onCategoryAccountChange,
  adjustmentDate,
  onDateChange,
}: {
  isEstimated: boolean;
  deltaPrincipal: number;
  currency: CurrencyItem;
  accounts: AccountOption[];
  adjustmentType: LoanCapitalAdjustmentType | '';
  onTypeChange: (t: LoanCapitalAdjustmentType) => void;
  adjustmentCashAccountId: string;
  onCashAccountChange: (id: string) => void;
  adjustmentCategoryAccountId: string;
  onCategoryAccountChange: (id: string) => void;
  adjustmentDate: string;
  onDateChange: (d: string) => void;
}) {
  const adjustmentOptions: Array<{ id: LoanCapitalAdjustmentType; label: string }> = [
    ...(isEstimated
      ? [{ id: 'ESTIMATE_CORRECTION' as const, label: 'Corregir datos estimados' }]
      : []),
    { id: 'CASH_TRANSFER', label: 'Adelanté desde mi cuenta' },
    { id: 'CAPITAL_ADJUSTMENT', label: 'Ajuste de capital' },
    { id: 'CATEGORY', label: 'Categoría' },
  ];

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong className="text-sm font-semibold text-foreground">
          El capital pendiente cambió
        </strong>
        <span className="text-xs font-bold tabular-nums text-foreground">
          {deltaPrincipal > 0 ? '+' : '−'} {formatCurrency(Math.abs(deltaPrincipal), currency)}
        </span>
      </div>
      <PlanSegmented
        ariaLabel="Cómo registrar el cambio de capital"
        value={adjustmentType}
        onChange={onTypeChange}
        options={adjustmentOptions}
      />
      {adjustmentType === 'CASH_TRANSFER' && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={adjustmentCashAccountId || undefined}
          onSelect={(a) => onCashAccountChange(a.id)}
          filterMode="CASH_BANK"
          label="Cuenta bancaria o de efectivo"
          baseCurrency={currency}
        />
      )}
      {adjustmentType === 'CATEGORY' && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={adjustmentCategoryAccountId || undefined}
          onSelect={(a) => onCategoryAccountChange(a.id)}
          filterMode={deltaPrincipal > 0 ? 'EXPENSES' : 'INCOMES'}
          label={deltaPrincipal > 0 ? 'Categoría de gasto' : 'Categoría de ingreso'}
          baseCurrency={currency}
        />
      )}
      {adjustmentType && adjustmentType !== 'ESTIMATE_CORRECTION' && (
        <PlanField label="Fecha del ajuste">
          <input
            type="date"
            className={cn(CC_INPUT_CLASS, 'tabular-nums')}
            value={adjustmentDate}
            onChange={(e) => e.target.value && onDateChange(e.target.value)}
          />
        </PlanField>
      )}
    </div>
  );
}

export default function LoanPlanForm({
  mode,
  initialLoan,
  initialIntent,
  accounts,
  currencies,
}: LoanPlanFormProps) {
  const router = useRouter();
  const todayIso = getTodayLocalIso();
  const defaultCurrency = useMemo(
    () => resolveInitialCurrency(mode, initialLoan, currencies),
    [mode, initialLoan, currencies],
  );
  const [currencyId, setCurrencyId] = useState(defaultCurrency.id);
  const currency = useMemo(
    () => currencies.find((c) => c.id === currencyId) ?? defaultCurrency,
    [currencies, currencyId, defaultCurrency],
  );

  const editMeta = useMemo(
    () => (mode === 'edit' && initialLoan ? buildEditInitialState(initialLoan) : null),
    [mode, initialLoan],
  );

  const initialState = useMemo<UnifiedPlanState>(() => {
    if (editMeta) return editMeta.initialState;
    return createEmptyUnifiedPlanState({
      product: 'loan',
      firstDue: todayIso,
      eventDate: todayIso,
      isNew: false,
    });
  }, [editMeta, todayIso]);

  const calc = useUnifiedPlanState({
    product: 'loan',
    initialState,
    decimalPlaces: currency.decimalPlaces,
  });

  const [disbursementAccountId, setDisbursementAccountId] = useState('');
  const [adjustmentType, setAdjustmentType] = useState<LoanCapitalAdjustmentType | ''>(
    initialIntent === 'prepay' ? 'CASH_TRANSFER' : '',
  );
  const [adjustmentCashAccountId, setAdjustmentCashAccountId] = useState('');
  const [adjustmentCategoryAccountId, setAdjustmentCategoryAccountId] = useState('');
  const [adjustmentDate, setAdjustmentDate] = useState(todayIso);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deltaPrincipal =
    mode === 'edit' && editMeta
      ? Math.round((calc.computed.summary.capital - editMeta.originalPendingPrincipal) * 100) / 100
      : 0;
  const needsAdjustment =
    mode === 'edit' && Math.abs(deltaPrincipal) > CREDIT_CARD_BALANCE_TOLERANCE;

  const defaultInterestExpenseAccountId = useMemo(
    () => pickDefaultInterestExpenseAccount(accounts)?.id ?? '',
    [accounts],
  );

  const buildColumnsAndRows = (): {
    chargeColumns: LoanChargeColumnInput[];
    installments: LoanInstallmentInput[];
    validationError: string | null;
  } => {
    const hasPositiveInterest = calc.computed.rows.some((r) => r.interest > 0);
    const chargeColumns: LoanChargeColumnInput[] = [];
    let interestClientKey: string | null = null;

    if (hasPositiveInterest || editMeta?.interestColumnId) {
      if (!defaultInterestExpenseAccountId && !editMeta?.interestColumnId) {
        return {
          chargeColumns: [],
          installments: [],
          validationError: 'Necesitás al menos una categoría de gasto para registrar intereses.',
        };
      }
      const existingCol = initialLoan?.chargeColumns.find(
        (c) => c.id === editMeta?.interestColumnId,
      );
      interestClientKey = existingCol?.id ?? 'col_interest';
      chargeColumns.push({
        ...(existingCol ? { id: existingCol.id } : {}),
        clientKey: interestClientKey,
        name: existingCol?.name ?? 'Interés',
        expenseAccountId: existingCol?.expenseAccountId ?? defaultInterestExpenseAccountId ?? '',
        isActive: true,
        sortOrder: 0,
        chargeKind: 'calc',
        ruleValue: 0,
        includedInPayment: false,
      });
    }

    for (let idx = 0; idx < calc.state.charges.length; idx += 1) {
      const rule = calc.state.charges[idx];
      if (!rule.expenseAccountId) {
        return {
          chargeColumns: [],
          installments: [],
          validationError: `Elegí una categoría de gasto para el cargo "${rule.name}".`,
        };
      }
      const existing = initialLoan?.chargeColumns.find((c) => c.id === rule.id);
      chargeColumns.push({
        ...(existing ? { id: existing.id } : {}),
        clientKey: rule.id,
        name: rule.name,
        expenseAccountId: rule.expenseAccountId,
        isActive: true,
        sortOrder: chargeColumns.length,
        chargeKind: rule.kind,
        ruleValue: rule.value,
        includedInPayment: rule.included,
      });
    }

    const installments: LoanInstallmentInput[] = calc.computed.rows.map((row, idx) => {
      const charges: Record<string, number> = {};
      if (interestClientKey) {
        charges[interestClientKey] = row.interest;
      }
      for (const rule of calc.state.charges) {
        charges[rule.id] = row.charges[rule.id] ?? 0;
      }
      const rowOverride = calc.state.overrides[idx] ?? {};
      const rowId = calc.state.rowIds?.[idx];
      return {
        ...(rowId ? { id: rowId } : {}),
        installmentNumber: calc.computed.startNumber + idx,
        dueDate: row.date,
        principalAmount: row.principal,
        charges,
        manualOverrides: Object.keys(rowOverride),
      };
    });

    return { chargeColumns, installments, validationError: null };
  };

  const handleSubmit = async () => {
    setError(null);
    const skipDisbursement = mode === 'create' && calc.state.isNew && !calc.state.typed.capital;
    const submitError = validateLoanSubmit({
      mode,
      name: calc.state.name,
      planReady: calc.computed.plan.ready,
      rows: calc.computed.rows,
      skipDisbursement,
      isNew: calc.state.isNew,
      disbursementAccountId,
      needsAdjustment,
      adjustmentType,
      adjustmentCashAccountId,
      adjustmentCategoryAccountId,
    });
    if (submitError) {
      setError(submitError);
      return;
    }

    const { chargeColumns, installments, validationError } = buildColumnsAndRows();
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSaving(true);
    try {
      if (mode === 'create') {
        const payload: CreateLoanRequest = {
          name: calc.state.name.trim(),
          currencyId: currency.id || undefined,
          openingMode: calc.state.isNew ? 'NEW' : 'ONGOING',
          openingDate: calc.state.eventDate,
          disbursementAccountId: resolveDisbursementField(
            mode,
            calc.state.isNew,
            skipDisbursement,
            disbursementAccountId,
          ),
          defaultPaymentAccountId: calc.state.accountId || null,
          annualRate: calc.computed.effectiveRate,
          isEstimated: calc.computed.estimated || skipDisbursement,
          skipDisbursementEntry: skipDisbursement,
          calculatorMeta: calc.computed.calculatorMeta,
          startInstallmentNumber: calc.computed.startNumber,
          totalInstallmentsCount: calc.computed.startNumber + installments.length - 1,
          chargeColumns,
          installments,
        };
        const created = await api.loans.create(payload);
        router.push(`/loans/${created.id}`);
      } else if (initialLoan) {
        const payload: UpdateLoanPlanRequest = {
          name: calc.state.name.trim(),
          annualRate: calc.computed.effectiveRate,
          isEstimated: calc.computed.estimated,
          calculatorMeta: calc.computed.calculatorMeta,
          defaultPaymentAccountId: calc.state.accountId || null,
          chargeColumns,
          installments,
          capitalAdjustment: buildCapitalAdjustmentPayload({
            needsAdjustment,
            adjustmentType,
            adjustmentCashAccountId,
            adjustmentCategoryAccountId,
            adjustmentDate,
          }),
        };
        await api.loans.updatePlan(initialLoan.id, payload);
        router.push(`/loans/${initialLoan.id}`);
      }
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudo guardar el préstamo.'));
    } finally {
      setIsSaving(false);
    }
  };

  const extraFields = (
    <div className="space-y-4">
      {mode === 'create' && currencies.length > 1 && (
        <PlanField label="Moneda">
          <select
            aria-label="Moneda"
            className={CC_INPUT_CLASS}
            value={currencyId}
            onChange={(e) => setCurrencyId(e.target.value)}
          >
            {currencies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.symbol}
              </option>
            ))}
          </select>
        </PlanField>
      )}

      {mode === 'create' && calc.state.isNew && calc.state.typed.capital && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={disbursementAccountId || undefined}
          onSelect={(a) => setDisbursementAccountId(a.id)}
          filterMode="CASH_BANK"
          label="Cuenta donde entró el dinero"
          placeholder="Elegir cuenta…"
          baseCurrency={currency}
        />
      )}

      {mode === 'create' && calc.state.isNew && (
        <PlanField label="Fecha del desembolso">
          <input
            type="date"
            className={cn(CC_INPUT_CLASS, 'tabular-nums')}
            value={calc.state.eventDate}
            onChange={(e) => e.target.value && calc.patch({ eventDate: e.target.value })}
          />
        </PlanField>
      )}

      <AccountPickerSheet
        accounts={accounts}
        selectedAccountId={calc.state.accountId || undefined}
        onSelect={(a) => calc.patch({ accountId: a.id })}
        filterMode="CASH_BANK"
        label="Cuenta de pago habitual"
        placeholder="Elegir cuenta…"
        baseCurrency={currency}
      />

      {editMeta && editMeta.lockedPaidCount > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          <Lock className="h-4 w-4 shrink-0" />
          <span className="tabular-nums">
            {editMeta.lockedPaidCount}{' '}
            {editMeta.lockedPaidCount === 1
              ? 'cuota pagada bloqueada'
              : 'cuotas pagadas bloqueadas'}{' '}
            ({formatCurrency(editMeta.lockedPaidPrincipal, currency)})
          </span>
        </div>
      )}
    </div>
  );

  const beforeSubmitContent = needsAdjustment ? (
    <AdjustmentSection
      isEstimated={Boolean(initialLoan?.isEstimated)}
      deltaPrincipal={deltaPrincipal}
      currency={currency}
      accounts={accounts}
      adjustmentType={adjustmentType}
      onTypeChange={setAdjustmentType}
      adjustmentCashAccountId={adjustmentCashAccountId}
      onCashAccountChange={setAdjustmentCashAccountId}
      adjustmentCategoryAccountId={adjustmentCategoryAccountId}
      onCategoryAccountChange={setAdjustmentCategoryAccountId}
      adjustmentDate={adjustmentDate}
      onDateChange={setAdjustmentDate}
    />
  ) : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link
          href={mode === 'edit' && initialLoan ? `/loans/${initialLoan.id}` : '/loans'}
          aria-label="Volver"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          {mode === 'edit' ? 'Editar préstamo' : 'Nuevo préstamo'}
        </h1>
      </div>

      <UnifiedPlanCalculator
        product="loan"
        mode={mode}
        currency={currency}
        accounts={accounts}
        state={calc.state}
        computed={calc.computed}
        hasUndo={calc.hasUndo}
        isSaving={isSaving}
        error={error}
        submitLabel={mode === 'edit' ? 'Guardar cambios' : 'Guardar préstamo'}
        onPatch={calc.patch}
        onSetLever={calc.setLever}
        isAuto={calc.isAuto}
        shownValue={calc.shownValue}
        onCellChange={calc.setCell}
        onCellRelease={calc.releaseCell}
        onResetRow={calc.releaseRow}
        onResetAllOverrides={calc.resetAllOverrides}
        onAddCharge={calc.addCharge}
        onRemoveCharge={calc.removeCharge}
        onSaveUndoSnapshot={calc.saveUndoSnapshot}
        onUndo={calc.undo}
        isEdited={calc.isEdited}
        onSubmit={handleSubmit}
        onCancel={() =>
          router.push(mode === 'edit' && initialLoan ? `/loans/${initialLoan.id}` : '/loans')
        }
        extraFields={extraFields}
        beforeSubmitContent={beforeSubmitContent}
      />
    </div>
  );
}
