import { Injectable, Optional } from '@nestjs/common';
import {
  CashFlowAccountForecast,
  CashFlowMonthForecast,
  CashFlowStatementForecastReport,
  ForecastPeriodStatus,
  ScheduledCashFlowItem,
  VirtualContactSubRow,
} from '@sistema-contable/shared';
import { CommitmentCashFlowAdapter } from '../../../commitments/application/adapters/commitment-cash-flow.adapter';
import { CreditCardCashFlowAdapter } from '../../../credit-cards/application/adapters/credit-card-cash-flow.adapter';
import { LoanCashFlowAdapter } from '../../../loans/application/adapters/loan-cash-flow.adapter';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { resolveForecastPeriods } from '../helpers/forecast-periods.helper';
import {
  ReportAccountRecord,
  ReportBudgetItemRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
  ReportTransactionRecord,
} from '../ports/reports-query.port';

type ForecastPeriod = ReportPeriodRecord & { __isSynthetic?: boolean };
type TransactionEntry = ReportTransactionRecord['entries'][number];
type SettlementMeta = { categoryAccountId: string; controlAccountId: string; direction: string };

interface PeriodFlowMaps {
  execInflowMap: Map<string, number>;
  execOutflowMap: Map<string, number>;
  absorbedBudgetInflowMap: Map<string, number>;
  absorbedBudgetOutflowMap: Map<string, number>;
  realCashNetFlow: number;
  usedTransactionCashPath: boolean;
}

interface PeriodPlanMaps {
  budgetInflowMap: Map<string, number>;
  budgetOutflowMap: Map<string, number>;
  commitInflowMap: Map<string, number>;
  commitOutflowMap: Map<string, number>;
}

function addToMap(map: Map<string, number>, key: string, delta: number): void {
  map.set(key, (map.get(key) || 0) + delta);
}

function resolvePeriodStatus(
  periodStartStr: string,
  periodEndStr: string,
  todayStr: string,
): ForecastPeriodStatus {
  if (periodEndStr < todayStr) return 'REAL';
  if (periodStartStr <= todayStr) return 'ACTUAL';
  return 'PROYECTADO';
}

function buildContactBreakdownsByAccount(
  scheduledItems: ScheduledCashFlowItem[],
  accountById: Map<string, ReportAccountRecord>,
  periods: ForecastPeriod[],
): Map<string, Map<string, VirtualContactSubRow>> {
  const result = new Map<string, Map<string, VirtualContactSubRow>>();
  for (const item of scheduledItems) {
    const displayAccId = item.controlAccountId || item.categoryAccountId;
    const targetAcc = accountById.get(displayAccId);
    if (
      !targetAcc ||
      (targetAcc.systemRole !== 'ACCOUNTS_RECEIVABLE' &&
        targetAcc.systemRole !== 'ACCOUNTS_PAYABLE')
    ) {
      continue;
    }
    const matchingPeriod = periods.find(
      (p) => item.dueDate >= String(p.startDate) && item.dueDate <= String(p.endDate),
    );
    if (!matchingPeriod || !item.contactId) continue;

    let contactMap = result.get(targetAcc.id);
    if (!contactMap) {
      contactMap = new Map<string, VirtualContactSubRow>();
      result.set(targetAcc.id, contactMap);
    }
    let subRow = contactMap.get(item.contactId);
    if (!subRow) {
      subRow = {
        contactId: item.contactId,
        contactName: item.contactName || 'Contacto',
        amount: 0,
        valuesByPeriod: {},
      };
      contactMap.set(item.contactId, subRow);
    }
    subRow.amount = Number((subRow.amount + item.amount).toFixed(4));
    const valuesByPeriod = subRow.valuesByPeriod ?? {};
    valuesByPeriod[matchingPeriod.id] = Number(
      ((valuesByPeriod[matchingPeriod.id] || 0) + item.amount).toFixed(4),
    );
    subRow.valuesByPeriod = valuesByPeriod;
  }
  return result;
}

