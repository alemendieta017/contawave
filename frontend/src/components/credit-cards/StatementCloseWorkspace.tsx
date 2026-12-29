'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AccountType,
  addMonthsToPeriod,
  comparePeriods,
  computeCycleDatesForPeriod,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  CreditCardMovementDto,
  formatStatementPeriodLabel,
  parseMoneyNumber,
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
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import { MoneyInput } from '../ui/MoneyInput';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { CreditCardOriginTiles } from './CreditCardOriginTiles';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  CC_INPUT_CLASS,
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

let tempIdCounter = 0;

function makeTempId(): string {
  tempIdCounter += 1;
  return `tmp-${Date.now()}-${tempIdCounter}`;
}

function getStatementPageTitle(
  derivedStatus: CreditCardDetailResponse['selectedCycle']['derivedStatus'],
  isEditingClosed: boolean,
): string {
  if (derivedStatus === 'NEEDS_REVIEW') return 'Revisar extracto';
  if (isEditingClosed) return 'Ajustar extracto';
  return 'Cerrar extracto';
}

function getPrimaryStatementCtaLabel(params: {
  submitting: boolean;
  sequentialMode: boolean;
  nextSeqPeriod: string | null;
  derivedStatus: CreditCardDetailResponse['selectedCycle']['derivedStatus'];
  isEditingClosed: boolean;
  catchUpOlderPending: boolean;
  olderPendingCount: number;
}): string {
  if (params.submitting) return 'Guardando...';
  if (params.sequentialMode && params.nextSeqPeriod) {
    return `Cerrar y seguir con ${formatStatementPeriodLabel(params.nextSeqPeriod)} →`;
  }
  if (params.derivedStatus === 'NEEDS_REVIEW') return 'Confirmar revisión';
  if (params.isEditingClosed) return 'Guardar cambios';
  if (!params.sequentialMode && params.catchUpOlderPending && params.olderPendingCount > 0) {
    return `Cerrar y poner al día (${params.olderPendingCount + 1})`;
  }
  return 'Cerrar extracto';
}

type MissingMovementKind = 'PURCHASE' | 'PAYMENT' | 'REFUND';

function getMissingMovementAllowedTypes(
  missingKind: MissingMovementKind,
): AccountType[] | undefined {
  if (missingKind === 'PAYMENT') return undefined;
  if (missingKind === 'REFUND') return [AccountType.EXPENSE, AccountType.INCOME];
  return [AccountType.EXPENSE];
}

function buildInitialClosingChargeDrafts(
  selectedCycle: CreditCardDetailResponse['selectedCycle'],
  defaultInterestExpenseId: string,
): DraftClosingChargeRow[] {
  if (selectedCycle.closingCharges.length > 0) {
    return selectedCycle.closingCharges.map((ch) => ({
      id: ch.id,
      concept: ch.concept,
      expenseAccountId: ch.expenseAccountId,
      amountStr: String(ch.amount),
    }));
  }
  if (!selectedCycle.closedAt && defaultInterestExpenseId) {
    return [
      {
        id: makeTempId(),
        concept: 'Intereses financieros',
        expenseAccountId: defaultInterestExpenseId,
        amountStr: '',
      },
    ];
  }
  return [];
}

