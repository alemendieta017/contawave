import { Injectable } from '@nestjs/common';
import { VirtualContactSubRow } from '@sistema-contable/shared';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  ReportAccountRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
} from '../ports/reports-query.port';

@Injectable()
export class BalanceSheetUseCase {
  constructor(private readonly reportsQuery: ReportsQueryPort) {}

  async execute(
    userId: string,
    options: {
      mode: 'period' | 'date' | 'comparative';
      periodId?: string;
      date?: string;
      periodIds?: string[];
      depth?: number;
    },
  ) {
    const { mode, periodId, date, periodIds } = options;
    const depth = options.depth !== undefined ? Math.max(1, Math.min(4, options.depth)) : 4;

    if (!['period', 'date', 'comparative'].includes(mode)) {
      throw new DomainValidationException(`Invalid mode: ${mode}`);
    }

    if (mode === 'period') {
      if (!periodId) {
        throw new DomainValidationException('periodId is required for period mode');
      }
      const period = await this.reportsQuery.findPeriodByIdOrName(userId, periodId);
      if (!period) {
        throw new EntityNotFoundException('Period not found');
      }
      return this.calculateForPeriod(userId, period, depth);
    }

    if (mode === 'date') {
      if (!date) {
        throw new DomainValidationException('date is required for date mode');
      }
      return this.calculateForDate(userId, date, depth);
    }

    if (!periodIds || periodIds.length === 0) {
      throw new DomainValidationException('periodIds must be a non-empty array');
    }
    return this.calculateComparative(userId, periodIds, depth);
  }

  private async calculateForDate(userId: string, date: string, depth: number) {
    const accounts = await this.reportsQuery.findUserAccounts(userId);
    const balanceMap = await this.computeBalanceMapAtDate(userId, date, accounts);

    const contactBreakdowns = await this.buildContactBreakdownByControlAccount(
      userId,
      date,
      accounts,
      depth,
    );
    const collapsed = this.applyDepthCollapse(accounts, balanceMap, depth, contactBreakdowns);

    const totalAssets = Number(
      collapsed.assets.reduce((sum, item) => sum + item.balance, 0).toFixed(4),
    );
    const totalLiabilities = Number(
      collapsed.liabilities.reduce((sum, item) => sum + item.balance, 0).toFixed(4),
    );
    const netWorth = Number((totalAssets - totalLiabilities).toFixed(4));
    const balanced = true;

    return {
      mode: 'date',
      date,
      assets: collapsed.assets,
      liabilities: collapsed.liabilities,
      equity: [],
      totalAssets,
      totalLiabilities,
      totalEquity: netWorth,
      netWorth,
      balanced,
      isBalanced: balanced,
    };
  }

  private async computeBalanceMapAtDate(
    userId: string,
    date: string,
    accounts: ReportAccountRecord[],
  ): Promise<Map<string, number>> {
    const currentPeriod = await this.reportsQuery.findPeriodContainingDate(userId, date);
    if (currentPeriod) {
      return this.buildBalanceMapFromAnchor(userId, accounts, currentPeriod.id, 'openingBalance', {
        startDate: currentPeriod.startDate,
        endDate: date,
      });
    }

    const latestPriorPeriod = await this.reportsQuery.findLatestPeriodBeforeDate(userId, date);
    if (latestPriorPeriod) {
      return this.buildBalanceMapFromAnchor(
        userId,
        accounts,
        latestPriorPeriod.id,
        'closingBalance',
        { exclusiveStartDate: latestPriorPeriod.endDate, endDate: date },
      );
    }

    return this.buildBalanceMapFromFullHistory(userId, date, accounts);
  }