function isBalanceSheetBudgetInflow(item: ReportBudgetItemRecord, amount: number): boolean {
  if (item.cashFlowDirection === 'EGRESO_EFECTIVO') return false;
  if (item.cashFlowDirection === 'INGRESO_EFECTIVO') return true;
  if (item.account?.type === 'ASSET') {
    if (item.flowIntention === 'INVEST' || item.flowIntention === 'SAVE') return false;
    return item.flowIntention === 'DIVEST' ? true : amount >= 0;
  }
  if (item.flowIntention === 'PAY') return false;
  return item.flowIntention === 'RECEIVE' ? true : amount >= 0;
}

function isBudgetItemInflow(item: ReportBudgetItemRecord, amount: number): boolean {
  const accountType = item.account?.type;
  if (accountType === 'INCOME') {
    return item.cashFlowDirection !== 'EGRESO_EFECTIVO';
  }
  if (accountType === 'EXPENSE') {
    return item.cashFlowDirection === 'INGRESO_EFECTIVO';
  }
  if (accountType === 'ASSET' || accountType === 'LIABILITY' || accountType === 'EQUITY') {
    return isBalanceSheetBudgetInflow(item, amount);
  }
  return true;
}

function absorbNonCashCardPurchase(
  entries: TransactionEntry[],
  cardEntry: TransactionEntry,
  accountById: Map<string, ReportAccountRecord>,
  absorbedBudgetOutflowMap: Map<string, number>,
): void {
  for (const counterpart of entries) {
    if (counterpart === cardEntry) continue;
    const counterAcc = counterpart.account || accountById.get(counterpart.accountId);
    if (!counterAcc || counterAcc.controlType === 'CREDIT_CARD') continue;
    const isEligible =
      counterAcc.type === 'EXPENSE' || (counterAcc.type === 'ASSET' && !counterAcc.isCashOrBank);
    if (!isEligible) continue;

    const amtBase = Number(counterpart.amountBase || 0);
    if (cardEntry.entryType === 'CREDIT' && counterpart.entryType === 'DEBIT') {
      addToMap(absorbedBudgetOutflowMap, counterAcc.id, amtBase);
    } else if (cardEntry.entryType === 'DEBIT' && counterpart.entryType === 'CREDIT') {
      addToMap(absorbedBudgetOutflowMap, counterAcc.id, -amtBase);
    }
  }
}

function recordSettlementAbsorption(
  entry: TransactionEntry,
  settlementMeta: SettlementMeta | undefined,
  amt: number,
  absorbedBudgetInflowMap: Map<string, number>,
  absorbedBudgetOutflowMap: Map<string, number>,
): void {
  if (
    !settlementMeta ||
    entry.accountId !== settlementMeta.controlAccountId ||
    settlementMeta.categoryAccountId === settlementMeta.controlAccountId
  ) {
    return;
  }
  const target =
    settlementMeta.direction === 'INFLOW' ? absorbedBudgetInflowMap : absorbedBudgetOutflowMap;
  addToMap(target, settlementMeta.categoryAccountId, amt);
}

function recordCashCounterpartEntry(
  targetAcc: Pick<ReportAccountRecord, 'type'>,
  entry: TransactionEntry,
  amt: number,
  rawMaps: {
    rawIncomeIn: Map<string, number>;
    rawIncomeOut: Map<string, number>;
    rawExpenseIn: Map<string, number>;
    rawExpenseOut: Map<string, number>;
    execInflowMap: Map<string, number>;
    execOutflowMap: Map<string, number>;
  },
): void {
  const isInflow = entry.entryType === 'CREDIT';
  if (targetAcc.type === 'INCOME') {
    addToMap(isInflow ? rawMaps.rawIncomeIn : rawMaps.rawIncomeOut, entry.accountId, amt);
  } else if (targetAcc.type === 'EXPENSE') {
    addToMap(isInflow ? rawMaps.rawExpenseIn : rawMaps.rawExpenseOut, entry.accountId, amt);
  } else {
    addToMap(isInflow ? rawMaps.execInflowMap : rawMaps.execOutflowMap, entry.accountId, amt);
  }
}

