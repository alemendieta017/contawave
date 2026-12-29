import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { BalanceSheetUseCase } from '@/reports/application/use-cases/balance-sheet.use-case';
import { CashFlowStatementForecastUseCase } from '@/reports/application/use-cases/cash-flow-statement.use-case';
import { ExportExcelService } from '@/reports/application/services/export-excel.service';
import { IncomeStatementForecastUseCase } from '@/reports/application/use-cases/income-statement-forecast.use-case';
import { IncomeStatementUseCase } from '@/reports/application/use-cases/income-statement.use-case';
import { NetWorthEvolutionUseCase } from '@/reports/application/use-cases/net-worth-evolution.use-case';
import { ReconstructBalancesUseCase } from '@/reports/application/use-cases/reconstruct-balances.use-case';
import { ReportsController } from '@/reports/infrastructure/http/reports.controller';

describe('ReportsController', () => {
  let controller: ReportsController;
  const user = { id: 'user-reports-1' };

  let exportExcelService: { execute: jest.Mock };
  let reconstructBalancesUseCase: { execute: jest.Mock };
  let balanceSheetUseCase: { execute: jest.Mock };
  let incomeStatementUseCase: { execute: jest.Mock };
  let incomeStatementForecastUseCase: { execute: jest.Mock };
  let cashFlowStatementForecastUseCase: { execute: jest.Mock };
  let netWorthEvolutionUseCase: { execute: jest.Mock };

  beforeEach(async () => {
    exportExcelService = { execute: jest.fn() };
    reconstructBalancesUseCase = { execute: jest.fn() };
    balanceSheetUseCase = { execute: jest.fn() };
    incomeStatementUseCase = { execute: jest.fn() };
    incomeStatementForecastUseCase = { execute: jest.fn() };
    cashFlowStatementForecastUseCase = { execute: jest.fn() };
    netWorthEvolutionUseCase = { execute: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [
        { provide: ExportExcelService, useValue: exportExcelService },
        { provide: ReconstructBalancesUseCase, useValue: reconstructBalancesUseCase },
        { provide: BalanceSheetUseCase, useValue: balanceSheetUseCase },
        { provide: IncomeStatementUseCase, useValue: incomeStatementUseCase },
        { provide: IncomeStatementForecastUseCase, useValue: incomeStatementForecastUseCase },
        { provide: CashFlowStatementForecastUseCase, useValue: cashFlowStatementForecastUseCase },
        { provide: NetWorthEvolutionUseCase, useValue: netWorthEvolutionUseCase },
      ],
    }).compile();

    controller = module.get<ReportsController>(ReportsController);
  });

  it('delegates netWorthEvolution and reconstructBalances', async () => {
    await controller.getNetWorthEvolution(user, '2026-01', '2026-06');
    expect(netWorthEvolutionUseCase.execute).toHaveBeenCalledWith('user-reports-1', {
      startPeriod: '2026-01',
      endPeriod: '2026-06',
    });

    await controller.reconstructBalances(user);
    expect(reconstructBalancesUseCase.execute).toHaveBeenCalledWith('user-reports-1');
  });

  it('writes XLSX headers and buffer to Response in getExcel', async () => {
    const buffer = Buffer.from('xlsx-binary');
    exportExcelService.execute.mockResolvedValue(buffer);
    const resMock = {
      setHeader: jest.fn(),
      end: jest.fn(),
    } as unknown as Response;

    await controller.getExcel(user, resMock);

    expect(exportExcelService.execute).toHaveBeenCalledWith('user-reports-1');
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="RegistroContable.xlsx"',
    );
    expect(resMock.end).toHaveBeenCalledWith(buffer);
  });

  it('parses getBalanceSheet mode, periodIds/periodIds[], and depth', async () => {
    await controller.getBalanceSheet(user, undefined, 'p-1', undefined, undefined, undefined, '2');
    expect(balanceSheetUseCase.execute).toHaveBeenCalledWith('user-reports-1', {
      mode: 'period',
      periodId: 'p-1',
      date: undefined,
      periodIds: undefined,
      depth: 2,
    });

    await controller.getBalanceSheet(
      user,
      'comparative',
      undefined,
      undefined,
      undefined,
      ['p-1', 'p-2'],
      undefined,
    );
    expect(balanceSheetUseCase.execute).toHaveBeenCalledWith('user-reports-1', {
      mode: 'comparative',
      periodId: undefined,
      date: undefined,
      periodIds: ['p-1', 'p-2'],
      depth: undefined,
    });

    await controller.getBalanceSheet(user, 'comparative', undefined, undefined, 'p-solo');
    expect(balanceSheetUseCase.execute).toHaveBeenCalledWith('user-reports-1', {
      mode: 'comparative',
      periodId: undefined,
      date: undefined,
      periodIds: ['p-solo'],
      depth: undefined,
    });
  });

  it('validates periodId and mode in getIncomeStatement', async () => {
    await expect(controller.getIncomeStatement(user, '')).rejects.toThrow(BadRequestException);

    await controller.getIncomeStatement(user, 'p-1');
    expect(incomeStatementUseCase.execute).toHaveBeenCalledWith('user-reports-1', 'p-1', 'real');

    await controller.getIncomeStatement(user, 'p-1', 'projected');
    expect(incomeStatementUseCase.execute).toHaveBeenCalledWith(
      'user-reports-1',
      'p-1',
      'projected',
    );
  });

  it('normalizes rolling, targetStart, and clamped months for income statement and cash flow forecasts', async () => {
    await controller.getIncomeStatementRealVsProjected(user, undefined, '2026-01', 'false', '30');
    expect(incomeStatementForecastUseCase.execute).toHaveBeenCalledWith(
      'user-reports-1',
      '2026-01',
      false,
      undefined,
      24,
    );

    await controller.getCashFlowRealVsProjected(user, '2026-06', 'fy-2026', undefined, '0');
    expect(cashFlowStatementForecastUseCase.execute).toHaveBeenCalledWith(
      'user-reports-1',
      '2026-06',
      true,
      undefined,
      1,
    );
  });
});
