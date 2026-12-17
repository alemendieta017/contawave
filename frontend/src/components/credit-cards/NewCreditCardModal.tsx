'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CreditCard, Loader2, Plus, Trash2, X } from 'lucide-react';
import {
  CreateCreditCardRequest,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  CreditCardOpeningMode,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import {
  cn,
  formatCurrency,
  formatInputDisplay,
  parseInputRaw,
  type CurrencyInfo,
} from '../../lib/utils';
import { CreditCardOriginTiles } from './CreditCardOriginTiles';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  CC_CHIP_ACTIVE,
  CC_CHIP_INACTIVE,
  CC_ICON_BADGE,
  CC_INPUT_CLASS,
  CC_MODAL_CARD,
  CC_MODAL_OVERLAY,
  CC_TILE_ACTIVE,
  CC_TILE_INACTIVE,
  getTodayLocalIso,
} from './credit-card-ui';

export interface CurrencyItem {
  id: string;
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
  rateToBase: number;
  isBase?: boolean;
}

interface PreexistingDraft {
  id: string;
  description: string;
  startInstallmentNumber: number;
  installmentsCount: number;
  principalPerInstallment: string;
  withInterest: boolean;
  interestPerInstallment: string;
}

export interface NewCreditCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (detail: CreditCardDetailResponse) => void;
  accounts: AccountOption[];
  currencies: CurrencyItem[];
}

