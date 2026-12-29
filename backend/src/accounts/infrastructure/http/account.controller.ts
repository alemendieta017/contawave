import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { AdjustAccountBalanceUseCase } from '../../application/use-cases/adjust-account-balance.use-case';
import { CreateAccountUseCase } from '../../application/use-cases/create-account.use-case';
import { DeleteAccountUseCase } from '../../application/use-cases/delete-account.use-case';
import { GetAccountsSummaryUseCase } from '../../application/use-cases/get-accounts-summary.use-case';
import { AccountsSummaryQueryPort } from '../../application/ports/accounts-summary-query.port';
import { UpdateAccountUseCase } from '../../application/use-cases/update-account.use-case';
import { AdjustAccountBalanceDto } from './dto/adjust-account-balance.dto';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

interface AuthenticatedUser {
  id: string;
}

@Controller('api/accounts')
@UseGuards(JwtAuthGuard)
export class AccountController {
  constructor(
    private readonly accountsSummaryQuery: AccountsSummaryQueryPort,
    private readonly createAccountUseCase: CreateAccountUseCase,
    private readonly getAccountsSummaryUseCase: GetAccountsSummaryUseCase,
    private readonly deleteAccountUseCase: DeleteAccountUseCase,
    private readonly updateAccountUseCase: UpdateAccountUseCase,
    private readonly adjustAccountBalanceUseCase: AdjustAccountBalanceUseCase,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser, @Query('status') status?: string) {
    return this.accountsSummaryQuery.listAccountsWithDetails(user.id, status);
  }

  @Get('summary')
  async summary(@CurrentUser() user: AuthenticatedUser) {
    return this.getAccountsSummaryUseCase.execute(user.id);
  }

  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateAccountDto) {
    return this.createAccountUseCase.execute(user.id, body);
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateAccountDto,
  ) {
    return this.updateAccountUseCase.execute(user.id, id, body);
  }

  @Post(':id/adjust-balance')
  async adjustBalance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: AdjustAccountBalanceDto,
  ) {
    return this.adjustAccountBalanceUseCase.execute(user.id, id, body);
  }

  @Delete(':id')
  async delete(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.deleteAccountUseCase.execute(user.id, id);
  }
}
