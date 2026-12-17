import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CloseOrAdjustStatementRequest,
  CloseOrAdjustStatementRequestSchema,
  CreateCreditCardInstallmentPlanRequest,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequest,
  CreateCreditCardRequestSchema,
  DecayInstallmentPlanRequest,
  DecayInstallmentPlanRequestSchema,
  RecordCreditCardPaymentRequest,
  RecordCreditCardPaymentRequestSchema,
  RecordCreditCardRefundRequest,
  RecordCreditCardRefundRequestSchema,
  RefundInstallmentPlanRequest,
  RefundInstallmentPlanRequestSchema,
  SetTransactionCycleOverrideRequest,
  SetTransactionCycleOverrideRequestSchema,
  UpdateCreditCardRequest,
  UpdateCreditCardRequestSchema,
  UpsertCreditCardPaymentPlanRequest,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserEntity } from '../database/entities/user.entity';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { GetCreditCardsUseCase } from '../../application/credit-cards/get-credit-cards.use-case';
import { CreateCreditCardUseCase } from '../../application/credit-cards/create-credit-card.use-case';
import { UpdateCreditCardUseCase } from '../../application/credit-cards/update-credit-card.use-case';
import { ToggleArchiveCreditCardUseCase } from '../../application/credit-cards/toggle-archive-credit-card.use-case';
import { DeleteCreditCardUseCase } from '../../application/credit-cards/delete-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '../../application/credit-cards/create-installment-plan.use-case';
import { DeleteInstallmentPlanUseCase } from '../../application/credit-cards/delete-installment-plan.use-case';
import { RecordCreditCardPaymentUseCase } from '../../application/credit-cards/record-credit-card-payment.use-case';
import { RecordCreditCardRefundUseCase } from '../../application/credit-cards/record-credit-card-refund.use-case';
import { SetTransactionCycleOverrideUseCase } from '../../application/credit-cards/set-transaction-cycle-override.use-case';
import { CloseOrAdjustStatementUseCase } from '../../application/credit-cards/close-or-adjust-statement.use-case';
import { DecayInstallmentPlanUseCase } from '../../application/credit-cards/decay-installment-plan.use-case';
import { RefundInstallmentPlanUseCase } from '../../application/credit-cards/refund-installment-plan.use-case';
import { UndoInstallmentPlanTerminationUseCase } from '../../application/credit-cards/undo-installment-plan-termination.use-case';
import { GetCreditCardPaymentPlanUseCase } from '../../application/credit-cards/get-credit-card-payment-plan.use-case';
import { UpsertCreditCardPaymentPlanUseCase } from '../../application/credit-cards/upsert-credit-card-payment-plan.use-case';

@Controller('api/credit-cards')
@UseGuards(JwtAuthGuard)
export class CreditCardController {
  constructor(
    private readonly getCreditCardsUseCase: GetCreditCardsUseCase,
    private readonly createCreditCardUseCase: CreateCreditCardUseCase,
    private readonly updateCreditCardUseCase: UpdateCreditCardUseCase,
    private readonly toggleArchiveCreditCardUseCase: ToggleArchiveCreditCardUseCase,
    private readonly deleteCreditCardUseCase: DeleteCreditCardUseCase,
    private readonly createInstallmentPlanUseCase: CreateInstallmentPlanUseCase,
    private readonly deleteInstallmentPlanUseCase: DeleteInstallmentPlanUseCase,
    private readonly recordCreditCardPaymentUseCase: RecordCreditCardPaymentUseCase,
    private readonly recordCreditCardRefundUseCase: RecordCreditCardRefundUseCase,
    private readonly setTransactionCycleOverrideUseCase: SetTransactionCycleOverrideUseCase,
    private readonly closeOrAdjustStatementUseCase: CloseOrAdjustStatementUseCase,
    private readonly decayInstallmentPlanUseCase: DecayInstallmentPlanUseCase,
    private readonly refundInstallmentPlanUseCase: RefundInstallmentPlanUseCase,
    private readonly undoInstallmentPlanTerminationUseCase: UndoInstallmentPlanTerminationUseCase,
    private readonly getCreditCardPaymentPlanUseCase: GetCreditCardPaymentPlanUseCase,
    private readonly upsertCreditCardPaymentPlanUseCase: UpsertCreditCardPaymentPlanUseCase,
  ) {}

