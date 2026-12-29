import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  CreateContactRequest,
  CreateContactRequestSchema,
  UpdateContactRequest,
  UpdateContactRequestSchema,
} from '@sistema-contable/shared';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { UserEntity } from '../../../auth/infrastructure/persistence/entities/user.entity';
import { ZodValidationPipe } from '../../../shared/infrastructure/http/pipes/zod-validation.pipe';
import { ContactsUseCase } from '../../application/use-cases/contacts.use-case';

@Controller('api/contacts')
@UseGuards(JwtAuthGuard)
export class ContactController {
  constructor(private readonly contactsUseCase: ContactsUseCase) {}

  @Get()
  async list(@CurrentUser() user: UserEntity) {
    return this.contactsUseCase.list(user.id);
  }

  @Post()
  async create(
    @CurrentUser() user: UserEntity,
    @Body(new ZodValidationPipe(CreateContactRequestSchema)) body: CreateContactRequest,
  ) {
    return this.contactsUseCase.create(user.id, body);
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateContactRequestSchema)) body: UpdateContactRequest,
  ) {
    return this.contactsUseCase.update(user.id, id, body);
  }

  @Delete(':id')
  async delete(@CurrentUser() user: UserEntity, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.contactsUseCase.delete(user.id, id);
  }
}