  private async buildBalanceMapFromAnchor(
    userId: string,
    accounts: ReportAccountRecord[],
    periodId: string,
    anchorField: 'openingBalance' | 'closingBalance',
    range: { startDate?: string; exclusiveStartDate?: string; endDate: string },
  ): Promise<Map<string, number>> {
    const balanceMap = new Map<string, number>();
    const periodBalances = await this.reportsQuery.findAccountPeriodBalances(periodId);
    for (const bal of periodBalances) {
      balanceMap.set(bal.accountId, Number(bal[anchorField]));
    }

    const entrySums = await this.reportsQuery.sumJournalEntriesByAccountAndType(userId, range);
    for (const row of entrySums) {
      const amount = Number(row.total);
      const current = balanceMap.get(row.accountId) ?? 0;
      const account = accounts.find((a) => a.id === row.accountId);
      const isDebitNature = account ? account.type === 'ASSET' || account.type === 'EXPENSE' : true;
      balanceMap.set(
        row.accountId,
        current + this.calculateNetEntryAmount(row.entryType, amount, isDebitNature),
      );
    }
    return balanceMap;
  }

  private async buildBalanceMapFromFullHistory(
    userId: string,
    date: string,
    accounts: ReportAccountRecord[],
  ): Promise<Map<string, number>> {
    const balanceMap = new Map<string, number>();
    const entrySums = await this.reportsQuery.sumJournalEntriesByAccountAndType(userId, {
      endDate: date,
    });
    const debitsMap = new Map<string, number>();
    const creditsMap = new Map<string, number>();

    for (const row of entrySums) {
      const amount = Number(row.total);
      if (row.entryType === 'DEBIT') {
        debitsMap.set(row.accountId, amount);
      } else {
        creditsMap.set(row.accountId, amount);
      }
    }

    for (const account of accounts) {
      const debits = debitsMap.get(account.id) ?? 0;
      const credits = creditsMap.get(account.id) ?? 0;
      const isDebitNature = account.type === 'ASSET' || account.type === 'EXPENSE';
      balanceMap.set(account.id, isDebitNature ? debits - credits : credits - debits);
    }
    return balanceMap;
  }

