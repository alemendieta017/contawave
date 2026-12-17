'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AccountType,
  addMonthsToPeriod,
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  CreditCardMovementDto,
  formatStatementPeriodLabel,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../../services/api';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { CreditCardOriginTiles } from './CreditCardOriginTiles';
import {
  formatCardDateDayMonth,
  formatCardDateShort,
  getMovementKindBadgeMeta,
  getStatementStatusBadgeMeta,
} from './credit-card-ui';

interface DraftClosingChargeRow {
  id: string;
  concept: string;
  expenseAccountId: string;
  amountStr: string;
}

export interface StatementCloseWorkspaceProps {
  detail: CreditCardDetailResponse;
  accounts: AccountOption[];
  period: string;
  sequentialMode?: boolean;
  initialOpenAdjust?: boolean;
  onReload: (targetPeriod?: string) => Promise<void>;
  onNavigatePeriod: (targetPeriod: string, sequential?: boolean) => void;
  onExitToCard: () => void;
}

function makeTempId(): string {
  return `tmp-${Math.random().toString(36).slice(2, 10)}`;
}

export function StatementCloseWorkspace({
  detail,
  accounts,
  period,
  sequentialMode = false,
  initialOpenAdjust = false,
  onReload,
  onNavigatePeriod,
  onExitToCard,
}: StatementCloseWorkspaceProps) {
  const { card, cycles, selectedCycle } = detail;
  const currency: CurrencyInfo = useMemo(
    () => ({
      code: card.currencyCode,
      symbol: card.currencySymbol,
      decimalPlaces: card.decimalPlaces,
    }),
    [card],
  );

  const defaultInterestExpenseId = useMemo(() => {
    const exp = accounts.filter(
      (a) => a.type === AccountType.EXPENSE && a.status === 'ACTIVE' && !a.isCashOrBank,
    );
    const preferred =
      exp.find(
        (a) => a.name.toLowerCase().includes('inter') && a.name.toLowerCase().includes('fin'),
      ) ||
      exp.find(
        (a) => a.name.toLowerCase().includes('interés') || a.name.toLowerCase().includes('interes'),
      ) ||
      exp[0];
    return preferred?.id || '';
  }, [accounts]);

  const [closingDate, setClosingDate] = useState(selectedCycle.closingDate);
  const [dueDate, setDueDate] = useState(selectedCycle.dueDate);
  const [showNextDates, setShowNextDates] = useState(
    Boolean(selectedCycle.nextClosingDate || selectedCycle.nextDueDate),
  );
  const [nextClosingDate, setNextClosingDate] = useState(selectedCycle.nextClosingDate || '');
  const [nextDueDate, setNextDueDate] = useState(selectedCycle.nextDueDate || '');
  const [minimumPaymentStr, setMinimumPaymentStr] = useState(
    selectedCycle.minimumPayment !== null ? String(selectedCycle.minimumPayment) : '',
  );

  const [closingCharges, setClosingCharges] = useState<DraftClosingChargeRow[]>([]);
  const [interestOverrides, setInterestOverrides] = useState<Record<string, string>>({});
  const [editingInterestId, setEditingInterestId] = useState<string | null>(null);

  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editTxDate, setEditTxDate] = useState('');
  const [editTxDesc, setEditTxDesc] = useState('');
  const [editTxAmountStr, setEditTxAmountStr] = useState('');
  const [savingTxEdit, setSavingTxEdit] = useState(false);

  const [showMissingForm, setShowMissingForm] = useState(false);
  const [missingKind, setMissingKind] = useState<'PURCHASE' | 'PAYMENT' | 'REFUND'>('PURCHASE');
  const [missingDate, setMissingDate] = useState(selectedCycle.closingDate);
  const [missingDesc, setMissingDesc] = useState('');
  const [missingCounterpartId, setMissingCounterpartId] = useState('');
  const [missingAmountStr, setMissingAmountStr] = useState('');
  const [savingMissing, setSavingMissing] = useState(false);

  const [movementSearch, setMovementSearch] = useState('');
  const [busyOverrideTxId, setBusyOverrideTxId] = useState<string | null>(null);

  const olderPendingCycles = useMemo(
    () =>
      cycles.filter(
        (c) => comparePeriods(c.period, period) < 0 && c.derivedStatus === 'PENDING_CLOSE',
      ),
    [cycles, period],
  );

  const [catchUpOlderPending, setCatchUpOlderPending] = useState(true);
  const [showAdjustSection, setShowAdjustSection] = useState(
    Boolean(initialOpenAdjust || selectedCycle.balanceAdjustmentMeta),
  );
  const [bankTotalStr, setBankTotalStr] = useState(
    selectedCycle.balanceAdjustmentMeta
      ? String(selectedCycle.balanceAdjustmentMeta.bankTotal)
      : '',
  );
  const [adjustCounterpartType, setAdjustCounterpartType] = useState<CreditCardCounterpartType>(
    selectedCycle.balanceAdjustmentMeta?.counterpartType || 'CAPITAL_ADJUSTMENT',
  );
  const [adjustCounterpartAccountId, setAdjustCounterpartAccountId] = useState<string>(
    selectedCycle.balanceAdjustmentMeta?.counterpartAccountId || '',
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setClosingDate(selectedCycle.closingDate);
    setDueDate(selectedCycle.dueDate);
    setNextClosingDate(selectedCycle.nextClosingDate || '');
    setNextDueDate(selectedCycle.nextDueDate || '');
    setShowNextDates(Boolean(selectedCycle.nextClosingDate || selectedCycle.nextDueDate));
    setMinimumPaymentStr(
      selectedCycle.minimumPayment !== null ? String(selectedCycle.minimumPayment) : '',
    );
    setMissingDate(selectedCycle.closingDate);

    if (selectedCycle.closingCharges.length > 0) {
      setClosingCharges(
        selectedCycle.closingCharges.map((ch) => ({
          id: ch.id,
          concept: ch.concept,
          expenseAccountId: ch.expenseAccountId,
          amountStr: String(ch.amount),
        })),
      );
    } else if (!selectedCycle.closedAt && defaultInterestExpenseId) {
      setClosingCharges([
        {
          id: makeTempId(),
          concept: 'Intereses financieros',
          expenseAccountId: defaultInterestExpenseId,
          amountStr: '',
        },
      ]);
    } else {
      setClosingCharges([]);
    }

    const nextOverrides: Record<string, string> = {};
    for (const mv of selectedCycle.movements) {
      if (mv.kind === 'INSTALLMENT_INTEREST' && mv.installmentId) {
        nextOverrides[mv.installmentId] = String(mv.amount);
      }
    }
    setInterestOverrides(nextOverrides);

    if (selectedCycle.balanceAdjustmentMeta) {
      setShowAdjustSection(true);
      setBankTotalStr(String(selectedCycle.balanceAdjustmentMeta.bankTotal));
      setAdjustCounterpartType(selectedCycle.balanceAdjustmentMeta.counterpartType);
      setAdjustCounterpartAccountId(selectedCycle.balanceAdjustmentMeta.counterpartAccountId || '');
    } else {
      setShowAdjustSection(Boolean(initialOpenAdjust));
      setBankTotalStr('');
      setAdjustCounterpartType('CAPITAL_ADJUSTMENT');
      setAdjustCounterpartAccountId('');
    }
  }, [selectedCycle, defaultInterestExpenseId, initialOpenAdjust]);

  const parseSignedNumber = useCallback(
    (raw: string): number => {
      const cleaned = raw.trim().replace(/\s+/g, '');
      if (!cleaned) return 0;
      const num =
        card.decimalPlaces === 0
          ? Number(cleaned.replace(/(?!^-)[^\d]/g, ''))
          : Number(cleaned.replace(',', '.'));
      return Number.isFinite(num) ? roundCreditCardMoney(num, card.decimalPlaces) : 0;
    },
    [card.decimalPlaces],
  );

  // Live financial preview reflecting inline charge & A1 interest edits
  const livePreview = useMemo(() => {
    const persistedChargesSum = selectedCycle.closingCharges.reduce(
      (s, c) => s + Number(c.amount || 0),
      0,
    );
    const draftChargesSum = closingCharges.reduce(
      (s, row) => s + parseSignedNumber(row.amountStr),
      0,
    );

    let persistedA1Sum = 0;
    let draftA1Sum = 0;
    for (const mv of selectedCycle.movements) {
      if (mv.kind === 'INSTALLMENT_INTEREST' && mv.installmentId && !mv.absorbedByCatchup) {
        persistedA1Sum += Number(mv.amount || 0);
        const draftVal =
          interestOverrides[mv.installmentId] !== undefined
            ? Math.max(0, parseSignedNumber(interestOverrides[mv.installmentId]))
            : Number(mv.amount || 0);
        draftA1Sum += draftVal;
      }
    }

    const baseWithoutAdjustment = roundCreditCardMoney(
      selectedCycle.totalStatement - selectedCycle.balanceAdjustment,
      card.decimalPlaces,
    );
    const calculatedTotal = roundCreditCardMoney(
      baseWithoutAdjustment - persistedChargesSum - persistedA1Sum + draftChargesSum + draftA1Sum,
      card.decimalPlaces,
    );

    const hasBankTotal =
      bankTotalStr.trim().length > 0 && Number.isFinite(Number(bankTotalStr.replace(',', '.')));
    const bankTotal = hasBankTotal ? parseSignedNumber(bankTotalStr) : null;
    const adjustmentDelta =
      bankTotal !== null
        ? roundCreditCardMoney(bankTotal - calculatedTotal, card.decimalPlaces)
        : 0;
    const finalTotal = bankTotal !== null ? bankTotal : calculatedTotal;

    const financialCharges = roundCreditCardMoney(
      selectedCycle.financialCharges -
        persistedChargesSum -
        persistedA1Sum +
        draftChargesSum +
        draftA1Sum,
      card.decimalPlaces,
    );

    return {
      calculatedTotal,
      bankTotal,
      adjustmentDelta,
      finalTotal,
      financialCharges,
    };
  }, [
    selectedCycle,
    closingCharges,
    interestOverrides,
    bankTotalStr,
    card.decimalPlaces,
    parseSignedNumber,
  ]);

  const filteredMovements = useMemo(() => {
    const q = movementSearch.trim().toLowerCase();
    if (!q) return selectedCycle.movements;
    return selectedCycle.movements.filter(
      (mv) =>
        mv.description.toLowerCase().includes(q) ||
        (mv.counterpartAccountName || '').toLowerCase().includes(q),
    );
  }, [selectedCycle.movements, movementSearch]);

  const currentIdx = cycles.findIndex((c) => c.period === period);
  const prevClosingDate = currentIdx > 0 ? cycles[currentIdx - 1].closingDate : null;
  const statusMeta = getStatementStatusBadgeMeta(selectedCycle.derivedStatus);

  const pendingPeriods = card.pendingClosePeriods;
  const seqIndex = pendingPeriods.indexOf(period);
  const nextSeqPeriod =
    sequentialMode && seqIndex >= 0 && seqIndex + 1 < pendingPeriods.length
      ? pendingPeriods[seqIndex + 1]
      : null;
  const latestPendingPeriod =
    pendingPeriods.length > 0 ? pendingPeriods[pendingPeriods.length - 1] : null;

  const isEditingClosed =
    selectedCycle.derivedStatus === 'CLOSED' || selectedCycle.derivedStatus === 'CLOSED_BY_CATCHUP';
  const pageTitle =
    selectedCycle.derivedStatus === 'NEEDS_REVIEW'
      ? 'Revisar extracto'
      : isEditingClosed
        ? 'Ajustar extracto'
        : 'Cerrar extracto';

  const handleToggleCycleOverride = async (mv: CreditCardMovementDto) => {
    if (!mv.transactionId) return;
    setError('');
    setBusyOverrideTxId(mv.transactionId);
    try {
      const targetPeriod = mv.canDeferToNext ? addMonthsToPeriod(mv.naturalPeriod, 1) : null;
      await api.creditCards.setTransactionCycleOverride(
        card.id,
        mv.transactionId,
        { targetStatementPeriod: targetPeriod },
        period,
      );
      await onReload(period);
    } catch (err: any) {
      setError(err?.message || 'No se pudo reasignar el movimiento de ciclo.');
    } finally {
      setBusyOverrideTxId(null);
    }
  };

  const handleStartEditManualTx = (mv: CreditCardMovementDto) => {
    if (!mv.transactionId) return;
    setEditingTxId(mv.transactionId);
    setEditTxDate(mv.date);
    setEditTxDesc(mv.description);
    setEditTxAmountStr(String(Math.abs(mv.amount)));
  };

  const handleSaveManualTxEdit = async (mv: CreditCardMovementDto) => {
    if (!mv.transactionId || !mv.counterpartAccountId) return;
    const newNativeAmount = Math.abs(parseSignedNumber(editTxAmountStr));
    if (newNativeAmount <= 0 || !editTxDesc.trim()) {
      setError('El monto y el concepto son obligatorios.');
      return;
    }

    setSavingTxEdit(true);
    setError('');
    try {
      const cardRate = card.rateToBase > 0 ? card.rateToBase : 1;
      const counterAcc = accounts.find((a) => a.id === mv.counterpartAccountId);
      const counterRate =
        counterAcc?.rateToBase && Number(counterAcc.rateToBase) > 0
          ? Number(counterAcc.rateToBase)
          : 1;
      const counterDecimals = counterAcc?.decimalPlaces ?? 0;
      const convertedCounterAmount = roundCreditCardMoney(
        (newNativeAmount * cardRate) / counterRate,
        counterDecimals,
      );

      const isCardCredit = mv.amount > 0;
      await api.transactions.update(mv.transactionId, {
        accountingDate: editTxDate,
        description: editTxDesc.trim(),
        entries: [
          {
            accountId: card.liabilityAccountId,
            entryType: isCardCredit ? 'CREDIT' : 'DEBIT',
            amount: newNativeAmount,
          },
          {
            accountId: mv.counterpartAccountId,
            entryType: isCardCredit ? 'DEBIT' : 'CREDIT',
            amount: convertedCounterAmount,
          },
        ],
      });
      setEditingTxId(null);
      await onReload(period);
    } catch (err: any) {
      setError(err?.message || 'No se pudo actualizar el movimiento.');
    } finally {
      setSavingTxEdit(false);
    }
  };

  const handleSaveMissingMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    const nativeAmount = Math.abs(parseSignedNumber(missingAmountStr));
    if (!missingCounterpartId || nativeAmount <= 0 || !missingDesc.trim()) {
      setError('Completa concepto, cuenta y monto mayor a 0.');
      return;
    }
    setSavingMissing(true);
    setError('');
    try {
      if (missingKind === 'PAYMENT') {
        await api.creditCards.recordPayment(card.id, {
          cashAccountId: missingCounterpartId,
          amount: nativeAmount,
          paidAt: missingDate,
          description: missingDesc.trim(),
        });
      } else if (missingKind === 'REFUND') {
        await api.creditCards.recordRefund(card.id, {
          counterpartAccountId: missingCounterpartId,
          amount: nativeAmount,
          refundedAt: missingDate,
          description: missingDesc.trim(),
        });
      } else {
        const cardRate = card.rateToBase > 0 ? card.rateToBase : 1;
        const counterAcc = accounts.find((a) => a.id === missingCounterpartId);
        const counterRate =
          counterAcc?.rateToBase && Number(counterAcc.rateToBase) > 0
            ? Number(counterAcc.rateToBase)
            : 1;
        const counterDecimals = counterAcc?.decimalPlaces ?? 0;
        const convertedCounterAmount = roundCreditCardMoney(
          (nativeAmount * cardRate) / counterRate,
          counterDecimals,
        );

        await api.transactions.create({
          accountingDate: missingDate,
          description: missingDesc.trim(),
          entries: [
            { accountId: missingCounterpartId, entryType: 'DEBIT', amount: convertedCounterAmount },
            { accountId: card.liabilityAccountId, entryType: 'CREDIT', amount: nativeAmount },
          ],
        });
      }
      setMissingDesc('');
      setMissingAmountStr('');
      setShowMissingForm(false);
      await onReload(period);
    } catch (err: any) {
      setError(err?.message || 'No se pudo registrar el movimiento faltante.');
    } finally {
      setSavingMissing(false);
    }
  };

  const handleCloseSubmit = useCallback(
    async (staySequential: boolean) => {
      setError('');
      if (!closingDate || !dueDate) {
        setError('Las fechas de cierre y vencimiento son obligatorias.');
        return;
      }
      if (dueDate < closingDate) {
        setError('La fecha de vencimiento no puede ser anterior al cierre.');
        return;
      }

      const validCharges = closingCharges
        .map((ch) => ({
          id: ch.id,
          concept: ch.concept.trim(),
          expenseAccountId: ch.expenseAccountId,
          amount: parseSignedNumber(ch.amountStr),
        }))
        .filter((ch) => Math.abs(ch.amount) >= CREDIT_CARD_BALANCE_TOLERANCE);

      for (const ch of validCharges) {
        if (!ch.concept || !ch.expenseAccountId) {
          setError('Cada cargo con monto debe tener concepto y cuenta de gasto.');
          return;
        }
      }

      const overridesList = Object.entries(interestOverrides)
        .filter(([, valStr]) => valStr.trim().length > 0)
        .map(([installmentId, valStr]) => ({
          installmentId,
          interestAmount: Math.max(0, parseSignedNumber(valStr)),
        }));

      const hasBankTotal = bankTotalStr.trim().length > 0;
      const balanceAdjustment = hasBankTotal
        ? {
            bankTotal: parseSignedNumber(bankTotalStr),
            counterpartType: adjustCounterpartType,
            counterpartAccountId:
              adjustCounterpartType === 'CAPITAL_ADJUSTMENT'
                ? null
                : adjustCounterpartAccountId || null,
          }
        : null;

      if (
        balanceAdjustment &&
        balanceAdjustment.counterpartType !== 'CAPITAL_ADJUSTMENT' &&
        !balanceAdjustment.counterpartAccountId
      ) {
        setError('Selecciona la cuenta contrapartida para el ajuste de saldo.');
        return;
      }

      const minPayment =
        minimumPaymentStr.trim().length > 0
          ? Math.max(0, parseSignedNumber(minimumPaymentStr))
          : null;

      setSubmitting(true);
      try {
        await api.creditCards.closeOrAdjustStatement(card.id, period, {
          closingDate,
          dueDate,
          nextClosingDate: showNextDates && nextClosingDate ? nextClosingDate : null,
          nextDueDate: showNextDates && nextDueDate ? nextDueDate : null,
          minimumPayment: minPayment,
          closingCharges: validCharges,
          installmentInterestOverrides: overridesList,
          balanceAdjustment,
          catchUpOlderPending: sequentialMode ? false : catchUpOlderPending,
        });

        if (staySequential && nextSeqPeriod) {
          onNavigatePeriod(nextSeqPeriod, true);
        } else {
          onExitToCard();
        }
      } catch (err: any) {
        setError(err?.message || 'No se pudo guardar el cierre del extracto.');
      } finally {
        setSubmitting(false);
      }
    },
    [
      closingDate,
      dueDate,
      closingCharges,
      interestOverrides,
      bankTotalStr,
      adjustCounterpartType,
      adjustCounterpartAccountId,
      minimumPaymentStr,
      card.id,
      period,
      showNextDates,
      nextClosingDate,
      nextDueDate,
      sequentialMode,
      catchUpOlderPending,
      nextSeqPeriod,
      onNavigatePeriod,
      onExitToCard,
      parseSignedNumber,
    ],
  );

  // Ctrl+Enter / Cmd+Enter submit shortcut per AGENTS.md §3.3
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !submitting) {
        e.preventDefault();
        void handleCloseSubmit(Boolean(sequentialMode && nextSeqPeriod));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCloseSubmit, submitting, sequentialMode, nextSeqPeriod]);

  const primaryCtaLabel = submitting
    ? 'Guardando...'
    : sequentialMode && nextSeqPeriod
      ? `Cerrar y seguir con ${formatStatementPeriodLabel(nextSeqPeriod)} →`
      : selectedCycle.derivedStatus === 'NEEDS_REVIEW'
        ? 'Confirmar revisión'
        : isEditingClosed
          ? 'Guardar cambios'
          : !sequentialMode && catchUpOlderPending && olderPendingCycles.length > 0
            ? `Cerrar y poner al día (${olderPendingCycles.length + 1})`
            : 'Cerrar extracto';

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 pb-40 lg:pb-28 space-y-6">
      {/* Header */}
      <div className="space-y-2">
        <Link
          href={`/credit-cards/${card.id}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Volver a {card.name}</span>
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              {pageTitle} · {selectedCycle.label}
            </h1>
            <span
              className={cn(
                'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border',
                statusMeta.badgeClass,
              )}
            >
              {statusMeta.label}
            </span>
            {sequentialMode && seqIndex >= 0 && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-secondary text-secondary-foreground border border-border tabular-nums">
                {seqIndex + 1} de {pendingPeriods.length} pendientes
              </span>
            )}
            {!sequentialMode && olderPendingCycles.length > 0 && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-secondary text-secondary-foreground border border-border tabular-nums">
                +{olderPendingCycles.length} anteriores sin cerrar
              </span>
            )}
          </div>
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            {prevClosingDate
              ? `Ventana ${formatCardDateDayMonth(prevClosingDate)} – ${formatCardDateDayMonth(closingDate)}`
              : `Hasta ${formatCardDateShort(closingDate)}`}
          </span>
        </div>
      </div>

      {/* Review Banner */}
      {selectedCycle.derivedStatus === 'NEEDS_REVIEW' && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Cambios detectados desde el Libro Diario:</strong> revisa los movimientos y
            confirma el extracto (y ajusta el saldo solo si difiere del banco) para volver a
            marcarlo al día.
          </div>
        </div>
      )}

      {/* Multi-pending Catch-up / Sequential Banner */}
      {!sequentialMode && olderPendingCycles.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
          <div className="space-y-1.5 text-xs">
            <p className="text-foreground font-medium">
              Tienes <strong>{olderPendingCycles.length}</strong> extractos anteriores sin cerrar (
              {olderPendingCycles.map((c) => c.label).join(', ')}).
            </p>
            <label className="inline-flex items-center gap-2 cursor-pointer text-muted-foreground">
              <input
                type="checkbox"
                checked={catchUpOlderPending}
                onChange={(e) => setCatchUpOlderPending(e.target.checked)}
                className="rounded border-border"
              />
              <span>
                Poner al día los {olderPendingCycles.length} anteriores al cerrar este extracto
                (quedarán como <strong>Cerrado al día</strong>)
              </span>
            </label>
          </div>
          <Link
            href={`/credit-cards/${card.id}/statements/${olderPendingCycles[0].period}?mode=sequential`}
            className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold shrink-0"
          >
            <span>Cerrar mes a mes</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {sequentialMode && latestPendingPeriod && latestPendingPeriod !== period && (
        <div className="rounded-xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="text-xs text-muted-foreground">
            Cerrando en secuencia ({seqIndex + 1} de {pendingPeriods.length}). ¿Prefieres cerrar
            directamente el último pendiente y poner al día el resto?
          </div>
          <Link
            href={`/credit-cards/${card.id}/statements/${latestPendingPeriod}`}
            className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold shrink-0"
          >
            <span>Saltar a {formatStatementPeriodLabel(latestPendingPeriod)}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 flex items-center gap-2 text-xs font-medium text-destructive"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {/* Paso 1: Fechas */}
          <section className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground">
                1. Fechas reales del extracto
              </h2>
              <button
                type="button"
                onClick={() => setShowNextDates((v) => !v)}
                className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Fechas del próximo mes</span>
                {showNextDates ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="st-closing-date"
                  className="block text-xs font-semibold text-foreground"
                >
                  Fecha de cierre real
                </label>
                <input
                  id="st-closing-date"
                  type="date"
                  value={closingDate}
                  onChange={(e) => setClosingDate(e.target.value)}
                  className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="st-due-date"
                  className="block text-xs font-semibold text-foreground"
                >
                  Fecha de vencimiento
                </label>
                <input
                  id="st-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {showNextDates && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border">
                <div className="space-y-1.5">
                  <label
                    htmlFor="st-next-closing"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Próximo cierre (opcional)
                  </label>
                  <input
                    id="st-next-closing"
                    type="date"
                    value={nextClosingDate}
                    onChange={(e) => setNextClosingDate(e.target.value)}
                    className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="st-next-due"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Próximo vencimiento (opcional)
                  </label>
                  <input
                    id="st-next-due"
                    type="date"
                    value={nextDueDate}
                    onChange={(e) => setNextDueDate(e.target.value)}
                    className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Paso 2: Movimientos del Ciclo */}
          <section className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
            <div className="p-5 border-b border-border space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    2. Movimientos del ciclo
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Edita montos, ajusta intereses A1 o pasa consumos/pagos de borde al próximo
                    extracto sin cambiar su fecha contable.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMissingForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar movimiento faltante</span>
                </button>
              </div>

              {showMissingForm && (
                <form
                  onSubmit={handleSaveMissingMovement}
                  className="rounded-xl border border-border bg-muted/40 p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select
                      aria-label="Tipo de movimiento faltante"
                      value={missingKind}
                      onChange={(e) => {
                        setMissingKind(e.target.value as 'PURCHASE' | 'PAYMENT' | 'REFUND');
                        setMissingCounterpartId('');
                      }}
                      className="min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground"
                    >
                      <option value="PURCHASE">Compra (1 pago)</option>
                      <option value="PAYMENT">Pago realizado (Banco)</option>
                      <option value="REFUND">Reintegro / devolución</option>
                    </select>
                    <input
                      type="date"
                      aria-label="Fecha del movimiento"
                      value={missingDate}
                      onChange={(e) => setMissingDate(e.target.value)}
                      className="min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
                    />
                    <input
                      type="text"
                      inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
                      placeholder="Monto"
                      value={missingAmountStr}
                      onChange={(e) => setMissingAmountStr(e.target.value)}
                      className="min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs text-right font-bold tabular-nums text-foreground"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Descripción / comercio"
                      value={missingDesc}
                      onChange={(e) => setMissingDesc(e.target.value)}
                      className="min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
                    />
                    <AccountPickerSheet
                      accounts={
                        missingKind === 'PAYMENT'
                          ? accounts
                          : accounts.filter((a) => !a.isCashOrBank)
                      }
                      selectedAccountId={missingCounterpartId}
                      onSelect={(acc) => setMissingCounterpartId(acc.id)}
                      filterMode={missingKind === 'PAYMENT' ? 'CASH_BANK' : undefined}
                      allowedTypes={
                        missingKind === 'PAYMENT'
                          ? undefined
                          : missingKind === 'REFUND'
                            ? [AccountType.EXPENSE, AccountType.INCOME]
                            : [AccountType.EXPENSE]
                      }
                      placeholder={
                        missingKind === 'PAYMENT' ? 'Cuenta bancaria...' : 'Categoría...'
                      }
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowMissingForm(false)}
                      className="min-h-11 px-3 py-1.5 rounded-lg bg-card border border-border text-xs font-semibold cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={savingMissing}
                      className="min-h-11 px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                    >
                      {savingMissing ? 'Guardando...' : 'Agregar movimiento'}
                    </button>
                  </div>
                </form>
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={movementSearch}
                  onChange={(e) => setMovementSearch(e.target.value)}
                  placeholder="Buscar movimiento..."
                  className="w-full min-h-11 rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {filteredMovements.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                Sin movimientos en este ciclo.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredMovements.map((mv) => {
                  const badge = getMovementKindBadgeMeta(mv.kind);
                  const isEditingThisTx = Boolean(
                    mv.transactionId && editingTxId === mv.transactionId,
                  );
                  const isInterestRow =
                    mv.kind === 'INSTALLMENT_INTEREST' && Boolean(mv.installmentId);
                  const isEditingThisInterest = Boolean(
                    isInterestRow && editingInterestId === mv.installmentId,
                  );

                  return (
                    <div key={mv.id} className="p-4 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {formatCardDateShort(mv.date)}
                            </span>
                            <span
                              className={cn(
                                'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border',
                                badge.badgeClass,
                              )}
                            >
                              {badge.label}
                            </span>
                            {mv.isOverridden && (
                              <span className="text-xs font-semibold text-primary">
                                Movido desde {formatStatementPeriodLabel(mv.naturalPeriod)}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-medium text-foreground">
                            {mv.description}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {mv.counterpartAccountName || '—'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isEditingThisInterest && mv.installmentId ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                aria-label="Interés cuota"
                                inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
                                value={interestOverrides[mv.installmentId] ?? String(mv.amount)}
                                onChange={(e) =>
                                  setInterestOverrides((prev) => ({
                                    ...prev,
                                    [mv.installmentId!]: e.target.value,
                                  }))
                                }
                                className="w-28 min-h-11 rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-right font-bold tabular-nums text-foreground"
                              />
                              <button
                                type="button"
                                onClick={() => setEditingInterestId(null)}
                                className="min-h-11 px-3 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                              >
                                OK
                              </button>
                            </div>
                          ) : (
                            <span
                              className={cn(
                                'text-sm font-bold tracking-tight tabular-nums text-right',
                                mv.amount < 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-foreground',
                              )}
                            >
                              {mv.amount > 0 ? '+' : ''}
                              {isInterestRow &&
                              mv.installmentId &&
                              interestOverrides[mv.installmentId] !== undefined
                                ? formatCurrency(
                                    Math.max(
                                      0,
                                      parseSignedNumber(interestOverrides[mv.installmentId]),
                                    ),
                                    currency,
                                  )
                                : formatCurrency(mv.amount, currency)}
                            </span>
                          )}

                          {isInterestRow && !isEditingThisInterest && (
                            <button
                              type="button"
                              onClick={() => setEditingInterestId(mv.installmentId || null)}
                              className="inline-flex items-center gap-1 min-h-11 px-2.5 py-1 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                          )}

                          {mv.originModule === 'MANUAL' && mv.transactionId && !isEditingThisTx && (
                            <button
                              type="button"
                              onClick={() => handleStartEditManualTx(mv)}
                              className="inline-flex items-center gap-1 min-h-11 px-2.5 py-1 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                          )}

                          {mv.transactionId && (mv.canDeferToNext || mv.canRevertDefer) && (
                            <button
                              type="button"
                              disabled={busyOverrideTxId === mv.transactionId}
                              onClick={() => handleToggleCycleOverride(mv)}
                              className="inline-flex items-center gap-1 min-h-11 px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
                            >
                              {mv.canRevertDefer ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Volver a este ciclo</span>
                                </>
                              ) : (
                                <>
                                  <span>Pasar al próximo</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditingThisTx && (
                        <div className="rounded-lg border border-border bg-muted/40 p-3 grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                          <input
                            type="date"
                            aria-label="Fecha edición"
                            value={editTxDate}
                            onChange={(e) => setEditTxDate(e.target.value)}
                            className="min-h-11 rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground"
                          />
                          <input
                            type="text"
                            aria-label="Descripción edición"
                            value={editTxDesc}
                            onChange={(e) => setEditTxDesc(e.target.value)}
                            className="min-h-11 rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground sm:col-span-2"
                          />
                          <input
                            type="text"
                            aria-label="Monto edición"
                            inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
                            value={editTxAmountStr}
                            onChange={(e) => setEditTxAmountStr(e.target.value)}
                            className="min-h-11 rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-right font-bold tabular-nums text-foreground"
                          />
                          <div className="sm:col-span-4 flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingTxId(null)}
                              className="min-h-11 px-3 py-1 rounded-lg bg-card border border-border text-xs font-semibold cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={savingTxEdit}
                              onClick={() => handleSaveManualTxEdit(mv)}
                              className="min-h-11 px-3.5 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                            >
                              {savingTxEdit ? 'Guardando...' : 'Guardar movimiento'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Paso 3: Cargos del Cierre y Pago Mínimo */}
          <section className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  3. Cargos e intereses del cierre
                </h2>
                <p className="text-xs text-muted-foreground">
                  Comisiones, mantenimiento, IVA, intereses o bonificaciones negativas. Se asientan
                  en un solo comprobante.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setClosingCharges((prev) => [
                    ...prev,
                    {
                      id: makeTempId(),
                      concept: '',
                      expenseAccountId: defaultInterestExpenseId,
                      amountStr: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Agregar cargo del cierre</span>
              </button>
            </div>

            {closingCharges.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Sin cargos financieros registrados en este cierre.
              </p>
            ) : (
              <div className="space-y-3">
                {closingCharges.map((row, idx) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start rounded-lg border border-border bg-muted/20 p-3"
                  >
                    <div className="md:col-span-4">
                      <input
                        type="text"
                        placeholder="Concepto (ej. Mantenimiento)"
                        aria-label={`Concepto cargo ${idx + 1}`}
                        value={row.concept}
                        onChange={(e) =>
                          setClosingCharges((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, concept: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <AccountPickerSheet
                        accounts={accounts}
                        selectedAccountId={row.expenseAccountId}
                        onSelect={(acc) =>
                          setClosingCharges((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, expenseAccountId: acc.id } : item,
                            ),
                          )
                        }
                        allowedTypes={[AccountType.EXPENSE]}
                        prioritizeFinancialExpenses
                        placeholder="Cuenta de gasto..."
                      />
                    </div>
                    <div className="md:col-span-3">
                      <input
                        type="text"
                        inputMode={card.decimalPlaces === 0 ? 'text' : 'decimal'}
                        placeholder="0 (negativo = bonif.)"
                        aria-label={`Monto cargo ${idx + 1}`}
                        value={row.amountStr}
                        onChange={(e) =>
                          setClosingCharges((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, amountStr: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs text-right font-bold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                    <div className="md:col-span-1 flex justify-end">
                      <button
                        type="button"
                        aria-label={`Quitar cargo ${idx + 1}`}
                        onClick={() =>
                          setClosingCharges((prev) => prev.filter((item) => item.id !== row.id))
                        }
                        className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border items-end">
              <div className="space-y-1.5">
                <label htmlFor="st-min-pay" className="block text-xs font-semibold text-foreground">
                  Pago mínimo informado por el banco (opcional)
                </label>
                <input
                  id="st-min-pay"
                  type="text"
                  inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
                  placeholder="Sin especificar"
                  value={minimumPaymentStr}
                  onChange={(e) => setMinimumPaymentStr(e.target.value)}
                  className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-right font-bold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="flex sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowAdjustSection((v) => !v)}
                  className="min-h-11 text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>
                    {showAdjustSection
                      ? 'Ocultar ajuste de saldo ▴'
                      : '¿El total difiere del banco? Ajustar saldo ▾'}
                  </span>
                </button>
              </div>
            </div>
          </section>

          {/* Paso 4: Ajuste de Saldo (Opcional) */}
          {showAdjustSection && (
            <section className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  4. Ajuste de saldo (opcional)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Si el total final de tu banco difiere de{' '}
                  <strong className="tabular-nums text-foreground">
                    {formatCurrency(livePreview.calculatedTotal, currency)}
                  </strong>
                  , ingresa el total bancario para generar un único asiento por la diferencia.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div className="space-y-1.5">
                  <label
                    htmlFor="st-bank-total"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Total del extracto según tu banco
                  </label>
                  <input
                    id="st-bank-total"
                    type="text"
                    inputMode={card.decimalPlaces === 0 ? 'decimal' : 'decimal'}
                    placeholder={String(livePreview.calculatedTotal)}
                    value={bankTotalStr}
                    onChange={(e) => setBankTotalStr(e.target.value)}
                    className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-right font-bold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                {livePreview.bankTotal !== null && (
                  <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Diferencia a ajustar:</span>
                    <span className="font-bold tracking-tight tabular-nums text-foreground">
                      {livePreview.adjustmentDelta > 0 ? '+' : ''}
                      {formatCurrency(livePreview.adjustmentDelta, currency)}
                    </span>
                  </div>
                )}
              </div>

              {livePreview.bankTotal !== null &&
                Math.abs(livePreview.adjustmentDelta) >= CREDIT_CARD_BALANCE_TOLERANCE && (
                  <CreditCardOriginTiles
                    mode="STATEMENT_ADJUSTMENT"
                    deltaSign={livePreview.adjustmentDelta < 0 ? 'DECREASE' : 'INCREASE'}
                    value={adjustCounterpartType}
                    onChange={setAdjustCounterpartType}
                    accountId={adjustCounterpartAccountId}
                    onAccountChange={setAdjustCounterpartAccountId}
                    accounts={accounts}
                  />
                )}
            </section>
          )}
        </div>

        {/* Sticky Live Summary */}
        <aside className="rounded-xl border border-border bg-card p-5 space-y-3 shadow-xs lg:sticky lg:top-6">
          <h3 className="text-sm font-semibold text-foreground">Resumen en vivo</h3>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Saldo cierre anterior</span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCurrency(selectedCycle.previousClosingBalance, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">(-) Pagos realizados</span>
              <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatCurrency(selectedCycle.paymentsRealized, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-border">
              <span className="font-semibold text-foreground">(=) Saldo financiado</span>
              <span className="font-bold tabular-nums text-foreground">
                {formatCurrency(selectedCycle.financedBalance, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">(+) Compras y cuotas</span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCurrency(selectedCycle.purchasesAndInstallmentsGross, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">(-) Reintegros y devoluciones</span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCurrency(selectedCycle.refundsAndCredits, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">(+) Cargos financieros</span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCurrency(livePreview.financialCharges, currency)}
              </span>
            </div>
            {Math.abs(livePreview.adjustmentDelta) >= CREDIT_CARD_BALANCE_TOLERANCE && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">(±) Ajuste de saldo</span>
                <span className="font-semibold tabular-nums text-foreground">
                  {livePreview.adjustmentDelta > 0 ? '+' : ''}
                  {formatCurrency(livePreview.adjustmentDelta, currency)}
                </span>
              </div>
            )}
            <div className="pt-3 border-t border-border flex items-baseline justify-between">
              <span className="text-sm font-bold text-foreground">Total del extracto</span>
              <span
                data-testid="closing-live-total"
                className="text-xl font-bold tracking-tight tabular-nums text-foreground"
              >
                {formatCurrency(livePreview.finalTotal, currency)}
              </span>
            </div>
          </div>
        </aside>
      </div>

      {/* Sticky Footer */}
      <div className="fixed bottom-16 lg:bottom-0 left-0 right-0 z-30 border-t border-border bg-card/95 backdrop-blur-xs px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-baseline gap-2 text-xs">
            <span className="text-muted-foreground">Total oficial del extracto:</span>
            <span className="text-base font-bold tracking-tight tabular-nums text-foreground">
              {formatCurrency(livePreview.finalTotal, currency)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onExitToCard}
              className="min-h-11 px-4 py-2 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>

            {sequentialMode && nextSeqPeriod && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCloseSubmit(false)}
                className="min-h-11 px-4 py-2 rounded-lg border border-border bg-card text-xs font-semibold text-foreground cursor-pointer"
              >
                Cerrar y salir
              </button>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCloseSubmit(Boolean(sequentialMode && nextSeqPeriod))}
              className="inline-flex items-center gap-1.5 min-h-11 px-5 py-2 rounded-lg bg-brand-gradient text-white text-xs font-semibold shadow-brand-glow-sm disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{primaryCtaLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
