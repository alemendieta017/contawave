import { Test, TestingModule } from '@nestjs/testing';
import { UserEntity } from '@/auth/infrastructure/persistence/entities/user.entity';
import { ContactsUseCase } from '@/commitments/application/use-cases/contacts.use-case';
import { ContactController } from '@/commitments/infrastructure/http/contact.controller';

describe('ContactController', () => {
  let controller: ContactController;
  let contactsUseCase: {
    list: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };

  const user = { id: 'user-1' } as UserEntity;

  beforeEach(async () => {
    contactsUseCase = {
      list: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContactController],
      providers: [{ provide: ContactsUseCase, useValue: contactsUseCase }],
    }).compile();

    controller = module.get(ContactController);
  });

  it('list delegates to contactsUseCase.list', async () => {
    const expected = [{ id: 'c-1', name: 'Ana' }];
    contactsUseCase.list.mockResolvedValue(expected);

    const res = await controller.list(user);

    expect(contactsUseCase.list).toHaveBeenCalledWith('user-1');
    expect(res).toEqual(expected);
  });

  it('create delegates to contactsUseCase.create', async () => {
    const dto = { name: 'Ana', notes: 'Cliente' };
    contactsUseCase.create.mockResolvedValue({ id: 'c-1', ...dto });

    const res = await controller.create(user, dto);

    expect(contactsUseCase.create).toHaveBeenCalledWith('user-1', dto);
    expect(res).toEqual({ id: 'c-1', ...dto });
  });

  it('update delegates to contactsUseCase.update', async () => {
    const dto = { name: 'Ana Maria', notes: null };
    contactsUseCase.update.mockResolvedValue({ id: 'c-1', ...dto });

    const res = await controller.update(user, 'c-1', dto);

    expect(contactsUseCase.update).toHaveBeenCalledWith('user-1', 'c-1', dto);
    expect(res).toEqual({ id: 'c-1', ...dto });
  });

  it('delete delegates to contactsUseCase.delete', async () => {
    contactsUseCase.delete.mockResolvedValue({ success: true });

    const res = await controller.delete(user, 'c-1');

    expect(contactsUseCase.delete).toHaveBeenCalledWith('user-1', 'c-1');
    expect(res).toEqual({ success: true });
  });
});
