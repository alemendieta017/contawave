'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Archive, Loader2, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import {
  AccountType,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  CreditCardListItemDto,
  CreditCardStatementSummaryDto,
  roundCreditCardMoney,
  UpdateCreditCardRequest,
} from '@sistema-contable/shared';
import { api } from '../../services/api';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountModal from '../AccountModal';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { MoneyInput } from '../ui/MoneyInput';
import {
  CC_BTN_DESTRUCTIVE_OUTLINE,
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_ICON_BADGE,
  CC_INPUT_CLASS,
  CC_MODAL_CARD,
  CC_MODAL_OVERLAY,
  CC_TILE_ACTIVE,
  CC_TILE_INACTIVE,
} from './credit-card-ui';

export interface EditCreditCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  openCycle?: CreditCardStatementSummaryDto | null;
  accounts: AccountOption[];
  initialFocus?: 'name' | 'balance' | 'dates';
  onUpdated: (detail: CreditCardDetailResponse) => void;
  onDeleted: () => void;
  onAccountsChanged?: (accounts: AccountOption[]) => void;
}

function getDebtHintText(
  card: CreditCardListItemDto,
  cardCurrency: CurrencyInfo,
  unpostedInterest: number,
): string {
  if (card.status !== 'ACTIVE') {
    return 'Reactivá la tarjeta para editar su saldo.';
  }
  const base = `Saldo actual en ContaWave: ${formatCurrency(card.totalDebt, cardCurrency)}`;
  if (unpostedInterest > 0) {
    return `${base} · Sin incluir ${formatCurrency(unpostedInterest, cardCurrency)} de intereses estimados del próximo cierre`;
  }
  return base;
}

function validateEditCreditCardForm(params: {
  name: string;
  isOpenEditableCycle: boolean;
  openClosingDate: string;
  openDueDate: string;
  defaultClosingDay: string;
  defaultDueDay: string;
  hasDebtDelta: boolean;
  counterpartType: CreditCardCounterpartType;
  counterpartAccountId: string;
}): string | null {
  if (!params.name.trim()) {
    return 'El nombre de la tarjeta es obligatorio.';
  }
  if (params.isOpenEditableCycle) {
    if (!params.openClosingDate || !params.openDueDate) {
      return 'Indicá las fechas de próximo cierre y próximo vencimiento.';
    }
    if (params.openDueDate < params.openClosingDate) {
      return 'La fecha de vencimiento no puede ser anterior al cierre.';
    }
  } else {
    const closingDay = Math.floor(Number(params.defaultClosingDay));
    const dueDay = Math.floor(Number(params.defaultDueDay));
    if (closingDay < 1 || closingDay > 31 || dueDay < 1 || dueDay > 31) {
      return 'Los días de cierre y vencimiento deben estar entre 1 y 31.';
    }
  }
  if (
    params.hasDebtDelta &&
    params.counterpartType !== 'CAPITAL_ADJUSTMENT' &&
    !params.counterpartAccountId
  ) {
    return 'Seleccioná una cuenta o categoría para reflejar el cambio de saldo.';
  }
  return null;
}

function buildUpdateCreditCardPayload(params: {
  name: string;
  creditLimit: string;
  decimals: number;
  isOpenEditableCycle: boolean;
  openCycle: CreditCardStatementSummaryDto | null;
  openClosingDate: string;
  openDueDate: string;
  defaultClosingDay: string;
  defaultDueDay: string;
  hasDebtDelta: boolean;
  parsedDebt: number;
  counterpartType: CreditCardCounterpartType;
  counterpartAccountId: string;
  note: string;
}): UpdateCreditCardRequest {
  const payload: UpdateCreditCardRequest = {
    name: params.name.trim(),
    creditLimit: params.creditLimit
      ? roundCreditCardMoney(Number(params.creditLimit), params.decimals)
      : null,
  };

  if (params.isOpenEditableCycle && params.openCycle) {
    if (
      params.openClosingDate !== params.openCycle.closingDate ||
      params.openDueDate !== params.openCycle.dueDate
    ) {
      payload.openCycleDates = {
        closingDate: params.openClosingDate,
        dueDate: params.openDueDate,
      };
    }
  } else {
    payload.defaultClosingDay = Math.floor(Number(params.defaultClosingDay));
    payload.defaultDueDay = Math.floor(Number(params.defaultDueDay));
  }

  if (params.hasDebtDelta) {
    payload.balanceAdjustment = {
      targetTotalDebt: params.parsedDebt,
      counterpartType: params.counterpartType,
      counterpartAccountId:
        params.counterpartType === 'CAPITAL_ADJUSTMENT'
          ? null
          : params.counterpartAccountId || null,
      note: params.note.trim() || null,
    };
  }

  return payload;
}

