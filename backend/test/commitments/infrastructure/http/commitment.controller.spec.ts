import { Test, TestingModule } from '@nestjs/testing';
import { UserEntity } from '@/auth/infrastructure/persistence/entities/user.entity';
import { CreateCommitmentUseCase } from '@/commitments/application/use-cases/create-commitment.use-case';
import { DeleteCommitmentSettlementUseCase } from '@/commitments/application/use-cases/delete-commitment-settlement.use-case';
import { DeleteCommitmentUseCase } from '@/commitments/application/use-cases/delete-commitment.use-case';
import { ForgiveCommitmentInstallmentUseCase } from '@/commitments/application/use-cases/forgive-commitment-installment.use-case';
import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import { ManageCommitmentInstallmentsUseCase } from '@/commitments/application/use-cases/manage-commitment-installments.use-case';
import { RescheduleCommitmentInstallmentUseCase } from '@/commitments/application/use-cases/reschedule-commitment-installment.use-case';
import { SettleCommitmentInstallmentUseCase } from '@/commitments/application/use-cases/settle-commitment-installment.use-case';
import { UpdateCommitmentUseCase } from '@/commitments/application/use-cases/update-commitment.use-case';
import { CommitmentController } from '@/commitments/infrastructure/http/commitment.controller';

describe('CommitmentController', () => {
  let controller: CommitmentController;
  let getCommitmentsUseCase: { list: jest.Mock; getById: jest.Mock };
  let createCommitmentUseCase: { execute: jest.Mock };
  let updateCommitmentUseCase: { execute: jest.Mock };
  let deleteCommitmentUseCase: { execute: jest.Mock };
  let manageInstallmentsUseCase: { addInstallment: jest.Mock; deleteInstallment: jest.Mock };
  let settleInstallmentUseCase: { execute: jest.Mock };
  let forgiveInstallmentUseCase: { execute: jest.Mock };
  let rescheduleInstallmentUseCase: { execute: jest.Mock };
  let deleteSettlementUseCase: { execute: jest.Mock };

  const user = { id: 'user-1' } as UserEntity;

  beforeEach(async () => {
    getCommitmentsUseCase = { list: jest.fn(), getById: jest.fn() };
    createCommitmentUseCase = { execute: jest.fn() };
    updateCommitmentUseCase = { execute: jest.fn() };
    deleteCommitmentUseCase = { execute: jest.fn() };
    manageInstallmentsUseCase = { addInstallment: jest.fn(), deleteInstallment: jest.fn() };
    settleInstallmentUseCase = { execute: jest.fn() };
    forgiveInstallmentUseCase = { execute: jest.fn() };
    rescheduleInstallmentUseCase = { execute: jest.fn() };
    deleteSettlementUseCase = { execute: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CommitmentController],
      providers: [
        { provide: GetCommitmentsUseCase, useValue: getCommitmentsUseCase },
        { provide: CreateCommitmentUseCase, useValue: createCommitmentUseCase },
        { provide: UpdateCommitmentUseCase, useValue: updateCommitmentUseCase },
        { provide: DeleteCommitmentUseCase, useValue: deleteCommitmentUseCase },
        { provide: ManageCommitmentInstallmentsUseCase, useValue: manageInstallmentsUseCase },
        { provide: SettleCommitmentInstallmentUseCase, useValue: settleInstallmentUseCase },
        { provide: ForgiveCommitmentInstallmentUseCase, useValue: forgiveInstallmentUseCase },
        { provide: RescheduleCommitmentInstallmentUseCase, useValue: rescheduleInstallmentUseCase },
        { provide: DeleteCommitmentSettlementUseCase, useValue: deleteSettlementUseCase },
      ],
    }).compile();

    controller = module.get(CommitmentController);
  });

  it('list delegates with parsed timezoneOffset and handles empty or invalid offsets', async () => {
    getCommitmentsUseCase.list.mockResolvedValue({ kpis: {}, commitments: [] });

    await controller.list(user);
    expect(getCommitmentsUseCase.list).toHaveBeenCalledWith('user-1', undefined);

    await controller.list(user, '');
    expect(getCommitmentsUseCase.list).toHaveBeenCalledWith('user-1', undefined);

    await controller.list(user, 'not-a-number');
    expect(getCommitmentsUseCase.list).toHaveBeenCalledWith('user-1', undefined);

    await controller.list(user, '180');
    expect(getCommitmentsUseCase.list).toHaveBeenCalledWith('user-1', 180);
  });

  it('getById delegates to getCommitmentsUseCase.getById', async () => {
    getCommitmentsUseCase.getById.mockResolvedValue({ id: 'com-1' });

    const res = await controller.getById(user, 'com-1', '-180');

    expect(getCommitmentsUseCase.getById).toHaveBeenCalledWith('user-1', 'com-1', -180);
    expect(res).toEqual({ id: 'com-1' });
  });

  it('create, update, and delete delegate to their respective use cases', async () => {
    const createBody = { description: 'Test' } as never;
    createCommitmentUseCase.execute.mockResolvedValue({ id: 'com-1' });
    expect(await controller.create(user, createBody)).toEqual({ id: 'com-1' });
    expect(createCommitmentUseCase.execute).toHaveBeenCalledWith('user-1', createBody);

    const updateBody = { description: 'Updated' } as never;
    updateCommitmentUseCase.execute.mockResolvedValue({ id: 'com-1', description: 'Updated' });
    expect(await controller.update(user, 'com-1', updateBody)).toEqual({
      id: 'com-1',
      description: 'Updated',
    });
    expect(updateCommitmentUseCase.execute).toHaveBeenCalledWith('user-1', 'com-1', updateBody);

    deleteCommitmentUseCase.execute.mockResolvedValue({ success: true });
    expect(await controller.delete(user, 'com-1')).toEqual({ success: true });
    expect(deleteCommitmentUseCase.execute).toHaveBeenCalledWith('user-1', 'com-1');
  });

  it('installment and settlement endpoints delegate with expected parameters', async () => {
    const settleBody = { amount: 100, cashAccountId: 'cash-1', settledAt: '2026-08-15' } as never;
    settleInstallmentUseCase.execute.mockResolvedValue({ id: 'com-1' });
    await controller.settleInstallment(user, 'inst-1', settleBody);
    expect(settleInstallmentUseCase.execute).toHaveBeenCalledWith('user-1', 'inst-1', settleBody);

    const forgiveBody = { amount: 50, settledAt: '2026-08-15' } as never;
    forgiveInstallmentUseCase.execute.mockResolvedValue({ id: 'com-1' });
    await controller.forgiveInstallment(user, 'inst-1', forgiveBody);
    expect(forgiveInstallmentUseCase.execute).toHaveBeenCalledWith('user-1', 'inst-1', forgiveBody);

    const rescheduleBody = { dueDate: '2026-09-01' } as never;
    rescheduleInstallmentUseCase.execute.mockResolvedValue({ id: 'com-1' });
    await controller.rescheduleInstallment(user, 'inst-1', rescheduleBody);
    expect(rescheduleInstallmentUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'inst-1',
      rescheduleBody,
    );

    deleteSettlementUseCase.execute.mockResolvedValue({ success: true });
    await controller.deleteSettlement(user, 'set-1');
    expect(deleteSettlementUseCase.execute).toHaveBeenCalledWith('user-1', 'set-1');

    const addBody = { dueDate: null, amount: 200 } as never;
    manageInstallmentsUseCase.addInstallment.mockResolvedValue({ id: 'com-1' });
    await controller.addInstallment(user, 'com-1', addBody);
    expect(manageInstallmentsUseCase.addInstallment).toHaveBeenCalledWith(
      'user-1',
      'com-1',
      addBody,
    );

    manageInstallmentsUseCase.deleteInstallment.mockResolvedValue({ id: 'com-1' });
    await controller.deleteInstallment(user, 'com-1', 'inst-2');
    expect(manageInstallmentsUseCase.deleteInstallment).toHaveBeenCalledWith(
      'user-1',
      'com-1',
      'inst-2',
    );
  });
});
