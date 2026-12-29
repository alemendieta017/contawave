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
  AddCommitmentInstallmentRequest,
  AddCommitmentInstallmentRequestSchema,
  CreateCommitmentRequest,
  CreateCommitmentRequestSchema,
  ForgiveCommitmentInstallmentRequest,
  ForgiveCommitmentInstallmentRequestSchema,
  RescheduleCommitmentInstallmentRequest,
  RescheduleCommitmentInstallmentRequestSchema,
  SettleCommitmentInstallmentRequest,
  SettleCommitmentInstallmentRequestSchema,
  UpdateCommitmentRequest,
  UpdateCommitmentRequestSchema,
} from '@sistema-contable/shared';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { UserEntity } from '../../../auth/infrastructure/persistence/entities/user.entity';
import { ZodValidationPipe } from '../../../shared/infrastructure/http/pipes/zod-validation.pipe';
import { CreateCommitmentUseCase } from '../../application/use-cases/create-commitment.use-case';
import { DeleteCommitmentSettlementUseCase } from '../../application/use-cases/delete-commitment-settlement.use-case';
import { DeleteCommitmentUseCase } from '../../application/use-cases/delete-commitment.use-case';
import { ForgiveCommitmentInstallmentUseCase } from '../../application/use-cases/forgive-commitment-installment.use-case';
import { GetCommitmentsUseCase } from '../../application/use-cases/get-commitments.use-case';
import { ManageCommitmentInstallmentsUseCase } from '../../application/use-cases/manage-commitment-installments.use-case';
import { RescheduleCommitmentInstallmentUseCase } from '../../application/use-cases/reschedule-commitment-installment.use-case';
import { SettleCommitmentInstallmentUseCase } from '../../application/use-cases/settle-commitment-installment.use-case';
import { UpdateCommitmentUseCase } from '../../application/use-cases/update-commitment.use-case';

@Controller('api/commitments')
@UseGuards(JwtAuthGuard)
export class CommitmentController {
  constructor(
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
    private readonly createCommitmentUseCase: CreateCommitmentUseCase,
    private readonly updateCommitmentUseCase: UpdateCommitmentUseCase,
    private readonly deleteCommitmentUseCase: DeleteCommitmentUseCase,
    private readonly manageInstallmentsUseCase: ManageCommitmentInstallmentsUseCase,
    private readonly settleInstallmentUseCase: SettleCommitmentInstallmentUseCase,
    private readonly forgiveInstallmentUseCase: ForgiveCommitmentInstallmentUseCase,
    private readonly rescheduleInstallmentUseCase: RescheduleCommitmentInstallmentUseCase,
    private readonly deleteSettlementUseCase: DeleteCommitmentSettlementUseCase,
  ) {}

  private parseTimezoneOffset(raw?: string): number | undefined {
    if (raw === undefined || raw === '') return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  @Get()
  async list(@CurrentUser() user: UserEntity, @Query('timezoneOffset') timezoneOffset?: string) {
    return this.getCommitmentsUseCase.list(user.id, this.parseTimezoneOffset(timezoneOffset));
  }

  @Post()
  async create(
    @CurrentUser() user: UserEntity,
    @Body(new ZodValidationPipe(CreateCommitmentRequestSchema)) body: CreateCommitmentRequest,
  ) {
    return this.createCommitmentUseCase.execute(user.id, body);
  }

  @Post('installments/:id/settle')
  async settleInstallment(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) installmentId: string,
    @Body(new ZodValidationPipe(SettleCommitmentInstallmentRequestSchema))
    body: SettleCommitmentInstallmentRequest,
  ) {
    return this.settleInstallmentUseCase.execute(user.id, installmentId, body);
  }

  @Post('installments/:id/forgive')
  async forgiveInstallment(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) installmentId: string,
    @Body(new ZodValidationPipe(ForgiveCommitmentInstallmentRequestSchema))
    body: ForgiveCommitmentInstallmentRequest,
  ) {
    return this.forgiveInstallmentUseCase.execute(user.id, installmentId, body);
  }

  @Patch('installments/:id')
  async rescheduleInstallment(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) installmentId: string,
    @Body(new ZodValidationPipe(RescheduleCommitmentInstallmentRequestSchema))
    body: RescheduleCommitmentInstallmentRequest,
  ) {
    return this.rescheduleInstallmentUseCase.execute(user.id, installmentId, body);
  }

  @Delete('settlements/:id')
  async deleteSettlement(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) settlementId: string,
  ) {
    return this.deleteSettlementUseCase.execute(user.id, settlementId);
  }

  @Get(':id')
  async getById(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ) {
    return this.getCommitmentsUseCase.getById(
      user.id,
      id,
      this.parseTimezoneOffset(timezoneOffset),
    );
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateCommitmentRequestSchema)) body: UpdateCommitmentRequest,
  ) {
    return this.updateCommitmentUseCase.execute(user.id, id, body);
  }

  @Delete(':id')
  async delete(@CurrentUser() user: UserEntity, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.deleteCommitmentUseCase.execute(user.id, id);
  }

  @Post(':id/installments')
  async addInstallment(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) commitmentId: string,
    @Body(new ZodValidationPipe(AddCommitmentInstallmentRequestSchema))
    body: AddCommitmentInstallmentRequest,
  ) {
    return this.manageInstallmentsUseCase.addInstallment(user.id, commitmentId, body);
  }

  @Delete(':id/installments/:installmentId')
  async deleteInstallment(
    @CurrentUser() user: UserEntity,
    @Param('id', new ParseUUIDPipe()) commitmentId: string,
    @Param('installmentId', new ParseUUIDPipe()) installmentId: string,
  ) {
    return this.manageInstallmentsUseCase.deleteInstallment(user.id, commitmentId, installmentId);
  }
}
