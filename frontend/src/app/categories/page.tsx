'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Tags, ShieldAlert, Eye, EyeOff } from 'lucide-react';
import { AccountStatus } from '@sistema-contable/shared';
import { api } from '../../services/api';
import AccountsList, { AccountSummary } from '../../components/AccountsList';
import AccountModal from '../../components/AccountModal';
import { useSearch } from '../../lib/search-context';
import { cn } from '../../lib/utils';

type CategoryFilter = 'ALL' | 'INCOME' | 'EXPENSE';

type SummaryData = {
  accounts: AccountSummary[];
};

const isCategoryAccount = (account: AccountSummary) =>
  account.type === 'INCOME' || account.type === 'EXPENSE';

export default function CategoriesPage() {
  const router = useRouter();
  const { searchQuery } = useSearch();
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deactivateSuggestedId, setDeactivateSuggestedId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [categoryToEdit, setCategoryToEdit] = useState<AccountSummary | null>(null);
  const [parentCategory, setParentCategory] = useState<AccountSummary | null>(null);
  const [filter, setFilter] = useState<CategoryFilter>('ALL');
  const [showInactive, setShowInactive] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [reactivatingId, setReactivatingId] = useState('');
  const [deactivatingId, setDeactivatingId] = useState('');

  useEffect(() => {
    void loadCategories();
  }, []);

  const loadCategories = async () => {
    try {
      setLoading(true);
      setError('');
      setDeactivateSuggestedId(null);
      const data = await api.accounts.summary();
      setSummary(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'No pudimos cargar tus categorías.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleReactivate = async (id: string) => {
    setReactivatingId(id);
    setError('');
    setDeactivateSuggestedId(null);
    try {
      await api.accounts.update(id, { status: AccountStatus.ACTIVE });
      await loadCategories();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'No pudimos reactivar la categoría.';
      setError(message);
    } finally {
      setReactivatingId('');
    }
  };

  const handleDeactivate = async (id: string) => {
    setDeactivatingId(id);
    setError('');
    setDeactivateSuggestedId(null);
    try {
      await api.accounts.update(id, { status: AccountStatus.INACTIVE });
      await loadCategories();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'No pudimos desactivar la categoría.';
      setError(message);
    } finally {
      setDeactivatingId('');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Seguro que quieres eliminar esta categoría?')) {
      return;
    }
    setDeletingId(id);
    setError('');
    setDeactivateSuggestedId(null);
    try {
      await api.accounts.delete(id);
      await loadCategories();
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
          'Esta categoría tiene movimientos registrados y no se puede eliminar. Puedes desactivarla para ocultarla en nuevos registros.',
        );
      } else {
        setError(apiErr.message || 'No pudimos eliminar la categoría.');
      }
    } finally {
      setDeletingId('');
    }
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="w-8 h-8 border-4 border-ring border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <span className="text-xs text-muted-foreground font-semibold">Cargando categorías...</span>
      </div>
    );
  }

  const allCategories = summary?.accounts.filter(isCategoryAccount) || [];
  const inactiveCount = allCategories.filter((c) => c.status === 'INACTIVE').length;
  const visiblePool = showInactive
    ? allCategories
    : allCategories.filter((c) => c.status !== 'INACTIVE');

  const incomeCount = visiblePool.filter((c) => c.type === 'INCOME').length;
  const expenseCount = visiblePool.filter((c) => c.type === 'EXPENSE').length;

  const filteredCategories = visiblePool.filter((c) => {
    if (searchQuery.trim() && !c.name.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false;
    }
    if (filter === 'INCOME' && c.type !== 'INCOME') return false;
    if (filter === 'EXPENSE' && c.type !== 'EXPENSE') return false;
    return true;
  });

  const openNewCategoryModal = () => {
    setCategoryToEdit(null);
    setParentCategory(null);
    setShowAddModal(true);
  };

  const filterOptions: Array<{ id: CategoryFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'Todas', count: visiblePool.length },
    { id: 'INCOME', label: 'Ingresos', count: incomeCount },
    { id: 'EXPENSE', label: 'Gastos', count: expenseCount },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Categorías
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Organiza tus ingresos y gastos por rubro
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {inactiveCount > 0 && (
            <button
              type="button"
              onClick={() => setShowInactive((prev) => !prev)}
              className={cn(
                'flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                showInactive
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300'
                  : 'bg-card border-border text-muted-foreground hover:text-foreground hover:bg-muted/50',
              )}
            >
              {showInactive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showInactive ? 'Ocultar inactivas' : `Inactivas (${inactiveCount})`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={openNewCategoryModal}
            className="flex items-center gap-1.5 min-h-9 px-3.5 py-2 bg-brand-gradient hover:opacity-95 text-white font-semibold rounded-lg text-xs shadow-brand-glow-sm hover:shadow-brand-glow transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva categoría</span>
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
              onClick={() => handleDeactivate(deactivateSuggestedId)}
              className="self-start sm:self-auto shrink-0 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-lg text-xs transition cursor-pointer"
            >
              Desactivar categoría
            </button>
          )}
        </div>
      )}

      {/* Segmented filter */}
      <div
        role="tablist"
        aria-label="Filtrar categorías"
        className="inline-flex items-center p-1 rounded-lg bg-muted/70 border border-border"
      >
        {filterOptions.map((opt) => {
          const active = filter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(opt.id)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span>{opt.label}</span>
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-full text-3xs font-bold tabular-nums',
                  active
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'bg-muted text-muted-foreground',
                )}
              >
                {opt.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Category groups or empty state */}
      {(() => {
        if (filteredCategories.length > 0) {
          return (
            <AccountsList
              accounts={filteredCategories}
              activeTab="CATEGORIES"
              onDelete={handleDelete}
              deletingId={deletingId}
              onReactivate={handleReactivate}
              onDeactivate={handleDeactivate}
              reactivatingId={reactivatingId}
              deactivatingId={deactivatingId}
              onAccountClick={(cat) => {
                router.push(`/transactions?accountId=${cat.id}`);
              }}
              onEdit={(cat) => {
                setCategoryToEdit(cat);
                setShowAddModal(true);
              }}
              onAddSubaccount={(parent) => {
                setParentCategory(parent);
                setShowAddModal(true);
              }}
            />
          );
        }

        if (searchQuery.trim().length > 0) {
          return (
            <div className="text-center py-12 bg-card text-card-foreground rounded-xl border border-border shadow-xs">
              <p className="text-sm font-semibold text-foreground">
                No encontramos categorías que coincidan con &quot;{searchQuery}&quot;
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Prueba con otro término o cambia el filtro.
              </p>
            </div>
          );
        }

        return (
          <div className="bg-card text-card-foreground p-6 rounded-xl border border-border shadow-xs text-center space-y-4 max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-full bg-secondary text-secondary-foreground flex items-center justify-center mx-auto">
              <Tags className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground text-base">
                Aún no tienes categorías aquí
              </h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto leading-relaxed">
                Crea categorías de ingreso o gasto para clasificar tus movimientos y ver dónde se va
                tu dinero.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewCategoryModal}
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 bg-brand-gradient hover:opacity-95 text-white font-semibold text-sm rounded-lg shadow-brand-glow-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva categoría</span>
            </button>
          </div>
        );
      })()}

      {/* Category Add / Edit Modal */}
      {showAddModal && (
        <AccountModal
          scope="CATEGORIES"
          onClose={() => {
            setShowAddModal(false);
            setCategoryToEdit(null);
            setParentCategory(null);
          }}
          onSuccess={() => {
            void loadCategories();
          }}
          parentCandidates={allCategories}
          accountToEdit={
            categoryToEdit
              ? {
                  id: categoryToEdit.id,
                  name: categoryToEdit.name,
                  type: categoryToEdit.type,
                }
              : undefined
          }
          initialType={(() => {
            if (parentCategory) return parentCategory.type;
            return filter === 'INCOME' ? 'INCOME' : 'EXPENSE';
          })()}
          initialParentId={parentCategory?.id}
        />
      )}
    </div>
  );
}
