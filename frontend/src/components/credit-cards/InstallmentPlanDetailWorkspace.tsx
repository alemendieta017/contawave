'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  addMonthsToPeriod,
  computeCycleDatesForPeriod,
  type CreditCardDetailResponse,
  type CreditCardInstallmentPlanDto,
  type CreditCardInstallmentRowInput,
  type CreditCardPlanChargeRuleInput,
  type PlanCellOverrideMap,
  type PlanChargeRule,
} from '@sistema-contable/shared';
import { ArrowLeft, Lock, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import { KpiCard } from '../ui/KpiCard';
import {
  UnifiedPlanCalculator,
  useUnifiedPlanState,
  type UnifiedPlanState,
} from '../installment-calculator';
import { CancelPendingInstallmentsModal } from './CancelPendingInstallmentsModal';
import {
  CC_BTN_DESTRUCTIVE_OUTLINE,
  CC_BTN_SECONDARY,
  formatCardDateShort,
  getInstallmentPlanStatusBadgeMeta,
} from './credit-card-ui';

export interface InstallmentPlanDetailWorkspaceProps {
  detail: CreditCardDetailResponse;
  plan: CreditCardInstallmentPlanDto;
  accounts: AccountOption[];
  onUpdated: (detail: CreditCardDetailResponse) => void;
  onDeleted: () => void;
}

function buildEditPlanInitialState(
  card: CreditCardDetailResponse['card'],
  plan: CreditCardInstallmentPlanDto,
): {
  initialState: UnifiedPlanState;
  lockedRows: CreditCardInstallmentPlanDto['installments'];
  pendingRows: CreditCardInstallmentPlanDto['installments'];
  firstPendingPeriod: string;
  baseNumber: number;
  originalPendingPrincipal: number;
} {
  const lockedRows = plan.installments.filter((i) => i.isLocked);
  const pendingRows = plan.installments.filter((i) => !i.isLocked);
  const firstPendingPeriod = pendingRows[0]?.targetStatementPeriod ?? card.activePeriod;
  const firstDue = computeCycleDatesForPeriod(
    firstPendingPeriod,
    card.defaultClosingDay,
    card.defaultDueDay,
  ).dueDate;

  const customCharges: PlanChargeRule[] = (plan.chargeRules ?? []).map((c) => ({
    id: c.clientKey,
    name: c.name,
    kind: c.kind,
    value: c.value,
    included: c.included,
    expenseAccountId: c.expenseAccountId,
  }));

  const overrides: PlanCellOverrideMap = {};
  pendingRows.forEach((row, idx) => {
    const ov: Record<string, number | string> = {};
    for (const key of row.manualOverrides ?? []) {
      if (key === 'principal') ov.principal = row.principalAmount;
      else if (key === 'interest') ov.interest = row.interestAmount;
      else if (row.charges && row.charges[key] !== undefined) ov[key] = row.charges[key];
    }
    if (Object.keys(ov).length > 0) {
      overrides[idx] = ov;
    }
  });

  const pendingPrincipal = pendingRows.reduce((s, r) => s + r.principalAmount, 0);
  const firstPending = pendingRows[0];
  const firstIncludedCharges = firstPending
    ? customCharges
        .filter((c) => c.included)
        .reduce((sum, c) => sum + Number(firstPending.charges?.[c.id] ?? 0), 0)
    : 0;
  const firstPmt = firstPending
    ? firstPending.principalAmount + firstPending.interestAmount + firstIncludedCharges
    : 0;
  const baseNumber =
    lockedRows.length > 0
      ? Math.max(...lockedRows.map((i) => i.installmentNumber))
      : plan.startInstallmentNumber - 1;
  const meta = plan.calculatorMeta;

  return {
    initialState: {
      isNew: false,
      name: plan.description,
      accountId: plan.categoryAccountId,
      eventDate: plan.purchaseDate,
      statementPeriod: firstPendingPeriod,
      firstDue,
      startNumber: String(baseNumber + 1),
      count: Math.max(1, pendingRows.length),
      pmt: firstPmt,
      capital: pendingPrincipal,
      rate: Number(plan.annualRate ?? 0),
      solve: meta?.solve ?? 'rate',
      typed: meta?.typed ?? { pmt: true, capital: true, rate: !plan.isEstimated },
      charges: customCharges,
      overrides,
      rowIds: pendingRows.map((r) => r.id),
    },
    lockedRows,
    pendingRows,
    firstPendingPeriod,
    baseNumber,
    originalPendingPrincipal: pendingPrincipal,
  };
}

export function InstallmentPlanDetailWorkspace({
  detail,
  plan,
  accounts,
  onUpdated,
  onDeleted,
}: InstallmentPlanDetailWorkspaceProps) {
  const { card } = detail;
  const currency: CurrencyInfo = useMemo(
    () => ({
      code: card.currencyCode,
      symbol: card.currencySymbol,
      decimalPlaces: card.decimalPlaces,
    }),
    [card.currencyCode, card.currencySymbol, card.decimalPlaces],
  );
  const decimals = card.decimalPlaces ?? 0;
  const statusMeta = getInstallmentPlanStatusBadgeMeta(plan.status);

  const editMeta = useMemo(() => buildEditPlanInitialState(card, plan), [card, plan]);
  const calc = useUnifiedPlanState({
    product: 'card',
    initialState: editMeta.initialState,
    decimalPlaces: decimals,
  });

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const canEdit =
    card.status === 'ACTIVE' && plan.status === 'ACTIVE' && editMeta.pendingRows.length > 0;

  const handleSave = async () => {
    if (!canEdit || !calc.computed.plan.ready) return;
    setError(null);
    setSavedNotice(null);
    setSaving(true);
    try {
      const chargeRules: CreditCardPlanChargeRuleInput[] = calc.state.charges.map((c, idx) => ({
        clientKey: c.id,
        name: c.name,
        kind: c.kind,
        value: c.value,
        included: c.included,
        expenseAccountId: c.expenseAccountId ?? '',
        sortOrder: idx,
      }));
      const pendingInstallments: CreditCardInstallmentRowInput[] = calc.computed.rows.map(
        (row, idx) => ({
          installmentNumber: editMeta.baseNumber + idx + 1,
          targetStatementPeriod: addMonthsToPeriod(editMeta.firstPendingPeriod, idx),
          principalAmount: row.principal,
          interestAmount: row.interest,
          charges: { ...row.charges },
          manualOverrides: Object.keys(calc.state.overrides[idx] ?? {}),
        }),
      );
      const updated = await api.creditCards.updateInstallmentPlan(card.id, plan.id, {
        description: calc.state.name.trim() || plan.description,
        annualRate: calc.computed.effectiveRate,
        isEstimated: calc.computed.estimated,
        chargeRules,
        calculatorMeta: calc.computed.calculatorMeta,
        allowCapitalCorrection: Boolean(plan.isEstimated),
        pendingInstallments,
      });
      onUpdated(updated);
      setSavedNotice('Cambios guardados.');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudieron guardar los cambios del plan.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setError(null);
    setDeleting(true);
    try {
      await api.creditCards.deleteInstallmentPlan(card.id, plan.id);
      onDeleted();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo eliminar el plan de cuotas.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <Link
            href={`/credit-cards/${card.id}?tab=installments`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Volver a {card.name}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {plan.description}
            </h1>
            <span
              className={cn(
                'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border',
                statusMeta.badgeClass,
              )}
            >
              {statusMeta.label}
            </span>
            {plan.isEstimated && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60">
                Estimado
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {formatCardDateShort(plan.purchaseDate)} · {plan.categoryAccountName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canEdit && (
            <button
              type="button"
              onClick={() => setCancelModalOpen(true)}
              className={CC_BTN_SECONDARY}
            >
              Terminar anticipadamente
            </button>
          )}
          <button
            type="button"
            disabled={deleting}
            onClick={handleDelete}
            className={CC_BTN_DESTRUCTIVE_OUTLINE}
          >
            <Trash2 className="w-4 h-4" />
            <span>{deleting ? 'Eliminando…' : 'Eliminar plan'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard label="Capital original" value={formatCurrency(plan.totalCapital, currency)} />
        <KpiCard
          label="Capital pendiente"
          value={formatCurrency(editMeta.originalPendingPrincipal, currency)}
        />
        <KpiCard
          label="Cuotas"
          value={`${plan.billedInstallmentsCount} fact. / ${editMeta.pendingRows.length} pend.`}
        />
      </div>

      {editMeta.lockedRows.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          <Lock className="h-4 w-4 shrink-0" />
          <span className="tabular-nums">
            {editMeta.lockedRows.length}{' '}
            {editMeta.lockedRows.length === 1
              ? 'cuota facturada bloqueada'
              : 'cuotas facturadas bloqueadas'}
          </span>
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          {savedNotice}
        </div>
      )}

      {canEdit ? (
        <UnifiedPlanCalculator
          product="card"
          mode="edit"
          currency={{
            code: card.currencyCode,
            symbol: card.currencySymbol,
            decimalPlaces: decimals,
          }}
          accounts={accounts}
          state={calc.state}
          computed={calc.computed}
          hasUndo={calc.hasUndo}
          isSaving={saving}
          error={error}
          submitLabel="Guardar cambios"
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
          onSubmit={handleSave}
        />
      ) : (
        <div className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
          Este plan no tiene cuotas pendientes editables.
        </div>
      )}

      <CancelPendingInstallmentsModal
        isOpen={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        card={card}
        cycles={detail.cycles}
        plan={plan}
        currency={currency}
        accounts={accounts}
        onSubmit={async (planId, payload) => {
          const updated = await api.creditCards.cancelPendingInstallments(card.id, planId, payload);
          setCancelModalOpen(false);
          onUpdated(updated);
        }}
      />
    </div>
  );
}
