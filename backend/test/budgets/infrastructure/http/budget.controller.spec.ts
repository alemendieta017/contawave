import { Test, TestingModule } from '@nestjs/testing';
import { BudgetDriverType } from '@sistema-contable/shared';
import { ApplyBudgetDriverUseCase } from '@/budgets/application/use-cases/apply-budget-driver.use-case';
import { CopyPreviousBudgetUseCase } from '@/budgets/application/use-cases/copy-previous-budget.use-case';
import { DeleteBudgetMatrixRowUseCase } from '@/budgets/application/use-cases/delete-budget-matrix-row.use-case';
import { ExtendBudgetMatrixUseCase } from '@/budgets/application/use-cases/extend-budget-matrix.use-case';
import { GetBudgetControlUseCase } from '@/budgets/application/use-cases/get-budget-control.use-case';
import { GetBudgetDetailUseCase } from '@/budgets/application/use-cases/get-budget-detail.use-case';
import { GetBudgetExecutionUseCase } from '@/budgets/application/use-cases/get-budget-execution.use-case';
import { GetBudgetMatrixUseCase } from '@/budgets/application/use-cases/get-budget-matrix.use-case';
import { GetBudgetsSummaryUseCase } from '@/budgets/application/use-cases/get-budgets-summary.use-case';
import { GetPriorYearActualsUseCase } from '@/budgets/application/use-cases/get-prior-year-actuals.use-case';
import { ReplicateBudgetItemUseCase } from '@/budgets/application/use-cases/replicate-budget-item.use-case';
import { TransferBudgetFundsUseCase } from '@/budgets/application/use-cases/transfer-budget-funds.use-case';
import { UpdateBudgetItemsUseCase } from '@/budgets/application/use-cases/update-budget-items.use-case';
import { UpdateBudgetMatrixUseCase } from '@/budgets/application/use-cases/update-budget-matrix.use-case';
import { BudgetRepository } from '@/budgets/domain/repositories/budget.repository';
import { BudgetController } from '@/budgets/infrastructure/http/budget.controller';

