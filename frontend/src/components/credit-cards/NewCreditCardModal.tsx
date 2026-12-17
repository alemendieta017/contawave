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
import { getTodayLocalIso } from './credit-card-ui';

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
        setError('Selecciona una cuenta contrapartida para el saldo inicial.');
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-credit-card-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-card text-card-foreground border border-border rounded-t-2xl sm:rounded-xl w-full max-w-2xl max-h-full flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-secondary text-primary flex items-center justify-center">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 id="new-credit-card-title" className="text-lg font-semibold text-foreground">
                Nueva tarjeta de crédito
              </h2>
              <p className="text-xs text-muted-foreground">
                Crea la tarjeta y su cuenta pasiva contable automáticamente.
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
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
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
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                  className="w-full min-h-11 rounded-lg border border-border bg-background pl-10 pr-3 py-2 text-sm font-medium tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                  'p-3 min-h-11 rounded-xl border text-left transition cursor-pointer',
                  openingMode === 'NEW'
                    ? 'border-primary bg-secondary text-foreground ring-2 ring-ring/20'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted/50',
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
                  'p-3 min-h-11 rounded-xl border text-left transition cursor-pointer',
                  openingMode === 'EXISTING'
                    ? 'border-primary bg-secondary text-foreground ring-2 ring-ring/20'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted/50',
                )}
              >
                <div className="text-xs font-semibold text-foreground">Ya la vengo usando</div>
                <div className="text-xs text-muted-foreground">
                  Carga saldo actual y compras en cuotas vigentes.
                </div>
              </button>
            </div>
          </div>

          {openingMode === 'EXISTING' && (
            <div className="space-y-4 rounded-xl border border-border bg-muted/30 p-4">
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
                    className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                    className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-semibold text-foreground">
                  Contrapartida del saldo inicial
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

              <div className="space-y-3 pt-2 border-t border-border">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-foreground">
                      Compras en cuotas vigentes (opcional)
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Cada plan se agendará automáticamente desde el próximo extracto.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addPreexistingRow}
                    className="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 text-xs font-semibold transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Agregar compra en cuotas</span>
                  </button>
                </div>

                {preexisting.map((row, idx) => (
                  <div
                    key={row.id}
                    className="rounded-lg border border-border bg-card p-3 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Plan vigente #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removePreexistingRow(row.id)}
                        aria-label="Eliminar plan"
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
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
                          className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-foreground">
                          Próxima cuota (k)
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
                          className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-foreground">
                          Total de cuotas (N)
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
                          className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                          className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                              'min-h-11 px-2 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer',
                              !row.withInterest
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background text-muted-foreground border-border',
                            )}
                          >
                            0%
                          </button>
                          <button
                            type="button"
                            onClick={() => updatePreexistingRow(row.id, { withInterest: true })}
                            className={cn(
                              'min-h-11 px-2 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer',
                              row.withInterest
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background text-muted-foreground border-border',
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
                            className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {totalInitialDebtPreview > 0 && (
                  <div className="rounded-lg bg-card border border-border p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-semibold text-foreground">
                      <span>Preview apertura en Balance General:</span>
                      <span className="font-bold tracking-tight tabular-nums">
                        {formatCurrency(totalInitialDebtPreview, currencyInfo)}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      Saldo corriente:{' '}
                      <strong className="tabular-nums text-foreground">
                        {formatCurrency(numericOpeningBal, currencyInfo)}
                      </strong>{' '}
                      · Capital cuotas vigentes:{' '}
                      <strong className="tabular-nums text-foreground">
                        {formatCurrency(installmentsAliveTotal, currencyInfo)}
                      </strong>
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 px-4 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 text-xs font-semibold transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2 rounded-lg bg-brand-gradient text-white text-xs font-semibold shadow-brand-glow-sm hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{submitting ? 'Creando...' : 'Crear tarjeta'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