function processCashTransactionEntries(
  entries: TransactionEntry[],
  settlementMeta: SettlementMeta | undefined,
  accountById: Map<string, ReportAccountRecord>,
  execMaps: PeriodFlowMaps,
  rawMaps: {
    rawIncomeIn: Map<string, number>;
    rawIncomeOut: Map<string, number>;
    rawExpenseIn: Map<string, number>;
    rawExpenseOut: Map<string, number>;
    execInflowMap: Map<string, number>;
    execOutflowMap: Map<string, number>;
  },
): void {
  for (const entry of entries) {
    const entryAcc = entry.account || accountById.get(entry.accountId);
    if (!entryAcc) continue;
    const amt = Number(entry.amountBase || 0);
    if (entryAcc.isCashOrBank) {
      execMaps.realCashNetFlow += entry.entryType === 'DEBIT' ? amt : -amt;
      continue;
    }
    recordSettlementAbsorption(
      entry,
      settlementMeta,
      amt,
      execMaps.absorbedBudgetInflowMap,
      execMaps.absorbedBudgetOutflowMap,
    );
    const targetAcc = accountById.get(entry.accountId) || entryAcc;
    if (targetAcc.type === 'EQUITY') continue;
    recordCashCounterpartEntry(targetAcc, entry, amt, rawMaps);
  }
}

function netRawIncomeAndExpenseMaps(
  rawIncomeIn: Map<string, number>,
  rawIncomeOut: Map<string, number>,
  rawExpenseIn: Map<string, number>,
  rawExpenseOut: Map<string, number>,
  execInflowMap: Map<string, number>,
  execOutflowMap: Map<string, number>,
): void {
  for (const accId of new Set([...rawIncomeIn.keys(), ...rawIncomeOut.keys()])) {
    const net = (rawIncomeIn.get(accId) || 0) - (rawIncomeOut.get(accId) || 0);
    if (net >= 0) execInflowMap.set(accId, net);
    else execOutflowMap.set(accId, Math.abs(net));
  }
  for (const accId of new Set([...rawExpenseIn.keys(), ...rawExpenseOut.keys()])) {
    const net = (rawExpenseOut.get(accId) || 0) - (rawExpenseIn.get(accId) || 0);
    if (net >= 0) execOutflowMap.set(accId, net);
    else execInflowMap.set(accId, Math.abs(net));
  }
}

function applyBalanceRowToExecutedMaps(
  bal: {
    account?: Pick<ReportAccountRecord, 'id' | 'type' | 'isCashOrBank'> | null;
    totalCredits?: number | null;
    totalDebits?: number | null;
  },
  execInflowMap: Map<string, number>,
  execOutflowMap: Map<string, number>,
): number {
  if (!bal?.account) return 0;
  const credits = Number(bal.totalCredits || 0);
  const debits = Number(bal.totalDebits || 0);
  if (bal.account.isCashOrBank) {
    return debits - credits;
  }

  const accId = bal.account.id;
  if (bal.account.type === 'INCOME') {
    const net = credits - debits;
    if (net >= 0) addToMap(execInflowMap, accId, net);
    else addToMap(execOutflowMap, accId, Math.abs(net));
  } else if (bal.account.type === 'EXPENSE') {
    const net = debits - credits;
    if (net >= 0) addToMap(execOutflowMap, accId, net);
    else addToMap(execInflowMap, accId, Math.abs(net));
  } else if (bal.account.type === 'ASSET' || bal.account.type === 'LIABILITY') {
    const change = credits - debits;
    if (change > 0) addToMap(execInflowMap, accId, change);
    else if (change < 0) addToMap(execOutflowMap, accId, Math.abs(change));
  }
  return 0;
}

