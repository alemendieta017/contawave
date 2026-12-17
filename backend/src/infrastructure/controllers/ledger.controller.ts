import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  UseGuards,
  Query,
  Param,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TransactionEntity } from '../database/entities/transaction.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserEntity } from '../database/entities/user.entity';
import { CreateTransactionUseCase } from '../../application/ledger/create-transaction.use-case';
import { UpdateTransactionUseCase } from '../../application/ledger/update-transaction.use-case';
import { DeleteTransactionUseCase } from '../../application/ledger/delete-transaction.use-case';
import { UserCurrencyService } from '../../application/currencies/user-currency.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';

@Controller('api/transactions')
@UseGuards(JwtAuthGuard)
export class LedgerController {
  constructor(
    private readonly createTransactionUseCase: CreateTransactionUseCase,
    private readonly updateTransactionUseCase: UpdateTransactionUseCase,
    private readonly deleteTransactionUseCase: DeleteTransactionUseCase,
    @InjectRepository(TransactionEntity)
    private readonly transactionRepository: Repository<TransactionEntity>,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private async enrichTransactionCurrencies(
    userId: string,
    transactions: TransactionEntity[],
  ): Promise<TransactionEntity[]> {
    const hasAccountCurrency = transactions.some((tx) =>
      (tx.entries || []).some((entry) => Boolean(entry.account?.currency)),
    );
    if (!hasAccountCurrency) {
      return transactions;
    }

    const currencies = await this.userCurrencyService.getCurrenciesForUser(userId);
    const currencyById = new Map(currencies.map((c) => [c.id, c]));

    for (const tx of transactions) {
      for (const entry of tx.entries || []) {
        const account = entry.account;
        if (account?.currency) {
          const userCurrency = currencyById.get(account.currencyId);
          if (userCurrency) {
            account.currency = {
              ...account.currency,
              isBase: userCurrency.isBase,
              rateToBase: userCurrency.rateToBase,
            };
          }
        }
      }
    }

    return transactions;
  }

  @Get()
  async list(
    @CurrentUser() user: UserEntity,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const query = this.transactionRepository
      .createQueryBuilder('tx')
      .leftJoinAndSelect('tx.entries', 'entry')
      .leftJoinAndSelect('entry.account', 'account')
      .leftJoinAndSelect('account.currency', 'currency')
      .where('tx.userId = :userId', { userId: user.id });

    if (startDate) {
      query.andWhere('tx.accountingDate >= :startDate', { startDate });
    }
    if (endDate) {
      query.andWhere('tx.accountingDate <= :endDate', { endDate });
    }

    const transactions = await query
      .orderBy('tx.accountingDate', 'DESC')
      .addOrderBy('tx.createdAt', 'DESC')
      .addOrderBy('tx.id', 'DESC')
      .getMany();

    return this.enrichTransactionCurrencies(user.id, transactions);
  }

  @Post()
  async create(@CurrentUser() user: UserEntity, @Body() body: CreateTransactionDto) {
    return this.createTransactionUseCase.execute(user.id, body);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: UserEntity, @Param('id') id: string) {
    const tx = await this.transactionRepository.findOne({
      where: { id, userId: user.id },
      relations: ['entries', 'entries.account', 'entries.account.currency'],
    });
    if (!tx) {
      throw new NotFoundException(`Transaction with ID ${id} not found`);
    }
    await this.enrichTransactionCurrencies(user.id, [tx]);
    return tx;
  }

  @Put(':id')
  async update(
    @CurrentUser() user: UserEntity,
    @Param('id') id: string,
    @Body() body: CreateTransactionDto,
  ) {
    return this.updateTransactionUseCase.execute(user.id, id, body);
  }

  @Delete(':id')
  async delete(@CurrentUser() user: UserEntity, @Param('id') id: string) {
    return this.deleteTransactionUseCase.execute(user.id, id);
  }
}
