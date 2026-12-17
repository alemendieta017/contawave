'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../services/api';
import AccountsList, { AccountSummary } from '../../components/AccountsList';
import AccountModal from '../../components/AccountModal';
import AdjustBalanceModal from '../../components/AdjustBalanceModal';
import {
  Plus,
  Wallet,
  ShieldAlert,
  Eye,
  EyeOff,
  Briefcase,
  Tags,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import { formatCurrency } from '../../lib/utils';
import { KpiCard } from '../../components/ui/KpiCard';
import { useSearch } from '../../lib/search-context';
import { AccountStatus } from '@sistema-contable/shared';

type SummaryData = {
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  accounts: AccountSummary[];
};

export default function AccountsPage() {
  const router = useRouter();
  const { searchQuery } = useSearch();
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [currencies, setCurrencies] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deactivateSuggestedId, setDeactivateSuggestedId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [accountToEdit, setAccountToEdit] = useState<AccountSummary | null>(null);
  const [accountToAdjust, setAccountToAdjust] = useState<AccountSummary | null>(null);
  const [subaccountParent, setSubaccountParent] = useState<AccountSummary | null>(null);
  const [activeTab, setActiveTab] = useState<'FINANCIAL' | 'CATEGORIES'>('FINANCIAL');
  const [showInactive, setShowInactive] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [reactivatingId, setReactivatingId] = useState('');
  const [deactivatingId, setDeactivatingId] = useState('');

  useEffect(() => {
    loadSummary();
  }, []);

  const loadSummary = async () => {
    try {
      setLoading(true);
      setError('');
      setDeactivateSuggestedId(null);
      const [data, curs] = await Promise.all([api.accounts.summary(), api.currencies.list()]);
      setSummary(data);
      setCurrencies(curs || []);
    } catch (err: any) {
      setError(err.message || 'Error al cargar resumen de cuentas.');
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
    } catch (err: any) {
      setError(err.message || 'Error al reactivar la cuenta.');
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
    } catch (err: any) {
      setError(err.message || 'Error al desactivar la cuenta.');
    } finally {
      setDeactivatingId('');
    }
  };

  const handleDeleteAccount = async (id: string) => {
    if (!confirm('¿Está seguro de que desea eliminar permanentemente esta cuenta?')) {
      return;
    }
    setDeletingId(id);
    setError('');
    setDeactivateSuggestedId(null);
    try {
      await api.accounts.delete(id);
      alert('La cuenta ha sido eliminada con éxito.');
      loadSummary();
    } catch (err: any) {
      const isProtected =
        err.status === 400 ||
        /deactivate|desactivar|existing transactions|movimientos|historial/i.test(
          err.message || '',
        );
      if (isProtected) {
        setDeactivateSuggestedId(id);
        setError(
          'Esta cuenta posee asientos históricos registrados y no puede eliminarse físicamente para proteger la integridad contable. Puede desactivarla para restringir nuevas operaciones.',
        );
      } else {
        setError(err.message || 'Error al eliminar la cuenta.');
      }
    } finally {
      setDeletingId('');
    }
  };

  const handleToggleCashOrBank = async (id: string, isCashOrBank: boolean) => {
    setError('');
    try {
      await api.accounts.update(id, { isCashOrBank });
      loadSummary();
    } catch (err: any) {
      setError(err.message || 'Error al actualizar tipo de cuenta líquida.');
    }
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
        <span className="text-xs text-slate-400 font-semibold">Cargando saldos...</span>
      </div>
    );
  }

  const inactiveCount = summary?.accounts.filter((a) => a.status === 'INACTIVE').length || 0;

  const filteredAccounts =
    summary?.accounts.filter((a) => {
      // 1. Search Query Filter
      if (searchQuery.trim() && !a.name.toLowerCase().includes(searchQuery.toLowerCase())) {
        return false;
      }
      // 2. Inactive Filter
      if (!showInactive && a.status === 'INACTIVE') {
        return false;
      }
      // 3. Tab Filter
      if (activeTab === 'CATEGORIES') {
        return a.type === 'INCOME' || a.type === 'EXPENSE';
      }
      return a.type === 'ASSET' || a.type === 'LIABILITY';
    }) || [];

  const hasNoUserFinancialAccounts =
    activeTab === 'FINANCIAL' &&
    !searchQuery.trim() &&
    filteredAccounts.length > 0 &&
    filteredAccounts.every((a) => Boolean(a.systemRole));

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
            Cuentas y Rubros
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Saldos agregados de activos, pasivos y patrimonio
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 self-start sm:self-auto">
          {inactiveCount > 0 && (
            <button
              type="button"
              onClick={() => setShowInactive(!showInactive)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-3xs font-bold border transition ${
                showInactive
                  ? 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 shadow-sm'
              }`}
            >
              {showInactive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showInactive ? 'Ocultar inactivas' : `Inactivas (${inactiveCount})`}</span>
            </button>
          )}

          <button
            onClick={() => {
              setAccountToEdit(null);
              setSubaccountParent(null);
              setShowAddModal(true);
            }}
            className="flex items-center gap-1.5 py-1.5 px-3 sm:py-2 sm:px-4 bg-brand-gradient hover:opacity-95 text-white font-bold rounded-xl text-xs shadow-brand-glow-sm hover:shadow-brand-glow transition cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Agregar</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 sm:p-3.5 text-xs text-red-700 bg-red-50 dark:bg-red-950/30 dark:text-red-400 rounded-2xl border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
          {deactivateSuggestedId && (
            <button
              onClick={() => handleDeactivateAccount(deactivateSuggestedId)}
              className="self-start sm:self-auto shrink-0 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg text-3xs transition shadow-sm"
            >
              Desactivar cuenta ahora
            </button>
          )}
        </div>
      )}

      {/* KPI Summary Cards Grid */}
      {(() => {
        const baseCurrency = currencies.find((c) => c.isBase) || {
          code: 'PYG',
          symbol: '₲',
          decimalPlaces: 0,
        };

        return (
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            {/* Patrimonio Neto */}
            <KpiCard
              variant="hero"
              label="Patrimonio Neto"
              labelClassName="text-xs font-bold text-white/80"
              value={formatCurrency(summary?.netWorth || 0, baseCurrency)}
              valueClassName="text-xs sm:text-2xl"
              className="p-2.5 sm:p-5"
              icon={
                <div className="hidden sm:flex w-7 h-7 rounded-lg bg-white/20 items-center justify-center">
                  <Wallet className="w-4 h-4 text-white" />
                </div>
              }
              footer={
                <p className="hidden sm:block text-xs text-white/80">Activos menos Pasivos</p>
              }
            />

            {/* Total Activos */}
            <KpiCard
              variant="default"
              label="Total Activos"
              labelClassName="text-xs font-bold"
              value={formatCurrency(summary?.totalAssets || 0, baseCurrency)}
              valueClassName="text-xs sm:text-2xl"
              className="p-2.5 sm:p-5"
              icon={
                <div className="hidden sm:flex w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 items-center justify-center">
                  <ArrowUpRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </div>
              }
              footer={
                <p className="hidden sm:block text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                  Bienes, bancos y efectivo
                </p>
              }
            />

            {/* Total Pasivos */}
            <KpiCard
              variant="default"
              label="Total Pasivos"
              labelClassName="text-xs font-bold"
              value={formatCurrency(summary?.totalLiabilities || 0, baseCurrency)}
              valueClassName="text-xs sm:text-2xl"
              className="p-2.5 sm:p-5"
              icon={
                <div className="hidden sm:flex w-7 h-7 rounded-lg bg-rose-50 dark:bg-rose-950/50 items-center justify-center">
                  <ArrowDownRight className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                </div>
              }
              footer={
                <p className="hidden sm:block text-xs text-rose-500 dark:text-rose-400 font-semibold">
                  Deudas y obligaciones
                </p>
              }
            />
          </div>
        );
      })()}

      {/* Tabs Filter Bar */}
      {summary && summary.accounts.length > 0 && (
        <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200/60 dark:border-slate-700/60 sm:flex sm:bg-transparent sm:dark:bg-transparent sm:border-0 sm:border-b sm:border-slate-200 sm:dark:border-slate-700/80 sm:p-0 sm:pb-3 sm:rounded-none">
          <button
            type="button"
            onClick={() => setActiveTab('FINANCIAL')}
            className={`flex items-center justify-center gap-1.5 sm:gap-2 py-2 px-3 sm:px-4 rounded-lg sm:rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'FINANCIAL'
                ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 sm:bg-white sm:dark:bg-slate-800 sm:border sm:border-slate-200/80 sm:dark:border-slate-700'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" />
            <span>Cuentas de Dinero</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('CATEGORIES')}
            className={`flex items-center justify-center gap-1.5 sm:gap-2 py-2 px-3 sm:px-4 rounded-lg sm:rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'CATEGORIES'
                ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 sm:bg-white sm:dark:bg-slate-800 sm:border sm:border-slate-200/80 sm:dark:border-slate-700'
            }`}
          >
            <Tags className="w-3.5 h-3.5 shrink-0" />
            <span>Categorías</span>
          </button>
        </div>
      )}

      {/* Empty State or Grouped Account Tables */}
      {summary &&
        (() => {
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
                    Aún no tenés cuentas creadas
                  </h3>
                  <p
                    className={
                      compact
                        ? 'text-xs text-muted-foreground mt-0.5 leading-relaxed'
                        : 'text-xs text-muted-foreground mt-1 max-w-sm mx-auto leading-relaxed'
                    }
                  >
                    Agregá tu primera cuenta bancaria, billetera o efectivo para empezar a registrar
                    tus movimientos.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={openNewAccountModal}
                className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-sm rounded-lg transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="w-4 h-4" />
                <span>Crear primera cuenta</span>
              </button>
            </div>
          );

          if (filteredAccounts.length > 0) {
            return (
              <div className="space-y-4">
                {hasNoUserFinancialAccounts && renderEmptyAccountsPrompt(true)}
                <AccountsList
                  accounts={filteredAccounts}
                  activeTab={activeTab}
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
                <p className="text-sm font-bold text-foreground">
                  No se encontraron cuentas que coincidan con &quot;{searchQuery}&quot;
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Prueba buscando con otros términos o cambia de pestaña
                </p>
              </div>
            );
          }

          return renderEmptyAccountsPrompt(false);
        })()}

      {/* Account Add / Edit Modal */}
      {showAddModal && (
        <AccountModal
          onClose={() => {
            setShowAddModal(false);
            setAccountToEdit(null);
            setSubaccountParent(null);
          }}
          onSuccess={(created) => {
            loadSummary();
            if (created) {
              if (created.type === 'INCOME' || created.type === 'EXPENSE') {
                setActiveTab('CATEGORIES');
              } else if (
                created.type === 'ASSET' ||
                created.type === 'LIABILITY' ||
                created.type === 'EQUITY'
              ) {
                setActiveTab('FINANCIAL');
              }
            }
          }}
          parentCandidates={summary?.accounts || []}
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
          initialType={
            subaccountParent
              ? subaccountParent.type
              : activeTab === 'CATEGORIES'
                ? 'EXPENSE'
                : 'ASSET'
          }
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
    </div>
  );
}