function computeStatementLivePreview(params: {
  selectedCycle: CreditCardDetailResponse['selectedCycle'];
  closingCharges: DraftClosingChargeRow[];
  interestOverrides: Record<string, string>;
  bankTotalStr: string;
  decimalPlaces: number;
  parseSignedNumber: (raw: string) => number;
}) {
  const { selectedCycle, closingCharges, interestOverrides, bankTotalStr, decimalPlaces } = params;
  const persistedChargesSum = selectedCycle.closingCharges.reduce(
    (s, c) => s + Number(c.amount || 0),
    0,
  );
  const draftChargesSum = closingCharges.reduce(
    (s, row) => s + params.parseSignedNumber(row.amountStr),
    0,
  );

  let persistedA1Sum = 0;
  let draftA1Sum = 0;
  for (const mv of selectedCycle.movements) {
    if (mv.kind === 'INSTALLMENT_INTEREST' && mv.installmentId && !mv.absorbedByCatchup) {
      persistedA1Sum += Number(mv.amount || 0);
      const overrideRaw = interestOverrides[mv.installmentId];
      const draftVal =
        overrideRaw !== undefined
          ? Math.max(0, params.parseSignedNumber(overrideRaw))
          : Number(mv.amount || 0);
      draftA1Sum += draftVal;
    }
  }

  const baseWithoutAdjustment = roundCreditCardMoney(
    selectedCycle.totalStatement - selectedCycle.balanceAdjustment,
    decimalPlaces,
  );
  const calculatedTotal = roundCreditCardMoney(
    baseWithoutAdjustment - persistedChargesSum - persistedA1Sum + draftChargesSum + draftA1Sum,
    decimalPlaces,
  );

  const parsedBankTotal =
    bankTotalStr.trim().length > 0 && bankTotalStr.trim() !== '-'
      ? parseMoneyNumber(bankTotalStr, decimalPlaces, true)
      : Number.NaN;
  const bankTotal = Number.isFinite(parsedBankTotal)
    ? roundCreditCardMoney(parsedBankTotal, decimalPlaces)
    : null;
  const adjustmentDelta =
    bankTotal !== null ? roundCreditCardMoney(bankTotal - calculatedTotal, decimalPlaces) : 0;
  const finalTotal = bankTotal !== null ? bankTotal : calculatedTotal;

  const financialCharges = roundCreditCardMoney(
    selectedCycle.financialCharges -
      persistedChargesSum -
      persistedA1Sum +
      draftChargesSum +
      draftA1Sum,
    decimalPlaces,
  );

  return { calculatedTotal, bankTotal, adjustmentDelta, finalTotal, financialCharges };
}

function validateAndBuildClosePayload(params: {
  closingDate: string;
  dueDate: string;
  closingCharges: DraftClosingChargeRow[];
  interestOverrides: Record<string, string>;
  bankTotalStr: string;
  adjustCounterpartType: CreditCardCounterpartType;
  adjustCounterpartAccountId: string;
  minimumPaymentStr: string;
  showNextDates: boolean;
  nextClosingDate: string;
  nextDueDate: string;
  selectedCycle: CreditCardDetailResponse['selectedCycle'];
  suggestedNextDates: { closingDate: string; dueDate: string };
  sequentialMode: boolean;
  catchUpOlderPending: boolean;
  parseSignedNumber: (raw: string) => number;
}) {
  if (!params.closingDate || !params.dueDate) {
    return { error: 'Las fechas de cierre y vencimiento son obligatorias.', payload: null };
  }
  if (params.dueDate < params.closingDate) {
    return { error: 'La fecha de vencimiento no puede ser anterior al cierre.', payload: null };
  }

  const validCharges = params.closingCharges
    .map((ch) => ({
      id: ch.id,
      concept: ch.concept.trim(),
      expenseAccountId: ch.expenseAccountId,
      amount: params.parseSignedNumber(ch.amountStr),
    }))
    .filter((ch) => Math.abs(ch.amount) >= CREDIT_CARD_BALANCE_TOLERANCE);

  if (validCharges.some((ch) => !ch.concept || !ch.expenseAccountId)) {
    return {
      error: 'Cada cargo con monto debe tener concepto y cuenta de gasto.',
      payload: null,
    };
  }

  const overridesList = Object.entries(params.interestOverrides)
    .filter(([, valStr]) => valStr.trim().length > 0)
    .map(([installmentId, valStr]) => ({
      installmentId,
      interestAmount: Math.max(0, params.parseSignedNumber(valStr)),
    }));

  const hasBankTotal = params.bankTotalStr.trim().length > 0;
  const balanceAdjustment = hasBankTotal
    ? {
        bankTotal: params.parseSignedNumber(params.bankTotalStr),
        counterpartType: params.adjustCounterpartType,
        counterpartAccountId:
          params.adjustCounterpartType === 'CAPITAL_ADJUSTMENT'
            ? null
            : params.adjustCounterpartAccountId || null,
      }
    : null;

  if (
    balanceAdjustment &&
    balanceAdjustment.counterpartType !== 'CAPITAL_ADJUSTMENT' &&
    !balanceAdjustment.counterpartAccountId
  ) {
    return {
      error: 'Selecciona una cuenta o categoría para registrar la diferencia.',
      payload: null,
    };
  }

  const minPayment =
    params.minimumPaymentStr.trim().length > 0
      ? Math.max(0, params.parseSignedNumber(params.minimumPaymentStr))
      : null;

  const hasPersistedNextDates = Boolean(
    params.selectedCycle.nextClosingDate || params.selectedCycle.nextDueDate,
  );
  const modifiedNextDates =
    params.nextClosingDate !== params.suggestedNextDates.closingDate ||
    params.nextDueDate !== params.suggestedNextDates.dueDate;
  const shouldSendNextDates = params.showNextDates && (hasPersistedNextDates || modifiedNextDates);

  return {
    error: null,
    payload: {
      closingDate: params.closingDate,
      dueDate: params.dueDate,
      nextClosingDate:
        shouldSendNextDates && params.nextClosingDate ? params.nextClosingDate : null,
      nextDueDate: shouldSendNextDates && params.nextDueDate ? params.nextDueDate : null,
      minimumPayment: minPayment,
      closingCharges: validCharges,
      installmentInterestOverrides: overridesList,
      balanceAdjustment,
      catchUpOlderPending: params.sequentialMode ? false : params.catchUpOlderPending,
    },
  };
}

