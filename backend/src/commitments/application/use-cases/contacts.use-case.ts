import { Injectable } from '@nestjs/common';
import {
  ContactDto,
  CreateContactRequest,
  CreateContactRequestSchema,
  UpdateContactRequest,
  UpdateContactRequestSchema,
} from '@sistema-contable/shared';
import {
  DomainConflictException,
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { Contact } from '../../domain/models/commitment.model';
import {
  calculateInstallmentDerived,
  roundMoney,
} from '../../domain/calculators/commitment-calculator';
import { CommitmentRepository } from '../../domain/repositories/commitment.repository';
import { ContactRepository } from '../../domain/repositories/contact.repository';

@Injectable()
export class ContactsUseCase {
  constructor(
    private readonly contactRepository: ContactRepository,
    private readonly commitmentRepository: CommitmentRepository,
  ) {}

  private async loadStatsByContact(
    userId: string,
    contactId?: string,
  ): Promise<Map<string, { receivable: number; payable: number; count: number }>> {
    const commitments = await this.commitmentRepository.findByUserForContactStats(
      userId,
      contactId,
    );

    const statsByContact = new Map<
      string,
      { receivable: number; payable: number; count: number }
    >();

    for (const c of commitments) {
      const current = statsByContact.get(c.contactId) || {
        receivable: 0,
        payable: 0,
        count: 0,
      };
      current.count += 1;

      const pending = (c.installments || []).reduce(
        (sum, inst) => sum + calculateInstallmentDerived(inst).pendingAmount,
        0,
      );
      if (c.direction === 'INFLOW') {
        current.receivable += pending;
      } else {
        current.payable += pending;
      }
      statsByContact.set(c.contactId, current);
    }

    return statsByContact;
  }

  private toContactDto(
    ct: Contact,
    stats: { receivable: number; payable: number; count: number } = {
      receivable: 0,
      payable: 0,
      count: 0,
    },
  ): ContactDto {
    return {
      id: ct.id,
      name: ct.name,
      notes: ct.notes ?? null,
      createdAt: ct.createdAt.toISOString(),
      activeReceivable: roundMoney(stats.receivable),
      activePayable: roundMoney(stats.payable),
      commitmentCount: stats.count,
    };
  }

  async list(userId: string): Promise<ContactDto[]> {
    const [contacts, statsByContact] = await Promise.all([
      this.contactRepository.findAllByUser(userId),
      this.loadStatsByContact(userId),
    ]);

    return contacts.map((ct) => this.toContactDto(ct, statsByContact.get(ct.id)));
  }

  async create(userId: string, dto: CreateContactRequest): Promise<ContactDto> {
    const parsed = CreateContactRequestSchema.parse(dto);
    const trimmedName = parsed.name.trim();

    const duplicate = await this.contactRepository.findByNameIgnoreCase(userId, trimmedName);
    if (duplicate) {
      throw new DomainConflictException(`Ya existe un contacto llamado "${duplicate.name}"`);
    }

    const saved = await this.contactRepository.create({
      userId,
      name: trimmedName,
      notes: parsed.notes ?? null,
    });

    return this.toContactDto(saved);
  }

  async update(userId: string, contactId: string, dto: UpdateContactRequest): Promise<ContactDto> {
    const parsed = UpdateContactRequestSchema.parse(dto);
    const contact = await this.contactRepository.findById(contactId, userId);
    if (!contact) {
      throw new EntityNotFoundException(`Contacto con ID ${contactId} no encontrado`);
    }

    if (parsed.name !== undefined) {
      const trimmedName = parsed.name.trim();
      const duplicate = await this.contactRepository.findByNameIgnoreCase(
        userId,
        trimmedName,
        contactId,
      );
      if (duplicate) {
        throw new DomainConflictException(`Ya existe otro contacto llamado "${duplicate.name}"`);
      }
      contact.name = trimmedName;
    }

    if (parsed.notes !== undefined) {
      contact.notes = parsed.notes ?? null;
    }

    const saved = await this.contactRepository.save(contact);
    const statsByContact = await this.loadStatsByContact(userId, saved.id);
    return this.toContactDto(saved, statsByContact.get(saved.id));
  }

  async delete(userId: string, contactId: string): Promise<{ success: boolean }> {
    const contact = await this.contactRepository.findById(contactId, userId);
    if (!contact) {
      throw new EntityNotFoundException(`Contacto con ID ${contactId} no encontrado`);
    }

    const linkedCount = await this.commitmentRepository.countByContact(userId, contactId);
    if (linkedCount > 0) {
      throw new DomainValidationException(
        'No se puede eliminar este contacto porque tiene compromisos registrados',
      );
    }

    await this.contactRepository.delete(contactId, userId);
    return { success: true };
  }
}
