import { Injectable } from '@nestjs/common';
import {
  DEFAULT_STARTER_ACCOUNTS,
  SystemRole,
  TransactionOriginModule,
} from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { BalanceUpdateService } from '../../../periods/application/services/balance-update.service';
import { EnsurePeriodService } from '../../../periods/application/services/ensure-period.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainInternalException,
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { Account, JournalEntry, Transaction } from '../../domain/models/ledger.model';
import { LedgerRepository } from '../../domain/repositories/ledger.repository';

export interface DoubleEntryOverride {
  amount: number;
  rateAtDate: number;
}

export interface DoubleEntryPostParams {
  accountingDate: string;
  description: string;
  debitAccountId: string;
  creditAccountId: string;
  amountBase: number;
  originModule?: TransactionOriginModule;
  originEntityId?: string | null;
  entryOverrides?: {
    debit?: DoubleEntryOverride;
    credit?: DoubleEntryOverride;
  };
}

export interface DoubleEntryPostResult {
  transaction: Transaction;
  debitEntry: JournalEntry;
  creditEntry: JournalEntry;
}

export interface MultiEntryItem {
  accountId: string;
  entryType: 'DEBIT' | 'CREDIT';
  amountBase: number;
}

export interface MultiEntryPostParams {
  accountingDate: string;
  description: string;
  entries: MultiEntryItem[];
  originModule?: TransactionOriginModule;
  originEntityId?: string | null;
}

export interface MultiEntryPostResult {
  transaction: Transaction;
  entries: JournalEntry[];
}