function applyScheduledItemsToPeriodMaps(
  scheduledItems: ScheduledCashFlowItem[],
  periodStartStr: string,
  periodEndStr: string,
  planMaps: PeriodPlanMaps,
  absorbedBudgetInflowMap: Map<string, number>,
  absorbedBudgetOutflowMap: Map<string, number>,
): void {
  for (const item of scheduledItems) {
    if (item.dueDate < periodStartStr || item.dueDate > periodEndStr) continue;
    const displayAccId = item.controlAccountId || item.categoryAccountId;
    const isInflow = item.direction === 'INFLOW';
    addToMap(
      isInflow ? planMaps.commitInflowMap : planMaps.commitOutflowMap,
      displayAccId,
      item.amount,
    );
    if (item.categoryAccountId && item.categoryAccountId !== displayAccId) {
      addToMap(
        isInflow ? absorbedBudgetInflowMap : absorbedBudgetOutflowMap,
        item.categoryAccountId,
        item.amount,
      );
    }
  }
}

function resolveCombinedFlow(
  periodStatus: ForecastPeriodStatus,
  budIn: number,
  budOut: number,
  execIn: number,
  execOut: number,
  comIn: number,
  comOut: number,
): { finalInflow: number; finalOutflow: number } {
  if (periodStatus === 'REAL') {
    return { finalInflow: execIn, finalOutflow: execOut };
  }
  if (periodStatus === 'ACTUAL') {
    return {
      finalInflow: Math.max(budIn, execIn + comIn),
      finalOutflow: Math.max(budOut, execOut + comOut),
    };
  }
  return {
    finalInflow: Math.max(budIn, comIn),
    finalOutflow: Math.max(budOut, comOut),
  };
}

function combineAccountsForPeriod(
  periodId: string,
  periodStatus: ForecastPeriodStatus,
  accountsMap: Map<string, CashFlowAccountForecast>,
  execMaps: PeriodFlowMaps,
  planMaps: PeriodPlanMaps,
): {
  ingresosOperativos: number;
  egresosOperativos: number;
  entradasActivoPasivo: number;
  salidasActivoPasivo: number;
} {
  let ingresosOperativos = 0;
  let egresosOperativos = 0;
  let entradasActivoPasivo = 0;
  let salidasActivoPasivo = 0;

  for (const accForecast of accountsMap.values()) {
    const accId = accForecast.accountId;
    const budIn = Math.max(
      0,
      (planMaps.budgetInflowMap.get(accId) || 0) -
        Math.max(0, execMaps.absorbedBudgetInflowMap.get(accId) || 0),
    );
    const budOut = Math.max(
      0,
      (planMaps.budgetOutflowMap.get(accId) || 0) -
        Math.max(0, execMaps.absorbedBudgetOutflowMap.get(accId) || 0),
    );
    const { finalInflow, finalOutflow } = resolveCombinedFlow(
      periodStatus,
      budIn,
      budOut,
      execMaps.execInflowMap.get(accId) || 0,
      execMaps.execOutflowMap.get(accId) || 0,
      planMaps.commitInflowMap.get(accId) || 0,
      planMaps.commitOutflowMap.get(accId) || 0,
    );

    accForecast.inflowValues[periodId] = Number(finalInflow.toFixed(4));
    accForecast.outflowValues[periodId] = Number(finalOutflow.toFixed(4));

    if (accForecast.accountType === 'EXPENSE') {
      accForecast.values[periodId] = Number((finalOutflow - finalInflow).toFixed(4));
      egresosOperativos += finalOutflow;
      ingresosOperativos += finalInflow;
    } else if (accForecast.accountType === 'INCOME') {
      accForecast.values[periodId] = Number((finalInflow - finalOutflow).toFixed(4));
      ingresosOperativos += finalInflow;
      egresosOperativos += finalOutflow;
    } else {
      accForecast.values[periodId] = Number((finalInflow - finalOutflow).toFixed(4));
      entradasActivoPasivo += finalInflow;
      salidasActivoPasivo += finalOutflow;
    }
  }

  for (const accForecast of accountsMap.values()) {
    if (accForecast.values[periodId] === undefined) {
      accForecast.values[periodId] = 0;
      accForecast.inflowValues[periodId] = 0;
      accForecast.outflowValues[periodId] = 0;
    }
  }

  return { ingresosOperativos, egresosOperativos, entradasActivoPasivo, salidasActivoPasivo };
}

