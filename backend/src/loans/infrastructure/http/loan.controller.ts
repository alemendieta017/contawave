import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CreateLoanRequest,
  CreateLoanRequestSchema,
  PayLoanInstallmentRequest,
  PayLoanInstallmentRequestSchema,
  UpdateLoanPlanRequest,
  UpdateLoanPlanRequestSchema,
} from '@sistema-contable/shared';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../../shared/infrastructure/http/pipes/zod-validation.pipe';
import { CreateLoanUseCase } from '../../application/use-cases/create-loan.use-case';
import { DeleteLoanPaymentUseCase } from '../../application/use-cases/delete-loan-payment.use-case';
import { DeleteLoanUseCase } from '../../application/use-cases/delete-loan.use-case';
import { GetLoansUseCase } from '../../application/use-cases/get-loans.use-case';
import { PayLoanInstallmentUseCase } from '../../application/use-cases/pay-loan-installment.use-case';
import { UpdateLoanPlanUseCase } from '../../application/use-cases/update-loan-plan.use-case';

interface AuthenticatedUser {
  id: string;
}

@Controller('api/loans')
@UseGuards(JwtAuthGuard)
export class LoanController {
  constructor(
    private readonly getLoansUseCase: GetLoansUseCase,
    private readonly createLoanUseCase: CreateLoanUseCase,
    private readonly payLoanInstallmentUseCase: PayLoanInstallmentUseCase,
    private readonly deleteLoanPaymentUseCase: DeleteLoanPaymentUseCase,
    private readonly updateLoanPlanUseCase: UpdateLoanPlanUseCase,
    private readonly deleteLoanUseCase: DeleteLoanUseCase,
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
    return this.getLoansUseCase.list(user.id, this.parseTimezoneOffset(timezoneOffset));
  }

  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreateLoanRequestSchema)) body: CreateLoanRequest,
  ) {
    return this.createLoanUseCase.execute(user.id, body);
  }

  @Post('installments/:id/pay')
  async payInstallment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) installmentId: string,
    @Body(new ZodValidationPipe(PayLoanInstallmentRequestSchema))
    body: PayLoanInstallmentRequest,
  ) {
    return this.payLoanInstallmentUseCase.execute(user.id, installmentId, body);
  }

  @Delete('allocations/:id')
  async deletePayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) allocationId: string,
  ) {
    return this.deleteLoanPaymentUseCase.execute(user.id, allocationId);
  }

  @Get(':id')
  async getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.getLoansUseCase.getById(user.id, id, this.parseTimezoneOffset(timezoneOffset));
  }

  @Patch(':id/plan')
  async updatePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateLoanPlanRequestSchema)) body: UpdateLoanPlanRequest,
  ) {
    return this.updateLoanPlanUseCase.execute(user.id, id, body);
  }

  @Delete(':id')
  async delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.deleteLoanUseCase.execute(user.id, id);
  }
}
