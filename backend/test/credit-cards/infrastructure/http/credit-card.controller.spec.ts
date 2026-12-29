import { Test, TestingModule } from '@nestjs/testing';
import { CloseOrAdjustStatementUseCase } from '@/credit-cards/application/use-cases/close-or-adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/create-installment-plan.use-case';
import { DecayInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/decay-installment-plan.use-case';
import { DeleteCreditCardUseCase } from '@/credit-cards/application/use-cases/delete-credit-card.use-case';
import { DeleteInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/delete-installment-plan.use-case';
import { GetCreditCardPaymentPlanUseCase } from '@/credit-cards/application/use-cases/get-credit-card-payment-plan.use-case';
import { GetCreditCardsUseCase } from '@/credit-cards/application/use-cases/get-credit-cards.use-case';
import { RecordCreditCardPaymentUseCase } from '@/credit-cards/application/use-cases/record-credit-card-payment.use-case';
import { RecordCreditCardRefundUseCase } from '@/credit-cards/application/use-cases/record-credit-card-refund.use-case';
import { RefundInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/refund-installment-plan.use-case';
import { SetTransactionCycleOverrideUseCase } from '@/credit-cards/application/use-cases/set-transaction-cycle-override.use-case';
import { ToggleArchiveCreditCardUseCase } from '@/credit-cards/application/use-cases/toggle-archive-credit-card.use-case';
import { UndoInstallmentPlanTerminationUseCase } from '@/credit-cards/application/use-cases/undo-installment-plan-termination.use-case';
import { UpdateCreditCardUseCase } from '@/credit-cards/application/use-cases/update-credit-card.use-case';
import { UpdateInstallmentPlanUseCase } from '@/credit-cards/application/use-cases/update-installment-plan.use-case';
import { UpsertCreditCardPaymentPlanUseCase } from '@/credit-cards/application/use-cases/upsert-credit-card-payment-plan.use-case';
import { CreditCardController } from '@/credit-cards/infrastructure/http/credit-card.controller';

describe('CreditCardController', () => {
  let controller: CreditCardController;
  let getCreditCardsUseCase: { list: jest.Mock; getById: jest.Mock };
  let createCreditCardUseCase: { execute: jest.Mock };
  let updateCreditCardUseCase: { execute: jest.Mock };
  let toggleArchiveCreditCardUseCase: { archive: jest.Mock; reactivate: jest.Mock };
  let deleteCreditCardUseCase: { execute: jest.Mock };
  let createInstallmentPlanUseCase: { execute: jest.Mock };
  let updateInstallmentPlanUseCase: { execute: jest.Mock };
  let deleteInstallmentPlanUseCase: { execute: jest.Mock };
  let recordCreditCardPaymentUseCase: { execute: jest.Mock };
  let recordCreditCardRefundUseCase: { execute: jest.Mock };
  let setTransactionCycleOverrideUseCase: { execute: jest.Mock };
  let closeOrAdjustStatementUseCase: { execute: jest.Mock };
  let decayInstallmentPlanUseCase: { execute: jest.Mock };
  let refundInstallmentPlanUseCase: { execute: jest.Mock };
  let undoInstallmentPlanTerminationUseCase: { execute: jest.Mock };
  let getCreditCardPaymentPlanUseCase: { execute: jest.Mock };
  let upsertCreditCardPaymentPlanUseCase: { execute: jest.Mock };

  const user = { id: 'user-1' };

  beforeEach(async () => {
    getCreditCardsUseCase = { list: jest.fn(), getById: jest.fn() };
    createCreditCardUseCase = { execute: jest.fn() };
    updateCreditCardUseCase = { execute: jest.fn() };
    toggleArchiveCreditCardUseCase = { archive: jest.fn(), reactivate: jest.fn() };
    deleteCreditCardUseCase = { execute: jest.fn() };
    createInstallmentPlanUseCase = { execute: jest.fn() };
    updateInstallmentPlanUseCase = { execute: jest.fn() };
    deleteInstallmentPlanUseCase = { execute: jest.fn() };
    recordCreditCardPaymentUseCase = { execute: jest.fn() };
    recordCreditCardRefundUseCase = { execute: jest.fn() };
    setTransactionCycleOverrideUseCase = { execute: jest.fn() };
    closeOrAdjustStatementUseCase = { execute: jest.fn() };
    decayInstallmentPlanUseCase = { execute: jest.fn() };
    refundInstallmentPlanUseCase = { execute: jest.fn() };
    undoInstallmentPlanTerminationUseCase = { execute: jest.fn() };
    getCreditCardPaymentPlanUseCase = { execute: jest.fn() };
    upsertCreditCardPaymentPlanUseCase = { execute: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CreditCardController],
      providers: [
        { provide: GetCreditCardsUseCase, useValue: getCreditCardsUseCase },
        { provide: CreateCreditCardUseCase, useValue: createCreditCardUseCase },
        { provide: UpdateCreditCardUseCase, useValue: updateCreditCardUseCase },
        { provide: ToggleArchiveCreditCardUseCase, useValue: toggleArchiveCreditCardUseCase },
        { provide: DeleteCreditCardUseCase, useValue: deleteCreditCardUseCase },
        { provide: CreateInstallmentPlanUseCase, useValue: createInstallmentPlanUseCase },
        { provide: UpdateInstallmentPlanUseCase, useValue: updateInstallmentPlanUseCase },
        { provide: DeleteInstallmentPlanUseCase, useValue: deleteInstallmentPlanUseCase },
        { provide: RecordCreditCardPaymentUseCase, useValue: recordCreditCardPaymentUseCase },
        { provide: RecordCreditCardRefundUseCase, useValue: recordCreditCardRefundUseCase },
        {
          provide: SetTransactionCycleOverrideUseCase,
          useValue: setTransactionCycleOverrideUseCase,
        },
        { provide: CloseOrAdjustStatementUseCase, useValue: closeOrAdjustStatementUseCase },
        { provide: DecayInstallmentPlanUseCase, useValue: decayInstallmentPlanUseCase },
        { provide: RefundInstallmentPlanUseCase, useValue: refundInstallmentPlanUseCase },
        {
          provide: UndoInstallmentPlanTerminationUseCase,
          useValue: undoInstallmentPlanTerminationUseCase,
        },
        { provide: GetCreditCardPaymentPlanUseCase, useValue: getCreditCardPaymentPlanUseCase },
        {
          provide: UpsertCreditCardPaymentPlanUseCase,
          useValue: upsertCreditCardPaymentPlanUseCase,
        },
      ],
    }).compile();

    controller = module.get(CreditCardController);
  });

  it('delegates card CRUD and archive/reactivate endpoints with parsed timezoneOffset', async () => {
    getCreditCardsUseCase.list.mockResolvedValue({ cards: [] });
    await controller.list(user);
    expect(getCreditCardsUseCase.list).toHaveBeenCalledWith('user-1', undefined);
    await controller.list(user, '');
    expect(getCreditCardsUseCase.list).toHaveBeenCalledWith('user-1', undefined);
    await controller.list(user, 'abc');
    expect(getCreditCardsUseCase.list).toHaveBeenCalledWith('user-1', undefined);
    await controller.list(user, '180');
    expect(getCreditCardsUseCase.list).toHaveBeenCalledWith('user-1', 180);

    const createBody = { name: 'Visa' } as never;
    await controller.create(user, createBody, '180');
    expect(createCreditCardUseCase.execute).toHaveBeenCalledWith('user-1', createBody, 180);

    await controller.getById(user, 'cc-1', '2026-10', '180');
    expect(getCreditCardsUseCase.getById).toHaveBeenCalledWith('user-1', 'cc-1', {
      period: '2026-10',
      timezoneOffset: 180,
    });

    const updateBody = { name: 'Visa Gold' } as never;
    await controller.update(user, 'cc-1', updateBody, '180');
    expect(updateCreditCardUseCase.execute).toHaveBeenCalledWith('user-1', 'cc-1', updateBody, 180);

    await controller.archive(user, 'cc-1', '180');
    expect(toggleArchiveCreditCardUseCase.archive).toHaveBeenCalledWith('user-1', 'cc-1', 180);

    await controller.reactivate(user, 'cc-1', '180');
    expect(toggleArchiveCreditCardUseCase.reactivate).toHaveBeenCalledWith('user-1', 'cc-1', 180);

    await controller.delete(user, 'cc-1', '180');
    expect(deleteCreditCardUseCase.execute).toHaveBeenCalledWith('user-1', 'cc-1', 180);
  });

  it('delegates payments, refunds, cycle overrides, and statement close/adjust endpoints', async () => {
    const payBody = { amount: 100 } as never;
    await controller.recordPayment(user, 'cc-1', payBody, '180');
    expect(recordCreditCardPaymentUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      payBody,
      180,
    );

    const refundBody = { amount: 50 } as never;
    await controller.recordRefund(user, 'cc-1', refundBody, '180');
    expect(recordCreditCardRefundUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      refundBody,
      180,
    );

    const overrideBody = { targetStatementPeriod: '2026-11' } as never;
    await controller.setTransactionCycleOverride(
      user,
      'cc-1',
      'tx-1',
      overrideBody,
      '2026-10',
      '0',
    );
    expect(setTransactionCycleOverrideUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      'tx-1',
      overrideBody,
      { requestedPeriod: '2026-10', timezoneOffset: 0 },
    );

    const closeBody = { action: 'CLOSE' } as never;
    await controller.closeOrAdjustStatement(user, 'cc-1', '2026-10', closeBody, '180');
    expect(closeOrAdjustStatementUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      '2026-10',
      closeBody,
      180,
    );
  });

  it('delegates installment plan creation, deletion, termination, and undo endpoints', async () => {
    const createPlanBody = { description: 'TV' } as never;
    await controller.createInstallmentPlan(user, 'cc-1', createPlanBody, '180');
    expect(createInstallmentPlanUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      createPlanBody,
      180,
    );

    const updatePlanBody = { description: 'TV Editada', pendingInstallments: [] } as never;
    await controller.updateInstallmentPlan(user, 'cc-1', 'plan-1', updatePlanBody, '180');
    expect(updateInstallmentPlanUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      'plan-1',
      updatePlanBody,
      180,
    );

    await controller.deleteInstallmentPlan(user, 'cc-1', 'plan-1', '180');
    expect(deleteInstallmentPlanUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      'plan-1',
      180,
    );

    const decayBody = { terminatedAtDate: '2026-10-15' } as never;
    await controller.decayInstallmentPlan(user, 'cc-1', 'plan-1', decayBody, '180');
    expect(decayInstallmentPlanUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      'plan-1',
      decayBody,
      180,
    );

    const refundPlanBody = { terminatedAtDate: '2026-10-15' } as never;
    await controller.refundInstallmentPlan(user, 'cc-1', 'plan-1', refundPlanBody, '180');
    expect(refundInstallmentPlanUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      'plan-1',
      refundPlanBody,
      180,
    );

    await controller.undoInstallmentPlanTermination(user, 'cc-1', 'plan-1', '180');
    expect(undoInstallmentPlanTerminationUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      'plan-1',
      180,
    );
  });

  it('parses months parameter cleanly (valid, missing, invalid) for payment plan endpoints', async () => {
    await controller.getPaymentPlan(user, 'cc-1');
    expect(getCreditCardPaymentPlanUseCase.execute).toHaveBeenCalledWith('user-1', 'cc-1', {
      monthsCount: 12,
      timezoneOffset: undefined,
    });

    await controller.getPaymentPlan(user, 'cc-1', 'bad', '180');
    expect(getCreditCardPaymentPlanUseCase.execute).toHaveBeenCalledWith('user-1', 'cc-1', {
      monthsCount: 12,
      timezoneOffset: 180,
    });

    await controller.getPaymentPlan(user, 'cc-1', '6', '180');
    expect(getCreditCardPaymentPlanUseCase.execute).toHaveBeenCalledWith('user-1', 'cc-1', {
      monthsCount: 6,
      timezoneOffset: 180,
    });

    const upsertBody = { items: [] } as never;
    await controller.upsertPaymentPlan(user, 'cc-1', upsertBody, '18', '-180');
    expect(upsertCreditCardPaymentPlanUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      upsertBody,
      { monthsCount: 18, timezoneOffset: -180 },
    );

    await controller.upsertPaymentPlan(user, 'cc-1', upsertBody, 'invalid');
    expect(upsertCreditCardPaymentPlanUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'cc-1',
      upsertBody,
      { monthsCount: 12, timezoneOffset: undefined },
    );
  });
});
