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
  AdjustStatementRequest,
  AdjustStatementRequestSchema,
  CancelPendingInstallmentsRequest,
  CancelPendingInstallmentsRequestSchema,
  CreateCreditCardInstallmentPlanRequest,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequest,
  CreateCreditCardRequestSchema,
  RecordCreditCardPaymentRequest,
  RecordCreditCardPaymentRequestSchema,
  RecordCreditCardRefundRequest,
  RecordCreditCardRefundRequestSchema,
  SetTransactionCycleOverrideRequest,
  SetTransactionCycleOverrideRequestSchema,
  UpdateCreditCardInstallmentPlanRequest,
  UpdateCreditCardInstallmentPlanRequestSchema,
  UpdateCreditCardRequest,
  UpdateCreditCardRequestSchema,
  UpsertCreditCardPaymentPlanRequest,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../../shared/infrastructure/http/pipes/zod-validation.pipe';
import { AdjustStatementUseCase } from '../../application/use-cases/adjust-statement.use-case';
import { CancelPendingInstallmentsUseCase } from '../../application/use-cases/cancel-pending-installments.use-case';
import { CreateCreditCardUseCase } from '../../application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '../../application/use-cases/create-installment-plan.use-case';
import { DeleteCreditCardUseCase } from '../../application/use-cases/delete-credit-card.use-case';
import { DeleteInstallmentPlanUseCase } from '../../application/use-cases/delete-installment-plan.use-case';
import { GetCreditCardPaymentPlanUseCase } from '../../application/use-cases/get-credit-card-payment-plan.use-case';
import { GetCreditCardsUseCase } from '../../application/use-cases/get-credit-cards.use-case';
import { RecordCreditCardPaymentUseCase } from '../../application/use-cases/record-credit-card-payment.use-case';
import { RecordCreditCardRefundUseCase } from '../../application/use-cases/record-credit-card-refund.use-case';
import { SetTransactionCycleOverrideUseCase } from '../../application/use-cases/set-transaction-cycle-override.use-case';
import { ToggleArchiveCreditCardUseCase } from '../../application/use-cases/toggle-archive-credit-card.use-case';
import { UpdateCreditCardUseCase } from '../../application/use-cases/update-credit-card.use-case';
import { UpdateInstallmentPlanUseCase } from '../../application/use-cases/update-installment-plan.use-case';
import { UpsertCreditCardPaymentPlanUseCase } from '../../application/use-cases/upsert-credit-card-payment-plan.use-case';

interface AuthenticatedUser {
  id: string;
}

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
    private readonly updateInstallmentPlanUseCase: UpdateInstallmentPlanUseCase,
    private readonly deleteInstallmentPlanUseCase: DeleteInstallmentPlanUseCase,
    private readonly recordCreditCardPaymentUseCase: RecordCreditCardPaymentUseCase,
    private readonly recordCreditCardRefundUseCase: RecordCreditCardRefundUseCase,
    private readonly setTransactionCycleOverrideUseCase: SetTransactionCycleOverrideUseCase,
    private readonly adjustStatementUseCase: AdjustStatementUseCase,
    private readonly cancelPendingInstallmentsUseCase: CancelPendingInstallmentsUseCase,
    private readonly getCreditCardPaymentPlanUseCase: GetCreditCardPaymentPlanUseCase,
    private readonly upsertCreditCardPaymentPlanUseCase: UpsertCreditCardPaymentPlanUseCase,
  ) {}

  private parseTimezoneOffset(raw?: string): number | undefined {
    if (raw === undefined || raw === '') return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.getCreditCardsUseCase.list(user.id, this.parseTimezoneOffset(timezoneOffset));
  }

  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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

  @Patch(':id/installment-plans/:planId')
  async updateInstallmentPlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Body(new ZodValidationPipe(UpdateCreditCardInstallmentPlanRequestSchema))
    body: UpdateCreditCardInstallmentPlanRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.updateInstallmentPlanUseCase.execute(
      user.id,
      id,
      planId,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Delete(':id/installment-plans/:planId')
  async deleteInstallmentPlan(
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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

  @Put(':id/statements/:period')
  async adjustStatement(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('period') period: string,
    @Body(new ZodValidationPipe(AdjustStatementRequestSchema))
    body: AdjustStatementRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.adjustStatementUseCase.execute(
      user.id,
      id,
      period,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Post(':id/installment-plans/:planId/cancel-pending')
  async cancelPendingInstallments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Body(new ZodValidationPipe(CancelPendingInstallmentsRequestSchema))
    body: CancelPendingInstallmentsRequest,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.cancelPendingInstallmentsUseCase.execute(
      user.id,
      id,
      planId,
      body,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Get(':id/payment-plan')
  async getPaymentPlan(
    @CurrentUser() user: AuthenticatedUser,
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
    @CurrentUser() user: AuthenticatedUser,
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