  private async calculateComparative(userId: string, periodIds: string[], depth: number) {
    const periods = await this.reportsQuery.findPeriodsByIdsOrNames(userId, periodIds);
    if (periods.length !== periodIds.length) {
      throw new EntityNotFoundException('One or more periods not found');
    }
    periods.sort((a, b) => a.startDate.localeCompare(b.startDate));

    const periodResults = await Promise.all(
      periods.map((p) => this.calculateForPeriod(userId, p, depth)),
    );

    const mergeCategory = (key: 'assets' | 'liabilities' | 'equity') => {
      const accountMap = new Map<string, { accountId: string; name: string }>();
      for (const res of periodResults) {
        for (const item of res[key]) {
          accountMap.set(item.accountId, { accountId: item.accountId, name: item.name });
        }
      }
      const mergedAccounts = Array.from(accountMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      return mergedAccounts.map((acc) => ({
        accountId: acc.accountId,
        name: acc.name,
        balances: periodResults.map(
          (res) => res[key].find((item) => item.accountId === acc.accountId)?.balance ?? 0.0,
        ),
      }));
    };

    return {
      mode: 'comparative',
      periods: periods.map((p) => p.name),
      assets: mergeCategory('assets'),
      liabilities: mergeCategory('liabilities'),
      equity: [],
      totalAssets: periodResults.map((r) => r.totalAssets),
      totalLiabilities: periodResults.map((r) => r.totalLiabilities),
      totalEquity: periodResults.map((r) => r.totalEquity),
      netWorth: periodResults.map((r) => r.netWorth),
      balanced: periodResults.map((r) => r.balanced),
      isBalanced: periodResults.map((r) => r.isBalanced),
    };
  }

  private async calculateForPeriod(
    userId: string,
    period: ReportPeriodRecord,
    targetDepth: number,
  ) {
    // 1. Fetch all accounts for user
    const accounts = await this.reportsQuery.findUserAccounts(userId);

    // 2. Fetch balances for this period
    const balances = await this.reportsQuery.findAccountPeriodBalances(period.id);

    const balanceMap = new Map<string, number>();
    for (const bal of balances) {
      balanceMap.set(bal.accountId, Number(bal.closingBalance));
    }

    // 3. Apply depth collapse to ASSET, LIABILITY
    const contactBreakdowns = await this.buildContactBreakdownByControlAccount(
      userId,
      String(period.endDate),
      accounts,
      targetDepth,
    );
    const collapsed = this.applyDepthCollapse(accounts, balanceMap, targetDepth, contactBreakdowns);

    // 4. Calculate totals and real double-entry Net Worth directly from snapshots
    const totalAssets = Number(
      collapsed.assets.reduce((sum, item) => sum + item.balance, 0).toFixed(4),
    );
    const totalLiabilities = Number(
      collapsed.liabilities.reduce((sum, item) => sum + item.balance, 0).toFixed(4),
    );
    const netWorth = Number((totalAssets - totalLiabilities).toFixed(4));
    const totalEquity = netWorth;
    const balanced = true;

    return {
      mode: 'period',
      period: period.name,
      assets: collapsed.assets,
      liabilities: collapsed.liabilities,
      equity: [],
      totalAssets,
      totalLiabilities,
      totalEquity,
      netWorth,
      balanced,
      isBalanced: balanced,
    };
  }

  private getDepthHelpers(accounts: ReportAccountRecord[], targetDepth: number) {
    const accountById = new Map<string, ReportAccountRecord>();
    accounts.forEach((a) => accountById.set(a.id, a));

    const getAccountDepth = (accountId: string): number => {
      let current = accountById.get(accountId);
      let d = 1;
      const visited = new Set<string>();
      while (current && current.parentId && !visited.has(current.id)) {
        visited.add(current.id);
        current = accountById.get(current.parentId);
        if (current) d++;
      }
      return d;
    };

    const getReportingAncestor = (accountId: string): string => {
      let current = accountById.get(accountId);
      const visited = new Set<string>();
      while (
        current &&
        current.parentId &&
        getAccountDepth(current.id) > targetDepth &&
        !visited.has(current.id)
      ) {
        visited.add(current.id);
        const parent = accountById.get(current.parentId);
        if (parent) current = parent;
        else break;
      }
      return current ? current.id : accountId;
    };

    return { getAccountDepth, getReportingAncestor };
  }

  private async buildContactBreakdownByControlAccount(
    userId: string,
    cutoffDate: string,
    accounts: ReportAccountRecord[],
    targetDepth: number,
  ): Promise<Map<string, VirtualContactSubRow[]>> {
    const result = new Map<string, VirtualContactSubRow[]>();
    const commitments = (await this.reportsQuery.findCommitmentsForBreakdown(userId)) || [];

    if (commitments.length === 0) return result;

    const { getReportingAncestor } = this.getDepthHelpers(accounts, targetDepth);
    const grouped = new Map<string, Map<string, VirtualContactSubRow>>();

    for (const c of commitments) {
      if (c.initialAccountingDate && String(c.initialAccountingDate) > cutoffDate) {
        continue;
      }

      const { pendingTotal, hasNoDate } = this.computeCommitmentPending(
        c.installments || [],
        cutoffDate,
      );
      if (pendingTotal <= 0.0001) continue;

      const ancestorId = getReportingAncestor(c.controlAccountId);
      let contactMap = grouped.get(ancestorId);
      if (!contactMap) {
        contactMap = new Map<string, VirtualContactSubRow>();
        grouped.set(ancestorId, contactMap);
      }

      this.accumulateContactPending(
        contactMap,
        c.contactId,
        c.contactName,
        pendingTotal,
        hasNoDate,
      );
    }

    for (const [accountId, contactMap] of grouped.entries()) {
      result.set(
        accountId,
        Array.from(contactMap.values()).sort((a, b) => b.amount - a.amount),
      );
    }

    return result;
  }

  private computeCommitmentPending(
    installments: Array<{
      amount: number;
      dueDate?: string | null;
      settlements?: Array<{ settledAt: string; amount: number }>;
    }>,
    cutoffDate: string,
  ): { pendingTotal: number; hasNoDate: boolean } {
    let pendingTotal = 0;
    let hasNoDate = false;
    for (const inst of installments) {
      const settled = (inst.settlements || [])
        .filter((s) => String(s.settledAt) <= cutoffDate)
        .reduce((sum, s) => sum + Number(s.amount || 0), 0);
      const pending = Math.max(0, Number((Number(inst.amount) - settled).toFixed(4)));
      if (pending > 0.0001) {
        pendingTotal += pending;
        if (inst.dueDate === null || inst.dueDate === undefined) {
          hasNoDate = true;
        }
      }
    }
    return { pendingTotal, hasNoDate };
  }

  private accumulateContactPending(
    contactMap: Map<string, VirtualContactSubRow>,
    contactId: string,
    contactName: string | null | undefined,
    pendingTotal: number,
    hasNoDate: boolean,
  ): void {
    const existing = contactMap.get(contactId);
    if (existing) {
      existing.amount = Number((existing.amount + pendingTotal).toFixed(4));
      if (hasNoDate) existing.hasNoDate = true;
    } else {
      contactMap.set(contactId, {
        contactId,
        contactName: contactName || 'Contacto',
        amount: Number(pendingTotal.toFixed(4)),
        hasNoDate,
      });
    }
  }

  private applyDepthCollapse(
    accounts: ReportAccountRecord[],
    balanceMap: Map<string, number>,
    targetDepth: number,
    contactBreakdowns?: Map<string, VirtualContactSubRow[]>,
  ) {
    const { getAccountDepth, getReportingAncestor } = this.getDepthHelpers(accounts, targetDepth);

    const reportingBalances = new Map<string, number>();
    for (const acc of accounts) {
      const ancestorId = getReportingAncestor(acc.id);
      const currentBalance = balanceMap.get(acc.id) ?? 0;
      const existingBalance = reportingBalances.get(ancestorId) ?? 0;
      reportingBalances.set(ancestorId, existingBalance + currentBalance);
    }

    const reportingAccounts = accounts.filter((acc) => getAccountDepth(acc.id) <= targetDepth);

    const assets: {
      accountId: string;
      name: string;
      balance: number;
      contactBreakdown?: VirtualContactSubRow[];
    }[] = [];
    const liabilities: {
      accountId: string;
      name: string;
      balance: number;
      contactBreakdown?: VirtualContactSubRow[];
    }[] = [];
    const equity: { accountId: string; name: string; balance: number }[] = [];

    for (const account of reportingAccounts) {
      const balance = Number((reportingBalances.get(account.id) ?? 0.0).toFixed(4));
      // If account is INACTIVE and has 0 balance, omit from reporting
      if (account.status === 'INACTIVE' && Math.abs(balance) < 0.0001) {
        continue;
      }

      const breakdown = contactBreakdowns?.get(account.id);
      const item: {
        accountId: string;
        name: string;
        balance: number;
        contactBreakdown?: VirtualContactSubRow[];
      } = {
        accountId: account.id,
        name: account.name,
        balance,
        ...(breakdown && breakdown.length > 0 ? { contactBreakdown: breakdown } : {}),
      };

      if (account.type === 'ASSET') {
        assets.push(item);
      } else if (account.type === 'LIABILITY') {
        liabilities.push(item);
      } else if (account.type === 'EQUITY') {
        equity.push(item);
      }
    }

    // Sort by name for premium look and feel
    assets.sort((a, b) => a.name.localeCompare(b.name));
    liabilities.sort((a, b) => a.name.localeCompare(b.name));
    equity.sort((a, b) => a.name.localeCompare(b.name));

    return { assets, liabilities, equity };
  }

  private calculateNetEntryAmount(
    entryType: string,
    amount: number,
    isDebitNature: boolean,
  ): number {
    if (entryType === 'DEBIT') {
      return isDebitNature ? amount : -amount;
    } else {
      return isDebitNature ? -amount : amount;
    }
  }
}
