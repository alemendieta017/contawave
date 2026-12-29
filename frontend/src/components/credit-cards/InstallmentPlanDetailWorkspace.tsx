'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  addMonthsToPeriod,
  buildCreditCardInstallmentSchedule,
  comparePeriods,
  computeCycleDatesForPeriod,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardDetailResponse,
  CreditCardInstallmentPlanDto,
  CreditCardInstallmentRowInput,
  formatStatementPeriodLabel,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import {
  AlertCircle,
  ArrowLeft,
  Calculator,
  ChevronDown,
  ChevronUp,
  FastForward,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import { KpiCard } from '../ui/KpiCard';
import { MoneyInput } from '../ui/MoneyInput';
import { DecayInstallmentModal } from './DecayInstallmentModal';
import { RefundInstallmentModal } from './RefundInstallmentModal';
import {
  CC_BTN_DESTRUCTIVE_OUTLINE,
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  CC_CHIP_ACTIVE,
  CC_CHIP_INACTIVE,
  CC_INPUT_CLASS,
  formatCardDateShort,
  getInstallmentPlanStatusBadgeMeta,
} from './credit-card-ui';

interface EditableRow extends CreditCardInstallmentRowInput {
  key: string;
  originalPrincipal: number;
  originalInterest: number;
  originalPeriod: string;
}

export interface InstallmentPlanDetailWorkspaceProps {
  detail: CreditCardDetailResponse;
  plan: CreditCardInstallmentPlanDto;
  accounts: AccountOption[];
  onUpdated: (detail: CreditCardDetailResponse) => void;
  onDeleted: () => void;
}

function getPrincipalInputBorderClass(amount: number, isDirty: boolean): string {
  if (amount <= 0) return 'border-rose-500';
  if (isDirty) return 'border-primary/40';
  return 'border-border';
}

function isPlanRowScheduleInvalid(rows: EditableRow[], closedPeriods: Set<string>): boolean {
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i].targetStatementPeriod;
    if (closedPeriods.has(p) || seen.has(p)) return true;
    if (i > 0 && comparePeriods(p, rows[i - 1].targetStatementPeriod) <= 0) return true;
    seen.add(p);
  }
  return false;
}

function isPlanRowsDirty(
  description: string,
  originalDescription: string,
  rows: EditableRow[],
  initialRows: EditableRow[],
): boolean {
  if (description.trim() !== originalDescription.trim()) return true;
  if (rows.length !== initialRows.length) return true;
  return rows.some(
    (r, idx) =>
      r.targetStatementPeriod !== initialRows[idx].targetStatementPeriod ||
      Math.abs(r.principalAmount - initialRows[idx].principalAmount) >=
        CREDIT_CARD_BALANCE_TOLERANCE ||
      Math.abs(r.interestAmount - initialRows[idx].interestAmount) >= CREDIT_CARD_BALANCE_TOLERANCE,
  );
}

function buildOpenPeriodOptions(
  cycles: CreditCardDetailResponse['cycles'],
  rows: EditableRow[],
  activePeriod: string,
  closedPeriods: Set<string>,
): string[] {
  const start =
    cycles.find((c) => c.derivedStatus === 'OPEN')?.period ||
    rows[0]?.targetStatementPeriod ||
    activePeriod;
  const minFromRows = rows.reduce<string>(
    (min, r) => (r.targetStatementPeriod < min ? r.targetStatementPeriod : min),
    start,
  );
  const maxFromRows = rows.reduce<string>(
    (max, r) => (r.targetStatementPeriod > max ? r.targetStatementPeriod : max),
    addMonthsToPeriod(start, 24),
  );
  const options: string[] = [];
  let cursor = minFromRows < start ? minFromRows : start;
  const end = addMonthsToPeriod(maxFromRows, 6);
  let guard = 0;
  while (comparePeriods(cursor, end) <= 0 && guard < 84) {
    if (!closedPeriods.has(cursor)) {
      options.push(cursor);
    }
    cursor = addMonthsToPeriod(cursor, 1);
    guard += 1;
  }
  return options;
}

