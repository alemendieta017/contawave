import { Test, TestingModule } from '@nestjs/testing';
import { CreateLoanUseCase } from '@/loans/application/use-cases/create-loan.use-case';
import { DeleteLoanPaymentUseCase } from '@/loans/application/use-cases/delete-loan-payment.use-case';
import { DeleteLoanUseCase } from '@/loans/application/use-cases/delete-loan.use-case';
import { GetLoansUseCase } from '@/loans/application/use-cases/get-loans.use-case';
import { PayLoanInstallmentUseCase } from '@/loans/application/use-cases/pay-loan-installment.use-case';
import { UpdateLoanPlanUseCase } from '@/loans/application/use-cases/update-loan-plan.use-case';
import { LoanController } from '@/loans/infrastructure/http/loan.controller';

describe('LoanController', () => {
  let controller: LoanController;
  let getLoansUseCase: { list: jest.Mock; getById: jest.Mock };
  let createLoanUseCase: { execute: jest.Mock };
  let payLoanInstallmentUseCase: { execute: jest.Mock };
  let deleteLoanPaymentUseCase: { execute: jest.Mock };
  let updateLoanPlanUseCase: { execute: jest.Mock };
  let deleteLoanUseCase: { execute: jest.Mock };

  const user = { id: 'user-1' };

  beforeEach(async () => {
    getLoansUseCase = { list: jest.fn(), getById: jest.fn() };
    createLoanUseCase = { execute: jest.fn() };
    payLoanInstallmentUseCase = { execute: jest.fn() };
    deleteLoanPaymentUseCase = { execute: jest.fn() };
    updateLoanPlanUseCase = { execute: jest.fn() };
    deleteLoanUseCase = { execute: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [LoanController],
      providers: [
        { provide: GetLoansUseCase, useValue: getLoansUseCase },
        { provide: CreateLoanUseCase, useValue: createLoanUseCase },
        { provide: PayLoanInstallmentUseCase, useValue: payLoanInstallmentUseCase },
        { provide: DeleteLoanPaymentUseCase, useValue: deleteLoanPaymentUseCase },
        { provide: UpdateLoanPlanUseCase, useValue: updateLoanPlanUseCase },
        { provide: DeleteLoanUseCase, useValue: deleteLoanUseCase },
      ],
    }).compile();

    controller = module.get(LoanController);
  });

  it('list delegates with parsed timezoneOffset (omitted, empty, invalid, valid)', async () => {
    getLoansUseCase.list.mockResolvedValue({ kpis: {}, loans: [] });

    await controller.list(user);
    expect(getLoansUseCase.list).toHaveBeenCalledWith('user-1', undefined);

    await controller.list(user, '');
    expect(getLoansUseCase.list).toHaveBeenCalledWith('user-1', undefined);

    await controller.list(user, 'invalid');
    expect(getLoansUseCase.list).toHaveBeenCalledWith('user-1', undefined);

    await controller.list(user, '180');
    expect(getLoansUseCase.list).toHaveBeenCalledWith('user-1', 180);
  });

  it('getById delegates with loan id and parsed timezoneOffset', async () => {
    getLoansUseCase.getById.mockResolvedValue({ id: 'loan-1' });

    const res = await controller.getById(user, 'loan-1', '0');

    expect(getLoansUseCase.getById).toHaveBeenCalledWith('user-1', 'loan-1', 0);
    expect(res).toEqual({ id: 'loan-1' });
  });

  it('create, payInstallment, deletePayment, updatePlan, and delete delegate to use cases', async () => {
    const createBody = { name: 'Préstamo' } as never;
    createLoanUseCase.execute.mockResolvedValue({ id: 'loan-1' });
    expect(await controller.create(user, createBody)).toEqual({ id: 'loan-1' });
    expect(createLoanUseCase.execute).toHaveBeenCalledWith('user-1', createBody);

    const payBody = { paymentAccountId: 'bank-1', paidAt: '2026-10-15' } as never;
    payLoanInstallmentUseCase.execute.mockResolvedValue({ id: 'loan-1' });
    expect(await controller.payInstallment(user, 'inst-1', payBody)).toEqual({ id: 'loan-1' });
    expect(payLoanInstallmentUseCase.execute).toHaveBeenCalledWith('user-1', 'inst-1', payBody);

    deleteLoanPaymentUseCase.execute.mockResolvedValue({ id: 'loan-1' });
    expect(await controller.deletePayment(user, 'alloc-1')).toEqual({ id: 'loan-1' });
    expect(deleteLoanPaymentUseCase.execute).toHaveBeenCalledWith('user-1', 'alloc-1');

    const updatePlanBody = { installments: [] } as never;
    updateLoanPlanUseCase.execute.mockResolvedValue({ id: 'loan-1' });
    expect(await controller.updatePlan(user, 'loan-1', updatePlanBody)).toEqual({ id: 'loan-1' });
    expect(updateLoanPlanUseCase.execute).toHaveBeenCalledWith('user-1', 'loan-1', updatePlanBody);

    deleteLoanUseCase.execute.mockResolvedValue({ success: true });
    expect(await controller.delete(user, 'loan-1')).toEqual({ success: true });
    expect(deleteLoanUseCase.execute).toHaveBeenCalledWith('user-1', 'loan-1');
  });
});
