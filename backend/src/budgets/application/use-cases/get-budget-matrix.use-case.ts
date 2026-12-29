import { Injectable } from '@nestjs/common';
import {
  BudgetMatrixPeriod,
  BudgetMatrixRow,
  BudgetMatrixSection,
  BudgetMatrixSectionKey,
  BudgetMatrixSummary,
  CashFlowDirection,
  FlowIntention,
  RollingBudgetMatrixResponse,
  RollingCashFlowSummary,
} from '@sistema-contable/shared';
import { EnsurePeriodService } from '../../../periods/application/services/ensure-period.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { getFriendlyPeriodName } from '../../../shared/domain/utils/date.utils';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import { BudgetEnvelope, BudgetItem } from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
} from '../ports/budget-analytics-query.port';

interface SubRowMeta {
  subRowLabel: string | null;
  cashFlowDirection: CashFlowDirection | null;
  flowIntention: FlowIntention | null;
}

@Injectable()
export class GetBudgetMatrixUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  private normalizePeriod(periodInput?: string): string {
    if (!periodInput || typeof periodInput !== 'string') {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      return `${year}-${month}`;
    }
    const normalized = periodInput.length >= 7 ? periodInput.substring(0, 7) : periodInput;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(normalized)) {
      throw new DomainValidationException(`startPeriod '${periodInput}' must be in YYYY-MM format`);
    }
    return normalized;
  }

  private getNextMonth(year: number, month: number): { year: number; month: number } {
    if (month === 12) {
      return { year: year + 1, month: 1 };
    }
    return { year, month: month + 1 };
  }

  private generateRollingMonths(startMonthStr: string, count: number): string[] {
    const months: string[] = [];
    const [startYear, startMonth] = startMonthStr.split('-').map(Number);
    let y = startYear;
    let m = startMonth;

    for (let i = 0; i < count; i++) {
      months.push(`${y}-${String(m).padStart(2, '0')}`);
      const next = this.getNextMonth(y, m);
      y = next.year;
      m = next.month;
    }
    return months;
  }

  private parseExecuteArgs(
    monthsOrCategoryId?: number | string,
    categoryIdParam?: string,
  ): { monthsCount: number; categoryId?: string } {
    if (typeof monthsOrCategoryId === 'number') {
      return {
        monthsCount: Math.max(1, Math.min(24, monthsOrCategoryId)),
        categoryId: categoryIdParam,
      };
    }
    if (typeof monthsOrCategoryId === 'string') {
      const parsedNum = parseInt(monthsOrCategoryId, 10);
      if (!isNaN(parsedNum) && /^\d+$/.test(monthsOrCategoryId.trim())) {
        return {
          monthsCount: Math.max(1, Math.min(24, parsedNum)),
          categoryId: categoryIdParam,
        };
      }
      return { monthsCount: 12, categoryId: monthsOrCategoryId };
    }
    return { monthsCount: 12, categoryId: undefined };
  }

  async execute(
    userId: string,
    startPeriodOrFiscalYear?: string,
    monthsOrCategoryId?: number | string,
    categoryIdParam?: string,
  ): Promise<
    RollingBudgetMatrixResponse & {
      fiscalYearId?: string;
      fiscalYearName?: string;
      rows?: BudgetMatrixRow[];
      summary?: BudgetMatrixSummary;
      categoryTotals?: Record<string, Record<string, number> & { total: number }>;
    }
  > {
    const { monthsCount, categoryId } = this.parseExecuteArgs(monthsOrCategoryId, categoryIdParam);
    const normalizedStartPeriod = this.normalizePeriod(startPeriodOrFiscalYear);
    const monthsSequence = this.generateRollingMonths(normalizedStartPeriod, monthsCount);

    return this.transactionManager.runInTransaction(async () => {
      // 1. Ensure all months in the rolling window are provisioned
      for (const monthStr of monthsSequence) {
        await this.ensurePeriodService.ensurePeriod(userId, monthStr);
      }

      // 2. Fetch periods in chronological order matching the sequence
      const periodsList = await this.analyticsQuery.findPeriodsByNames(userId, monthsSequence);
      periodsList.sort((a, b) => monthsSequence.indexOf(a.name) - monthsSequence.indexOf(b.name));

      const periodIds = periodsList.map((p) => p.id);
      const formattedPeriods: BudgetMatrixPeriod[] = periodsList.map((p) => ({
        id: p.id,
        name: p.name,
        friendlyName: getFriendlyPeriodName(p.name),
        status: p.status,
      }));

      // 3. Fetch active accounts excluding cash/bank, control, equity, and capital system accounts
      const rawAccounts = await this.analyticsQuery.findActiveMatrixAccounts(userId, categoryId);
      const accounts = rawAccounts.filter(
        (acc) => acc.type !== 'EQUITY' && !acc.isControlAccount && acc.systemRole !== 'CAPITAL',
      );

      // 4. Fetch existing budgets for these periods
      const budgets =
        periodIds.length > 0
          ? await this.budgetRepository.findByUserAndPeriodIds(userId, periodIds, {
              includeItems: true,
            })
          : [];

      const { itemMap, accountSubRowsMap } = this.indexBudgetItems(budgets);
      const parentAccountIdSet = new Set<string>();
      const childAccountsMap = new Map<string, string[]>();
      for (const account of accounts) {
        if (!account.parentId) continue;
        parentAccountIdSet.add(account.parentId);
        const list = childAccountsMap.get(account.parentId) ?? [];
        list.push(account.id);
        childAccountsMap.set(account.parentId, list);
      }

      const categoryTotals: Record<string, Record<string, number> & { total: number }> = {};
      const accountRowsMap = this.buildAccountRowsMap(
        accounts,
        formattedPeriods,
        itemMap,
        accountSubRowsMap,
        parentAccountIdSet,
        categoryTotals,
      );

      this.rollupParentAmounts(
        accounts,
        formattedPeriods,
        parentAccountIdSet,
        childAccountsMap,
        accountRowsMap,
      );

      const { rows, sections } = this.buildSections(
        accounts,
        formattedPeriods,
        childAccountsMap,
        accountRowsMap,
      );

      // 5. Build Comprehensive Rolling Cash Flow Forecast Summary
      const initialCash =
        formattedPeriods.length > 0
          ? await this.analyticsQuery.getInitialCashBalanceForPeriod(
              userId,
              formattedPeriods[0].id,
              true,
            )
          : 0;

      const { cashFlowForecast, summary } = this.buildCashFlowForecast(
        rows,
        formattedPeriods,
        initialCash,
      );

      return {
        startPeriod: normalizedStartPeriod,
        monthsCount: formattedPeriods.length,
        fiscalYearId: 'rolling',
        fiscalYearName: `Presupuesto Continuo (${normalizedStartPeriod})`,
        periods: formattedPeriods,
        sections,
        cashFlowForecast,
        summary,
        rows,
        categoryTotals,
      };
    });
  }

  private indexBudgetItems(budgets: BudgetEnvelope[]): {
    itemMap: Map<string, BudgetItem>;
    accountSubRowsMap: Map<string, Map<string, SubRowMeta>>;
  } {
    const itemMap = new Map<string, BudgetItem>();
    const accountSubRowsMap = new Map<string, Map<string, SubRowMeta>>();

    for (const budget of budgets) {
      for (const item of budget.items) {
        const subRowIdKey = item.subRowId || '__default__';
        itemMap.set(`${budget.periodId}_${item.accountId}_${subRowIdKey}`, item);
        this.registerSubRowMeta(accountSubRowsMap, item);
      }
    }

    return { itemMap, accountSubRowsMap };
  }

  private registerSubRowMeta(
    accountSubRowsMap: Map<string, Map<string, SubRowMeta>>,
    item: BudgetItem,
  ): void {
    if (!item.subRowId) return;
    let subRowsMap = accountSubRowsMap.get(item.accountId);
    if (!subRowsMap) {
      subRowsMap = new Map();
      accountSubRowsMap.set(item.accountId, subRowsMap);
    }
    if (!subRowsMap.has(item.subRowId)) {
      subRowsMap.set(item.subRowId, {
        subRowLabel: item.subRowLabel || null,
        cashFlowDirection: item.cashFlowDirection || null,
        flowIntention: item.flowIntention || null,
      });
    }
  }

  private accumulateCategoryTotal(
    categoryTotals: Record<string, Record<string, number> & { total: number }>,
    accountType: string,
    periodId: string,
    val: number,
  ): void {
    if (!categoryTotals[accountType]) {
      categoryTotals[accountType] = { total: 0 };
    }
    if (!categoryTotals[accountType][periodId]) {
      categoryTotals[accountType][periodId] = 0;
    }
    categoryTotals[accountType][periodId] += val;
    categoryTotals[accountType].total += val;
  }

  private defaultCashFlowDirection(accountType: string): CashFlowDirection | null {
    if (accountType === 'INCOME') {
      return CashFlowDirection.INGRESO_EFECTIVO;
    }
    if (
      accountType === 'EXPENSE' ||
      accountType === 'ASSET' ||
      accountType === 'LIABILITY' ||
      accountType === 'EQUITY'
    ) {
      return CashFlowDirection.EGRESO_EFECTIVO;
    }
    return null;
  }

  private buildAccountRowsMap(
    accounts: BudgetAccountSummary[],
    formattedPeriods: BudgetMatrixPeriod[],
    itemMap: Map<string, BudgetItem>,
    accountSubRowsMap: Map<string, Map<string, SubRowMeta>>,
    parentAccountIdSet: Set<string>,
    categoryTotals: Record<string, Record<string, number> & { total: number }>,
  ): Map<string, BudgetMatrixRow[]> {
    const accountRowsMap = new Map<string, BudgetMatrixRow[]>();

    for (const account of accounts) {
      const isParent = parentAccountIdSet.has(account.id);
      const subRowsMap = accountSubRowsMap.get(account.id);

      const rows =
        subRowsMap && subRowsMap.size > 0
          ? this.buildAccountSubRows(
              account,
              subRowsMap,
              formattedPeriods,
              itemMap,
              isParent,
              categoryTotals,
            )
          : [
              this.buildSingleAccountRow(
                account,
                formattedPeriods,
                itemMap,
                isParent,
                categoryTotals,
              ),
            ];
      accountRowsMap.set(account.id, rows);
    }

    return accountRowsMap;
  }

  private buildAccountSubRows(
    account: BudgetAccountSummary,
    subRowsMap: Map<string, SubRowMeta>,
    formattedPeriods: BudgetMatrixPeriod[],
    itemMap: Map<string, BudgetItem>,
    isParent: boolean,
    categoryTotals: Record<string, Record<string, number> & { total: number }>,
  ): BudgetMatrixRow[] {
    const accountSubRows: BudgetMatrixRow[] = [];

    for (const [subRowId, subRowMeta] of subRowsMap.entries()) {
      const amounts: Record<string, number> = {};
      const flowIntentions: Record<string, FlowIntention | null> = {};
      let rowTotal = 0;

      for (const period of formattedPeriods) {
        const item = itemMap.get(`${period.id}_${account.id}_${subRowId}`);
        const val = item ? Number(item.amount) : 0;
        amounts[period.id] = val;
        flowIntentions[period.id] = item?.flowIntention || subRowMeta.flowIntention || null;
        rowTotal += val;

        if (!isParent) {
          this.accumulateCategoryTotal(categoryTotals, account.type, period.id, val);
        }
      }

      accountSubRows.push({
        accountId: account.id,
        accountCode: account.name.substring(0, 10),
        accountName: account.name,
        accountType: account.type,
        parentId: account.parentId || null,
        isParent,
        subRowId,
        subRowLabel: subRowMeta.subRowLabel,
        cashFlowDirection: subRowMeta.cashFlowDirection,
        amounts,
        flowIntentions,
        rowTotal,
      });
    }

    return accountSubRows;
  }

  private buildSingleAccountRow(
    account: BudgetAccountSummary,
    formattedPeriods: BudgetMatrixPeriod[],
    itemMap: Map<string, BudgetItem>,
    isParent: boolean,
    categoryTotals: Record<string, Record<string, number> & { total: number }>,
  ): BudgetMatrixRow {
    const amounts: Record<string, number> = {};
    const flowIntentions: Record<string, FlowIntention | null> = {};
    let rowTotal = 0;
    let rowCashFlowDirection: CashFlowDirection | null = null;

    for (const period of formattedPeriods) {
      const item = itemMap.get(`${period.id}_${account.id}___default__`);
      const val = item ? Number(item.amount) : 0;
      if (item?.cashFlowDirection && !rowCashFlowDirection) {
        rowCashFlowDirection = item.cashFlowDirection;
      }

      amounts[period.id] = val;
      flowIntentions[period.id] = item?.flowIntention || null;
      rowTotal += val;

      if (!isParent) {
        this.accumulateCategoryTotal(categoryTotals, account.type, period.id, val);
      }
    }

    return {
      accountId: account.id,
      accountCode: account.name.substring(0, 10),
      accountName: account.name,
      accountType: account.type,
      parentId: account.parentId || null,
      isParent,
      subRowId: null,
      subRowLabel: null,
      cashFlowDirection: rowCashFlowDirection ?? this.defaultCashFlowDirection(account.type),
      amounts,
      flowIntentions,
      rowTotal,
    };
  }

  private rollupParentAmounts(
    accounts: BudgetAccountSummary[],
    formattedPeriods: BudgetMatrixPeriod[],
    parentAccountIdSet: Set<string>,
    childAccountsMap: Map<string, string[]>,
    accountRowsMap: Map<string, BudgetMatrixRow[]>,
  ): void {
    const getDescendantLeafRows = (parentId: string): BudgetMatrixRow[] => {
      const directChildIds = childAccountsMap.get(parentId) || [];
      const leafRows: BudgetMatrixRow[] = [];
      for (const childId of directChildIds) {
        if (parentAccountIdSet.has(childId)) {
          leafRows.push(...getDescendantLeafRows(childId));
        } else {
          leafRows.push(...(accountRowsMap.get(childId) || []));
        }
      }
      return leafRows;
    };

    for (const account of accounts) {
      if (!parentAccountIdSet.has(account.id)) continue;
      const parentRows = accountRowsMap.get(account.id) || [];
      const descendantLeaves = getDescendantLeafRows(account.id);

      for (const parentRow of parentRows) {
        const parentAmounts: Record<string, number> = {};
        let parentRowTotal = 0;
        for (const period of formattedPeriods) {
          const periodSum = descendantLeaves.reduce(
            (sum, leaf) => sum + (leaf.amounts[period.id] || 0),
            0,
          );
          parentAmounts[period.id] = periodSum;
          parentRowTotal += periodSum;
        }
        parentRow.amounts = parentAmounts;
        parentRow.rowTotal = parentRowTotal;
      }
    }
  }

  private buildSections(
    accounts: BudgetAccountSummary[],
    formattedPeriods: BudgetMatrixPeriod[],
    childAccountsMap: Map<string, string[]>,
    accountRowsMap: Map<string, BudgetMatrixRow[]>,
  ): { rows: BudgetMatrixRow[]; sections: BudgetMatrixSection[] } {
    const buildHierarchicalRowsForType = (targetType: string): BudgetMatrixRow[] => {
      const typeAccounts = accounts.filter((a) => a.type === targetType);
      const addedAccountIds = new Set<string>();
      const result: BudgetMatrixRow[] = [];

      const addAccountAndChildren = (accId: string) => {
        if (addedAccountIds.has(accId)) return;
        addedAccountIds.add(accId);
        result.push(...(accountRowsMap.get(accId) || []));
        for (const cId of childAccountsMap.get(accId) || []) {
          addAccountAndChildren(cId);
        }
      };

      for (const root of typeAccounts.filter((a) => !a.parentId)) {
        addAccountAndChildren(root.id);
      }
      for (const acc of typeAccounts) {
        addAccountAndChildren(acc.id);
      }
      return result;
    };

    const buildSectionTotals = (
      sectionRows: BudgetMatrixRow[],
    ): Record<string, number> & { total: number } => {
      const totals: Record<string, number> & { total: number } = { total: 0 };
      const leafRows = sectionRows.filter((r) => !r.isParent);
      for (const period of formattedPeriods) {
        const periodTotal = leafRows.reduce((sum, r) => sum + (r.amounts[period.id] || 0), 0);
        totals[period.id] = periodTotal;
        totals.total += periodTotal;
      }
      return totals;
    };

    const ingresosRows = buildHierarchicalRowsForType('INCOME');
    const egresosRows = buildHierarchicalRowsForType('EXPENSE');
    const ahorroInversionesRows = buildHierarchicalRowsForType('ASSET');
    const deudasFinanciacionRows = buildHierarchicalRowsForType('LIABILITY');

    const rows = [
      ...ingresosRows,
      ...egresosRows,
      ...ahorroInversionesRows,
      ...deudasFinanciacionRows,
    ];

    const sections: BudgetMatrixSection[] = [
      {
        sectionKey: BudgetMatrixSectionKey.INGRESOS,
        sectionTitle: 'Ingresos',
        rows: ingresosRows,
        sectionTotals: buildSectionTotals(ingresosRows),
      },
      {
        sectionKey: BudgetMatrixSectionKey.EGRESOS,
        sectionTitle: 'Egresos',
        rows: egresosRows,
        sectionTotals: buildSectionTotals(egresosRows),
      },
      {
        sectionKey: BudgetMatrixSectionKey.AHORRO_INVERSIONES,
        sectionTitle: 'Ahorro e Inversiones',
        rows: ahorroInversionesRows,
        sectionTotals: buildSectionTotals(ahorroInversionesRows),
      },
      {
        sectionKey: BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
        sectionTitle: 'Deudas y Financiación',
        rows: deudasFinanciacionRows,
        sectionTotals: buildSectionTotals(deudasFinanciacionRows),
      },
    ];

    return { rows, sections };
  }

  private classifyLeafRowBucket(
    row: BudgetMatrixRow,
    periodId: string,
  ): 'inflows' | 'expenses' | 'savings' | 'debt' | null {
    if (
      row.accountType === 'INCOME' ||
      row.cashFlowDirection === CashFlowDirection.INGRESO_EFECTIVO
    ) {
      return 'inflows';
    }
    if (row.accountType === 'EXPENSE') {
      return 'expenses';
    }
    const intention = row.flowIntentions?.[periodId];
    if (
      row.accountType === 'ASSET' ||
      intention === FlowIntention.INVEST ||
      intention === FlowIntention.SAVE
    ) {
      return 'savings';
    }
    if (
      row.accountType === 'LIABILITY' ||
      row.accountType === 'EQUITY' ||
      intention === FlowIntention.PAY
    ) {
      return 'debt';
    }
    return null;
  }

  private buildCashFlowForecast(
    rows: BudgetMatrixRow[],
    formattedPeriods: BudgetMatrixPeriod[],
    initialCash: number,
  ): { cashFlowForecast: RollingCashFlowSummary; summary: BudgetMatrixSummary } {
    const allLeafRows = rows.filter((r) => !r.isParent);
    const totalInflows: Record<string, number> & { total: number } = { total: 0 };
    const operatingExpenses: Record<string, number> & { total: number } = { total: 0 };
    const operatingSurplus: Record<string, number> & { total: number } = { total: 0 };
    const investmentsAndSavings: Record<string, number> & { total: number } = { total: 0 };
    const debtFinancing: Record<string, number> & { total: number } = { total: 0 };
    const netCashFlow: Record<string, number> & { total: number } = { total: 0 };
    const openingCash: Record<string, number> = {};
    const closingCash: Record<string, number> = {};
    const shortfallAlerts: Record<string, { isNegative: boolean; shortfall: number }> = {};

    const totalOutflows: Record<string, number> & { total: number } = { total: 0 };
    const netMonthlyFlow: Record<string, number> & { total: number } = { total: 0 };
    const cumulativeNetFlow: Record<string, number> & { total: number } = { total: 0 };

    let runningCash = initialCash;

    for (const period of formattedPeriods) {
      const buckets = { inflows: 0, expenses: 0, savings: 0, debt: 0 };
      for (const r of allLeafRows) {
        const bucket = this.classifyLeafRowBucket(r, period.id);
        if (bucket) {
          buckets[bucket] += r.amounts[period.id] || 0;
        }
      }

      const surplus = buckets.inflows - buckets.expenses;
      const net = surplus - buckets.savings - buckets.debt;
      const closing = runningCash + net;
      const out = buckets.expenses + buckets.savings + buckets.debt;

      totalInflows[period.id] = buckets.inflows;
      totalInflows.total += buckets.inflows;
      operatingExpenses[period.id] = buckets.expenses;
      operatingExpenses.total += buckets.expenses;
      operatingSurplus[period.id] = surplus;
      operatingSurplus.total += surplus;
      investmentsAndSavings[period.id] = buckets.savings;
      investmentsAndSavings.total += buckets.savings;
      debtFinancing[period.id] = buckets.debt;
      debtFinancing.total += buckets.debt;
      netCashFlow[period.id] = net;
      netCashFlow.total += net;
      openingCash[period.id] = runningCash;
      closingCash[period.id] = closing;
      shortfallAlerts[period.id] = {
        isNegative: closing < 0,
        shortfall: closing < 0 ? Math.abs(closing) : 0,
      };

      totalOutflows[period.id] = out;
      totalOutflows.total += out;
      netMonthlyFlow[period.id] = net;
      cumulativeNetFlow[period.id] = closing;

      runningCash = closing;
    }

    netMonthlyFlow.total = netCashFlow.total;
    cumulativeNetFlow.total = runningCash;

    return {
      cashFlowForecast: {
        totalInflows,
        operatingExpenses,
        operatingSurplus,
        investmentsAndSavings,
        debtFinancing,
        netCashFlow,
        openingCash,
        closingCash,
        shortfallAlerts,
      },
      summary: { totalInflows, totalOutflows, netMonthlyFlow, cumulativeNetFlow },
    };
  }
}
