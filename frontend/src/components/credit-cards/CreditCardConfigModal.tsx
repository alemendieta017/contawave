'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Archive, Loader2, RotateCcw, Settings, Trash2, X } from 'lucide-react';
import { CreditCardDetailResponse, CreditCardListItemDto } from '@sistema-contable/shared';
import { api } from '../../services/api';
import { cn, formatInputDisplay, parseInputRaw } from '../../lib/utils';
import {
  CC_BTN_DESTRUCTIVE_OUTLINE,
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_ICON_BADGE,
  CC_INPUT_CLASS,
  CC_MODAL_CARD,
  CC_MODAL_OVERLAY,
} from './credit-card-ui';

export interface CreditCardConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  onUpdated: (detail: CreditCardDetailResponse) => void;
  onDeleted: () => void;
}

export function CreditCardConfigModal({
  isOpen,
  onClose,
  card,
  onUpdated,
  onDeleted,
}: CreditCardConfigModalProps) {
  const [name, setName] = useState(card.name);
  const [defaultClosingDay, setDefaultClosingDay] = useState(String(card.defaultClosingDay));
  const [defaultDueDay, setDefaultDueDay] = useState(String(card.defaultDueDay));
  const [creditLimit, setCreditLimit] = useState(
    card.creditLimit !== null ? String(card.creditLimit) : '',
  );
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName(card.name);
      setDefaultClosingDay(String(card.defaultClosingDay));
      setDefaultDueDay(String(card.defaultDueDay));
      setCreditLimit(card.creditLimit !== null ? String(card.creditLimit) : '');
      setConfirmDelete(false);
      setError('');
    }
  }, [isOpen, card]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!name.trim()) {
      setError('El nombre de la tarjeta es obligatorio.');
      return;
    }

    const closingDay = Math.floor(Number(defaultClosingDay));
    const dueDay = Math.floor(Number(defaultDueDay));
    if (closingDay < 1 || closingDay > 31 || dueDay < 1 || dueDay > 31) {
      setError('Los días de cierre y vencimiento deben estar entre 1 y 31.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await api.creditCards.update(card.id, {
        name: name.trim(),
        defaultClosingDay: closingDay,
        defaultDueDay: dueDay,
        creditLimit: creditLimit ? Number(creditLimit) : null,
      });
      onUpdated(updated);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo actualizar la configuración.');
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
    } catch (err: any) {
      setError(err?.message || 'No se pudo cambiar el estado de la tarjeta.');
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
    } catch (err: any) {
      setError(err?.message || 'No se pudo eliminar la tarjeta.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cc-config-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-lg')}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={CC_ICON_BADGE}>
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 id="cc-config-title" className="text-lg font-semibold text-foreground">
                Configurar tarjeta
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
            <label htmlFor="cfg-cc-name" className="block text-xs font-semibold text-foreground">
              Nombre de la tarjeta
            </label>
            <input
              id="cfg-cc-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={CC_INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="cfg-cc-closing"
                className="block text-xs font-semibold text-foreground"
              >
                Día aprox. de cierre
              </label>
              <input
                id="cfg-cc-closing"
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
              <label htmlFor="cfg-cc-due" className="block text-xs font-semibold text-foreground">
                Día aprox. de vencimiento
              </label>
              <input
                id="cfg-cc-due"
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

          <div className="space-y-1.5">
            <label htmlFor="cfg-cc-limit" className="block text-xs font-semibold text-foreground">
              Línea de crédito (opcional)
            </label>
            <input
              id="cfg-cc-limit"
              type="text"
              inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
              value={formatInputDisplay(creditLimit)}
              onChange={(e) => setCreditLimit(parseInputRaw(e.target.value))}
              placeholder="Sin límite definido"
              className={cn(CC_INPUT_CLASS, 'tabular-nums')}
            />
          </div>

          <div className="rounded-lg border border-border/70 bg-muted/25 p-3 flex items-center justify-between gap-2">
            <div className="text-xs">
              <div className="font-semibold text-foreground">
                ¿Tu saldo no coincide con el banco?
              </div>
              <div className="text-muted-foreground">
                Ajusta la diferencia desde tu último extracto.
              </div>
            </div>
            <Link
              href={`/credit-cards/${card.id}/statements/${card.activePeriod}?openAdjust=true`}
              onClick={onClose}
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
            >
              Ajustar saldo →
            </Link>
          </div>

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

              {card.canDelete && !confirmDelete && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmDelete(true)}
                  className={CC_BTN_DESTRUCTIVE_OUTLINE}
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Eliminar tarjeta</span>
                </button>
              )}
            </div>

            {card.status === 'ACTIVE' && !card.canArchive && card.archiveBlockReason && (
              <p className="text-xs text-muted-foreground">{card.archiveBlockReason}</p>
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
    </div>
  );
}