export function NewCreditCardModal({
  isOpen,
  onClose,
  onCreated,
  accounts,
  currencies,
}: NewCreditCardModalProps) {
  const defaultCurrency = useMemo(
    () => currencies.find((c) => c.isBase) || currencies[0],
    [currencies],
  );

  const [name, setName] = useState('');
  const [currencyId, setCurrencyId] = useState('');
  const [defaultClosingDay, setDefaultClosingDay] = useState('24');
  const [defaultDueDay, setDefaultDueDay] = useState('10');
  const [creditLimit, setCreditLimit] = useState('');
  const [openingMode, setOpeningMode] = useState<CreditCardOpeningMode>('NEW');
  const [openingBalance, setOpeningBalance] = useState('');
  const [openingDate, setOpeningDate] = useState(getTodayLocalIso());
  const [counterpartType, setCounterpartType] =
    useState<CreditCardCounterpartType>('CAPITAL_ADJUSTMENT');
  const [counterpartAccountId, setCounterpartAccountId] = useState('');
  const [preexisting, setPreexisting] = useState<PreexistingDraft[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName('');
      setCurrencyId(defaultCurrency?.id || '');
      setDefaultClosingDay('24');
      setDefaultDueDay('10');
      setCreditLimit('');
      setOpeningMode('NEW');
      setOpeningBalance('');
      setOpeningDate(getTodayLocalIso());
      setCounterpartType('CAPITAL_ADJUSTMENT');
      setCounterpartAccountId('');
      setPreexisting([]);
      setError('');
    }
  }, [isOpen, defaultCurrency]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const selectedCurrency = useMemo(
    () => currencies.find((c) => c.id === currencyId) || defaultCurrency,
    [currencies, currencyId, defaultCurrency],
  );

  const currencyInfo: CurrencyInfo = useMemo(
    () =>
      selectedCurrency
        ? {
            code: selectedCurrency.code,
            symbol: selectedCurrency.symbol,
            decimalPlaces: selectedCurrency.decimalPlaces,
          }
        : { code: 'PYG', symbol: '₲', decimalPlaces: 0 },
    [selectedCurrency],
  );

  if (!isOpen) return null;

  const decimals = currencyInfo.decimalPlaces ?? 0;
  const numericOpeningBal = roundCreditCardMoney(Number(openingBalance || 0), decimals);
  const installmentsAliveTotal = roundCreditCardMoney(
    preexisting.reduce((sum, item) => {
      const rem = Math.max(0, item.installmentsCount - item.startInstallmentNumber + 1);
      return sum + rem * Number(item.principalPerInstallment || 0);
    }, 0),
    decimals,
  );
  const totalInitialDebtPreview = roundCreditCardMoney(
    numericOpeningBal + installmentsAliveTotal,
    decimals,
  );

  const addPreexistingRow = () => {
    setPreexisting((prev) => [
      ...prev,
      {
        id: `pre-${Date.now()}-${prev.length}`,
        description: '',
        startInstallmentNumber: 1,
        installmentsCount: 6,
        principalPerInstallment: '',
        withInterest: false,
        interestPerInstallment: '',
      },
    ]);
  };

  const updatePreexistingRow = (id: string, patch: Partial<PreexistingDraft>) => {
    setPreexisting((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const removePreexistingRow = (id: string) => {
    setPreexisting((prev) => prev.filter((row) => row.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!name.trim()) {
      setError('El nombre de la tarjeta es obligatorio.');
      return;
    }

    const closingDayNum = Math.floor(Number(defaultClosingDay));
    const dueDayNum = Math.floor(Number(defaultDueDay));
    if (
      !Number.isFinite(closingDayNum) ||
      closingDayNum < 1 ||
      closingDayNum > 31 ||
      !Number.isFinite(dueDayNum) ||
      dueDayNum < 1 ||
      dueDayNum > 31
    ) {
      setError('Los días de cierre y vencimiento deben estar entre 1 y 31.');
      return;
    }

    const limitNum = creditLimit ? Number(creditLimit) : null;
    if (limitNum !== null && (isNaN(limitNum) || limitNum <= 0)) {
      setError('La línea de crédito debe ser mayor a 0.');
      return;
    }

    if (openingMode === 'EXISTING') {
      const hasInitial = numericOpeningBal > 0 || preexisting.length > 0;
      if (hasInitial && counterpartType !== 'CAPITAL_ADJUSTMENT' && !counterpartAccountId) {
        setError('Selecciona una cuenta o categoría para registrar el saldo inicial.');
        return;
      }

      for (const item of preexisting) {
        if (!item.description.trim()) {
          setError('Cada compra en cuotas debe tener una descripción.');
          return;
        }
        if (
          item.installmentsCount < 2 ||
          item.startInstallmentNumber < 1 ||
          item.startInstallmentNumber > item.installmentsCount
        ) {
          setError(`Revisa el rango de cuotas en "${item.description || 'Cuota'}".`);
          return;
        }
        if (!Number(item.principalPerInstallment) || Number(item.principalPerInstallment) <= 0) {
          setError(`El capital por cuota en "${item.description}" debe ser mayor a 0.`);
          return;
        }
      }
    }

    const payload: CreateCreditCardRequest = {
      name: name.trim(),
      currencyId: selectedCurrency?.id,
      defaultClosingDay: closingDayNum,
      defaultDueDay: dueDayNum,
      creditLimit: limitNum,
      openingMode,
      openingDate: openingMode === 'EXISTING' ? openingDate : getTodayLocalIso(),
      openingBalance: openingMode === 'EXISTING' ? numericOpeningBal : 0,
      counterpartType: openingMode === 'EXISTING' ? counterpartType : 'CAPITAL_ADJUSTMENT',
      counterpartAccountId:
        openingMode === 'EXISTING' && counterpartType !== 'CAPITAL_ADJUSTMENT'
          ? counterpartAccountId || null
          : null,
      preexistingInstallments:
        openingMode === 'EXISTING'
          ? preexisting.map((item) => ({
              description: item.description.trim(),
              startInstallmentNumber: item.startInstallmentNumber,
              installmentsCount: item.installmentsCount,
              principalPerInstallment: roundCreditCardMoney(
                Number(item.principalPerInstallment),
                decimals,
              ),
              withInterest: item.withInterest,
              interestPerInstallment: item.withInterest
                ? roundCreditCardMoney(Number(item.interestPerInstallment || 0), decimals)
                : 0,
            }))
          : [],
    };

    setSubmitting(true);
    try {
      const created = await api.creditCards.create(payload);
      onCreated(created);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo crear la tarjeta de crédito.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-credit-card-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-2xl')}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={CC_ICON_BADGE}>
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 id="new-credit-card-title" className="text-lg font-semibold text-foreground">
                Nueva tarjeta de crédito
              </h2>
              <p className="text-xs text-muted-foreground">
                Registra tu tarjeta para controlar consumos, cuotas y vencimientos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="cc-name" className="block text-xs font-semibold text-foreground">
                Nombre de la tarjeta
              </label>
              <input
                id="cc-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Visa Itaú, Mastercard Ueno..."
                className={CC_INPUT_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cc-currency" className="block text-xs font-semibold text-foreground">
                Moneda
              </label>
              <select
                id="cc-currency"
                value={currencyId}
                onChange={(e) => setCurrencyId(e.target.value)}
                className={CC_INPUT_CLASS}
              >
                {currencies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cc-limit" className="block text-xs font-semibold text-foreground">
                Línea de crédito (opcional)
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-xs font-semibold text-muted-foreground">
                  {currencyInfo.symbol}
                </span>
                <input
                  id="cc-limit"
                  type="text"
                  inputMode={decimals === 0 ? 'numeric' : 'decimal'}
                  value={formatInputDisplay(creditLimit)}
                  onChange={(e) => setCreditLimit(parseInputRaw(e.target.value))}
                  placeholder="Sin límite definido"
                  className={cn(CC_INPUT_CLASS, 'pl-10 font-medium tabular-nums')}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="cc-closing-day"
                className="block text-xs font-semibold text-foreground"
              >
                Día aprox. de cierre
              </label>
              <input
                id="cc-closing-day"
                type="number"
                min={1}
                max={31}
                required
                value={defaultClosingDay}
                onChange={(e) => setDefaultClosingDay(e.target.value)}
                className={cn(CC_INPUT_CLASS, 'tabular-nums')}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cc-due-day" className="block text-xs font-semibold text-foreground">
                Día aprox. de vencimiento
              </label>
              <input
                id="cc-due-day"
                type="number"
                min={1}
                max={31}
                required
                value={defaultDueDay}
                onChange={(e) => setDefaultDueDay(e.target.value)}
                className={cn(CC_INPUT_CLASS, 'tabular-nums')}
              />
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-foreground">
              ¿Cómo empiezas a registrarla?
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setOpeningMode('NEW')}
                className={cn(
                  'p-3 min-h-11 rounded-xl border text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  openingMode === 'NEW' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
                )}
              >
                <div className="text-xs font-semibold text-foreground">Nueva (saldo 0)</div>
                <div className="text-xs text-muted-foreground">
                  Tarjeta recién emitida o sin deuda previa.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setOpeningMode('EXISTING')}
                className={cn(
                  'p-3 min-h-11 rounded-xl border text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  openingMode === 'EXISTING' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
                )}
              >
                <div className="text-xs font-semibold text-foreground">Ya la vengo usando</div>
                <div className="text-xs text-muted-foreground">
                  Carga tu saldo actual y compras en cuotas vigentes.
                </div>
              </button>
            </div>
          </div>

          {openingMode === 'EXISTING' && (
            <div className="space-y-4 rounded-xl border border-border/70 bg-muted/20 p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="cc-opening-balance"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Saldo actual / último cierre ({currencyInfo.symbol})
                  </label>
                  <input
                    id="cc-opening-balance"
                    type="text"
                    inputMode={decimals === 0 ? 'numeric' : 'decimal'}
                    value={formatInputDisplay(openingBalance)}
                    onChange={(e) => setOpeningBalance(parseInputRaw(e.target.value))}
                    placeholder={decimals === 0 ? '0' : '0,00'}
                    className={cn(CC_INPUT_CLASS, 'bg-card font-semibold tabular-nums')}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="cc-opening-date"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Fecha de referencia
                  </label>
                  <input
                    id="cc-opening-date"
                    type="date"
                    value={openingDate}
                    onChange={(e) => setOpeningDate(e.target.value)}
                    className={cn(CC_INPUT_CLASS, 'bg-card')}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-semibold text-foreground">
                  ¿Cómo quieres registrar este saldo?
                </span>
                <CreditCardOriginTiles
                  value={counterpartType}
                  onChange={setCounterpartType}
                  accountId={counterpartAccountId}
                  onAccountChange={setCounterpartAccountId}
                  accounts={accounts}
                  baseCurrency={currencyInfo}
                  mode="ONBOARDING"
                />
              </div>

              <div className="space-y-3 pt-3 border-t border-border/70">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-foreground">
                      Compras en cuotas vigentes (opcional)
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Cada compra se programará automáticamente desde el próximo extracto.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addPreexistingRow}
                    className={cn(CC_BTN_TONAL, 'shrink-0')}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Agregar compra en cuotas</span>
                  </button>
                </div>

                {preexisting.map((row, idx) => (
                  <div
                    key={row.id}
                    className="rounded-lg border border-border/70 bg-card p-3 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Compra en cuotas #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removePreexistingRow(row.id)}
                        aria-label="Eliminar plan"
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1 sm:col-span-2">
                        <label className="block text-xs font-medium text-foreground">
                          Descripción
                        </label>
                        <input
                          type="text"
                          value={row.description}
                          onChange={(e) =>
                            updatePreexistingRow(row.id, { description: e.target.value })
                          }
                          placeholder="Ej. Heladera Samsung"
                          className={cn(CC_INPUT_CLASS, 'text-xs')}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-foreground">
                          Próxima cuota
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={row.startInstallmentNumber}
                          onChange={(e) =>
                            updatePreexistingRow(row.id, {
                              startInstallmentNumber: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className={cn(CC_INPUT_CLASS, 'text-xs tabular-nums')}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-foreground">
                          Total de cuotas
                        </label>
                        <input
                          type="number"
                          min={2}
                          value={row.installmentsCount}
                          onChange={(e) =>
                            updatePreexistingRow(row.id, {
                              installmentsCount: Math.max(2, Number(e.target.value) || 2),
                            })
                          }
                          className={cn(CC_INPUT_CLASS, 'text-xs tabular-nums')}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-foreground">
                          Capital por cuota ({currencyInfo.symbol})
                        </label>
                        <input
                          type="text"
                          inputMode={decimals === 0 ? 'numeric' : 'decimal'}
                          value={formatInputDisplay(row.principalPerInstallment)}
                          onChange={(e) =>
                            updatePreexistingRow(row.id, {
                              principalPerInstallment: parseInputRaw(e.target.value),
                            })
                          }
                          placeholder={decimals === 0 ? '0' : '0,00'}
                          className={cn(CC_INPUT_CLASS, 'text-xs font-semibold tabular-nums')}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-foreground">
                          ¿Tiene interés?
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => updatePreexistingRow(row.id, { withInterest: false })}
                            className={cn(
                              'min-h-11 px-2 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer',
                              !row.withInterest ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
                            )}
                          >
                            Sin interés
                          </button>
                          <button
                            type="button"
                            onClick={() => updatePreexistingRow(row.id, { withInterest: true })}
                            className={cn(
                              'min-h-11 px-2 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer',
                              row.withInterest ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
                            )}
                          >
                            Con interés
                          </button>
                        </div>
                      </div>

                      {row.withInterest && (
                        <div className="space-y-1 sm:col-span-2">
                          <label className="block text-xs font-medium text-foreground">
                            Interés por cuota ({currencyInfo.symbol})
                          </label>
                          <input
                            type="text"
                            inputMode={decimals === 0 ? 'numeric' : 'decimal'}
                            value={formatInputDisplay(row.interestPerInstallment)}
                            onChange={(e) =>
                              updatePreexistingRow(row.id, {
                                interestPerInstallment: parseInputRaw(e.target.value),
                              })
                            }
                            placeholder={decimals === 0 ? '0' : '0,00'}
                            className={cn(CC_INPUT_CLASS, 'text-xs font-semibold tabular-nums')}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {totalInitialDebtPreview > 0 && (
                  <div className="rounded-lg bg-card border border-border/70 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Resumen de saldo inicial:</span>
                      <span className="font-bold tracking-tight tabular-nums">
                        {formatCurrency(totalInitialDebtPreview, currencyInfo)}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      Saldo actual:{' '}
                      <strong className="tabular-nums text-foreground">
                        {formatCurrency(numericOpeningBal, currencyInfo)}
                      </strong>{' '}
                      · Cuotas pendientes:{' '}
                      <strong className="tabular-nums text-foreground">
                        {formatCurrency(installmentsAliveTotal, currencyInfo)}
                      </strong>
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border/70">
            <button type="button" onClick={onClose} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className={cn(CC_BTN_PRIMARY, 'px-5')}>
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{submitting ? 'Creando...' : 'Crear tarjeta'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