function attachBreakdownsAndFilterVisible(
  accountsMap: Map<string, CashFlowAccountForecast>,
  contactBreakdownsByAccount: Map<string, Map<string, VirtualContactSubRow>>,
): CashFlowAccountForecast[] {
  for (const [accId, contactMap] of contactBreakdownsByAccount.entries()) {
    const forecastAcc = accountsMap.get(accId);
    if (forecastAcc) {
      forecastAcc.contactBreakdown = Array.from(contactMap.values()).sort(
        (a, b) => b.amount - a.amount,
      );
    }
  }

  const allForecastAccounts = Array.from(accountsMap.values());
  const nonZeroSet = new Set<string>();
  for (const acc of allForecastAccounts) {
    const hasActivity = Object.keys(acc.values).some(
      (pid) =>
        Math.abs(acc.values[pid] || 0) > 0.0001 ||
        Math.abs(acc.inflowValues[pid] || 0) > 0.0001 ||
        Math.abs(acc.outflowValues[pid] || 0) > 0.0001,
    );
    if (!hasActivity) continue;
    let curr: CashFlowAccountForecast | undefined = acc;
    while (curr) {
      nonZeroSet.add(curr.accountId);
      curr = curr.parentId ? accountsMap.get(curr.parentId) : undefined;
    }
  }
  return allForecastAccounts.filter((acc) => nonZeroSet.has(acc.accountId));
}

function ensureAccountInForecastMap(
  accountsMap: Map<string, CashFlowAccountForecast>,
  acc: Pick<ReportAccountRecord, 'id' | 'name' | 'type' | 'systemRole' | 'parentId'>,
): void {
  if (accountsMap.has(acc.id)) return;
  accountsMap.set(acc.id, {
    accountId: acc.id,
    accountName: acc.name,
    accountType: acc.type,
    systemRole: acc.systemRole ?? null,
    parentId: acc.parentId || null,
    values: {},
    inflowValues: {},
    outflowValues: {},
  });
}

