import { Injectable } from '@nestjs/common';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { Contact } from '../../../domain/models/commitment.model';
import {
  ContactRepository,
  CreateContactInput,
} from '../../../domain/repositories/contact.repository';
import { ContactEntity } from '../entities/contact.entity';
import { CommitmentPersistenceMapper } from '../mappers/commitment.mapper';

@Injectable()
export class TypeOrmContactRepository extends ContactRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findAllByUser(userId: string): Promise<Contact[]> {
    const entities = await this.txManager.getManager().find(ContactEntity, {
      where: { userId },
      order: { name: 'ASC' },
    });
    return entities.map((e) => CommitmentPersistenceMapper.toDomainContact(e));
  }

  async findById(id: string, userId: string): Promise<Contact | null> {
    const entity = await this.txManager.getManager().findOne(ContactEntity, {
      where: { id, userId },
    });
    return entity ? CommitmentPersistenceMapper.toDomainContact(entity) : null;
  }

  async findByNameIgnoreCase(
    userId: string,
    name: string,
    excludeId?: string,
  ): Promise<Contact | null> {
    const qb = this.txManager
      .getManager()
      .createQueryBuilder(ContactEntity, 'contact')
      .where('contact.userId = :userId', { userId })
      .andWhere('LOWER(contact.name) = LOWER(:name)', { name });

    if (excludeId) {
      qb.andWhere('contact.id != :excludeId', { excludeId });
    }

    const entity = await qb.getOne();
    return entity ? CommitmentPersistenceMapper.toDomainContact(entity) : null;
  }

  async create(input: CreateContactInput): Promise<Contact> {
    const manager = this.txManager.getManager();
    const entity = manager.create(ContactEntity, {
      userId: input.userId,
      name: input.name,
      notes: input.notes ?? null,
    });
    const saved = await manager.save(ContactEntity, entity);
    return CommitmentPersistenceMapper.toDomainContact(saved);
  }

  async save(contact: Contact): Promise<Contact> {
    const manager = this.txManager.getManager();
    const entity = await manager.findOne(ContactEntity, {
      where: { id: contact.id, userId: contact.userId },
    });
    if (!entity) {
      throw new Error(`Contact ${contact.id} not found`);
    }
    entity.name = contact.name;
    entity.notes = contact.notes ?? null;
    const saved = await manager.save(ContactEntity, entity);
    return CommitmentPersistenceMapper.toDomainContact(saved);
  }

  async delete(id: string, userId: string): Promise<void> {
    await this.txManager.getManager().delete(ContactEntity, { id, userId });
  }
}