interface MissingMovementFormProps {
  missingKind: MissingMovementKind;
  onKindChange: (kind: MissingMovementKind) => void;
  missingDate: string;
  onDateChange: (val: string) => void;
  missingAmountStr: string;
  onAmountChange: (val: string) => void;
  missingDesc: string;
  onDescChange: (val: string) => void;
  missingCounterpartId: string;
  onCounterpartChange: (id: string) => void;
  decimalPlaces: number;
  accounts: AccountOption[];
  savingMissing: boolean;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

function StatementMissingMovementForm({
  missingKind,
  onKindChange,
  missingDate,
  onDateChange,
  missingAmountStr,
  onAmountChange,
  missingDesc,
  onDescChange,
  missingCounterpartId,
  onCounterpartChange,
  decimalPlaces,
  accounts,
  savingMissing,
  onCancel,
  onSubmit,
}: MissingMovementFormProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="rounded-xl border border-border/70 bg-muted/25 p-4 space-y-3"
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <select
          aria-label="Tipo de movimiento faltante"
          value={missingKind}
          onChange={(e) => {
            onKindChange(e.target.value as MissingMovementKind);
            onCounterpartChange('');
          }}
          className="min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="PURCHASE">Compra (1 pago)</option>
          <option value="PAYMENT">Pago realizado</option>
          <option value="REFUND">Reintegro / devolución</option>
        </select>
        <input
          type="date"
          aria-label="Fecha del movimiento"
          value={missingDate}
          onChange={(e) => onDateChange(e.target.value)}
          className="min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <MoneyInput
          decimalPlaces={decimalPlaces}
          placeholder="Monto"
          value={missingAmountStr}
          onValueChange={onAmountChange}
          className="min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-xs text-right font-bold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input
          type="text"
          placeholder="Descripción o comercio"
          value={missingDesc}
          onChange={(e) => onDescChange(e.target.value)}
          className="min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <AccountPickerSheet
          accounts={missingKind === 'PAYMENT' ? accounts : accounts.filter((a) => !a.isCashOrBank)}
          selectedAccountId={missingCounterpartId}
          onSelect={(acc) => onCounterpartChange(acc.id)}
          filterMode={missingKind === 'PAYMENT' ? 'CASH_BANK' : undefined}
          allowedTypes={getMissingMovementAllowedTypes(missingKind)}
          placeholder={missingKind === 'PAYMENT' ? 'Cuenta bancaria...' : 'Categoría...'}
        />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={CC_BTN_SECONDARY}>
          Cancelar
        </button>
        <button type="submit" disabled={savingMissing} className={CC_BTN_PRIMARY}>
          {savingMissing ? 'Guardando...' : 'Agregar movimiento'}
        </button>
      </div>
    </form>
  );
}

function computeConvertedCounterAmount(
  nativeAmount: number,
  cardRateRaw: number,
  accounts: AccountOption[],
  counterpartAccountId: string,
): number {
  const cardRate = cardRateRaw > 0 ? cardRateRaw : 1;
  const counterAcc = accounts.find((a) => a.id === counterpartAccountId);
  const counterRate =
    counterAcc?.rateToBase && Number(counterAcc.rateToBase) > 0 ? Number(counterAcc.rateToBase) : 1;
  const counterDecimals = counterAcc?.decimalPlaces ?? 0;
  return roundCreditCardMoney((nativeAmount * cardRate) / counterRate, counterDecimals);
}

