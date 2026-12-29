import { Contact } from '../models/commitment.model';

export interface CreateContactInput {
  userId: string;
  name: string;
  notes: string | null;
}

export abstract class ContactRepository {
  abstract findAllByUser(userId: string): Promise<Contact[]>;
  abstract findById(id: string, userId: string): Promise<Contact | null>;
  abstract findByNameIgnoreCase(
    userId: string,
    name: string,
    excludeId?: string,
  ): Promise<Contact | null>;
  abstract create(input: CreateContactInput): Promise<Contact>;
  abstract save(contact: Contact): Promise<Contact>;
  abstract delete(id: string, userId: string): Promise<void>;
}