  private parseTimezoneOffset(raw?: string): number | undefined {
    if (raw === undefined || raw === '') return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  @Get()
  async list(@CurrentUser() user: UserEntity, @Query('timezoneOffset') timezoneOffset?: string) {
    return this.getCreditCardsUseCase.list(user.id, this.parseTimezoneOffset(timezoneOffset));
  }

  @Post()
  async create(
    @CurrentUser() user: UserEntity,
    @Body(new ZodValidationPipe(CreateCreditCardRequestSchema)) body: CreateCreditCardRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.createCreditCardUseCase.execute(
      user.id,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Get(':id')
  async getById(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('period') period?: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.getCreditCardsUseCase.getById(user.id, id, {
      period,
      timezoneOffset: this.parseTimezoneOffset(timezoneOffset),
    });
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateCreditCardRequestSchema)) body: UpdateCreditCardRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.updateCreditCardUseCase.execute(
      user.id,
      id,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/archive')
  async archive(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.toggleArchiveCreditCardUseCase.archive(
      user.id,
      id,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/reactivate')
  async reactivate(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.toggleArchiveCreditCardUseCase.reactivate(
      user.id,
      id,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Delete(':id')
  async delete(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.deleteCreditCardUseCase.execute(
      user.id,
      id,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/installment-plans')
  async createInstallmentPlan(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(CreateCreditCardInstallmentPlanRequestSchema))
    body: CreateCreditCardInstallmentPlanRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.createInstallmentPlanUseCase.execute(
      user.id,
      id,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Delete(':id/installment-plans/:planId')
  async deleteInstallmentPlan(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.deleteInstallmentPlanUseCase.execute(
      user.id,
      id,
      planId,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/payments')
  async recordPayment(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(RecordCreditCardPaymentRequestSchema))
    body: RecordCreditCardPaymentRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.recordCreditCardPaymentUseCase.execute(
      user.id,
      id,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/refunds')
  async recordRefund(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(RecordCreditCardRefundRequestSchema))
    body: RecordCreditCardRefundRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.recordCreditCardRefundUseCase.execute(
      user.id,
      id,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Put(':id/transactions/:txId/cycle-override')
  async setTransactionCycleOverride(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('txId', new ParseUUIDPipe()) txId: string,
    @Body(new ZodValidationPipe(SetTransactionCycleOverrideRequestSchema))
    body: SetTransactionCycleOverrideRequest,
    @Query('requestedPeriod') requestedPeriod?: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.setTransactionCycleOverrideUseCase.execute(user.id, id, txId, body, {
      requestedPeriod,
      timezoneOffset: this.parseTimezoneOffset(timezoneOffset),
    });
  }

  @Post(':id/statements/:period/close')
  async closeOrAdjustStatement(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('period') period: string,
    @Body(new ZodValidationPipe(CloseOrAdjustStatementRequestSchema))
    body: CloseOrAdjustStatementRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.closeOrAdjustStatementUseCase.execute(
      user.id,
      id,
      period,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/installment-plans/:planId/decay')
  async decayInstallmentPlan(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Body(new ZodValidationPipe(DecayInstallmentPlanRequestSchema))
    body: DecayInstallmentPlanRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.decayInstallmentPlanUseCase.execute(
      user.id,
      id,
      planId,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/installment-plans/:planId/refund')
  async refundInstallmentPlan(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Body(new ZodValidationPipe(RefundInstallmentPlanRequestSchema))
    body: RefundInstallmentPlanRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.refundInstallmentPlanUseCase.execute(
      user.id,
      id,
      planId,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/installment-plans/:planId/undo-termination')
  async undoInstallmentPlanTermination(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.undoInstallmentPlanTerminationUseCase.execute(
      user.id,
      id,
      planId,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Get(':id/payment-plan')
  async getPaymentPlan(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('months') months?: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    const parsedMonths = months ? Number(months) : 12;
    return this.getCreditCardPaymentPlanUseCase.execute(user.id, id, {
      monthsCount: Number.isFinite(parsedMonths) ? parsedMonths : 12,
      timezoneOffset: this.parseTimezoneOffset(timezoneOffset),
    });
  }

  @Put(':id/payment-plan')
  async upsertPaymentPlan(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpsertCreditCardPaymentPlanRequestSchema))
    body: UpsertCreditCardPaymentPlanRequest,
    @Query('months') months?: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    const parsedMonths = months ? Number(months) : 12;
    return this.upsertCreditCardPaymentPlanUseCase.execute(user.id, id, body, {
      monthsCount: Number.isFinite(parsedMonths) ? parsedMonths : 12,
      timezoneOffset: this.parseTimezoneOffset(timezoneOffset),
    });
  }
}