function getMovementItemState(
  mv: CreditCardMovementDto,
  editingTxId: string | null,
  editingInterestId: string | null,
) {
  const isEditingThisTx = Boolean(mv.transactionId && editingTxId === mv.transactionId);
  const isInterestRow = mv.kind === 'INSTALLMENT_INTEREST' && Boolean(mv.installmentId);
  const isEditingThisInterest = Boolean(isInterestRow && editingInterestId === mv.installmentId);
  return { isEditingThisTx, isInterestRow, isEditingThisInterest };
}

function getSelectedCycleEditMeta(selectedCycle: CreditCardDetailResponse['selectedCycle']) {
  const isEditingClosed =
    selectedCycle.derivedStatus === 'CLOSED' || selectedCycle.derivedStatus === 'CLOSED_BY_CATCHUP';
  const pageTitle = getStatementPageTitle(selectedCycle.derivedStatus, isEditingClosed);
  return { isEditingClosed, pageTitle };
}

function findDefaultInterestExpenseId(accounts: AccountOption[]): string {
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
}

function getInitialBankTotalStr(selectedCycle: CreditCardDetailResponse['selectedCycle']): string {
  const meta = selectedCycle.balanceAdjustmentMeta;
  return meta ? String(meta.bankTotal) : '';
}

function getInitialCycleDates(
  selectedCycle: CreditCardDetailResponse['selectedCycle'],
  suggestedNextDates: { closingDate: string; dueDate: string },
) {
  return {
    nextClosing: selectedCycle.nextClosingDate || suggestedNextDates.closingDate,
    nextDue: selectedCycle.nextDueDate || suggestedNextDates.dueDate,
    minimumPayment:
      selectedCycle.minimumPayment !== null ? String(selectedCycle.minimumPayment) : '',
  };
}

