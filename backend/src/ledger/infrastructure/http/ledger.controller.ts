import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { CreateTransactionUseCase } from '../../application/use-cases/create-transaction.use-case';
import { DeleteTransactionUseCase } from '../../application/use-cases/delete-transaction.use-case';
import { LedgerQueryPort } from '../../application/ports/ledger-query.port';
import { UpdateTransactionUseCase } from '../../application/use-cases/update-transaction.use-case';
import { CreateTransactionDto } from './dto/create-transaction.dto';

interface AuthenticatedUser {
  id: string;
}

@Controller('api/transactions')
@UseGuards(JwtAuthGuard)
export class LedgerController {
  constructor(
    private readonly createTransactionUseCase: CreateTransactionUseCase,
    private readonly updateTransactionUseCase: UpdateTransactionUseCase,
    private readonly deleteTransactionUseCase: DeleteTransactionUseCase,
    private readonly ledgerQueryPort: LedgerQueryPort,
  ) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.ledgerQueryPort.listTransactions(user.id, startDate, endDate);
  }

  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateTransactionDto) {
    return this.createTransactionUseCase.execute(user.id, body);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    const tx = await this.ledgerQueryPort.getTransactionById(user.id, id);
    if (!tx) {
      throw new EntityNotFoundException(`Transaction with ID ${id} not found`);
    }
    return tx;
  }

  @Put(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CreateTransactionDto,
  ) {
    return this.updateTransactionUseCase.execute(user.id, id, body);
  }

  @Delete(':id')
  async delete(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.deleteTransactionUseCase.execute(user.id, id);
  }
}