interface EditBalanceDeltaPanelProps {
  debtDelta: number;
  isIncrease: boolean;
  cardCurrency: CurrencyInfo;
  counterpartType: CreditCardCounterpartType;
  onSelectType: (next: CreditCardCounterpartType) => void;
  counterpartAccountId: string;
  onSelectAccount: (accountId: string) => void;
  accounts: AccountOption[];
  note: string;
  onNoteChange: (val: string) => void;
  onQuickCreate: (state: {
    initialName: string;
    initialType: AccountType;
    isCashOrBank?: boolean;
  }) => void;
}

function EditBalanceDeltaPanel({
  debtDelta,
  isIncrease,
  cardCurrency,
  counterpartType,
  onSelectType,
  counterpartAccountId,
  onSelectAccount,
  accounts,
  note,
  onNoteChange,
  onQuickCreate,
}: EditBalanceDeltaPanelProps) {
  const sign = debtDelta < 0 ? '−' : '+';
  return (
    <div
      data-testid="balance-delta-panel"
      className="rounded-xl border border-border bg-muted/20 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-foreground tabular-nums">
            La deuda cambió en {sign} {formatCurrency(Math.abs(debtDelta), cardCurrency)}
          </h3>
          <p className="text-xs text-muted-foreground">
            Elige cómo reflejar esta diferencia al guardar para mantener tu Balance al día.
          </p>
        </div>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold tracking-tight tabular-nums bg-card border border-border text-foreground">
          {sign}
          {formatCurrency(Math.abs(debtDelta), cardCurrency)}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label="Cómo reflejar el cambio de saldo"
        className="grid grid-cols-1 sm:grid-cols-3 gap-2"
      >
        <button
          type="button"
          role="radio"
          aria-checked={counterpartType === 'CAPITAL_ADJUSTMENT'}
          onClick={() => onSelectType('CAPITAL_ADJUSTMENT')}
          className={cn(
            'min-h-11 p-3 rounded-xl border text-left transition cursor-pointer',
            counterpartType === 'CAPITAL_ADJUSTMENT' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
          )}
        >
          <div className="text-xs font-semibold text-foreground">Ajuste contra Capital</div>
          <div className="text-xs text-muted-foreground mt-0.5">
            Corrección de saldo sin mover caja ni gastos.
          </div>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={counterpartType === 'CATEGORY'}
          onClick={() => onSelectType('CATEGORY')}
          className={cn(
            'min-h-11 p-3 rounded-xl border text-left transition cursor-pointer',
            counterpartType === 'CATEGORY' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
          )}
        >
          <div className="text-xs font-semibold text-foreground">
            {isIncrease ? 'Gasto o cargo no registrado' : 'Descuento o devolución'}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {isIncrease
              ? 'Imputa la diferencia a una categoría de Gasto.'
              : 'Imputa la diferencia a una categoría de Ingreso.'}
          </div>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={counterpartType === 'CASH_TRANSFER'}
          onClick={() => onSelectType('CASH_TRANSFER')}
          className={cn(
            'min-h-11 p-3 rounded-xl border text-left transition cursor-pointer',
            counterpartType === 'CASH_TRANSFER' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
          )}
        >
          <div className="text-xs font-semibold text-foreground">
            {isIncrease ? 'Adelanto a mi cuenta' : 'Pagué desde mi cuenta'}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {isIncrease
              ? 'Ingresó efectivo o transferencia desde la tarjeta.'
              : 'Salió dinero de tu banco o efectivo hacia la tarjeta.'}
          </div>
        </button>
      </div>

      {counterpartType === 'CATEGORY' && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={counterpartAccountId}
          onSelect={(acc) => onSelectAccount(acc.id)}
          filterMode={isIncrease ? 'EXPENSES' : 'INCOMES'}
          label={isIncrease ? 'Categoría de Gasto' : 'Categoría de Ingreso'}
          placeholder="Seleccionar categoría..."
          baseCurrency={cardCurrency}
          onQuickCreateAccount={(initialName, suggestedType) =>
            onQuickCreate({
              initialName,
              initialType: suggestedType ?? (isIncrease ? AccountType.EXPENSE : AccountType.INCOME),
            })
          }
        />
      )}

      {counterpartType === 'CASH_TRANSFER' && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={counterpartAccountId}
          onSelect={(acc) => onSelectAccount(acc.id)}
          filterMode="CASH_BANK"
          label={isIncrease ? 'Cuenta donde ingresó' : 'Cuenta desde la que pagaste'}
          placeholder="Seleccionar cuenta..."
          baseCurrency={cardCurrency}
          onQuickCreateAccount={(initialName) =>
            onQuickCreate({
              initialName,
              initialType: AccountType.ASSET,
              isCashOrBank: true,
            })
          }
        />
      )}

      <div className="space-y-1">
        <label htmlFor="edit-cc-note" className="block text-xs font-medium text-foreground">
          Nota (opcional)
        </label>
        <input
          id="edit-cc-note"
          type="text"
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          placeholder="Ej. Comisiones y diferencias de cambio"
          className={cn(CC_INPUT_CLASS, 'bg-card')}
        />
      </div>
    </div>
  );
}