function getInitialAdjustMeta(
  selectedCycle: CreditCardDetailResponse['selectedCycle'],
  initialOpenAdjust: boolean,
) {
  const meta = selectedCycle.balanceAdjustmentMeta;
  return {
    showAdjust: Boolean(initialOpenAdjust || meta),
    counterpartType: meta?.counterpartType || ('CAPITAL_ADJUSTMENT' as CreditCardCounterpartType),
    counterpartAccountId: meta?.counterpartAccountId || '',
  };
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

  const defaultInterestExpenseId = useMemo(
    () => findDefaultInterestExpenseId(accounts),
    [accounts],
  );

  const suggestedNextDates = useMemo(
    () =>
      computeCycleDatesForPeriod(
        addMonthsToPeriod(period, 1),
        card.defaultClosingDay,
        card.defaultDueDay,
      ),
    [period, card.defaultClosingDay, card.defaultDueDay],
  );
  const initDates = getInitialCycleDates(selectedCycle, suggestedNextDates);
  const initAdjust = getInitialAdjustMeta(selectedCycle, initialOpenAdjust);

  const [closingDate, setClosingDate] = useState(selectedCycle.closingDate);
  const [dueDate, setDueDate] = useState(selectedCycle.dueDate);
  const [showNextDates, setShowNextDates] = useState(true);
  const [nextClosingDate, setNextClosingDate] = useState(initDates.nextClosing);
  const [nextDueDate, setNextDueDate] = useState(initDates.nextDue);
  const [minimumPaymentStr, setMinimumPaymentStr] = useState(initDates.minimumPayment);

  const [closingCharges, setClosingCharges] = useState<DraftClosingChargeRow[]>([]);
  const [interestOverrides, setInterestOverrides] = useState<Record<string, string>>({});
  const [editingInterestId, setEditingInterestId] = useState<string | null>(null);

  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editTxDate, setEditTxDate] = useState('');
  const [editTxDesc, setEditTxDesc] = useState('');
  const [editTxAmountStr, setEditTxAmountStr] = useState('');
  const [savingTxEdit, setSavingTxEdit] = useState(false);

  const [showMissingForm, setShowMissingForm] = useState(false);
  const [missingKind, setMissingKind] = useState<MissingMovementKind>('PURCHASE');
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
  const [showAdjustSection, setShowAdjustSection] = useState(initAdjust.showAdjust);
  const [bankTotalStr, setBankTotalStr] = useState(() => getInitialBankTotalStr(selectedCycle));
  const [adjustCounterpartType, setAdjustCounterpartType] = useState<CreditCardCounterpartType>(
    initAdjust.counterpartType,
  );
  const [adjustCounterpartAccountId, setAdjustCounterpartAccountId] = useState<string>(
    initAdjust.counterpartAccountId,
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setClosingDate(selectedCycle.closingDate);
    setDueDate(selectedCycle.dueDate);
    setNextClosingDate(selectedCycle.nextClosingDate || suggestedNextDates.closingDate);
    setNextDueDate(selectedCycle.nextDueDate || suggestedNextDates.dueDate);
    setShowNextDates(true);
    setMinimumPaymentStr(
      selectedCycle.minimumPayment !== null ? String(selectedCycle.minimumPayment) : '',
    );
    setMissingDate(selectedCycle.closingDate);

    setClosingCharges(buildInitialClosingChargeDrafts(selectedCycle, defaultInterestExpenseId));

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
  }, [selectedCycle, defaultInterestExpenseId, initialOpenAdjust, suggestedNextDates]);

  const parseSignedNumber = useCallback(
    (raw: string): number => {
      if (!raw || !raw.trim() || raw.trim() === '-') return 0;
      const num = parseMoneyNumber(raw, card.decimalPlaces, true);
      return Number.isFinite(num) ? roundCreditCardMoney(num, card.decimalPlaces) : 0;
    },
    [card.decimalPlaces],
  );

  // Live financial preview reflecting inline charge & A1 interest edits
  const livePreview = useMemo(
    () =>
      computeStatementLivePreview({
        selectedCycle,
        closingCharges,
        interestOverrides,
        bankTotalStr,
        decimalPlaces: card.decimalPlaces,
        parseSignedNumber,
      }),
    [
      selectedCycle,
      closingCharges,
      interestOverrides,
      bankTotalStr,
      card.decimalPlaces,
      parseSignedNumber,
    ],
  );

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

  const { isEditingClosed, pageTitle } = getSelectedCycleEditMeta(selectedCycle);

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
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo reasignar el movimiento de ciclo.'));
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
      const convertedCounterAmount = computeConvertedCounterAmount(
        newNativeAmount,
        card.rateToBase,
        accounts,
        mv.counterpartAccountId,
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
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo actualizar el movimiento.'));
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
        const convertedCounterAmount = computeConvertedCounterAmount(
          nativeAmount,
          card.rateToBase,
          accounts,
          missingCounterpartId,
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
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo registrar el movimiento faltante.'));
    } finally {
      setSavingMissing(false);
    }
  };

  const handleCloseSubmit = useCallback(
    async (staySequential: boolean) => {
      setError('');
      const { error: validationError, payload } = validateAndBuildClosePayload({
        closingDate,
        dueDate,
        closingCharges,
        interestOverrides,
        bankTotalStr,
        adjustCounterpartType,
        adjustCounterpartAccountId,
        minimumPaymentStr,
        showNextDates,
        nextClosingDate,
        nextDueDate,
        selectedCycle,
        suggestedNextDates,
        sequentialMode,
        catchUpOlderPending,
        parseSignedNumber,
      });
      if (validationError || !payload) {
        setError(validationError || 'No se pudo validar el cierre del extracto.');
        return;
      }

      setSubmitting(true);
      try {
        await api.creditCards.closeOrAdjustStatement(card.id, period, payload);

        if (staySequential && nextSeqPeriod) {
          onNavigatePeriod(nextSeqPeriod, true);
        } else {
          onExitToCard();
        }
      } catch (err: unknown) {
        setError(getErrorMessage(err, 'No se pudo guardar el cierre del extracto.'));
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
      selectedCycle,
      suggestedNextDates,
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

  const primaryCtaLabel = getPrimaryStatementCtaLabel({
    submitting,
    sequentialMode,
    nextSeqPeriod,
    derivedStatus: selectedCycle.derivedStatus,
    isEditingClosed,
    catchUpOlderPending,
    olderPendingCount: olderPendingCycles.length,
  });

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
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50/80 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60 tabular-nums">
                {seqIndex + 1} de {pendingPeriods.length} pendientes
              </span>
            )}
            {!sequentialMode && olderPendingCycles.length > 0 && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60 tabular-nums">
                +{olderPendingCycles.length}{' '}
                {olderPendingCycles.length === 1 ? 'anterior pendiente' : 'anteriores pendientes'}
              </span>
            )}
          </div>
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            {prevClosingDate
              ? `Período ${formatCardDateDayMonth(prevClosingDate)} al ${formatCardDateDayMonth(closingDate)}`
              : `Hasta ${formatCardDateShort(closingDate)}`}
          </span>
        </div>
      </div>

      {/* Review Banner */}
      {selectedCycle.derivedStatus === 'NEEDS_REVIEW' && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Se detectaron cambios posteriores al cierre:</strong> revisa los movimientos y
            confirma el extracto (ajusta el saldo solo si difiere del banco) para marcarlo al día.
          </div>
        </div>
      )}

      {/* Multi-pending Catch-up / Sequential Banner */}
      {!sequentialMode && olderPendingCycles.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
          <div className="space-y-1.5 text-xs">
            <p className="text-foreground font-medium">
              Tienes <strong>{olderPendingCycles.length}</strong>{' '}
              {olderPendingCycles.length === 1
                ? 'extracto anterior pendiente'
                : 'extractos anteriores pendientes'}{' '}
              ({olderPendingCycles.map((c) => c.label).join(', ')}).
            </p>
            <label className="inline-flex items-center gap-2 cursor-pointer text-muted-foreground">
              <input
                type="checkbox"
                checked={catchUpOlderPending}
                onChange={(e) => setCatchUpOlderPending(e.target.checked)}
                className="rounded border-border accent-indigo-600"
              />
              <span>
                Marcar los {olderPendingCycles.length} anteriores como cerrados al guardar este
                extracto
              </span>
            </label>
          </div>
          <Link
            href={`/credit-cards/${card.id}/statements/${olderPendingCycles[0].period}?mode=sequential`}
            className={cn(CC_BTN_SECONDARY, 'shrink-0')}
          >
            <span>Cerrar mes a mes</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {sequentialMode && latestPendingPeriod && latestPendingPeriod !== period && (
        <div className="rounded-xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="text-xs text-muted-foreground">
            Cerrando mes a mes ({seqIndex + 1} de {pendingPeriods.length}). ¿Prefieres cerrar
            directamente el último pendiente y poner al día el resto?
          </div>
          <Link
            href={`/credit-cards/${card.id}/statements/${latestPendingPeriod}`}
            className={cn(CC_BTN_SECONDARY, 'shrink-0')}
          >
            <span>Saltar a {formatStatementPeriodLabel(latestPendingPeriod)}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {/* Paso 1: Fechas */}
          <section className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground">
                1. Fechas reales del extracto
              </h2>
              <button
                type="button"
                onClick={() => setShowNextDates((v) => !v)}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Fechas del próximo mes (opcional)</span>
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
                  className={CC_INPUT_CLASS}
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
                  className={CC_INPUT_CLASS}
                />
              </div>
            </div>

            {showNextDates && (
              <div className="space-y-2 pt-3 border-t border-border/70">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                      className={CC_INPUT_CLASS}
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
                      className={CC_INPUT_CLASS}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Sugeridas según tu tarjeta. Ajustalas si tu extracto indica otras fechas.
                </p>
              </div>
            )}
          </section>

          {/* Paso 2: Movimientos del Ciclo */}
          <section className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
            <div className="p-5 border-b border-border/70 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    2. Movimientos del período
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Edita montos, ajusta intereses de cuotas o mueve consumos al próximo extracto
                    sin cambiar su fecha.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMissingForm((v) => !v)}
                  className={cn(CC_BTN_TONAL, 'shrink-0')}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar movimiento</span>
                </button>
              </div>

              {showMissingForm && (
                <StatementMissingMovementForm
                  missingKind={missingKind}
                  onKindChange={setMissingKind}
                  missingDate={missingDate}
                  onDateChange={setMissingDate}
                  missingAmountStr={missingAmountStr}
                  onAmountChange={setMissingAmountStr}
                  missingDesc={missingDesc}
                  onDescChange={setMissingDesc}
                  missingCounterpartId={missingCounterpartId}
                  onCounterpartChange={setMissingCounterpartId}
                  decimalPlaces={card.decimalPlaces}
                  accounts={accounts}
                  savingMissing={savingMissing}
                  onCancel={() => setShowMissingForm(false)}
                  onSubmit={handleSaveMissingMovement}
                />
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={movementSearch}
                  onChange={(e) => setMovementSearch(e.target.value)}
                  placeholder="Buscar movimiento..."
                  className="w-full min-h-11 sm:min-h-9 rounded-lg border border-border bg-slate-50/70 dark:bg-slate-950/50 pl-9 pr-3 py-2 sm:py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            {filteredMovements.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                Sin movimientos en este período.
              </div>
            ) : (
              <div className="divide-y divide-border/70">
                {filteredMovements.map((mv) => {
                  const badge = getMovementKindBadgeMeta(mv.kind);
                  const { isEditingThisTx, isInterestRow, isEditingThisInterest } =
                    getMovementItemState(mv, editingTxId, editingInterestId);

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
                              <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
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
                              <MoneyInput
                                aria-label="Interés cuota"
                                decimalPlaces={card.decimalPlaces}
                                value={interestOverrides[mv.installmentId] ?? String(mv.amount)}
                                onValueChange={(raw) =>
                                  setInterestOverrides((prev) => ({
                                    ...prev,
                                    [mv.installmentId!]: raw,
                                  }))
                                }
                                className="w-28 min-h-11 sm:min-h-9 rounded-lg border border-border bg-slate-50/70 dark:bg-slate-950/50 px-2.5 py-1 text-xs text-right font-bold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              />
                              <button
                                type="button"
                                onClick={() => setEditingInterestId(null)}
                                className={cn(CC_BTN_TONAL, 'sm:min-h-9 px-3')}
                              >
                                Listo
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
                              className={cn(CC_BTN_SECONDARY, 'sm:min-h-9 px-2.5')}
                            >
                              <Edit3 className="w-3.5 h-3.5 text-muted-foreground" />
                              <span>Editar</span>
                            </button>
                          )}

                          {mv.originModule === 'MANUAL' && mv.transactionId && !isEditingThisTx && (
                            <button
                              type="button"
                              onClick={() => handleStartEditManualTx(mv)}
                              className={cn(CC_BTN_SECONDARY, 'sm:min-h-9 px-2.5')}
                            >
                              <Edit3 className="w-3.5 h-3.5 text-muted-foreground" />
                              <span>Editar</span>
                            </button>
                          )}

                          {mv.transactionId && (mv.canDeferToNext || mv.canRevertDefer) && (
                            <button
                              type="button"
                              disabled={busyOverrideTxId === mv.transactionId}
                              onClick={() => handleToggleCycleOverride(mv)}
                              className={cn(CC_BTN_SECONDARY, 'sm:min-h-9 px-2.5')}
                            >
                              {mv.canRevertDefer ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />
                                  <span>Volver a este extracto</span>
                                </>
                              ) : (
                                <>
                                  <span>Pasar al próximo</span>
                                  <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditingThisTx && (
                        <div className="rounded-lg border border-border/70 bg-muted/25 p-3 grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                          <input
                            type="date"
                            aria-label="Fecha edición"
                            value={editTxDate}
                            onChange={(e) => setEditTxDate(e.target.value)}
                            className="min-h-11 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground"
                          />
                          <input
                            type="text"
                            aria-label="Descripción edición"
                            value={editTxDesc}
                            onChange={(e) => setEditTxDesc(e.target.value)}
                            className="min-h-11 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground sm:col-span-2"
                          />
                          <MoneyInput
                            aria-label="Monto edición"
                            decimalPlaces={card.decimalPlaces}
                            value={editTxAmountStr}
                            onValueChange={(raw) => setEditTxAmountStr(raw)}
                            className="min-h-11 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-right font-bold text-foreground"
                          />
                          <div className="sm:col-span-4 flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingTxId(null)}
                              className={CC_BTN_SECONDARY}
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={savingTxEdit}
                              onClick={() => handleSaveManualTxEdit(mv)}
                              className={CC_BTN_PRIMARY}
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
                  Comisiones, mantenimiento, impuestos, intereses o bonificaciones.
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
                className={cn(CC_BTN_TONAL, 'shrink-0')}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar cargo</span>
              </button>
            </div>

            {closingCharges.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Sin cargos registrados en este cierre.
              </p>
            ) : (
              <div className="space-y-3">
                {closingCharges.map((row, idx) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start rounded-lg border border-border/70 bg-muted/20 p-3"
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
                        className="w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                        placeholder="Categoría de gasto..."
                      />
                    </div>
                    <div className="md:col-span-3">
                      <MoneyInput
                        decimalPlaces={card.decimalPlaces}
                        allowNegative
                        inputMode={card.decimalPlaces === 0 ? 'text' : 'decimal'}
                        placeholder="0 (usa - para bonificación)"
                        aria-label={`Monto cargo ${idx + 1}`}
                        value={row.amountStr}
                        onValueChange={(raw) =>
                          setClosingCharges((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, amountStr: raw } : item,
                            ),
                          )
                        }
                        className="w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-xs text-right font-bold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                    <div className="md:col-span-1 flex justify-end">
                      <button
                        type="button"
                        aria-label={`Quitar cargo ${idx + 1}`}
                        onClick={() =>
                          setClosingCharges((prev) => prev.filter((item) => item.id !== row.id))
                        }
                        className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border/70 items-end">
              <div className="space-y-1.5">
                <label htmlFor="st-min-pay" className="block text-xs font-semibold text-foreground">
                  Pago mínimo informado por el banco (opcional)
                </label>
                <MoneyInput
                  id="st-min-pay"
                  decimalPlaces={card.decimalPlaces}
                  placeholder="Sin especificar"
                  value={minimumPaymentStr}
                  onValueChange={(raw) => setMinimumPaymentStr(raw)}
                  className={cn(CC_INPUT_CLASS, 'text-right font-bold')}
                />
              </div>

              <div className="flex sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowAdjustSection((v) => !v)}
                  className="min-h-11 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>
                    {showAdjustSection
                      ? 'Ocultar ajuste de saldo'
                      : '¿El total difiere del banco? Ajustar saldo'}
                  </span>
                  {showAdjustSection ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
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
                  Si el total de tu banco difiere de{' '}
                  <strong className="tabular-nums text-foreground">
                    {formatCurrency(livePreview.calculatedTotal, currency)}
                  </strong>
                  , ingresa el total bancario para ajustar la diferencia.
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
                  <MoneyInput
                    id="st-bank-total"
                    decimalPlaces={card.decimalPlaces}
                    allowNegative
                    placeholder={formatCurrency(livePreview.calculatedTotal, currency)}
                    value={bankTotalStr}
                    onValueChange={(raw) => setBankTotalStr(raw)}
                    className={cn(CC_INPUT_CLASS, 'text-right font-bold')}
                  />
                </div>

                {livePreview.bankTotal !== null && (
                  <div className="rounded-lg border border-border/70 bg-muted/30 px-3.5 py-2.5 flex items-center justify-between text-xs">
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
          <h3 className="text-sm font-semibold text-foreground">Resumen del extracto</h3>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Saldo cierre anterior</span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCurrency(selectedCycle.previousClosingBalance, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Pagos realizados</span>
              <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatCurrency(selectedCycle.paymentsRealized, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-border/70">
              <span className="font-semibold text-foreground">Saldo financiado</span>
              <span className="font-bold tabular-nums text-foreground">
                {formatCurrency(selectedCycle.financedBalance, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Compras y cuotas</span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCurrency(selectedCycle.purchasesAndInstallmentsGross, currency)}
              </span>
            </div>
            {selectedCycle.refundsAndCredits !== 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Reintegros y devoluciones</span>
                <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(selectedCycle.refundsAndCredits, currency)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Cargos e intereses</span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCurrency(livePreview.financialCharges, currency)}
              </span>
            </div>
            {Math.abs(livePreview.adjustmentDelta) >= CREDIT_CARD_BALANCE_TOLERANCE && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Ajuste de saldo</span>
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
          <div className="flex lg:hidden items-baseline gap-2 text-xs">
            <span className="text-muted-foreground">Total del extracto:</span>
            <span className="text-base font-bold tracking-tight tabular-nums text-foreground">
              {formatCurrency(livePreview.finalTotal, currency)}
            </span>
          </div>

          <div className="hidden lg:flex items-center text-xs text-muted-foreground">
            <span>Revisa los datos y confirma el cierre · Atajo Ctrl+Enter</span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={onExitToCard} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>

            {sequentialMode && nextSeqPeriod && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCloseSubmit(false)}
                className={CC_BTN_SECONDARY}
              >
                Cerrar y salir
              </button>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCloseSubmit(Boolean(sequentialMode && nextSeqPeriod))}
              className={cn(CC_BTN_PRIMARY, 'px-5')}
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
