import { Body, Controller, Get, Param, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { User } from '../../../auth/domain/models/user.model';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { UserCurrencyService } from '../../application/services/user-currency.service';
import { UpdateRateDto } from './dto/update-rate.dto';

@Controller('api/currencies')
@UseGuards(JwtAuthGuard)
export class CurrencyController {
  constructor(private readonly userCurrencyService: UserCurrencyService) {}

  @Get()
  async list(@CurrentUser() user: User) {
    return this.userCurrencyService.getCurrenciesForUser(user.id);
  }

  @Put(':id/rate')
  async updateRate(
    @CurrentUser() user: User,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateRateDto,
  ) {
    return this.userCurrencyService.upsertUserRate(user.id, id, body.rateToBase);
  }
}