function getLockedInstallments(
  installments: CreditCardInstallmentPlanDto['installments'],
  closedPeriods: Set<string>,
) {
  return installments.filter(
    (i) =>
      i.isLocked ??
      (i.status !== 'SCHEDULED' ||
        Boolean(i.interestTransactionId) ||
        closedPeriods.has(i.targetStatementPeriod)),
  );
}

function mapPendingInstallmentRows(
  installments: CreditCardInstallmentPlanDto['installments'],
  lockedRows: CreditCardInstallmentPlanDto['installments'],
  decimals: number,
): EditableRow[] {
  const lockedIds = new Set(lockedRows.map((l) => l.id));
  return installments
    .filter((i) => !lockedIds.has(i.id))
    .map((i) => ({
      key: i.id,
      installmentNumber: i.installmentNumber,
      targetStatementPeriod: i.targetStatementPeriod,
      principalAmount: roundCreditCardMoney(i.principalAmount, decimals),
      interestAmount: roundCreditCardMoney(i.interestAmount, decimals),
      originalPrincipal: roundCreditCardMoney(i.principalAmount, decimals),
      originalInterest: roundCreditCardMoney(i.interestAmount, decimals),
      originalPeriod: i.targetStatementPeriod,
    }));
}

function getPlanBaseNumber(
  lockedRows: CreditCardInstallmentPlanDto['installments'],
  startInstallmentNumber: number,
): number {
  return lockedRows.length > 0
    ? Math.max(...lockedRows.map((i) => i.installmentNumber))
    : startInstallmentNumber - 1;
}

function computeCanSavePlan(params: {
  canEdit: boolean;
  isDirty: boolean;
  description: string;
  rowsLength: number;
  isCapitalBalanced: boolean;
  hasZeroPrincipal: boolean;
  hasDuplicateOrClosedPeriod: boolean;
  saving: boolean;
}): boolean {
  return (
    params.canEdit &&
    params.isDirty &&
    params.description.trim().length > 0 &&
    params.rowsLength > 0 &&
    params.isCapitalBalanced &&
    !params.hasZeroPrincipal &&
    !params.hasDuplicateOrClosedPeriod &&
    !params.saving
  );
}