@Injectable()
export class CashFlowStatementForecastUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly reportsQuery: ReportsQueryPort,
    @Optional()
    private readonly commitmentCashFlowAdapter?: CommitmentCashFlowAdapter,
    @Optional()
    private readonly loanCashFlowAdapter?: LoanCashFlowAdapter,
    @Optional()
    private readonly creditCardCashFlowAdapter?: CreditCardCashFlowAdapter,
  ) {}

  async execute(
    userId: string,
    fiscalYearId?: string,
    rolling: boolean = true,
    currentDate?: Date,
    monthsCount: number = 12,
  ): Promise<CashFlowStatementForecastReport> {
    return this.txManager.runInTransaction(async () => {
      const { periods, fiscalYearName, todayStr } = await resolveForecastPeriods(
        this.reportsQuery,
        {
          userId,
          fiscalYearId,
          rolling,
          currentDate,
          monthsCount,
          readOnlyCalendarPeriods: true,
        },
      );

      const accountsList = (await this.reportsQuery.findUserAccounts(userId)) || [];
      const liquidAccounts = accountsList.filter((acc) => acc.isCashOrBank);
      const accountById = new Map(accountsList.map((acc) => [acc.id, acc]));
      const accountsMap = new Map<string, CashFlowAccountForecast>();
      for (const acc of accountsList) {
        if (acc.type !== 'EQUITY' && !(acc.type === 'ASSET' && acc.isCashOrBank)) {
          ensureAccountInForecastMap(accountsMap, acc);
        }
      }

      const scheduledItems = await this.loadAllScheduledItems(userId, periods, todayStr);
      const contactBreakdownsByAccount = buildContactBreakdownsByAccount(
        scheduledItems,
        accountById,
        periods,
      );

      const months: CashFlowMonthForecast[] = [];
      let runningCash = 0;

      for (let i = 0; i < periods.length; i++) {
        const period = periods[i];
        const periodStartStr = String(period.startDate);
        const periodEndStr = String(period.endDate);
        const periodStatus = resolvePeriodStatus(periodStartStr, periodEndStr, todayStr);
        const initialCash =
          i === 0 ? await this.loadInitialOpeningCash(userId, period, liquidAccounts) : runningCash;

        const execMaps = await this.computeExecutedForPeriod(
          userId,
          period,
          periodStatus,
          accountById,
        );
        const planMaps = await this.computePlanForPeriod(
          userId,
          period,
          periodStatus,
          scheduledItems,
          accountsMap,
          execMaps,
        );
        const totals = combineAccountsForPeriod(
          period.id,
          periodStatus,
          accountsMap,
          execMaps,
          planMaps,
        );

        const netFlow =
          periodStatus === 'REAL' &&
          (execMaps.usedTransactionCashPath || execMaps.realCashNetFlow !== 0)
            ? execMaps.realCashNetFlow
            : totals.ingresosOperativos +
              totals.entradasActivoPasivo -
              totals.egresosOperativos -
              totals.salidasActivoPasivo;

        const finalCash = initialCash + netFlow;
        runningCash = finalCash;

        months.push({
          periodId: period.id,
          periodName: period.name,
          status: period.status,
          initialCash,
          ingresosOperativos: totals.ingresosOperativos,
          entradasActivoPasivo: totals.entradasActivoPasivo,
          totalEntradas: totals.ingresosOperativos + totals.entradasActivoPasivo,
          egresosOperativos: totals.egresosOperativos,
          salidasActivoPasivo: totals.salidasActivoPasivo,
          totalSalidas: totals.egresosOperativos + totals.salidasActivoPasivo,
          netFlow,
          finalCash,
          isReal: periodStatus === 'REAL',
          isCurrent: periodStatus === 'ACTUAL',
          periodStatus,
        });
      }

      return {
        fiscalYearName,
        periodRange: fiscalYearName,
        months,
        accounts: attachBreakdownsAndFilterVisible(accountsMap, contactBreakdownsByAccount),
      };
    });
  }

  private async loadAllScheduledItems(
    userId: string,
    periods: ForecastPeriod[],
    todayStr: string,
  ): Promise<ScheduledCashFlowItem[]> {
    if (periods.length === 0) return [];
    const startDate = String(periods[0].startDate);
    const endDate = String(periods[periods.length - 1].endDate);

    const [commitmentItems, loanItems, creditCardItems] = await Promise.all([
      this.commitmentCashFlowAdapter
        ? this.commitmentCashFlowAdapter.getScheduledCashFlowItems(userId, startDate, endDate)
        : [],
      this.loanCashFlowAdapter
        ? this.loanCashFlowAdapter.getScheduledCashFlowItems(userId, startDate, endDate)
        : [],
      this.creditCardCashFlowAdapter
        ? this.creditCardCashFlowAdapter.getScheduledCashFlowItems(
            userId,
            startDate,
            endDate,
            todayStr,
          )
        : [],
    ]);

    return [...(commitmentItems || []), ...(loanItems || []), ...(creditCardItems || [])];
  }

  private async loadInitialOpeningCash(
    userId: string,
    period: ForecastPeriod,
    liquidAccounts: ReportAccountRecord[],
  ): Promise<number> {
    if (liquidAccounts.length === 0) return 0;

    const liquidAccountIds = new Set(liquidAccounts.map((acc) => acc.id));
    const explicitOpeningByAccountId = new Map<string, number>();

    if (!period.__isSynthetic) {
      const firstBalances =
        (await this.reportsQuery.findAccountPeriodBalancesWithAccounts(period.id, true)) || [];
      for (const bal of firstBalances) {
        if (bal && liquidAccountIds.has(bal.accountId)) {
          explicitOpeningByAccountId.set(bal.accountId, Number(bal.openingBalance || 0));
        }
      }
    }

    const missingAccountIds = liquidAccounts
      .map((acc) => acc.id)
      .filter((id) => !explicitOpeningByAccountId.has(id));

    const fallbackClosingByAccountId = new Map<string, number>();
    if (missingAccountIds.length > 0) {
      const fallbackRows =
        (await this.reportsQuery.findLatestCashClosingBalancesBeforeDate(
          userId,
          String(period.startDate),
          missingAccountIds,
        )) || [];
      for (const row of fallbackRows) {
        if (row && liquidAccountIds.has(row.accountId)) {
          fallbackClosingByAccountId.set(row.accountId, Number(row.closingBalance || 0));
        }
      }
    }

    return liquidAccounts.reduce((sum, acc) => {
      const explicitOpening = explicitOpeningByAccountId.get(acc.id);
      const resolvedBalance =
        explicitOpening !== undefined
          ? explicitOpening
          : (fallbackClosingByAccountId.get(acc.id) ?? 0);
      return sum + resolvedBalance;
    }, 0);
  }

  private async computeExecutedForPeriod(
    userId: string,
    period: ForecastPeriod,
    periodStatus: ForecastPeriodStatus,
    accountById: Map<string, ReportAccountRecord>,
  ): Promise<PeriodFlowMaps> {
    const execMaps: PeriodFlowMaps = {
      execInflowMap: new Map(),
      execOutflowMap: new Map(),
      absorbedBudgetInflowMap: new Map(),
      absorbedBudgetOutflowMap: new Map(),
      realCashNetFlow: 0,
      usedTransactionCashPath: false,
    };
    if (periodStatus === 'PROYECTADO') return execMaps;

    const periodTxs =
      (await this.reportsQuery.findTransactionsWithEntriesInRange(
        userId,
        String(period.startDate),
        String(period.endDate),
      )) || [];

    if (periodTxs.length > 0) {
      execMaps.usedTransactionCashPath = true;
      await this.populateExecutedFromTransactions(
        userId,
        periodStatus,
        periodTxs,
        accountById,
        execMaps,
      );
      return execMaps;
    }

    if (!period.__isSynthetic) {
      const balances =
        (await this.reportsQuery.findAccountPeriodBalancesWithAccounts(period.id)) || [];
      for (const bal of balances) {
        execMaps.realCashNetFlow += applyBalanceRowToExecutedMaps(
          bal,
          execMaps.execInflowMap,
          execMaps.execOutflowMap,
        );
      }
    }
    return execMaps;
  }

  private async loadSettlementCategoryMap(
    periodTxs: ReportTransactionRecord[],
  ): Promise<Map<string, SettlementMeta>> {
    const txIds = Array.from(
      new Set(periodTxs.map((t) => t.id).filter((id): id is string => Boolean(id))),
    );
    const settlements =
      txIds.length > 0
        ? (await this.reportsQuery.findSettlementCategoryMetaByTransactionIds(txIds)) || []
        : [];
    const map = new Map<string, SettlementMeta>();
    for (const s of settlements) {
      if (s.categoryAccountId && s.controlAccountId) {
        map.set(s.transactionId, {
          categoryAccountId: s.categoryAccountId,
          controlAccountId: s.controlAccountId,
          direction: s.direction,
        });
      }
    }
    return map;
  }

  private async populateExecutedFromTransactions(
    userId: string,
    periodStatus: ForecastPeriodStatus,
    periodTxs: ReportTransactionRecord[],
    accountById: Map<string, ReportAccountRecord>,
    execMaps: PeriodFlowMaps,
  ): Promise<void> {
    const settlementCategoryMap = await this.loadSettlementCategoryMap(periodTxs);
    const rawIncomeIn = new Map<string, number>();
    const rawIncomeOut = new Map<string, number>();
    const rawExpenseIn = new Map<string, number>();
    const rawExpenseOut = new Map<string, number>();
    let excludedCardStructuralTxIds: Set<string> | null = null;

    for (const tx of periodTxs) {
      const entries = Array.isArray(tx.entries) ? tx.entries : [];
      const touchesCash = entries.some(
        (e) => e.account?.isCashOrBank || accountById.get(e.accountId)?.isCashOrBank,
      );
      if (!touchesCash) {
        if (periodStatus === 'ACTUAL') {
          excludedCardStructuralTxIds = await this.maybeAbsorbNonCashCardTx(
            userId,
            tx,
            entries,
            accountById,
            execMaps.absorbedBudgetOutflowMap,
            excludedCardStructuralTxIds,
          );
        }
        continue;
      }

      processCashTransactionEntries(
        entries,
        settlementCategoryMap.get(tx.id),
        accountById,
        execMaps,
        {
          rawIncomeIn,
          rawIncomeOut,
          rawExpenseIn,
          rawExpenseOut,
          execInflowMap: execMaps.execInflowMap,
          execOutflowMap: execMaps.execOutflowMap,
        },
      );
    }

    netRawIncomeAndExpenseMaps(
      rawIncomeIn,
      rawIncomeOut,
      rawExpenseIn,
      rawExpenseOut,
      execMaps.execInflowMap,
      execMaps.execOutflowMap,
    );
  }

  private async maybeAbsorbNonCashCardTx(
    userId: string,
    tx: ReportTransactionRecord,
    entries: TransactionEntry[],
    accountById: Map<string, ReportAccountRecord>,
    absorbedBudgetOutflowMap: Map<string, number>,
    cachedExcludedIds: Set<string> | null,
  ): Promise<Set<string> | null> {
    const cardEntry = entries.find((e) => {
      const acc = e.account || accountById.get(e.accountId);
      return acc?.controlType === 'CREDIT_CARD';
    });
    if (!cardEntry) return cachedExcludedIds;

    const excludedIds =
      cachedExcludedIds ?? (await this.reportsQuery.findExcludedCardStructuralTxIds(userId));
    if (!excludedIds.has(tx.id)) {
      absorbNonCashCardPurchase(entries, cardEntry, accountById, absorbedBudgetOutflowMap);
    }
    return excludedIds;
  }

  private async computePlanForPeriod(
    userId: string,
    period: ForecastPeriod,
    periodStatus: ForecastPeriodStatus,
    scheduledItems: ScheduledCashFlowItem[],
    accountsMap: Map<string, CashFlowAccountForecast>,
    execMaps: PeriodFlowMaps,
  ): Promise<PeriodPlanMaps> {
    const planMaps: PeriodPlanMaps = {
      budgetInflowMap: new Map(),
      budgetOutflowMap: new Map(),
      commitInflowMap: new Map(),
      commitOutflowMap: new Map(),
    };
    if (periodStatus === 'REAL') return planMaps;

    const budgetItems = period.__isSynthetic
      ? []
      : (await this.reportsQuery.findBudgetItemsForPeriod(userId, period.id)) || [];

    for (const item of budgetItems) {
      if (!item.account) continue;
      const accId = item.accountId || item.account.id;
      const amount = Number(item.amount || 0);
      const isInflow = isBudgetItemInflow(item, amount);
      ensureAccountInForecastMap(accountsMap, { ...item.account, id: accId });
      addToMap(
        isInflow ? planMaps.budgetInflowMap : planMaps.budgetOutflowMap,
        accId,
        Math.abs(amount),
      );
    }

    applyScheduledItemsToPeriodMaps(
      scheduledItems,
      String(period.startDate),
      String(period.endDate),
      planMaps,
      execMaps.absorbedBudgetInflowMap,
      execMaps.absorbedBudgetOutflowMap,
    );
    return planMaps;
  }
}
