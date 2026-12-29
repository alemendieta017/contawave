import { ZodError } from 'zod';
import { ContactsUseCase } from '@/commitments/application/use-cases/contacts.use-case';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
  Contact,
} from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { ContactRepository } from '@/commitments/domain/repositories/contact.repository';
import {
  DomainConflictException,
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('ContactsUseCase', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const contactId = '22222222-2222-4222-8222-222222222222';

  let contactRepository: jest.Mocked<ContactRepository>;
  let commitmentRepository: jest.Mocked<CommitmentRepository>;
  let useCase: ContactsUseCase;

  beforeEach(() => {
    contactRepository = {
      findAllByUser: jest.fn(),
      findById: jest.fn(),
      findByNameIgnoreCase: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    } as unknown as jest.Mocked<ContactRepository>;

    commitmentRepository = {
      findByUserForContactStats: jest.fn(),
      countByContact: jest.fn(),
    } as unknown as jest.Mocked<CommitmentRepository>;

    useCase = new ContactsUseCase(contactRepository, commitmentRepository);
  });

  describe('list', () => {
    it('returns contacts enriched with activeReceivable, activePayable, and commitmentCount', async () => {
      const createdAt = new Date('2026-08-01T10:00:00.000Z');
      contactRepository.findAllByUser.mockResolvedValue([
        new Contact('c-1', userId, 'Cliente A', 'Frecuente', createdAt),
        new Contact('c-2', userId, 'Contacto Sin Mov', null, createdAt),
      ]);

      commitmentRepository.findByUserForContactStats.mockResolvedValue([
        new Commitment(
          'com-1',
          userId,
          'c-1',
          'INFLOW',
          'CATEGORY',
          'Servicio',
          null,
          1000,
          'cat-1',
          null,
          'ar',
          'tx-1',
          createdAt,
          [
            new CommitmentInstallment('i1', 'com-1', 1, '2026-09-01', 1000, [
              new CommitmentSettlement('s1', 'i1', 'txs', 'jes', 'CASH', 350, '2026-08-10'),
            ]),
          ],
        ),
        new Commitment(
          'com-2',
          userId,
          'c-1',
          'OUTFLOW',
          'CATEGORY',
          'Compra',
          null,
          400,
          'cat-2',
          null,
          'ap',
          'tx-2',
          createdAt,
          [new CommitmentInstallment('i2', 'com-2', 1, null, 400, [])],
        ),
      ]);

      const result = await useCase.list(userId);

      expect(result).toEqual([
        {
          id: 'c-1',
          name: 'Cliente A',
          notes: 'Frecuente',
          createdAt: '2026-08-01T10:00:00.000Z',
          activeReceivable: 650,
          activePayable: 400,
          commitmentCount: 2,
        },
        {
          id: 'c-2',
          name: 'Contacto Sin Mov',
          notes: null,
          createdAt: '2026-08-01T10:00:00.000Z',
          activeReceivable: 0,
          activePayable: 0,
          commitmentCount: 0,
        },
      ]);
    });
  });

  describe('create', () => {
    it('trims name, checks duplicates case-insensitively, and creates contact', async () => {
      const createdAt = new Date('2026-08-15T12:00:00.000Z');
      contactRepository.findByNameIgnoreCase.mockResolvedValue(null);
      contactRepository.create.mockResolvedValue(
        new Contact(contactId, userId, 'Juan Pérez', 'Amigo', createdAt),
      );

      const res = await useCase.create(userId, { name: '  Juan Pérez  ', notes: 'Amigo' });

      expect(contactRepository.findByNameIgnoreCase).toHaveBeenCalledWith(userId, 'Juan Pérez');
      expect(contactRepository.create).toHaveBeenCalledWith({
        userId,
        name: 'Juan Pérez',
        notes: 'Amigo',
      });
      expect(res).toEqual({
        id: contactId,
        name: 'Juan Pérez',
        notes: 'Amigo',
        createdAt: '2026-08-15T12:00:00.000Z',
        activeReceivable: 0,
        activePayable: 0,
        commitmentCount: 0,
      });
    });

    it('throws DomainConflictException when duplicate contact name exists', async () => {
      contactRepository.findByNameIgnoreCase.mockResolvedValue(
        new Contact('existing', userId, 'Juan Pérez'),
      );

      await expect(useCase.create(userId, { name: 'juan pérez' })).rejects.toThrow(
        DomainConflictException,
      );
      expect(contactRepository.create).not.toHaveBeenCalled();
    });

    it('rejects invalid input via Zod schema', async () => {
      await expect(useCase.create(userId, { name: '' })).rejects.toThrow(ZodError);
    });
  });

  describe('update', () => {
    it('updates name and notes and returns refreshed contact stats', async () => {
      const createdAt = new Date('2026-08-01T10:00:00.000Z');
      const existing = new Contact(contactId, userId, 'Viejo Nombre', null, createdAt);
      contactRepository.findById.mockResolvedValue(existing);
      contactRepository.findByNameIgnoreCase.mockResolvedValue(null);
      contactRepository.save.mockImplementation(async (c) => c);
      commitmentRepository.findByUserForContactStats.mockResolvedValue([
        new Commitment(
          'com-1',
          userId,
          contactId,
          'INFLOW',
          'CATEGORY',
          'Cobro',
          null,
          200,
          'cat-1',
          null,
          'ar',
          'tx-1',
          createdAt,
          [new CommitmentInstallment('i1', 'com-1', 1, '2026-09-01', 200, [])],
        ),
      ]);

      const updated = await useCase.update(userId, contactId, {
        name: '  Nuevo Nombre ',
        notes: 'Actualizado',
      });

      expect(contactRepository.findByNameIgnoreCase).toHaveBeenCalledWith(
        userId,
        'Nuevo Nombre',
        contactId,
      );
      expect(updated.name).toBe('Nuevo Nombre');
      expect(updated.notes).toBe('Actualizado');
      expect(updated.activeReceivable).toBe(200);
      expect(updated.commitmentCount).toBe(1);
    });

    it('throws EntityNotFoundException if contact does not exist', async () => {
      contactRepository.findById.mockResolvedValue(null);

      await expect(useCase.update(userId, contactId, { name: 'Test' })).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('throws DomainConflictException when renaming to another existing contact', async () => {
      contactRepository.findById.mockResolvedValue(new Contact(contactId, userId, 'Original'));
      contactRepository.findByNameIgnoreCase.mockResolvedValue(
        new Contact('other-id', userId, 'Duplicado'),
      );

      await expect(useCase.update(userId, contactId, { name: 'duplicado' })).rejects.toThrow(
        DomainConflictException,
      );
      expect(contactRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('deletes contact when no commitments are linked', async () => {
      contactRepository.findById.mockResolvedValue(new Contact(contactId, userId, 'Contacto'));
      commitmentRepository.countByContact.mockResolvedValue(0);

      const res = await useCase.delete(userId, contactId);

      expect(contactRepository.delete).toHaveBeenCalledWith(contactId, userId);
      expect(res).toEqual({ success: true });
    });

    it('throws EntityNotFoundException if contact does not exist', async () => {
      contactRepository.findById.mockResolvedValue(null);

      await expect(useCase.delete(userId, contactId)).rejects.toThrow(EntityNotFoundException);
    });

    it('throws DomainValidationException if contact has registered commitments', async () => {
      contactRepository.findById.mockResolvedValue(new Contact(contactId, userId, 'Con Deudas'));
      commitmentRepository.countByContact.mockResolvedValue(2);

      await expect(useCase.delete(userId, contactId)).rejects.toThrow(DomainValidationException);
      expect(contactRepository.delete).not.toHaveBeenCalled();
    });
  });
});