describe('BudgetController', () => {
  let controller: BudgetController;
  const user = { id: 'user-budget-1' };

  let getBudgetsSummaryUseCase: { execute: jest.Mock };
  let getBudgetDetailUseCase: { execute: jest.Mock };
  let updateBudgetItemsUseCase: { execute: jest.Mock };
  let replicateBudgetItemUseCase: { execute: jest.Mock };
  let getBudgetExecutionUseCase: { execute: jest.Mock };
  let copyPreviousBudgetUseCase: { execute: jest.Mock };
  let getBudgetMatrixUseCase: { execute: jest.Mock };
  let updateBudgetMatrixUseCase: { execute: jest.Mock };
  let extendBudgetMatrixUseCase: { execute: jest.Mock };
  let deleteBudgetMatrixRowUseCase: { execute: jest.Mock };
  let applyBudgetDriverUseCase: { execute: jest.Mock };
  let getPriorYearActualsUseCase: { execute: jest.Mock };
  let getBudgetControlUseCase: { execute: jest.Mock };
  let transferBudgetFundsUseCase: { execute: jest.Mock };
  let budgetRepository: { upsertLegacyBudgetLimit: jest.Mock };

  beforeEach(async () => {
    getBudgetsSummaryUseCase = { execute: jest.fn() };
    getBudgetDetailUseCase = { execute: jest.fn() };
    updateBudgetItemsUseCase = { execute: jest.fn() };
    replicateBudgetItemUseCase = { execute: jest.fn() };
    getBudgetExecutionUseCase = { execute: jest.fn() };
    copyPreviousBudgetUseCase = { execute: jest.fn() };
    getBudgetMatrixUseCase = { execute: jest.fn() };
    updateBudgetMatrixUseCase = { execute: jest.fn() };
    extendBudgetMatrixUseCase = { execute: jest.fn() };
    deleteBudgetMatrixRowUseCase = { execute: jest.fn() };
    applyBudgetDriverUseCase = { execute: jest.fn() };
    getPriorYearActualsUseCase = { execute: jest.fn() };
    getBudgetControlUseCase = { execute: jest.fn() };
    transferBudgetFundsUseCase = { execute: jest.fn() };
    budgetRepository = { upsertLegacyBudgetLimit: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BudgetController],
      providers: [
        { provide: GetBudgetsSummaryUseCase, useValue: getBudgetsSummaryUseCase },
        { provide: GetBudgetDetailUseCase, useValue: getBudgetDetailUseCase },
        { provide: UpdateBudgetItemsUseCase, useValue: updateBudgetItemsUseCase },
        { provide: ReplicateBudgetItemUseCase, useValue: replicateBudgetItemUseCase },
        { provide: GetBudgetExecutionUseCase, useValue: getBudgetExecutionUseCase },
        { provide: CopyPreviousBudgetUseCase, useValue: copyPreviousBudgetUseCase },
        { provide: GetBudgetMatrixUseCase, useValue: getBudgetMatrixUseCase },
        { provide: UpdateBudgetMatrixUseCase, useValue: updateBudgetMatrixUseCase },
        { provide: ExtendBudgetMatrixUseCase, useValue: extendBudgetMatrixUseCase },
        { provide: DeleteBudgetMatrixRowUseCase, useValue: deleteBudgetMatrixRowUseCase },
        { provide: ApplyBudgetDriverUseCase, useValue: applyBudgetDriverUseCase },
        { provide: GetPriorYearActualsUseCase, useValue: getPriorYearActualsUseCase },
        { provide: GetBudgetControlUseCase, useValue: getBudgetControlUseCase },
        { provide: TransferBudgetFundsUseCase, useValue: transferBudgetFundsUseCase },
        { provide: BudgetRepository, useValue: budgetRepository },
      ],
    }).compile();

    controller = module.get<BudgetController>(BudgetController);
  });

  it('delegates getBudgetMatrix preferring startPeriod over fiscalYearId', async () => {
    getBudgetMatrixUseCase.execute.mockResolvedValue({ ok: true });

    await controller.getBudgetMatrix(user, '2026-06', '12', 'cat-1', 'fy-2026');
    expect(getBudgetMatrixUseCase.execute).toHaveBeenCalledWith(
      'user-budget-1',
      '2026-06',
      '12',
      'cat-1',
    );

    await controller.getBudgetMatrix(user, undefined, undefined, undefined, '2026-01');
    expect(getBudgetMatrixUseCase.execute).toHaveBeenCalledWith(
      'user-budget-1',
      '2026-01',
      undefined,
      undefined,
    );
  });

  it('delegates matrix update, extend, row deletion, driver application, and baseline actuals', async () => {
    const batchBody = { updates: [{ periodId: 'p-1', accountId: 'acc-1', amount: 100 }] };
    updateBudgetMatrixUseCase.execute.mockResolvedValue({ success: true, updatedCount: 1 });
    expect(await controller.updateBudgetMatrix(user, batchBody)).toEqual({
      success: true,
      updatedCount: 1,
    });
    expect(updateBudgetMatrixUseCase.execute).toHaveBeenCalledWith('user-budget-1', batchBody);

    const extendBody = { targetPeriod: '2027-01', copyFromPrevious: true };
    extendBudgetMatrixUseCase.execute.mockResolvedValue({ success: true, itemsCopied: 2 });
    await controller.extendBudgetMatrix(user, extendBody);
    expect(extendBudgetMatrixUseCase.execute).toHaveBeenCalledWith('user-budget-1', extendBody);

    deleteBudgetMatrixRowUseCase.execute.mockResolvedValue({ success: true, deletedCount: 3 });
    await controller.deleteBudgetMatrixRow(user, 'rolling', 'acc-1', 'sub-1');
    expect(deleteBudgetMatrixRowUseCase.execute).toHaveBeenCalledWith(
      'user-budget-1',
      'rolling',
      'acc-1',
      'sub-1',
    );

    const driverBody = {
      accountId: 'acc-1',
      driverType: BudgetDriverType.FLAT_PRORATE,
      annualTotal: 1200,
    };
    await controller.applyBudgetDriver(user, driverBody);
    expect(applyBudgetDriverUseCase.execute).toHaveBeenCalledWith('user-budget-1', driverBody);

    const baselineBody = { adjustmentPercentage: 5, accountIds: ['acc-1'] };
    await controller.getPriorYearActuals(user, baselineBody);
    expect(getPriorYearActualsUseCase.execute).toHaveBeenCalledWith('user-budget-1', baselineBody);
  });

  it('delegates budget control, fund transfer, summary (with default current period), detail, items, copy, replicate, execution, and legacy upsert', async () => {
    await controller.getBudgetControl(user, 'p-1');
    expect(getBudgetControlUseCase.execute).toHaveBeenCalledWith('user-budget-1', 'p-1');

    const transferBody = {
      periodId: 'p-1',
      sourceAccountId: 'acc-1',
      targetAccountId: 'acc-2',
      amount: 200,
    };
    await controller.transferBudgetFunds(user, transferBody);
    expect(transferBudgetFundsUseCase.execute).toHaveBeenCalledWith('user-budget-1', transferBody);

    await controller.summary(user, '2026-06');
    expect(getBudgetsSummaryUseCase.execute).toHaveBeenCalledWith('user-budget-1', '2026-06');

    const currentYm = new Date().toISOString().substring(0, 7);
    await controller.summary(user, '');
    expect(getBudgetsSummaryUseCase.execute).toHaveBeenCalledWith('user-budget-1', currentYm);

    await controller.getBudgetDetail(user, 'p-1');
    expect(getBudgetDetailUseCase.execute).toHaveBeenCalledWith('user-budget-1', 'p-1');

    const updateDto = { items: [{ accountId: 'acc-1', amount: 500 }] };
    await controller.updateBudgetItems(user, 'p-1', updateDto);
    expect(updateBudgetItemsUseCase.execute).toHaveBeenCalledWith(
      'user-budget-1',
      'p-1',
      updateDto,
    );

    await controller.copyPreviousBudget(user, 'p-1');
    expect(copyPreviousBudgetUseCase.execute).toHaveBeenCalledWith('user-budget-1', 'p-1');

    const replicateDto = { periodId: 'p-1', accountId: 'acc-1', amount: 300 };
    await controller.replicateBudgetItem(user, replicateDto);
    expect(replicateBudgetItemUseCase.execute).toHaveBeenCalledWith('user-budget-1', replicateDto);

    await controller.getBudgetExecution(user, 'p-1');
    expect(getBudgetExecutionUseCase.execute).toHaveBeenCalledWith('user-budget-1', 'p-1');

    await controller.setBudget(user, { accountId: 'acc-1', limit: 1500, period: '2026-06' });
    expect(budgetRepository.upsertLegacyBudgetLimit).toHaveBeenCalledWith(
      'user-budget-1',
      'acc-1',
      1500,
      '2026-06',
    );
  });
});