export function EditCreditCardModal({
  isOpen,
  onClose,
  card,
  openCycle = null,
  accounts,
  initialFocus = 'name',
  onUpdated,
  onDeleted,
  onAccountsChanged,
}: EditCreditCardModalProps) {
  const decimals = card.decimalPlaces ?? 0;
  const cardCurrency: CurrencyInfo = useMemo(
    () => ({
      code: card.currencyCode,
      symbol: card.currencySymbol,
      decimalPlaces: decimals,
    }),
    [card.currencyCode, card.currencySymbol, decimals],
  );

  const isOpenEditableCycle =
    card.status === 'ACTIVE' && Boolean(openCycle && openCycle.derivedStatus === 'OPEN');

  const [name, setName] = useState(card.name);
  const [creditLimit, setCreditLimit] = useState(
    card.creditLimit !== null ? String(card.creditLimit) : '',
  );
  const [targetDebtStr, setTargetDebtStr] = useState(String(card.totalDebt));
  const [defaultClosingDay, setDefaultClosingDay] = useState(String(card.defaultClosingDay));
  const [defaultDueDay, setDefaultDueDay] = useState(String(card.defaultDueDay));
  const [openClosingDate, setOpenClosingDate] = useState(openCycle?.closingDate || '');
  const [openDueDate, setOpenDueDate] = useState(openCycle?.dueDate || '');

  const [counterpartType, setCounterpartType] =
    useState<CreditCardCounterpartType>('CAPITAL_ADJUSTMENT');
  const [counterpartAccountId, setCounterpartAccountId] = useState('');
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [localAccounts, setLocalAccounts] = useState<AccountOption[]>(accounts);
  const [quickCreateState, setQuickCreateState] = useState<{
    initialName: string;
    initialType: AccountType;
    isCashOrBank?: boolean;
  } | null>(null);

  useEffect(() => {
    setLocalAccounts(accounts);
  }, [accounts]);

  useEffect(() => {
    if (isOpen) {
      setName(card.name);
      setCreditLimit(card.creditLimit !== null ? String(card.creditLimit) : '');
      setTargetDebtStr(String(card.totalDebt));
      setDefaultClosingDay(String(card.defaultClosingDay));
      setDefaultDueDay(String(card.defaultDueDay));
      setOpenClosingDate(openCycle?.closingDate || '');
      setOpenDueDate(openCycle?.dueDate || '');
      setCounterpartType('CAPITAL_ADJUSTMENT');
      setCounterpartAccountId('');
      setNote('');
      setConfirmDelete(false);
      setError('');

      setTimeout(() => {
        if (initialFocus === 'balance') {
          const el = document.getElementById('edit-cc-debt') as HTMLInputElement | null;
          el?.focus();
          el?.select();
        } else if (initialFocus === 'dates') {
          const el = document.getElementById('edit-cc-open-closing') as HTMLInputElement | null;
          el?.focus();
        }
      }, 30);
    }
  }, [isOpen, card, openCycle, initialFocus]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const parsedDebt =
    targetDebtStr.trim() === '' || targetDebtStr.trim() === '-'
      ? 0
      : roundCreditCardMoney(Number(targetDebtStr), decimals);
  const debtDelta = Number.isFinite(parsedDebt)
    ? roundCreditCardMoney(parsedDebt - card.totalDebt, decimals)
    : 0;
  const hasDebtDelta =
    card.status === 'ACTIVE' &&
    Number.isFinite(parsedDebt) &&
    Math.abs(debtDelta) >= CREDIT_CARD_BALANCE_TOLERANCE;
  const isIncrease = debtDelta > 0;
  const isBelowFutureInstallments =
    card.status === 'ACTIVE' &&
    card.futureInstallments > CREDIT_CARD_BALANCE_TOLERANCE &&
    parsedDebt < card.futureInstallments - CREDIT_CARD_BALANCE_TOLERANCE;
  const unpostedInterest =
    openCycle?.unpostedInstallmentInterest ??
    card.activeStatement?.unpostedInstallmentInterest ??
    0;

  const handleDebtChange = (raw: string) => {
    const prevDelta = debtDelta;
    setTargetDebtStr(raw);
    const nextVal = raw.trim() === '' || raw.trim() === '-' ? 0 : Number(raw);
    const nextDelta = Number.isFinite(nextVal) ? nextVal - card.totalDebt : 0;
    if (
      counterpartType === 'CATEGORY' &&
      ((prevDelta > 0 && nextDelta < 0) || (prevDelta < 0 && nextDelta > 0))
    ) {
      setCounterpartAccountId('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const validationError = validateEditCreditCardForm({
      name,
      isOpenEditableCycle,
      openClosingDate,
      openDueDate,
      defaultClosingDay,
      defaultDueDay,
      hasDebtDelta,
      counterpartType,
      counterpartAccountId,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    const payload = buildUpdateCreditCardPayload({
      name,
      creditLimit,
      decimals,
      isOpenEditableCycle,
      openCycle,
      openClosingDate,
      openDueDate,
      defaultClosingDay,
      defaultDueDay,
      hasDebtDelta,
      parsedDebt,
      counterpartType,
      counterpartAccountId,
      note,
    });

    setSubmitting(true);
    try {
      const updated = await api.creditCards.update(card.id, payload);
      onUpdated(updated);
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo actualizar la tarjeta.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveToggle = async () => {
    setError('');
    setSubmitting(true);
    try {
      const updated =
        card.status === 'ACTIVE'
          ? await api.creditCards.archive(card.id)
          : await api.creditCards.reactivate(card.id);
      onUpdated(updated);
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo cambiar el estado de la tarjeta.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    setError('');
    setSubmitting(true);
    try {
      await api.creditCards.delete(card.id);
      onDeleted();
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo eliminar la tarjeta.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cc-edit-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-xl')}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={CC_ICON_BADGE}>
              <Pencil className="w-5 h-5" />
            </div>
            <div>
              <h2 id="cc-edit-title" className="text-lg font-semibold text-foreground">
                Editar tarjeta
              </h2>
              <p className="text-xs text-muted-foreground">
                {card.name} · {card.currencyCode}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="edit-cc-name" className="block text-xs font-semibold text-foreground">
              Nombre de la tarjeta
            </label>
            <input
              id="edit-cc-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={CC_INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-cc-limit"
                className="block text-xs font-semibold text-foreground"
              >
                Línea de crédito (opcional)
              </label>
              <MoneyInput
                id="edit-cc-limit"
                decimalPlaces={decimals}
                value={creditLimit}
                onValueChange={(raw) => setCreditLimit(raw)}
                placeholder="Sin límite definido"
                className={CC_INPUT_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="edit-cc-debt" className="block text-xs font-semibold text-foreground">
                Deuda total hoy
              </label>
              <MoneyInput
                id="edit-cc-debt"
                allowNegative
                decimalPlaces={decimals}
                disabled={card.status !== 'ACTIVE'}
                value={targetDebtStr}
                onValueChange={handleDebtChange}
                className={cn(CC_INPUT_CLASS, 'font-semibold')}
              />
              <p className="text-xs text-muted-foreground tabular-nums">
                {getDebtHintText(card, cardCurrency, unpostedInterest)}
              </p>
            </div>
          </div>

          {isOpenEditableCycle && openCycle ? (
            <div className="space-y-1.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-cc-open-closing"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Próximo cierre
                  </label>
                  <input
                    id="edit-cc-open-closing"
                    type="date"
                    required
                    value={openClosingDate}
                    onChange={(e) => setOpenClosingDate(e.target.value)}
                    className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-cc-open-due"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Próximo vencimiento
                  </label>
                  <input
                    id="edit-cc-open-due"
                    type="date"
                    required
                    value={openDueDate}
                    onChange={(e) => setOpenDueDate(e.target.value)}
                    className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Fija las fechas reales de {openCycle.label} (no cierra el extracto) y sirve de
                referencia para los meses siguientes.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-cc-closing-day"
                  className="block text-xs font-semibold text-foreground"
                >
                  Día de cierre
                </label>
                <input
                  id="edit-cc-closing-day"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={31}
                  value={defaultClosingDay}
                  onChange={(e) => setDefaultClosingDay(e.target.value)}
                  className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-cc-due-day"
                  className="block text-xs font-semibold text-foreground"
                >
                  Día de vencimiento
                </label>
                <input
                  id="edit-cc-due-day"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={31}
                  value={defaultDueDay}
                  onChange={(e) => setDefaultDueDay(e.target.value)}
                  className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                />
              </div>
            </div>
          )}

          {isBelowFutureInstallments && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
              <div className="font-semibold tabular-nums">
                Tienes {formatCurrency(card.futureInstallments, cardCurrency)} en cuotas futuras
                pendientes
              </div>
              <p>
                Tus cuotas no se modifican automáticamente. Al bajar la deuda por debajo de ese
                monto, el extracto abierto quedará con saldo a favor.
              </p>
            </div>
          )}

          {/* Progressive disclosure when balance changed */}
          {hasDebtDelta && (
            <EditBalanceDeltaPanel
              debtDelta={debtDelta}
              isIncrease={isIncrease}
              cardCurrency={cardCurrency}
              counterpartType={counterpartType}
              onSelectType={(next) => {
                setCounterpartType(next);
                setCounterpartAccountId('');
              }}
              counterpartAccountId={counterpartAccountId}
              onSelectAccount={setCounterpartAccountId}
              accounts={localAccounts}
              note={note}
              onNoteChange={setNote}
              onQuickCreate={setQuickCreateState}
            />
          )}

          {/* Archive / Delete Footer */}
          <div className="space-y-2.5 pt-2 border-t border-border/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {card.status === 'ACTIVE' ? (
                <button
                  type="button"
                  disabled={!card.canArchive || submitting}
                  title={card.archiveBlockReason || undefined}
                  onClick={handleArchiveToggle}
                  className={CC_BTN_SECONDARY}
                >
                  <Archive className="w-4 h-4 text-muted-foreground" />
                  <span>Archivar tarjeta</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleArchiveToggle}
                  className={CC_BTN_SECONDARY}
                >
                  <RotateCcw className="w-4 h-4 text-muted-foreground" />
                  <span>Reactivar tarjeta</span>
                </button>
              )}

              {!confirmDelete && (
                <button
                  type="button"
                  disabled={!card.canDelete || submitting}
                  title={card.deleteBlockReason || undefined}
                  onClick={() => setConfirmDelete(true)}
                  className={CC_BTN_DESTRUCTIVE_OUTLINE}
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Eliminar tarjeta</span>
                </button>
              )}
            </div>

            {((card.status === 'ACTIVE' && !card.canArchive && card.archiveBlockReason) ||
              (!card.canDelete && card.deleteBlockReason)) && (
              <div className="text-xs text-muted-foreground space-y-1">
                {card.status === 'ACTIVE' && !card.canArchive && card.archiveBlockReason && (
                  <p>{card.archiveBlockReason}</p>
                )}
                {!card.canDelete && card.deleteBlockReason && <p>{card.deleteBlockReason}</p>}
              </div>
            )}

            {confirmDelete && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 p-3 space-y-2">
                <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
                  ¿Eliminar esta tarjeta? Esta acción no se puede deshacer.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className={CC_BTN_SECONDARY}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleDelete}
                    className="min-h-11 px-3.5 py-1.5 rounded-lg bg-destructive text-destructive-foreground text-xs font-semibold hover:opacity-90 transition cursor-pointer"
                  >
                    Confirmar eliminación
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border/70">
            <button type="button" onClick={onClose} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className={cn(CC_BTN_PRIMARY, 'px-5')}>
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Guardar cambios</span>
            </button>
          </div>
        </form>
      </div>

      {quickCreateState && (
        <AccountModal
          onClose={() => setQuickCreateState(null)}
          initialName={quickCreateState.initialName}
          initialType={quickCreateState.initialType}
          initialIsCashOrBank={quickCreateState.isCashOrBank}
          parentCandidates={localAccounts}
          onSuccess={async (created) => {
            try {
              const summaryRes = await api.accounts.summary();
              const fresh = Array.isArray(summaryRes)
                ? summaryRes
                : summaryRes?.accounts || localAccounts;
              setLocalAccounts(fresh);
              onAccountsChanged?.(fresh);
            } catch {
              // ignore refresh failure
            }
            if (created?.id) {
              setCounterpartAccountId(created.id);
            }
            setQuickCreateState(null);
          }}
        />
      )}
    </div>
  );
}