export function InstallmentPlanDetailWorkspace({
  detail,
  plan,
  accounts,
  onUpdated,
  onDeleted,
}: InstallmentPlanDetailWorkspaceProps) {
  const { card, cycles } = detail;
  const decimals = card.decimalPlaces ?? 0;
  const currency: CurrencyInfo = useMemo(
    () => ({
      code: card.currencyCode,
      symbol: card.currencySymbol,
      decimalPlaces: decimals,
    }),
    [card.currencyCode, card.currencySymbol, decimals],
  );

  const closedPeriods = useMemo(
    () => new Set(cycles.filter((c) => c.closedAt !== null).map((c) => c.period)),
    [cycles],
  );

  const lockedRows = useMemo(
    () => getLockedInstallments(plan.installments, closedPeriods),
    [plan.installments, closedPeriods],
  );

  const initialPendingRows = useMemo<EditableRow[]>(
    () => mapPendingInstallmentRows(plan.installments, lockedRows, decimals),
    [plan.installments, lockedRows, decimals],
  );

  const originalPendingPrincipal = useMemo(
    () =>
      roundCreditCardMoney(
        initialPendingRows.reduce((s, r) => s + r.originalPrincipal, 0),
        decimals,
      ),
    [initialPendingRows, decimals],
  );

  const [description, setDescription] = useState(plan.description);
  const [rows, setRows] = useState<EditableRow[]>(initialPendingRows);
  const [showLocked, setShowLocked] = useState(false);
  const [prevRowsSnapshot, setPrevRowsSnapshot] = useState<EditableRow[] | null>(null);

  // Collapsible Wizard Helper
  const [showHelper, setShowHelper] = useState(false);
  const [helperCount, setHelperCount] = useState(String(Math.max(1, initialPendingRows.length)));
  const [helperHasInterest, setHelperHasInterest] = useState(plan.withInterest);
  const [helperMode, setHelperMode] = useState<'RATE' | 'PMT'>('RATE');
  const [helperRate, setHelperRate] = useState('');
  const [helperPmt, setHelperPmt] = useState('');

  const [showDecayModal, setShowDecayModal] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    setDescription(plan.description);
    setRows(initialPendingRows);
    setHelperCount(String(Math.max(1, initialPendingRows.length)));
    setHelperHasInterest(plan.withInterest);
    setPrevRowsSnapshot(null);
  }, [plan.description, plan.withInterest, initialPendingRows]);

  const baseNumber = getPlanBaseNumber(lockedRows, plan.startInstallmentNumber);

  const currentPendingPrincipal = roundCreditCardMoney(
    rows.reduce((s, r) => s + r.principalAmount, 0),
    decimals,
  );
  const currentPendingInterest = roundCreditCardMoney(
    rows.reduce((s, r) => s + r.interestAmount, 0),
    decimals,
  );
  const capitalDiff = roundCreditCardMoney(
    currentPendingPrincipal - originalPendingPrincipal,
    decimals,
  );
  const isCapitalBalanced = Math.abs(capitalDiff) < CREDIT_CARD_BALANCE_TOLERANCE;
  const hasZeroPrincipal = rows.some((r) => r.principalAmount <= 0);
  const hasDuplicateOrClosedPeriod = useMemo(
    () => isPlanRowScheduleInvalid(rows, closedPeriods),
    [rows, closedPeriods],
  );

  const isDirty = useMemo(
    () => isPlanRowsDirty(description, plan.description, rows, initialPendingRows),
    [description, plan.description, rows, initialPendingRows],
  );

  const openPeriodOptions = useMemo(
    () => buildOpenPeriodOptions(cycles, rows, card.activePeriod, closedPeriods),
    [cycles, rows, card.activePeriod, closedPeriods],
  );

  const canEdit =
    card.status === 'ACTIVE' && plan.status === 'ACTIVE' && initialPendingRows.length > 0;
  const canSave = computeCanSavePlan({
    canEdit,
    isDirty,
    description,
    rowsLength: rows.length,
    isCapitalBalanced,
    hasZeroPrincipal,
    hasDuplicateOrClosedPeriod,
    saving,
  });

  const handleSave = useCallback(async () => {
    if (!canSave) return;
    setError('');
    setSavedNotice('');
    setSaving(true);
    try {
      const updated = await api.creditCards.updateInstallmentPlan(card.id, plan.id, {
        description: description.trim(),
        pendingInstallments: rows.map((r, idx) => ({
          installmentNumber: baseNumber + idx + 1,
          targetStatementPeriod: r.targetStatementPeriod,
          principalAmount: roundCreditCardMoney(r.principalAmount, decimals),
          interestAmount: roundCreditCardMoney(r.interestAmount, decimals),
        })),
      });
      onUpdated(updated);
      setSavedNotice('Cambios guardados.');
      setTimeout(() => setSavedNotice(''), 3000);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudieron guardar los cambios del plan.'));
    } finally {
      setSaving(false);
    }
  }, [canSave, card.id, plan.id, description, rows, baseNumber, decimals, onUpdated]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canSave) {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canSave, handleSave]);

  const handleApplyHelper = () => {
    const count = Math.max(1, Math.min(60, Math.floor(Number(helperCount) || rows.length || 1)));
    const firstPeriod = rows[0]?.targetStatementPeriod || openPeriodOptions[0] || card.activePeriod;

    const result = buildCreditCardInstallmentSchedule({
      installmentsCount: count,
      startInstallmentNumber: baseNumber + 1,
      firstStatementPeriod: firstPeriod,
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      decimalPlaces: decimals,
      baseInput: 'CAPITAL',
      capitalAmount: originalPendingPrincipal,
      hasInterest: helperHasInterest,
      extraKnowledge: helperHasInterest ? helperMode : undefined,
      annualRate: Number(helperRate || 0),
      installmentAmount: Number(helperPmt || 0),
    });

    setPrevRowsSnapshot(rows);
    setRows(
      result.rows.map((r, idx) => ({
        key: `helper-${Date.now()}-${idx}`,
        installmentNumber: r.installmentNumber,
        targetStatementPeriod: r.targetStatementPeriod,
        principalAmount: r.principalAmount,
        interestAmount: r.interestAmount,
        originalPrincipal: r.principalAmount,
        originalInterest: r.interestAmount,
        originalPeriod: r.targetStatementPeriod,
      })),
    );
    setSavedNotice('');
  };

  const handleBalanceLastRow = () => {
    if (rows.length === 0) return;
    const lastIdx = rows.length - 1;
    const nextLast = roundCreditCardMoney(rows[lastIdx].principalAmount - capitalDiff, decimals);
    if (nextLast <= 0) {
      setError('No alcanza la última cuota para absorber la diferencia; ajustá otra fila.');
      return;
    }
    setError('');
    setRows((prev) =>
      prev.map((r, i) => (i === lastIdx ? { ...r, principalAmount: nextLast } : r)),
    );
  };

  const handleAddRow = () => {
    const lastPeriod =
      rows.length > 0 ? rows[rows.length - 1].targetStatementPeriod : card.activePeriod;
    let nextPeriod = addMonthsToPeriod(lastPeriod, 1);
    while (closedPeriods.has(nextPeriod)) {
      nextPeriod = addMonthsToPeriod(nextPeriod, 1);
    }
    setRows((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${prev.length}`,
        installmentNumber: baseNumber + prev.length + 1,
        targetStatementPeriod: nextPeriod,
        principalAmount: 0,
        interestAmount: 0,
        originalPrincipal: 0,
        originalInterest: 0,
        originalPeriod: nextPeriod,
      },
    ]);
  };

  const handleRemoveRow = (idx: number) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleDeletePlan = async () => {
    setSaving(true);
    try {
      await api.creditCards.deleteInstallmentPlan(card.id, plan.id);
      onDeleted();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo eliminar el plan.'));
      setSaving(false);
    }
  };

  const handleUndoTermination = async () => {
    setSaving(true);
    try {
      const updated = await api.creditCards.undoInstallmentPlanTermination(card.id, plan.id);
      onUpdated(updated);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo deshacer la acción.'));
    } finally {
      setSaving(false);
    }
  };

  const statusMeta = getInstallmentPlanStatusBadgeMeta(plan.status);
  const nextRow = rows[0] || null;
  const nextRowDueDate = useMemo(() => {
    if (!nextRow) return null;
    const matchedCycle = cycles.find((c) => c.period === nextRow.targetStatementPeriod);
    if (matchedCycle?.dueDate) return matchedCycle.dueDate;
    return computeCycleDatesForPeriod(
      nextRow.targetStatementPeriod,
      card.defaultClosingDay,
      card.defaultDueDay,
    ).dueDate;
  }, [nextRow, cycles, card.defaultClosingDay, card.defaultDueDay]);
  const totalDisplayCount = baseNumber + rows.length;

  return (
    <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-6 pb-24">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0 flex-1">
          <Link
            href={`/credit-cards/${card.id}?tab=installments`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Volver a {card.name}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <input
                type="text"
                aria-label="Descripción del plan"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="text-2xl font-bold tracking-tight text-foreground bg-transparent border-b border-transparent hover:border-border focus:border-primary outline-none max-w-full"
              />
            ) : (
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {plan.description}
              </h1>
            )}
            <span
              className={cn(
                'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border',
                statusMeta.badgeClass,
              )}
            >
              {statusMeta.label}
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground border border-border/70">
              {plan.withInterest ? 'Con interés' : 'Sin interés'}
            </span>
          </div>

          <p className="text-xs text-muted-foreground">
            {formatCardDateShort(plan.purchaseDate)} · {plan.categoryAccountName} ·{' '}
            {totalDisplayCount} cuotas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {plan.status === 'ACTIVE' && (
            <>
              <button
                type="button"
                onClick={() => setShowRefundModal(true)}
                className={CC_BTN_SECONDARY}
              >
                <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />
                <span>Devolución</span>
              </button>
              {plan.futureCapital > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDecayModal(true)}
                  className={CC_BTN_SECONDARY}
                >
                  <FastForward className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>Adelantar cuotas</span>
                </button>
              )}
            </>
          )}

          {plan.canUndoTermination && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleUndoTermination()}
              className={CC_BTN_TONAL}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Deshacer</span>
            </button>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => setConfirmDelete(true)}
            className={CC_BTN_DESTRUCTIVE_OUTLINE}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Eliminar</span>
          </button>

          {canEdit && (
            <button
              type="button"
              disabled={!canSave}
              onClick={() => void handleSave()}
              className={CC_BTN_PRIMARY}
            >
              <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
            </button>
          )}
        </div>
      </div>

      {confirmDelete && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs font-medium text-rose-700 dark:text-rose-300">
            ¿Eliminar esta compra en cuotas? Se eliminará su asiento contable.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className={CC_BTN_SECONDARY}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDeletePlan()}
              className="min-h-11 px-3.5 py-2 rounded-lg bg-destructive text-destructive-foreground text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              Confirmar eliminación
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 flex items-center gap-2 text-xs font-medium text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          {savedNotice}
        </div>
      )}

      {/* 3 KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard
          variant="hero"
          label="Capital pendiente"
          value={formatCurrency(originalPendingPrincipal, currency)}
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          footer={
            <p className="text-xs text-white/85 tabular-nums">
              {rows.length} {rows.length === 1 ? 'cuota pendiente' : 'cuotas pendientes'}
            </p>
          }
        />

        <KpiCard
          label="Interés estimado restante"
          value={formatCurrency(currentPendingInterest, currency)}
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          footer={<p className="text-xs text-muted-foreground">Se confirma al cierre</p>}
        />

        <KpiCard
          label="Próxima cuota"
          value={
            nextRow
              ? formatCurrency(nextRow.principalAmount + nextRow.interestAmount, currency)
              : '—'
          }
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          footer={
            <p className="text-xs text-muted-foreground tabular-nums">
              {(() => {
                if (!nextRow) return 'Sin cuotas pendientes';
                const dueLabel = nextRowDueDate
                  ? ` · Vence ${formatCardDateShort(nextRowDueDate)}`
                  : '';
                return `${formatStatementPeriodLabel(nextRow.targetStatementPeriod)}${dueLabel}`;
              })()}
            </p>
          }
        />
      </div>

      {/* Collapsible Wizard Helper */}
      {canEdit && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <button
            type="button"
            onClick={() => setShowHelper((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-foreground hover:bg-muted/40 transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Calculator className="w-4 h-4 text-primary" />
              <span>Recalcular cuotas pendientes</span>
            </span>
            {showHelper ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showHelper && (
            <div className="border-t border-border/70 p-4 space-y-3 bg-muted/20">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label htmlFor="hlp-count" className="block text-xs font-medium text-foreground">
                    Cantidad de cuotas
                  </label>
                  <input
                    id="hlp-count"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={60}
                    value={helperCount}
                    onChange={(e) => setHelperCount(e.target.value)}
                    className={cn(CC_INPUT_CLASS, 'bg-card tabular-nums')}
                  />
                </div>

                <div className="space-y-1">
                  <span className="block text-xs font-medium text-foreground">Interés</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setHelperHasInterest(false)}
                      className={cn(
                        'min-h-11 rounded-lg border text-xs font-semibold cursor-pointer',
                        !helperHasInterest ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
                      )}
                    >
                      Sin interés
                    </button>
                    <button
                      type="button"
                      onClick={() => setHelperHasInterest(true)}
                      className={cn(
                        'min-h-11 rounded-lg border text-xs font-semibold cursor-pointer',
                        helperHasInterest ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
                      )}
                    >
                      Con interés
                    </button>
                  </div>
                </div>

                {helperHasInterest && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">
                        {helperMode === 'RATE' ? 'Tasa anual (%)' : 'Valor de cuota aprox.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setHelperMode((m) => (m === 'RATE' ? 'PMT' : 'RATE'))}
                        className="font-semibold text-primary hover:underline cursor-pointer"
                      >
                        {helperMode === 'RATE' ? 'Usar cuota' : 'Usar tasa'}
                      </button>
                    </div>
                    {helperMode === 'RATE' ? (
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={helperRate}
                        onChange={(e) => setHelperRate(e.target.value)}
                        placeholder="Ej. 24"
                        className={cn(CC_INPUT_CLASS, 'bg-card tabular-nums')}
                      />
                    ) : (
                      <MoneyInput
                        decimalPlaces={decimals}
                        value={helperPmt}
                        onValueChange={(raw) => setHelperPmt(raw)}
                        className={cn(CC_INPUT_CLASS, 'bg-card')}
                      />
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {prevRowsSnapshot && (
                  <button
                    type="button"
                    onClick={() => {
                      setRows(prevRowsSnapshot);
                      setPrevRowsSnapshot(null);
                    }}
                    className={CC_BTN_SECONDARY}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Deshacer</span>
                  </button>
                )}
                <button type="button" onClick={handleApplyHelper} className={CC_BTN_TONAL}>
                  Aplicar a cuotas pendientes
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Capital balance bar */}
      {canEdit && !isCapitalBalanced && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200"
        >
          <span className="font-semibold tabular-nums">
            {capitalDiff < 0
              ? `Faltan asignar ${formatCurrency(Math.abs(capitalDiff), currency)}`
              : `Excede el capital en ${formatCurrency(capitalDiff, currency)}`}
          </span>
          <button
            type="button"
            onClick={handleBalanceLastRow}
            className="min-h-9 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer shrink-0"
          >
            Cuadrar en última cuota
          </button>
        </div>
      )}

      {canEdit && hasZeroPrincipal && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
        >
          El capital de cada cuota debe ser mayor a 0.
        </div>
      )}

      {canEdit && hasDuplicateOrClosedPeriod && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
        >
          Los períodos deben ser únicos, abiertos y en orden cronológico ascendente.
        </div>
      )}

      {/* Schedule Toolbar & Table */}
      <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-border/70 bg-muted/20 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-muted/70 p-0.5 border border-border">
            <button
              type="button"
              onClick={() => setShowLocked(false)}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer',
                !showLocked ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground',
              )}
            >
              Solo pendientes
            </button>
            <button
              type="button"
              onClick={() => setShowLocked(true)}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer',
                showLocked ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground',
              )}
            >
              Incluir facturadas ({lockedRows.length})
            </button>
          </div>

          {canEdit && (
            <button type="button" onClick={handleAddRow} className={CC_BTN_SECONDARY}>
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar cuota</span>
            </button>
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border/70 bg-muted/30 text-muted-foreground font-semibold">
                <th className="py-2.5 px-4">Cuota</th>
                <th className="py-2.5 px-4">Extracto</th>
                <th className="py-2.5 px-4 text-right">Capital</th>
                <th className="py-2.5 px-4 text-right">Interés est.</th>
                <th className="py-2.5 px-4 text-right">Total cuota</th>
                {canEdit && <th className="py-2.5 px-3 w-10" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {showLocked &&
                lockedRows.map((inst) => (
                  <tr key={inst.id} className="bg-muted/20 text-muted-foreground">
                    <td className="py-2.5 px-4 font-semibold tabular-nums whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5" />#{inst.installmentNumber} /{' '}
                        {totalDisplayCount}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {formatStatementPeriodLabel(inst.targetStatementPeriod)}{' '}
                      <span className="ml-1 px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border/70 text-xs font-medium">
                        Facturada
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {formatCurrency(inst.principalAmount, currency)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {formatCurrency(inst.interestAmount, currency)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums">
                      {formatCurrency(inst.principalAmount + inst.interestAmount, currency)}
                    </td>
                    {canEdit && <td />}
                  </tr>
                ))}

              {rows.map((row, idx) => {
                const isPeriodDirty = row.targetStatementPeriod !== row.originalPeriod;
                const isPrincipalDirty =
                  Math.abs(row.principalAmount - row.originalPrincipal) >=
                  CREDIT_CARD_BALANCE_TOLERANCE;
                const isInterestDirty =
                  Math.abs(row.interestAmount - row.originalInterest) >=
                  CREDIT_CARD_BALANCE_TOLERANCE;
                return (
                  <tr key={row.key}>
                    <td className="py-2.5 px-4 font-semibold tabular-nums whitespace-nowrap">
                      #{baseNumber + idx + 1} / {totalDisplayCount}
                    </td>
                    <td
                      className={cn(
                        'py-2.5 px-4 whitespace-nowrap transition-colors',
                        isPeriodDirty && 'bg-primary/10',
                      )}
                    >
                      {canEdit ? (
                        <select
                          aria-label={`Extracto cuota ${baseNumber + idx + 1}`}
                          value={row.targetStatementPeriod}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, targetStatementPeriod: e.target.value } : r,
                              ),
                            )
                          }
                          className={cn(
                            'min-h-9 rounded-lg border bg-background px-2 py-1 text-xs font-medium text-foreground',
                            isPeriodDirty ? 'border-primary/40' : 'border-border',
                          )}
                        >
                          {openPeriodOptions.map((p) => (
                            <option key={p} value={p}>
                              {formatStatementPeriodLabel(p)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        formatStatementPeriodLabel(row.targetStatementPeriod)
                      )}
                    </td>
                    <td
                      className={cn(
                        'py-2.5 px-4 text-right transition-colors',
                        isPrincipalDirty && 'bg-primary/10',
                      )}
                    >
                      {canEdit ? (
                        <MoneyInput
                          aria-label={`Capital cuota ${baseNumber + idx + 1}`}
                          decimalPlaces={decimals}
                          value={String(row.principalAmount)}
                          onValueChange={(raw) => {
                            const next = Math.max(0, Number(raw || 0));
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, principalAmount: roundCreditCardMoney(next, decimals) }
                                  : r,
                              ),
                            );
                          }}
                          className={cn(
                            'w-28 ml-auto min-h-9 rounded-lg border bg-background px-2 text-right text-xs font-semibold tabular-nums',
                            getPrincipalInputBorderClass(row.principalAmount, isPrincipalDirty),
                          )}
                        />
                      ) : (
                        <span className="font-semibold tabular-nums">
                          {formatCurrency(row.principalAmount, currency)}
                        </span>
                      )}
                    </td>
                    <td
                      className={cn(
                        'py-2.5 px-4 text-right transition-colors',
                        isInterestDirty && 'bg-primary/10',
                      )}
                    >
                      {canEdit ? (
                        <MoneyInput
                          aria-label={`Interés cuota ${baseNumber + idx + 1}`}
                          decimalPlaces={decimals}
                          value={String(row.interestAmount)}
                          onValueChange={(raw) => {
                            const next = Math.max(0, Number(raw || 0));
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, interestAmount: roundCreditCardMoney(next, decimals) }
                                  : r,
                              ),
                            );
                          }}
                          className={cn(
                            'w-28 ml-auto min-h-9 rounded-lg border bg-background px-2 text-right text-xs tabular-nums',
                            isInterestDirty ? 'border-primary/40' : 'border-border',
                          )}
                        />
                      ) : (
                        <span className="tabular-nums text-muted-foreground">
                          {formatCurrency(row.interestAmount, currency)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold tracking-tight tabular-nums whitespace-nowrap">
                      {formatCurrency(row.principalAmount + row.interestAmount, currency)}
                    </td>
                    {canEdit && (
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          disabled={rows.length <= 1}
                          aria-label={`Quitar cuota ${baseNumber + idx + 1}`}
                          onClick={() => handleRemoveRow(idx)}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Cards */}
        <div className="md:hidden divide-y divide-border/70">
          {showLocked &&
            lockedRows.map((inst) => (
              <div key={`m-${inst.id}`} className="p-4 space-y-2 bg-muted/20 text-muted-foreground">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                    <Lock className="w-3.5 h-3.5" />#{inst.installmentNumber} / {totalDisplayCount}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-muted border border-border/70 text-xs font-medium">
                    Facturada
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>{formatStatementPeriodLabel(inst.targetStatementPeriod)}</span>
                  <span className="font-bold tabular-nums text-foreground">
                    {formatCurrency(inst.principalAmount + inst.interestAmount, currency)}
                  </span>
                </div>
              </div>
            ))}

          {rows.map((row, idx) => {
            const isPeriodDirty = row.targetStatementPeriod !== row.originalPeriod;
            const isPrincipalDirty =
              Math.abs(row.principalAmount - row.originalPrincipal) >=
              CREDIT_CARD_BALANCE_TOLERANCE;
            const isInterestDirty =
              Math.abs(row.interestAmount - row.originalInterest) >= CREDIT_CARD_BALANCE_TOLERANCE;
            return (
              <div key={`m-${row.key}`} className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold tabular-nums text-foreground">
                    Cuota #{baseNumber + idx + 1} / {totalDisplayCount}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold tracking-tight tabular-nums text-foreground">
                      {formatCurrency(row.principalAmount + row.interestAmount, currency)}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={rows.length <= 1}
                        aria-label={`Quitar cuota móvil ${baseNumber + idx + 1}`}
                        onClick={() => handleRemoveRow(idx)}
                        className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {canEdit ? (
                    <select
                      aria-label={`Extracto móvil cuota ${baseNumber + idx + 1}`}
                      value={row.targetStatementPeriod}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, targetStatementPeriod: e.target.value } : r,
                          ),
                        )
                      }
                      className={cn(
                        CC_INPUT_CLASS,
                        isPeriodDirty && 'bg-primary/10 border-primary/40',
                      )}
                    >
                      {openPeriodOptions.map((p) => (
                        <option key={p} value={p}>
                          {formatStatementPeriodLabel(p)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {formatStatementPeriodLabel(row.targetStatementPeriod)}
                    </span>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="block text-xs text-muted-foreground">Capital</span>
                      {canEdit ? (
                        <MoneyInput
                          aria-label={`Capital móvil cuota ${baseNumber + idx + 1}`}
                          decimalPlaces={decimals}
                          value={String(row.principalAmount)}
                          onValueChange={(raw) => {
                            const next = Math.max(0, Number(raw || 0));
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, principalAmount: roundCreditCardMoney(next, decimals) }
                                  : r,
                              ),
                            );
                          }}
                          className={cn(
                            CC_INPUT_CLASS,
                            'text-right font-semibold',
                            row.principalAmount <= 0
                              ? 'border-rose-500'
                              : isPrincipalDirty && 'bg-primary/10 border-primary/40',
                          )}
                        />
                      ) : (
                        <span className="block text-right text-xs font-semibold tabular-nums">
                          {formatCurrency(row.principalAmount, currency)}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      <span className="block text-xs text-muted-foreground">Interés est.</span>
                      {canEdit ? (
                        <MoneyInput
                          aria-label={`Interés móvil cuota ${baseNumber + idx + 1}`}
                          decimalPlaces={decimals}
                          value={String(row.interestAmount)}
                          onValueChange={(raw) => {
                            const next = Math.max(0, Number(raw || 0));
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, interestAmount: roundCreditCardMoney(next, decimals) }
                                  : r,
                              ),
                            );
                          }}
                          className={cn(
                            CC_INPUT_CLASS,
                            'text-right',
                            isInterestDirty && 'bg-primary/10 border-primary/40',
                          )}
                        />
                      ) : (
                        <span className="block text-right text-xs tabular-nums text-muted-foreground">
                          {formatCurrency(row.interestAmount, currency)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sticky Dirty Footer */}
      {isDirty && canEdit && (
        <div className="fixed bottom-16 lg:bottom-4 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-40 rounded-xl border border-border bg-card shadow-xl px-4 py-2.5 flex flex-wrap items-center justify-between sm:justify-center gap-2.5">
          <span className="text-xs font-medium text-muted-foreground">Cambios sin guardar</span>
          <button
            type="button"
            onClick={() => {
              setDescription(plan.description);
              setRows(initialPendingRows);
              setError('');
            }}
            className={cn(CC_BTN_SECONDARY, 'sm:min-h-9')}
          >
            Descartar
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={() => void handleSave()}
            className={cn(CC_BTN_PRIMARY, 'sm:min-h-9')}
          >
            Guardar cambios
          </button>
        </div>
      )}

      <DecayInstallmentModal
        isOpen={showDecayModal}
        onClose={() => setShowDecayModal(false)}
        card={card}
        plan={plan}
        currency={currency}
        accounts={accounts}
        onSubmit={async (planId, payload) => {
          const updated = await api.creditCards.decayInstallmentPlan(card.id, planId, payload);
          onUpdated(updated);
        }}
      />

      <RefundInstallmentModal
        isOpen={showRefundModal}
        onClose={() => setShowRefundModal(false)}
        card={card}
        cycles={cycles}
        plan={plan}
        currency={currency}
        accounts={accounts}
        onSubmit={async (planId, payload) => {
          const updated = await api.creditCards.refundInstallmentPlan(card.id, planId, payload);
          onUpdated(updated);
        }}
      />
    </div>
  );
}