@Injectable()
export class SystemAccountService {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly ledgerRepository: LedgerRepository,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async getOrCreateSystemAccount(userId: string, role: SystemRole): Promise<Account> {
    return this.txManager.runInTransaction(async () => {
      const existingByRole = await this.ledgerRepository.findAccountBySystemRoleForUpdate(
        userId,
        role,
      );
      const def = DEFAULT_STARTER_ACCOUNTS.find((a) => a.systemRole === role);
      if (existingByRole) {
        let dirty = false;
        if (existingByRole.status === 'INACTIVE') {
          existingByRole.status = 'ACTIVE';
          dirty = true;
        }
        if (def?.isControlAccount && !existingByRole.isControlAccount) {
          existingByRole.isControlAccount = true;
          existingByRole.controlType = def.controlType || null;
          dirty = true;
        }
        return dirty ? this.ledgerRepository.saveAccount(existingByRole) : existingByRole;
      }

      if (!def) {
        throw new DomainInternalException(`System role definition not found for ${role}`);
      }

      const existingByName = await this.ledgerRepository.findAccountByNameForUpdate(
        userId,
        def.name,
      );
      if (existingByName) {
        existingByName.systemRole = role;
        existingByName.status = 'ACTIVE';
        existingByName.isControlAccount = !!def.isControlAccount;
        existingByName.controlType = def.controlType || null;
        return this.ledgerRepository.saveAccount(existingByName);
      }

      const baseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);

      return this.ledgerRepository.createAccount({
        userId,
        name: def.name,
        type: def.type,
        currencyId: baseCurrency.id,
        status: 'ACTIVE',
        isCashOrBank: !!def.isCashOrBank,
        systemRole: role,
        isControlAccount: !!def.isControlAccount,
        controlType: def.controlType || null,
        metadata: null,
        parentId: null,
      });
    });
  }

  private async buildJournalEntryPayload(
    userId: string,
    accountId: string,
    entryType: 'DEBIT' | 'CREDIT',
    amountBase: number,
    override?: DoubleEntryOverride,
  ): Promise<JournalEntry> {
    const account = await this.ledgerRepository.findAccountForUpdate(accountId, userId);
    if (!account) {
      throw new EntityNotFoundException(`Cuenta con ID ${accountId} no encontrada`);
    }
    if (account.status === 'INACTIVE') {
      throw new DomainValidationException(`La cuenta ${account.name} está inactiva`);
    }

    const decimalPlaces = await this.ledgerRepository.getCurrencyDecimalPlaces(account.currencyId);
    const rateAtDate =
      override?.rateAtDate && override.rateAtDate > 0
        ? override.rateAtDate
        : await this.userCurrencyService.getRateToBase(userId, account.currencyId);
    const normalizedBase = Number(Number(amountBase).toFixed(4));
    let entryAmount: number;
    if (override?.amount !== undefined) {
      entryAmount = Number(Number(override.amount).toFixed(decimalPlaces));
    } else if (rateAtDate === 1 || rateAtDate <= 0) {
      entryAmount = normalizedBase;
    } else {
      entryAmount = Number((normalizedBase / rateAtDate).toFixed(decimalPlaces));
    }

    return new JournalEntry(
      undefined,
      accountId,
      entryType,
      entryAmount,
      normalizedBase,
      rateAtDate,
    );
  }

  async postDoubleEntry(
    userId: string,
    params: DoubleEntryPostParams,
  ): Promise<DoubleEntryPostResult> {
    if (params.amountBase <= 0) {
      throw new DomainValidationException('El monto del asiento debe ser mayor a 0');
    }
    if (params.debitAccountId === params.creditAccountId) {
      throw new DomainValidationException('Las cuentas de Debe y Haber no pueden ser la misma');
    }

    return this.txManager.runInTransaction(async () => {
      await this.ensurePeriodService.ensurePeriod(userId, params.accountingDate.substring(0, 7));

      const debitPayload = await this.buildJournalEntryPayload(
        userId,
        params.debitAccountId,
        'DEBIT',
        params.amountBase,
        params.entryOverrides?.debit,
      );
      const creditPayload = await this.buildJournalEntryPayload(
        userId,
        params.creditAccountId,
        'CREDIT',
        params.amountBase,
        params.entryOverrides?.credit,
      );

      if (Math.abs(debitPayload.amountBase - creditPayload.amountBase) > 0.0001) {
        throw new DomainValidationException('El asiento contable no balancea entre Debe y Haber');
      }

      const tx = new Transaction(
        undefined,
        userId,
        params.accountingDate,
        params.description,
        [debitPayload, creditPayload],
        undefined,
        params.originModule ?? 'MANUAL',
        params.originEntityId ?? null,
      );
      const savedTx = await this.ledgerRepository.saveTransaction(tx);
      const [debitEntry, creditEntry] = savedTx.entries;

      await this.balanceUpdateService.updateBalances(userId, params.accountingDate, [
        { accountId: debitEntry.accountId, debitDiff: debitPayload.amountBase, creditDiff: 0 },
        { accountId: creditEntry.accountId, debitDiff: 0, creditDiff: creditPayload.amountBase },
      ]);

      return { transaction: savedTx, debitEntry, creditEntry };
    });
  }

  async resolveUniqueAccountName(
    userId: string,
    desiredName: string,
    excludeAccountId?: string,
  ): Promise<string> {
    const trimmedBase = desiredName.trim() || 'Préstamo';
    const base = trimmedBase.slice(0, 120);
    const existingAccounts = await this.ledgerRepository.findAccountsByUser(userId);
    const existingNames = new Set(
      existingAccounts
        .filter((a) => !excludeAccountId || a.id !== excludeAccountId)
        .map((a) => a.name.trim().toLowerCase()),
    );

    if (!existingNames.has(base.toLowerCase())) {
      return base;
    }

    let suffix = 2;
    while (suffix < 10000) {
      const suffixTag = ` (${suffix})`;
      const candidate = `${base.slice(0, 120 - suffixTag.length).trimEnd()}${suffixTag}`;
      if (!existingNames.has(candidate.toLowerCase())) {
        return candidate;
      }
      suffix += 1;
    }

    return `${base.slice(0, 110)} (${Date.now().toString().slice(-6)})`;
  }

  async postMultiEntry(
    userId: string,
    params: MultiEntryPostParams,
  ): Promise<MultiEntryPostResult> {
    if (!params.entries || params.entries.length < 2) {
      throw new DomainValidationException('El asiento compuesto debe incluir al menos 2 líneas');
    }

    for (const item of params.entries) {
      if (item.amountBase <= 0) {
        throw new DomainValidationException('Cada línea del asiento debe ser mayor a 0');
      }
    }

    return this.txManager.runInTransaction(async () => {
      await this.ensurePeriodService.ensurePeriod(userId, params.accountingDate.substring(0, 7));

      // Lock accounts in deterministic sorted order to prevent deadlocks under concurrent SERIALIZABLE writes
      const uniqueAccountIds = Array.from(new Set(params.entries.map((e) => e.accountId))).sort();
      for (const accId of uniqueAccountIds) {
        const acc = await this.ledgerRepository.findAccountForUpdate(accId, userId);
        if (!acc) {
          throw new EntityNotFoundException(`Cuenta con ID ${accId} no encontrada`);
        }
        if (acc.status === 'INACTIVE') {
          throw new DomainValidationException(`La cuenta ${acc.name} está inactiva`);
        }
      }

      const payloads: JournalEntry[] = [];
      let totalDebit = 0;
      let totalCredit = 0;

      for (const item of params.entries) {
        const payload = await this.buildJournalEntryPayload(
          userId,
          item.accountId,
          item.entryType,
          item.amountBase,
        );
        if (item.entryType === 'DEBIT') {
          totalDebit += payload.amountBase;
        } else {
          totalCredit += payload.amountBase;
        }
        payloads.push(payload);
      }

      if (Math.abs(totalDebit - totalCredit) > 0.0001) {
        throw new DomainValidationException('El asiento contable no balancea entre Debe y Haber');
      }

      const tx = new Transaction(
        undefined,
        userId,
        params.accountingDate,
        params.description,
        payloads,
        undefined,
        params.originModule ?? 'MANUAL',
        params.originEntityId ?? null,
      );
      const savedTx = await this.ledgerRepository.saveTransaction(tx);

      const balanceChanges = savedTx.entries.map((entry) => ({
        accountId: entry.accountId,
        debitDiff: entry.entryType === 'DEBIT' ? Number(entry.amountBase) : 0,
        creditDiff: entry.entryType === 'CREDIT' ? Number(entry.amountBase) : 0,
      }));

      await this.balanceUpdateService.updateBalances(userId, params.accountingDate, balanceChanges);

      return { transaction: savedTx, entries: savedTx.entries };
    });
  }

  async rebuildTransactionEntries(
    userId: string,
    transactionId: string,
    newEntries: Array<{ accountId: string; entryType: 'DEBIT' | 'CREDIT'; amountBase: number }>,
    newDescription?: string,
  ): Promise<void> {
    return this.txManager.runInTransaction(async () => {
      const tx = await this.ledgerRepository.findTransactionById(transactionId, userId);
      if (!tx) {
        throw new EntityNotFoundException(`Transacción ${transactionId} no encontrada`);
      }

      const oldChanges = tx.entries.map((e) => ({
        accountId: e.accountId,
        debitDiff: e.entryType === 'DEBIT' ? -Number(e.amountBase) : 0,
        creditDiff: e.entryType === 'CREDIT' ? -Number(e.amountBase) : 0,
      }));
      await this.balanceUpdateService.updateBalances(userId, tx.accountingDate, oldChanges);

      const builtEntries: JournalEntry[] = [];
      let totalDebit = 0;
      let totalCredit = 0;

      for (const item of newEntries) {
        const payload = await this.buildJournalEntryPayload(
          userId,
          item.accountId,
          item.entryType,
          item.amountBase,
        );
        if (item.entryType === 'DEBIT') totalDebit += payload.amountBase;
        else totalCredit += payload.amountBase;
        builtEntries.push(payload);
      }

      if (Math.abs(totalDebit - totalCredit) > 0.0001) {
        throw new DomainValidationException('El ajuste del asiento contable no balancea');
      }

      const savedTx = await this.ledgerRepository.rebuildTransactionEntries(
        userId,
        transactionId,
        builtEntries,
        newDescription,
      );

      const newChanges = savedTx.entries.map((e) => ({
        accountId: e.accountId,
        debitDiff: e.entryType === 'DEBIT' ? Number(e.amountBase) : 0,
        creditDiff: e.entryType === 'CREDIT' ? Number(e.amountBase) : 0,
      }));
      await this.balanceUpdateService.updateBalances(userId, tx.accountingDate, newChanges);
    });
  }

  async deleteTransactionWithBalances(userId: string, transactionId: string): Promise<void> {
    return this.txManager.runInTransaction(async () => {
      const tx = await this.ledgerRepository.findTransactionById(transactionId, userId);
      if (!tx) {
        return;
      }

      const balanceChanges = tx.entries.map((e) => ({
        accountId: e.accountId,
        debitDiff: e.entryType === 'DEBIT' ? -Number(e.amountBase) : 0,
        creditDiff: e.entryType === 'CREDIT' ? -Number(e.amountBase) : 0,
      }));
      await this.balanceUpdateService.updateBalances(userId, tx.accountingDate, balanceChanges);
      await this.ledgerRepository.deleteTransaction(transactionId, userId);
    });
  }

  async syncCommitmentInitialTransactionAmount(
    userId: string,
    commitment: {
      direction: 'INFLOW' | 'OUTFLOW';
      originType: 'CATEGORY' | 'CASH_TRANSFER' | 'CAPITAL_ADJUSTMENT';
      controlAccountId: string;
      categoryAccountId: string | null;
      cashAccountId: string | null;
      initialTransactionId: string;
    },
    newTotalAmount: number,
  ): Promise<void> {
    let counterpartId: string;
    if (commitment.originType === 'CATEGORY' && commitment.categoryAccountId) {
      counterpartId = commitment.categoryAccountId;
    } else if (commitment.originType === 'CASH_TRANSFER' && commitment.cashAccountId) {
      counterpartId = commitment.cashAccountId;
    } else {
      const capitalAcc = await this.getOrCreateSystemAccount(userId, 'CAPITAL');
      counterpartId = capitalAcc.id;
    }

    const debitAccountId =
      commitment.direction === 'INFLOW' ? commitment.controlAccountId : counterpartId;
    const creditAccountId =
      commitment.direction === 'INFLOW' ? counterpartId : commitment.controlAccountId;

    await this.rebuildTransactionEntries(userId, commitment.initialTransactionId, [
      { accountId: debitAccountId, entryType: 'DEBIT', amountBase: newTotalAmount },
      { accountId: creditAccountId, entryType: 'CREDIT', amountBase: newTotalAmount },
    ]);
  }
}
