'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Wallet, ShieldAlert, Eye, EyeOff, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { AccountStatus, CreditCardDetailResponse } from '@sistema-contable/shared';
import { api } from '../../services/api';
import AccountsList, { AccountSummary } from '../../components/AccountsList';
import AccountModal from '../../components/AccountModal';
import AdjustBalanceModal from '../../components/AdjustBalanceModal';
import { EditCreditCardModal } from '../../components/credit-cards/EditCreditCardModal';
import { formatCurrency } from '../../lib/utils';
import { KpiCard } from '../../components/ui/KpiCard';
import { useSearch } from '../../lib/search-context';

type CurrencySummaryItem = {
  id: string;
  code: string;
  symbol: string;
  decimalPlaces: number;
  isBase: boolean;
};

type SummaryData = {
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  accounts: AccountSummary[];
};

const isPatrimonialAccount = (account: AccountSummary) =>
  account.type === 'ASSET' || account.type === 'LIABILITY' || account.type === 'EQUITY';

export default function AccountsPage() {
  const router = useRouter();
  const { searchQuery } = useSearch();
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [currencies, setCurrencies] = useState<CurrencySummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deactivateSuggestedId, setDeactivateSuggestedId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [accountToEdit, setAccountToEdit] = useState<AccountSummary | null>(null);
  const [accountToAdjust, setAccountToAdjust] = useState<AccountSummary | null>(null);
  const [creditCardToEdit, setCreditCardToEdit] = useState<CreditCardDetailResponse | null>(null);
  const [subaccountParent, setSubaccountParent] = useState<AccountSummary | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [reactivatingId, setReactivatingId] = useState('');
  const [deactivatingId, setDeactivatingId] = useState('');
  const [loadingCreditCardId, setLoadingCreditCardId] = useState<string | null>(null);

  useEffect(() => {
    void loadSummary();
  }, []);

  const loadSummary = async () => {
    try {
      setLoading(true);
      setError('');
      setDeactivateSuggestedId(null);
      const [data, curs] = await Promise.all([api.accounts.summary(), api.currencies.list()]);
      setSummary(data);
      setCurrencies(curs || []);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'No pudimos cargar tus cuentas.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleReactivateAccount = async (id: string) => {
    setReactivatingId(id);
    setError('');
    setDeactivateSuggestedId(null);
    try {
      await api.accounts.update(id, { status: AccountStatus.ACTIVE });
      await loadSummary();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'No pudimos reactivar la cuenta.';
      setError(message);
    } finally {
      setReactivatingId('');
    }
  };

  const handleDeactivateAccount = async (id: string) => {
    setDeactivatingId(id);
    setError('');
    setDeactivateSuggestedId(null);
    try {
      await api.accounts.update(id, { status: AccountStatus.INACTIVE });
      await loadSummary();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'No pudimos desactivar la cuenta.';
      setError(message);
    } finally {
      setDeactivatingId('');
    }
  };

  const handleDeleteAccount = async (id: string) => {
    if (!confirm('¿Seguro que quieres eliminar esta cuenta?')) {
      return;
    }
    setDeletingId(id);
    setError('');
    setDeactivateSuggestedId(null);
    try {
      await api.accounts.delete(id);
      await loadSummary();
    } catch (err: unknown) {
      const apiErr = err as { status?: number; message?: string };
      const isProtected =
        apiErr.status === 400 ||
        /deactivate|desactivar|existing transactions|movimientos|historial/i.test(
          apiErr.message || '',
        );
      if (isProtected) {
        setDeactivateSuggestedId(id);
        setError(
          'Esta cuenta tiene movimientos registrados y no se puede eliminar. Puedes desactivarla para que no aparezca en nuevas operaciones.',
        );
      } else {
        setError(apiErr.message || 'No pudimos eliminar la cuenta.');
      }
    } finally {
      setDeletingId('');
    }
  };

  const handleToggleCashOrBank = async (id: string, isCashOrBank: boolean) => {
    setError('');
    try {
      await api.accounts.update(id, { isCashOrBank });
      await loadSummary();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'No pudimos actualizar si es efectivo o banco.';
      setError(message);
    }
  };

  const handleEditCreditCardBalance = async (acc: AccountSummary) => {
    if (!acc.linkedCreditCardId || loadingCreditCardId) return;
    setError('');
    setLoadingCreditCardId(acc.linkedCreditCardId);
    try {
      const detail = await api.creditCards.get(acc.linkedCreditCardId);
      setCreditCardToEdit(detail);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'No pudimos cargar la tarjeta de crédito.';
      setError(message);
    } finally {
      setLoadingCreditCardId(null);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="w-8 h-8 border-4 border-ring border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <span className="text-xs text-muted-foreground font-semibold">Cargando saldos...</span>
      </div>
    );
  }

  const patrimonialAccounts = summary?.accounts.filter(isPatrimonialAccount) || [];
  const inactiveCount = patrimonialAccounts.filter((a) => a.status === 'INACTIVE').length;

  const filteredAccounts = patrimonialAccounts.filter((a) => {
    if (searchQuery.trim() && !a.name.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false;
    }
    if (!showInactive && a.status === 'INACTIVE') {
      return false;
    }
    return true;
  });

  const hasNoUserFinancialAccounts =
    !searchQuery.trim() &&
    filteredAccounts.length > 0 &&
    filteredAccounts.every((a) => Boolean(a.systemRole) || a.type === 'EQUITY');

  const baseCurrency = currencies.find((c) => c.isBase) || {
    code: 'PYG',
    symbol: '₲',
    decimalPlaces: 0,
  };

  const openNewAccountModal = () => {
    setAccountToEdit(null);
    setSubaccountParent(null);
    setShowAddModal(true);
  };

  const renderEmptyAccountsPrompt = (compact: boolean) => (
    <div
      className={
        compact
          ? 'bg-card text-card-foreground p-5 rounded-xl border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4'
          : 'bg-card text-card-foreground p-6 rounded-xl border border-border shadow-xs text-center space-y-4 max-w-lg mx-auto'
      }
    >
      <div className={compact ? 'flex items-start gap-3' : 'space-y-4'}>
        <div
          className={
            compact
              ? 'w-10 h-10 rounded-full bg-secondary text-secondary-foreground flex items-center justify-center shrink-0'
              : 'w-12 h-12 rounded-full bg-secondary text-secondary-foreground flex items-center justify-center mx-auto'
          }
        >
          <Wallet className={compact ? 'w-5 h-5' : 'w-6 h-6'} />
        </div>
        <div>
          <h3
            className={
              compact
                ? 'font-semibold text-foreground text-sm'
                : 'font-semibold text-foreground text-base'
            }
          >
            Aún no tienes cuentas creadas
          </h3>
          <p
            className={
              compact
                ? 'text-xs text-muted-foreground mt-0.5 leading-relaxed'
                : 'text-xs text-muted-foreground mt-1 max-w-sm mx-auto leading-relaxed'
            }
          >
            Agrega tu primera cuenta bancaria, billetera o efectivo para empezar a registrar tus
            movimientos.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={openNewAccountModal}
        className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 bg-brand-gradient hover:opacity-95 text-white font-semibold text-sm rounded-lg shadow-brand-glow-sm transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Plus className="w-4 h-4" />
        <span>Crear primera cuenta</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">Cuentas</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Activos, pasivos y patrimonio neto</p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {inactiveCount > 0 && (
            <button
              type="button"
              onClick={() => setShowInactive((prev) => !prev)}
              className={`flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                showInactive
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300'
                  : 'bg-card border-border text-muted-foreground hover:text-foreground hover:bg-muted/50'
              }`}
            >
              {showInactive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showInactive ? 'Ocultar inactivas' : `Inactivas (${inactiveCount})`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={openNewAccountModal}
            className="flex items-center gap-1.5 min-h-9 px-3.5 py-2 bg-brand-gradient hover:opacity-95 text-white font-semibold rounded-lg text-xs shadow-brand-glow-sm hover:shadow-brand-glow transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva cuenta</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 text-xs text-rose-700 bg-rose-50 dark:bg-rose-950/30 dark:text-rose-400 rounded-xl border border-rose-200 dark:border-rose-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
          {deactivateSuggestedId && (
            <button
              type="button"
              onClick={() => handleDeactivateAccount(deactivateSuggestedId)}
              className="self-start sm:self-auto shrink-0 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-lg text-xs transition cursor-pointer"
            >
              Desactivar cuenta
            </button>
          )}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <KpiCard
          variant="hero"
          label="Patrimonio neto"
          labelClassName="text-xs font-semibold text-white/85"
          value={formatCurrency(summary?.netWorth || 0, baseCurrency)}
          icon={
            <div className="hidden sm:flex w-8 h-8 rounded-lg bg-white/20 items-center justify-center">
              <Wallet className="w-4 h-4 text-white" />
            </div>
          }
          footer={<p className="text-xs text-white/80">Activos menos pasivos</p>}
        />

        <KpiCard
          variant="default"
          label="Activos"
          labelClassName="text-xs font-semibold"
          value={formatCurrency(summary?.totalAssets || 0, baseCurrency)}
          icon={
            <div className="hidden sm:flex w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 items-center justify-center">
              <ArrowUpRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
          }
          footer={
            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              Efectivo, bancos y bienes
            </p>
          }
        />

        <KpiCard
          variant="default"
          label="Pasivos"
          labelClassName="text-xs font-semibold"
          value={formatCurrency(summary?.totalLiabilities || 0, baseCurrency)}
          icon={
            <div className="hidden sm:flex w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-950/50 items-center justify-center">
              <ArrowDownRight className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            </div>
          }
          footer={
            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
              Deudas y tarjetas
            </p>
          }
        />
      </div>

      {/* Grouped Account Tables */}
      {summary &&
        (() => {
          if (filteredAccounts.length > 0) {
            return (
              <div className="space-y-4">
                {hasNoUserFinancialAccounts && renderEmptyAccountsPrompt(true)}
                <AccountsList
                  accounts={filteredAccounts}
                  activeTab="FINANCIAL"
                  onDelete={handleDeleteAccount}
                  deletingId={deletingId}
                  onToggleCashOrBank={handleToggleCashOrBank}
                  onReactivate={handleReactivateAccount}
                  onDeactivate={handleDeactivateAccount}
                  reactivatingId={reactivatingId}
                  deactivatingId={deactivatingId}
                  onAccountClick={(acc) => {
                    router.push(`/transactions?accountId=${acc.id}`);
                  }}
                  onEdit={(acc) => {
                    setAccountToEdit(acc);
                    setShowAddModal(true);
                  }}
                  onAdjustBalance={(acc) => {
                    setAccountToAdjust(acc);
                  }}
                  onEditCreditCardBalance={(acc) => {
                    void handleEditCreditCardBalance(acc);
                  }}
                  loadingCreditCardId={loadingCreditCardId}
                  onAddSubaccount={(parent) => {
                    setSubaccountParent(parent);
                    setShowAddModal(true);
                  }}
                />
              </div>
            );
          }

          if (searchQuery.trim().length > 0) {
            return (
              <div className="text-center py-12 bg-card text-card-foreground rounded-xl border border-border shadow-xs">
                <p className="text-sm font-semibold text-foreground">
                  No encontramos cuentas que coincidan con &quot;{searchQuery}&quot;
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Prueba con otro término de búsqueda.
                </p>
              </div>
            );
          }

          return renderEmptyAccountsPrompt(false);
        })()}

      {/* Account Add / Edit Modal */}
      {showAddModal && (
        <AccountModal
          scope="ACCOUNTS"
          onClose={() => {
            setShowAddModal(false);
            setAccountToEdit(null);
            setSubaccountParent(null);
          }}
          onSuccess={() => {
            void loadSummary();
          }}
          parentCandidates={patrimonialAccounts}
          accountToEdit={
            accountToEdit
              ? {
                  id: accountToEdit.id,
                  name: accountToEdit.name,
                  type: accountToEdit.type,
                  isCashOrBank: accountToEdit.isCashOrBank,
                }
              : undefined
          }
          initialType={subaccountParent ? subaccountParent.type : 'ASSET'}
          initialParentId={subaccountParent?.id}
        />
      )}

      {/* Adjust Balance Modal */}
      {accountToAdjust && (
        <AdjustBalanceModal
          isOpen={!!accountToAdjust}
          onClose={() => setAccountToAdjust(null)}
          onSuccess={loadSummary}
          account={accountToAdjust}
          allAccounts={summary?.accounts || []}
        />
      )}

      {/* Unified Credit Card Edit Modal */}
      {creditCardToEdit && (
        <EditCreditCardModal
          isOpen={!!creditCardToEdit}
          onClose={() => setCreditCardToEdit(null)}
          card={creditCardToEdit.card}
          openCycle={creditCardToEdit.cycles.find((c) => c.derivedStatus === 'OPEN') || null}
          accounts={summary?.accounts || []}
          initialFocus="balance"
          onAccountsChanged={() => {
            void loadSummary();
          }}
          onUpdated={() => {
            setCreditCardToEdit(null);
            void loadSummary();
          }}
          onDeleted={() => {
            setCreditCardToEdit(null);
            void loadSummary();
          }}
        />
      )}
    </div>
  );
}
