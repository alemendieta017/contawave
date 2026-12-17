import { Body, Controller, Get, Param, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserEntity } from '../database/entities/user.entity';
import { UserCurrencyService } from '../../application/currencies/user-currency.service';
import { UpdateRateDto } from './dto/update-rate.dto';

@Controller('api/currencies')
@UseGuards(JwtAuthGuard)
export class CurrencyController {
  constructor(private readonly userCurrencyService: UserCurrencyService) {}

  @Get()
  async list(@CurrentUser() user: UserEntity) {
    return this.userCurrencyService.getCurrenciesForUser(user.id);
  }

  @Put(':id/rate')
  async updateRate(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateRateDto,
  ) {
    return this.userCurrencyService.upsertUserRate(user.id, id, body.rateToBase);
  }
}
