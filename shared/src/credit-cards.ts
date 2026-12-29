import { z } from 'zod';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export const CREDIT_CARD_BALANCE_TOLERANCE = 0.0001;

function diffDaysBetweenIsoDates(a: string, b: string): number {
  const [ay, am, ad] = a.slice(0, 10).split('-').map(Number);
  const [by, bm, bd] = b.slice(0, 10).split('-').map(Number);
  return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
}

export function resolveTodayIso(timezoneOffsetMinutes?: number): string {
  const now = new Date();
  const effective =
    typeof timezoneOffsetMinutes === 'number' && Number.isFinite(timezoneOffsetMinutes)
      ? new Date(now.getTime() - timezoneOffsetMinutes * 60_000)
      : now;
  return effective.toISOString().slice(0, 10);
}

// Enums & Schemas
export const CreditCardStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type CreditCardStatus = z.infer<typeof CreditCardStatusSchema>;

export const CreditCardOpeningModeSchema = z.enum(['NEW', 'EXISTING']);
export type CreditCardOpeningMode = z.infer<typeof CreditCardOpeningModeSchema>;

export const CreditCardCounterpartTypeSchema = z.enum([
  'CASH_TRANSFER',
  'CATEGORY',
  'CAPITAL_ADJUSTMENT',
]);
export type CreditCardCounterpartType = z.infer<typeof CreditCardCounterpartTypeSchema>;

export const CreditCardStatementDerivedStatusSchema = z.enum([
  'OPEN',
  'INACTIVE',
  'PENDING_CLOSE',
  'CLOSED',
  'CLOSED_BY_CATCHUP',
  'NEEDS_REVIEW',
]);
export type CreditCardStatementDerivedStatus = z.infer<
  typeof CreditCardStatementDerivedStatusSchema
>;

export const CreditCardInstallmentPlanStatusSchema = z.enum(['ACTIVE', 'DECAYED', 'REFUNDED']);
export type CreditCardInstallmentPlanStatus = z.infer<typeof CreditCardInstallmentPlanStatusSchema>;

export const CreditCardInstallmentStatusSchema = z.enum(['SCHEDULED', 'ACCELERATED', 'CANCELLED']);
export type CreditCardInstallmentStatus = z.infer<typeof CreditCardInstallmentStatusSchema>;

export const CreditCardMovementKindSchema = z.enum([
  'OPENING_BALANCE',
  'PURCHASE',
  'INSTALLMENT_PRINCIPAL',
  'INSTALLMENT_INTEREST',
  'PAYMENT',
  'REFUND',
  'CLOSING_CHARGE',
  'BALANCE_ADJUSTMENT',
  'PLAN_DECAY',
  'PLAN_DECAY_FEE',
  'PLAN_REFUND',
]);
export type CreditCardMovementKind = z.infer<typeof CreditCardMovementKindSchema>;

export const CreditCardInstallmentRowInputSchema = z.object({
  installmentNumber: z.number().int().min(1),
  targetStatementPeriod: z.string().regex(PERIOD_REGEX, 'Período debe tener formato YYYY-MM'),
  principalAmount: z.number().positive('El capital de cada cuota debe ser mayor a 0'),
  interestAmount: z.number().min(0, 'El interés no puede ser negativo').default(0),
});
export type CreditCardInstallmentRowInput = z.infer<typeof CreditCardInstallmentRowInputSchema>;

export const PreexistingInstallmentInputSchema = z
  .object({
    description: z.string().trim().min(1, 'La descripción es obligatoria').max(200),
    startInstallmentNumber: z.number().int().min(1, 'La próxima cuota debe ser mayor o igual a 1'),
    installmentsCount: z.number().int().min(1, 'El plan debe tener al menos 1 cuota'),
    principalPerInstallment: z
      .number()
      .positive('El capital por cuota debe ser mayor a 0')
      .optional(),
    withInterest: z.boolean().optional().default(false),
    interestPerInstallment: z
      .number()
      .min(0, 'El interés por cuota no puede ser negativo')
      .optional()
      .default(0),
    installments: z.array(CreditCardInstallmentRowInputSchema).min(1).optional(),
    categoryAccountId: z.string().uuid('Categoría inválida').nullable().optional(),
    interestExpenseAccountId: z
      .string()
      .uuid('Categoría de interés inválida')
      .nullable()
      .optional(),
    firstStatementPeriod: z
      .string()
      .regex(PERIOD_REGEX, 'Período debe tener formato YYYY-MM')
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.startInstallmentNumber > data.installmentsCount) {
      ctx.addIssue({
        code: 'custom',
        message: 'La próxima cuota no puede superar el total de cuotas',
        path: ['startInstallmentNumber'],
      });
    }
    if ((!data.installments || data.installments.length === 0) && !data.principalPerInstallment) {
      ctx.addIssue({
        code: 'custom',
        message: 'Debes indicar el detalle de cuotas o el capital por cuota',
        path: ['principalPerInstallment'],
      });
    }
  });
export type PreexistingInstallmentInput = z.infer<typeof PreexistingInstallmentInputSchema>;

export function validateCreditCardScheduleDates(
  data: {
    nextClosingDate?: string;
    nextDueDate?: string;
    defaultClosingDay?: number;
    defaultDueDay?: number;
  },
  ctx: z.RefinementCtx,
): void {
  const hasClosingDate = Boolean(data.nextClosingDate);
  const hasDueDate = Boolean(data.nextDueDate);

  if (hasClosingDate !== hasDueDate) {
    ctx.addIssue({
      code: 'custom',
      message: 'Debes indicar tanto la fecha de próximo cierre como la de próximo vencimiento',
      path: [hasClosingDate ? 'nextDueDate' : 'nextClosingDate'],
    });
  } else if (hasClosingDate && hasDueDate) {
    const distance = Math.abs(diffDaysBetweenIsoDates(data.nextClosingDate!, data.nextDueDate!));
    if (distance > 45) {
      ctx.addIssue({
        code: 'custom',
        message: 'Las fechas de cierre y vencimiento no pueden estar separadas por más de 45 días',
        path: ['nextDueDate'],
      });
    }
  } else if (data.defaultClosingDay === undefined || data.defaultDueDay === undefined) {
    ctx.addIssue({
      code: 'custom',
      message: 'Debes indicar las fechas de próximo cierre y vencimiento',
      path: [data.defaultClosingDay === undefined ? 'nextClosingDate' : 'nextDueDate'],
    });
  }
}

export const CreateCreditCardRequestSchema = z
  .object({
    name: z.string().trim().min(1, 'El nombre de la tarjeta es obligatorio').max(100),
    currencyId: z.string().uuid('Moneda inválida').optional(),
    defaultClosingDay: z.number().int().min(1).max(31).optional(),
    defaultDueDay: z.number().int().min(1).max(31).optional(),
    nextClosingDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD').optional(),
    nextDueDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD').optional(),
    creditLimit: z
      .number()
      .positive('La línea de crédito debe ser mayor a 0')
      .nullable()
      .optional(),
    openingMode: CreditCardOpeningModeSchema.optional().default('NEW'),
    openingDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD').optional(),
    openingBalance: z
      .number()
      .min(0, 'El saldo inicial no puede ser negativo')
      .optional()
      .default(0),
    counterpartType: CreditCardCounterpartTypeSchema.optional().default('CAPITAL_ADJUSTMENT'),
    counterpartAccountId: z.string().uuid('Cuenta contrapartida inválida').nullable().optional(),
    preexistingInstallments: z.array(PreexistingInstallmentInputSchema).optional().default([]),
  })
  .superRefine((data, ctx) => {
    validateCreditCardScheduleDates(data, ctx);

    const hasInitialValue =
      (data.openingBalance ?? 0) > 0 || (data.preexistingInstallments?.length ?? 0) > 0;
    if (
      data.openingMode === 'EXISTING' &&
      hasInitialValue &&
      data.counterpartType !== 'CAPITAL_ADJUSTMENT' &&
      !data.counterpartAccountId
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Debe seleccionar una cuenta contrapartida',
        path: ['counterpartAccountId'],
      });
    }
  });
export type CreateCreditCardRequest = z.infer<typeof CreateCreditCardRequestSchema>;

export const CreditCardBalanceAdjustmentInputSchema = z
  .object({
    targetTotalDebt: z.number(),
    counterpartType: CreditCardCounterpartTypeSchema,
    counterpartAccountId: z.string().uuid('Cuenta contrapartida inválida').nullable().optional(),
    adjustmentDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD').optional(),
    note: z.string().trim().max(200).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.counterpartType !== 'CAPITAL_ADJUSTMENT' && !data.counterpartAccountId) {
      ctx.addIssue({
        code: 'custom',
        message: 'Debe seleccionar una cuenta contrapartida para el ajuste',
        path: ['counterpartAccountId'],
      });
    }
  });
export type CreditCardBalanceAdjustmentInput = z.infer<
  typeof CreditCardBalanceAdjustmentInputSchema
>;

export const CreditCardOpenCycleDatesInputSchema = z
  .object({
    closingDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
    dueDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
  })
  .superRefine((data, ctx) => {
    if (data.dueDate < data.closingDate) {
      ctx.addIssue({
        code: 'custom',
        message: 'La fecha de vencimiento no puede ser anterior al cierre',
        path: ['dueDate'],
      });
    }
  });
export type CreditCardOpenCycleDatesInput = z.infer<typeof CreditCardOpenCycleDatesInputSchema>;

export const UpdateCreditCardRequestSchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la tarjeta es obligatorio').max(100).optional(),
  defaultClosingDay: z.number().int().min(1).max(31).optional(),
  defaultDueDay: z.number().int().min(1).max(31).optional(),
  creditLimit: z.number().positive('La línea de crédito debe ser mayor a 0').nullable().optional(),
  openCycleDates: CreditCardOpenCycleDatesInputSchema.nullable().optional(),
  balanceAdjustment: CreditCardBalanceAdjustmentInputSchema.nullable().optional(),
});
export type UpdateCreditCardRequest = z.infer<typeof UpdateCreditCardRequestSchema>;

export const CreateCreditCardInstallmentPlanRequestSchema = z
  .object({
    description: z.string().trim().min(1, 'La descripción es obligatoria').max(200),
    purchaseDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
    categoryAccountId: z.string().uuid('Categoría inválida').nullable().optional(),
    interestExpenseAccountId: z
      .string()
      .uuid('Categoría de interés inválida')
      .nullable()
      .optional(),
    totalCapital: z.number().positive('El capital total debe ser mayor a 0'),
    startInstallmentNumber: z.number().int().min(1).optional().default(1),
    installmentsCount: z.number().int().min(1, 'Debe tener al menos 1 cuota'),
    firstStatementPeriod: z.string().regex(PERIOD_REGEX, 'Período debe tener formato YYYY-MM'),
    withInterest: z.boolean().optional().default(false),
    interestInputMode: z
      .enum(['PER_INSTALLMENT', 'TOTAL_INSTALLMENT_AMOUNT'])
      .optional()
      .default('PER_INSTALLMENT'),
    interestAmountPerInstallment: z
      .number()
      .min(0, 'El interés no puede ser negativo')
      .optional()
      .default(0),
    totalInstallmentAmount: z.number().positive().optional(),
    isPreexisting: z.boolean().optional().default(false),
    reclassifyFromOpeningBalance: z.boolean().optional().default(false),
    installments: z.array(CreditCardInstallmentRowInputSchema).min(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.isPreexisting && data.installmentsCount < 2) {
      ctx.addIssue({
        code: 'custom',
        message: 'Debe tener al menos 2 cuotas',
        path: ['installmentsCount'],
      });
    }
    if (data.startInstallmentNumber > data.installmentsCount) {
      ctx.addIssue({
        code: 'custom',
        message: 'La cuota inicial no puede superar el total de cuotas',
        path: ['startInstallmentNumber'],
      });
    }
    if (!data.isPreexisting && !data.categoryAccountId) {
      ctx.addIssue({
        code: 'custom',
        message: 'La categoría de gasto es obligatoria',
        path: ['categoryAccountId'],
      });
    }
  });
export type CreateCreditCardInstallmentPlanRequest = z.infer<
  typeof CreateCreditCardInstallmentPlanRequestSchema
>;

export const UpdateCreditCardInstallmentPlanRequestSchema = z.object({
  description: z.string().trim().min(1, 'La descripción es obligatoria').max(200).optional(),
  interestExpenseAccountId: z.string().uuid('Categoría de interés inválida').nullable().optional(),
  pendingInstallments: z
    .array(CreditCardInstallmentRowInputSchema)
    .min(1, 'El plan activo debe conservar al menos una cuota pendiente'),
});
export type UpdateCreditCardInstallmentPlanRequest = z.infer<
  typeof UpdateCreditCardInstallmentPlanRequestSchema
>;

export const RecordCreditCardPaymentRequestSchema = z.object({
  cashAccountId: z.string().uuid('Cuenta de pago inválida'),
  amount: z.number().positive('El monto del pago debe ser mayor a 0'),
  paidAt: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
  description: z.string().trim().max(200).optional(),
});
export type RecordCreditCardPaymentRequest = z.infer<typeof RecordCreditCardPaymentRequestSchema>;

export const RecordCreditCardRefundRequestSchema = z.object({
  counterpartAccountId: z.string().uuid('Cuenta contrapartida inválida'),
  amount: z.number().positive('El monto del reintegro debe ser mayor a 0'),
  refundedAt: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
  description: z.string().trim().min(1, 'El concepto es obligatorio').max(200),
});
export type RecordCreditCardRefundRequest = z.infer<typeof RecordCreditCardRefundRequestSchema>;

// Phase 2 Schemas (Cycle Overrides, Statement Closing/Catch-up & Installment Termination)
export const SetTransactionCycleOverrideRequestSchema = z.object({
  targetStatementPeriod: z
    .string()
    .regex(PERIOD_REGEX, 'Período debe tener formato YYYY-MM')
    .nullable(),
});
export type SetTransactionCycleOverrideRequest = z.infer<
  typeof SetTransactionCycleOverrideRequestSchema
>;

export const ClosingChargeInputSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  concept: z.string().trim().min(1, 'El concepto es obligatorio').max(160),
  expenseAccountId: z.string().uuid('Cuenta de gasto inválida'),
  amount: z.number().refine((v) => v !== 0, 'El monto no puede ser 0'),
});
export type ClosingChargeInput = z.infer<typeof ClosingChargeInputSchema>;

export const InstallmentInterestOverrideInputSchema = z.object({
  installmentId: z.string().uuid('Cuota inválida'),
  interestAmount: z.number().min(0, 'El interés no puede ser negativo'),
});
export type InstallmentInterestOverrideInput = z.infer<
  typeof InstallmentInterestOverrideInputSchema
>;

export const StatementBalanceAdjustmentInputSchema = z
  .object({
    bankTotal: z.number(),
    counterpartType: CreditCardCounterpartTypeSchema,
    counterpartAccountId: z.string().uuid('Cuenta contrapartida inválida').nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.counterpartType !== 'CAPITAL_ADJUSTMENT' && !data.counterpartAccountId) {
      ctx.addIssue({
        code: 'custom',
        message: 'Debe seleccionar una cuenta contrapartida para el ajuste',
        path: ['counterpartAccountId'],
      });
    }
  });
export type StatementBalanceAdjustmentInput = z.infer<typeof StatementBalanceAdjustmentInputSchema>;

export const CloseOrAdjustStatementRequestSchema = z
  .object({
    closingDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
    dueDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
    nextClosingDate: z
      .string()
      .regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD')
      .nullable()
      .optional(),
    nextDueDate: z
      .string()
      .regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD')
      .nullable()
      .optional(),
    minimumPayment: z.number().min(0, 'El pago mínimo no puede ser negativo').nullable().optional(),
    closingCharges: z.array(ClosingChargeInputSchema).optional().default([]),
    installmentInterestOverrides: z
      .array(InstallmentInterestOverrideInputSchema)
      .optional()
      .default([]),
    balanceAdjustment: StatementBalanceAdjustmentInputSchema.nullable().optional(),
    catchUpOlderPending: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.dueDate < data.closingDate) {
      ctx.addIssue({
        code: 'custom',
        message: 'La fecha de vencimiento no puede ser anterior al cierre',
        path: ['dueDate'],
      });
    }
    if (data.nextClosingDate && data.nextDueDate && data.nextDueDate < data.nextClosingDate) {
      ctx.addIssue({
        code: 'custom',
        message: 'El próximo vencimiento no puede ser anterior al próximo cierre',
        path: ['nextDueDate'],
      });
    }
  });
export type CloseOrAdjustStatementRequest = z.infer<typeof CloseOrAdjustStatementRequestSchema>;

export const DecayInstallmentPlanRequestSchema = z.object({
  decayDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
  decayFee: z.number().min(0, 'La comisión no puede ser negativa').optional().default(0),
  feeExpenseAccountId: z.string().uuid('Categoría inválida').nullable().optional(),
});
export type DecayInstallmentPlanRequest = z.infer<typeof DecayInstallmentPlanRequestSchema>;

export const RefundInstallmentPlanRequestSchema = z.object({
  refundDate: z.string().regex(ISO_DATE_REGEX, 'Formato debe ser YYYY-MM-DD'),
  counterpartAccountId: z.string().uuid('Cuenta contrapartida inválida').nullable().optional(),
});
export type RefundInstallmentPlanRequest = z.infer<typeof RefundInstallmentPlanRequestSchema>;

// Phase 3 Schemas (12-Month Payment Planning & Rolling Forecast)
export const CreditCardPaymentPlanItemInputSchema = z.object({
  duePeriod: z.string().regex(PERIOD_REGEX, 'Período debe tener formato YYYY-MM'),
  plannedUsage: z.number().min(0, 'El uso previsto no puede ser negativo'),
  plannedPayment: z.number().min(0, 'El pago planeado no puede ser negativo').nullable(),
});
export type CreditCardPaymentPlanItemInput = z.infer<typeof CreditCardPaymentPlanItemInputSchema>;

export const UpsertCreditCardPaymentPlanRequestSchema = z.object({
  items: z.array(CreditCardPaymentPlanItemInputSchema).optional().default([]),
  resetToTotalero: z.boolean().optional().default(false),
});
export type UpsertCreditCardPaymentPlanRequest = z.infer<
  typeof UpsertCreditCardPaymentPlanRequestSchema
>;

export type CreditCardPaymentPlanWarningCode =
  | 'EXCEEDS_CREDIT_LIMIT'
  | 'BELOW_MINIMUM_PAYMENT'
  | 'USAGE_EXCEEDS_Q2_BUDGET'
  | 'UNAPPLIED_CREDIT_BALANCE';

export interface CreditCardPaymentPlanWarningDto {
  code: CreditCardPaymentPlanWarningCode;
  duePeriod: string;
  message: string;
  severity: 'warning' | 'info';
}

export interface CreditCardPaymentPlanCascadeBaseState {
  initialCreditBalance: number;
  paidInWindow0: number;
  paidAfterClosing1InM0: number;
  q2BudgetOutflowBaseByPeriod?: Record<string, number>;
}

export interface CreditCardPaymentPlanRowDto {
  duePeriod: string;
  duePeriodLabel: string;
  statementPeriod: string;
  statementClosingDate: string;
  statementDueDate: string;
  periodStatus: 'ACTUAL' | 'PROYECTADO';
  baseDue: number;
  carryFinancedIn: number;
  carryPlannedUsageIn: number;
  carryCreditIn: number;
  creditApplied: number;
  debtOfMonth: number;
  plannedUsage: number;
  realCardPurchasesInMonth: number;
  effectivePlannedUsage: number;
  plannedPayment: number | null;
  effectivePayment: number;
  isTotalero: boolean;
  paidAfterClosing: number;
  forecastOutflowNative: number;
  forecastOutflowBase: number;
  forecastInflowNative: number;
  forecastInflowBase: number;
  endingFinanced: number;
  endingCreditBalance: number;
  futureInstallmentsCapital: number;
  projectedTotalBalance: number;
  minimumPayment: number | null;
  statusLabel: 'TOTALERO' | 'FINANCED' | 'PREPAID' | 'EXCEEDS_LIMIT';
  warnings: CreditCardPaymentPlanWarningDto[];
}

export interface CreditCardPaymentPlanResponse {
  creditCardId: string;
  currencyCode: string;
  currencySymbol: string;
  decimalPlaces: number;
  rateToBase: number;
  creditLimit: number | null;
  monthsCount: number;
  cascadeBaseState?: CreditCardPaymentPlanCascadeBaseState;
  rows: CreditCardPaymentPlanRowDto[];
  warnings: CreditCardPaymentPlanWarningDto[];
  summary: {
    totalPlannedUsageNative: number;
    totalPlannedUsageBase: number;
    totalPlannedPaymentsNative: number;
    totalPlannedPaymentsBase: number;
    monthsWithFinancingCount: number;
    monthsExceedingLimitCount: number;
    endingCreditBalanceNative: number;
  };
}

// DTOs
export interface CreditCardClosingChargeItemDto {
  id: string;
  concept: string;
  expenseAccountId: string;
  expenseAccountName?: string | null;
  amount: number;
}

export interface CreditCardBalanceAdjustmentMetaDto {
  bankTotal: number;
  calculatedTotal: number;
  delta: number;
  counterpartType: CreditCardCounterpartType;
  counterpartAccountId: string | null;
  counterpartAccountName?: string | null;
}

export interface CreditCardMovementDto {
  id: string;
  kind: CreditCardMovementKind;
  transactionId: string | null;
  installmentId?: string | null;
  planId?: string | null;
  installmentNumber?: number | null;
  installmentsCount?: number | null;
  date: string;
  description: string;
  counterpartAccountId?: string | null;
  counterpartAccountName?: string | null;
  amount: number; // Signed impact on statement total in native currency
  touchesCash: boolean;
  originModule: 'MANUAL' | 'CREDIT_CARD' | 'BALANCE_ADJUSTMENT';
  naturalPeriod: string;
  effectivePeriod: string;
  isOverridden: boolean;
  canEditInline: boolean;
  canDeferToNext: boolean;
  canRevertDefer: boolean;
  interestPosted?: boolean;
  absorbedByCatchup?: boolean;
}

export interface CreditCardStatementSummaryDto {
  id: string | null;
  period: string;
  label: string;
  closingDate: string;
  dueDate: string;
  nextClosingDate: string | null;
  nextDueDate: string | null;
  minimumPayment: number | null;
  closedAt: string | null;
  closedByCatchup: boolean;
  needsReview: boolean;
  lastClosedTotal: number | null;
  derivedStatus: CreditCardStatementDerivedStatus;
  previousClosingBalance: number;
  paymentsRealized: number; // <= 0
  financedBalance: number;
  purchasesAndInstallmentsGross: number; // >= 0
  refundsAndCredits: number; // <= 0
  netPurchasesAndInstallments: number;
  financialCharges: number;
  balanceAdjustment: number;
  totalStatement: number;
  futureInstallments: number;
  totalDebt: number;
  forecastPayable: number;
  unpostedInstallmentInterest: number;
  deferredMovedOutAmount: number;
  closingCharges: CreditCardClosingChargeItemDto[];
  closingChargesTransactionId: string | null;
  balanceAdjustmentTransactionId: string | null;
  balanceAdjustmentMeta: CreditCardBalanceAdjustmentMetaDto | null;
  movementsCount: number;
}

export interface CreditCardStatementDetailDto extends CreditCardStatementSummaryDto {
  movements: CreditCardMovementDto[];
}

export interface CreditCardInstallmentDto {
  id: string;
  planId: string;
  installmentNumber: number;
  targetStatementPeriod: string;
  principalAmount: number;
  interestAmount: number;
  interestTransactionId: string | null;
  absorbedByCatchup: boolean;
  status: CreditCardInstallmentStatus;
  isLocked?: boolean;
}

export interface CreditCardInstallmentPlanDto {
  id: string;
  creditCardId: string;
  purchaseTransactionId: string;
  description: string;
  categoryAccountId: string;
  categoryAccountName: string;
  interestExpenseAccountId: string | null;
  interestExpenseAccountName: string | null;
  purchaseDate: string;
  totalCapital: number;
  startInstallmentNumber: number;
  installmentsCount: number;
  remainingInstallmentsCount: number;
  billedInstallmentsCount: number;
  withInterest: boolean;
  isPreexisting: boolean;
  status: CreditCardInstallmentPlanStatus;
  terminatedAtDate: string | null;
  terminatedStatementPeriod: string | null;
  acceleratedCapitalAmount: number | null;
  refundedBilledCapital: number | null;
  decayFeeTransactionId: string | null;
  refundTransactionId: string | null;
  canUndoTermination: boolean;
  nextInstallmentPeriod: string | null;
  nextInstallmentNumber: number | null;
  futureCapital: number;
  installments: CreditCardInstallmentDto[];
  createdAt: string;
}

export interface CreditCardNextPaymentDueDto {
  period: string;
  label: string;
  closingDate: string;
  dueDate: string;
  amount: number;
  amountBase: number;
  statementTotal: number;
  paidAmount: number;
  minimumPayment: number | null;
  derivedStatus: CreditCardStatementDerivedStatus;
  isOverdue: boolean;
}

export interface CreditCardListItemDto {
  id: string;
  name: string;
  currencyId: string;
  currencyCode: string;
  currencySymbol: string;
  decimalPlaces: number;
  rateToBase: number;
  liabilityAccountId: string;
  liabilityAccountName: string;
  defaultClosingDay: number;
  defaultDueDay: number;
  creditLimit: number | null;
  openingDate: string;
  openingTransactionId: string | null;
  openingBalanceRemaining?: number;
  status: CreditCardStatus;
  activePeriod: string;
  activeStatement: CreditCardStatementSummaryDto;
  nextPaymentDue?: CreditCardNextPaymentDueDto | null;
  pendingCloseCount: number;
  pendingClosePeriods: string[];
  needsReviewCount: number;
  totalDebt: number;
  totalDebtBase: number;
  availableCredit: number | null;
  availableCreditBase: number | null;
  utilizationPct: number | null;
  futureInstallments: number;
  futureInstallmentsBase: number;
  activeInstallmentPlansCount: number;
  canArchive: boolean;
  archiveBlockReason: string | null;
  canDelete: boolean;
  deleteBlockReason: string | null;
  createdAt: string;
}

export interface CreditCardsPortfolioKpisDto {
  totalDebtBase: number;
  totalAvailableCreditBase: number | null;
  totalCreditLimitBase: number | null;
  utilizationPct: number | null;
  activeCardsCount: number;
  archivedCardsCount: number;
  totalPendingCloseCount: number;
  nextDue: {
    creditCardId: string;
    creditCardName: string;
    period: string;
    dueDate: string;
    amount: number;
    amountBase: number;
    currencyCode: string;
    currencySymbol: string;
    decimalPlaces: number;
    isOverdue: boolean;
  } | null;
}

export interface CreditCardsListResponse {
  kpis: CreditCardsPortfolioKpisDto;
  cards: CreditCardListItemDto[];
  archivedCards: CreditCardListItemDto[];
}

export interface CreditCardDetailResponse {
  card: CreditCardListItemDto;
  cycles: CreditCardStatementSummaryDto[];
  selectedCycle: CreditCardStatementDetailDto;
  installmentPlans: CreditCardInstallmentPlanDto[];
}

// ============================================================================
// Pure Domain Calculation Engine (100% Deterministic, Native Currency)
// ============================================================================

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function roundCreditCardMoney(value: number, decimals: number): number {
  const safeDec = Math.max(0, Math.min(4, Math.floor(decimals ?? 0)));
  const factor = Math.pow(10, safeDec);
  return Math.round((Number(value || 0) + Number.EPSILON) * factor) / factor;
}

export function addMonthsToPeriod(period: string, deltaMonths: number): string {
  const match = String(period).match(/^(\d{4})-(\d{2})$/);
  if (!match) return period;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const date = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function comparePeriods(a: string, b: string): number {
  return String(a).localeCompare(String(b));
}

export function formatStatementPeriodLabel(period: string): string {
  const match = String(period).match(/^(\d{4})-(\d{2})$/);
  if (!match) return period;
  const year = match[1];
  const mIdx = parseInt(match[2], 10) - 1;
  return `${MONTH_NAMES_ES[mIdx] || match[2]} ${year}`;
}

export function clampDayToMonth(year: number, month: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const safeDay = Math.max(1, Math.min(day, lastDay));
  return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function computeCycleDatesForPeriod(
  period: string,
  defaultClosingDay: number,
  defaultDueDay: number,
): { closingDate: string; dueDate: string } {
  const match = String(period).match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    return { closingDate: `${period}-28`, dueDate: `${period}-28` };
  }
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const closingDate = clampDayToMonth(year, month, defaultClosingDay);
  const duePeriod = defaultDueDay <= defaultClosingDay ? addMonthsToPeriod(period, 1) : period;
  const [dueYear, dueMonth] = duePeriod.split('-').map(Number);
  const dueDate = clampDayToMonth(dueYear, dueMonth, defaultDueDay);
  return { closingDate, dueDate };
}

export interface CreditCardOnboardingScheduleResolution {
  defaultClosingDay: number;
  defaultDueDay: number;
  openingStatementPeriod: string;
  openingStatementClosingDate: string;
  openingStatementDueDate: string;
  shouldPersistClosedOpeningStatement: boolean;
  shouldPersistOpenStatementDates: boolean;
  openCyclePeriod: string;
  openCycleClosingDate: string;
  openCycleDueDate: string;
  requiresOpeningCycleOverride: boolean;
}

function resolveExplicitOnboardingSchedule(params: {
  todayIso: string;
  openingDate: string;
  openingBalance: number;
  nextClosingDate: string;
  nextDueDate: string;
}): CreditCardOnboardingScheduleResolution {
  const { todayIso, openingDate, openingBalance, nextClosingDate, nextDueDate } = params;
  const defaultClosingDay = Number(nextClosingDate.slice(8, 10));
  const defaultDueDay = Number(nextDueDate.slice(8, 10));
  const nextClosingPeriod = nextClosingDate.substring(0, 7);
  const hasOpeningDebt = openingBalance > CREDIT_CARD_BALANCE_TOLERANCE;

  // Branch A: Unpaid closed statement (nextDueDate < nextClosingDate with debt > 0)
  if (hasOpeningDebt && nextDueDate < nextClosingDate) {
    const closedPeriod = addMonthsToPeriod(nextClosingPeriod, -1);
    const [cy, cm] = closedPeriod.split('-').map(Number);
    const rawClosedClosingDate = clampDayToMonth(cy, cm, defaultClosingDay);
    const closedClosingDate =
      rawClosedClosingDate > nextDueDate ? nextDueDate : rawClosedClosingDate;
    const openCycleDates = computeCycleDatesForPeriod(
      nextClosingPeriod,
      defaultClosingDay,
      defaultDueDay,
    );

    return {
      defaultClosingDay,
      defaultDueDay,
      openingStatementPeriod: closedPeriod,
      openingStatementClosingDate: closedClosingDate,
      openingStatementDueDate: nextDueDate,
      shouldPersistClosedOpeningStatement: true,
      shouldPersistOpenStatementDates: false,
      openCyclePeriod: nextClosingPeriod,
      openCycleClosingDate: nextClosingDate,
      openCycleDueDate: openCycleDates.dueDate,
      requiresOpeningCycleOverride: openingDate > closedClosingDate,
    };
  }

  // Branch B1: Closing date already passed relative to today with debt > 0
  if (hasOpeningDebt && nextClosingDate <= nextDueDate && todayIso > nextClosingDate) {
    const nextOpenPeriod = addMonthsToPeriod(nextClosingPeriod, 1);
    const nextOpenDates = computeCycleDatesForPeriod(
      nextOpenPeriod,
      defaultClosingDay,
      defaultDueDay,
    );

    return {
      defaultClosingDay,
      defaultDueDay,
      openingStatementPeriod: nextClosingPeriod,
      openingStatementClosingDate: nextClosingDate,
      openingStatementDueDate: nextDueDate,
      shouldPersistClosedOpeningStatement: true,
      shouldPersistOpenStatementDates: false,
      openCyclePeriod: nextOpenPeriod,
      openCycleClosingDate: nextOpenDates.closingDate,
      openCycleDueDate: nextOpenDates.dueDate,
      requiresOpeningCycleOverride: openingDate > nextClosingDate,
    };
  }

  // Branch B2: Current cycle still open (or zero opening debt)
  const effectiveOpenDue =
    nextDueDate < nextClosingDate
      ? computeCycleDatesForPeriod(nextClosingPeriod, defaultClosingDay, defaultDueDay).dueDate
      : nextDueDate;

  return {
    defaultClosingDay,
    defaultDueDay,
    openingStatementPeriod: nextClosingPeriod,
    openingStatementClosingDate: nextClosingDate,
    openingStatementDueDate: effectiveOpenDue,
    shouldPersistClosedOpeningStatement: false,
    shouldPersistOpenStatementDates: true,
    openCyclePeriod: nextClosingPeriod,
    openCycleClosingDate: nextClosingDate,
    openCycleDueDate: effectiveOpenDue,
    requiresOpeningCycleOverride: openingDate > nextClosingDate,
  };
}

function resolveLegacyOnboardingSchedule(params: {
  todayIso: string;
  openingDate: string;
  openingBalance: number;
  defaultClosingDay?: number;
  defaultDueDay?: number;
}): CreditCardOnboardingScheduleResolution {
  const { todayIso, openingDate, openingBalance } = params;
  const fallbackClosingDay = params.defaultClosingDay ?? 20;
  const fallbackDueDay = params.defaultDueDay ?? 5;
  const rawMonth = openingDate.substring(0, 7);
  const rawDates = computeCycleDatesForPeriod(rawMonth, fallbackClosingDay, fallbackDueDay);
  const openPeriod =
    openingDate <= rawDates.closingDate ? rawMonth : addMonthsToPeriod(rawMonth, 1);
  const openDates = computeCycleDatesForPeriod(openPeriod, fallbackClosingDay, fallbackDueDay);
  const lastClosedPeriod = addMonthsToPeriod(openPeriod, -1);
  const lastClosedDates = computeCycleDatesForPeriod(
    lastClosedPeriod,
    fallbackClosingDay,
    fallbackDueDay,
  );

  if (openingBalance > CREDIT_CARD_BALANCE_TOLERANCE && openingDate <= lastClosedDates.dueDate) {
    return {
      defaultClosingDay: fallbackClosingDay,
      defaultDueDay: fallbackDueDay,
      openingStatementPeriod: lastClosedPeriod,
      openingStatementClosingDate: lastClosedDates.closingDate,
      openingStatementDueDate: lastClosedDates.dueDate,
      shouldPersistClosedOpeningStatement: true,
      shouldPersistOpenStatementDates: false,
      openCyclePeriod: openPeriod,
      openCycleClosingDate: openDates.closingDate,
      openCycleDueDate: openDates.dueDate,
      requiresOpeningCycleOverride: openingDate > lastClosedDates.closingDate,
    };
  }

  const shouldCloseLegacy = todayIso > openDates.closingDate;
  const legacyNextOpenPeriod = shouldCloseLegacy ? addMonthsToPeriod(openPeriod, 1) : openPeriod;
  const legacyNextOpenDates = computeCycleDatesForPeriod(
    legacyNextOpenPeriod,
    fallbackClosingDay,
    fallbackDueDay,
  );

  return {
    defaultClosingDay: fallbackClosingDay,
    defaultDueDay: fallbackDueDay,
    openingStatementPeriod: openPeriod,
    openingStatementClosingDate: openDates.closingDate,
    openingStatementDueDate: openDates.dueDate,
    shouldPersistClosedOpeningStatement: shouldCloseLegacy,
    shouldPersistOpenStatementDates: false,
    openCyclePeriod: legacyNextOpenPeriod,
    openCycleClosingDate: legacyNextOpenDates.closingDate,
    openCycleDueDate: legacyNextOpenDates.dueDate,
    requiresOpeningCycleOverride: openingDate > openDates.closingDate,
  };
}

export function resolveCreditCardOnboardingSchedule(params: {
  todayIso: string;
  openingDate: string;
  openingBalance: number;
  nextClosingDate?: string;
  nextDueDate?: string;
  defaultClosingDay?: number;
  defaultDueDay?: number;
}): CreditCardOnboardingScheduleResolution {
  if (params.nextClosingDate && params.nextDueDate) {
    return resolveExplicitOnboardingSchedule({
      todayIso: params.todayIso,
      openingDate: params.openingDate,
      openingBalance: params.openingBalance,
      nextClosingDate: params.nextClosingDate,
      nextDueDate: params.nextDueDate,
    });
  }
  return resolveLegacyOnboardingSchedule(params);
}

export function computeCreditCardNextPaymentDue(params: {
  cycles: CreditCardStatementSummaryDto[];
  todayIso: string;
  decimalPlaces: number;
  rateToBase: number;
}): CreditCardNextPaymentDueDto | null {
  const { cycles, todayIso, decimalPlaces, rateToBase } = params;
  if (!cycles || cycles.length === 0) return null;

  const rate = rateToBase > 0 ? rateToBase : 1;
  let openIdx = cycles.findIndex((c) => c.derivedStatus === 'OPEN');
  if (openIdx === -1) {
    openIdx = cycles.length - 1;
  }

  const currentOpenCycle = cycles[openIdx];
  const prevCycle = openIdx > 0 ? cycles[openIdx - 1] : null;

  if (prevCycle && prevCycle.forecastPayable > CREDIT_CARD_BALANCE_TOLERANCE && currentOpenCycle) {
    const paidTowardPrev = roundCreditCardMoney(
      Math.abs(Math.min(0, currentOpenCycle.paymentsRealized)),
      decimalPlaces,
    );
    const remainingPrev = roundCreditCardMoney(
      Math.max(0, prevCycle.forecastPayable - paidTowardPrev),
      decimalPlaces,
    );
    if (remainingPrev > CREDIT_CARD_BALANCE_TOLERANCE) {
      return {
        period: prevCycle.period,
        label: prevCycle.label,
        closingDate: prevCycle.closingDate,
        dueDate: prevCycle.dueDate,
        amount: remainingPrev,
        amountBase: roundCreditCardMoney(remainingPrev * rate, 4),
        statementTotal: prevCycle.forecastPayable,
        paidAmount: roundCreditCardMoney(
          Math.min(prevCycle.forecastPayable, paidTowardPrev),
          decimalPlaces,
        ),
        minimumPayment: prevCycle.minimumPayment ?? null,
        derivedStatus: prevCycle.derivedStatus,
        isOverdue: prevCycle.dueDate < todayIso,
      };
    }
  }

  if (currentOpenCycle && currentOpenCycle.forecastPayable > CREDIT_CARD_BALANCE_TOLERANCE) {
    return {
      period: currentOpenCycle.period,
      label: currentOpenCycle.label,
      closingDate: currentOpenCycle.closingDate,
      dueDate: currentOpenCycle.dueDate,
      amount: currentOpenCycle.forecastPayable,
      amountBase: roundCreditCardMoney(currentOpenCycle.forecastPayable * rate, 4),
      statementTotal: currentOpenCycle.forecastPayable,
      paidAmount: 0,
      minimumPayment: currentOpenCycle.minimumPayment ?? null,
      derivedStatus: currentOpenCycle.derivedStatus,
      isOverdue: currentOpenCycle.dueDate < todayIso,
    };
  }

  return null;
}

export type CreditCardInstallmentBaseInput = 'PMT' | 'CAPITAL';
export type CreditCardInstallmentExtraKnowledge = 'RATE' | 'CAPITAL' | 'PMT' | 'ONLY_PMT';

export interface BuildCreditCardInstallmentScheduleInput {
  installmentsCount: number; // >= 1, <= 60
  startInstallmentNumber?: number; // default 1
  firstStatementPeriod: string; // YYYY-MM
  defaultClosingDay: number;
  defaultDueDay: number;
  firstCycleDueDateOverride?: string | null;
  decimalPlaces: number;
  baseInput: CreditCardInstallmentBaseInput;
  installmentAmount?: number;
  capitalAmount?: number;
  hasInterest: boolean;
  extraKnowledge?: CreditCardInstallmentExtraKnowledge;
  annualRate?: number;
}

export interface ComputedCreditCardInstallmentRow {
  installmentNumber: number;
  targetStatementPeriod: string;
  dueDate: string;
  principalAmount: number;
  interestAmount: number;
  totalAmount: number;
}

export interface ComputedCreditCardInstallmentSchedule {
  rows: ComputedCreditCardInstallmentRow[];
  totalCapital: number;
  totalInterest: number;
  totalPayable: number;
  impliedAnnualRate: number | null;
}

function solveImpliedMonthlyRate(capital: number, pmt: number, count: number): number {
  if (count <= 0 || capital <= 0 || pmt <= 0) return 0;
  if (pmt * count <= capital + CREDIT_CARD_BALANCE_TOLERANCE) return 0;
  if (count === 1) return (pmt - capital) / capital;

  let lo = 0;
  let hi = 0.5;
  for (let iter = 0; iter < 40; iter += 1) {
    const mid = (lo + hi) / 2;
    const estPmt = (capital * mid) / (1 - Math.pow(1 + mid, -count));
    if (estPmt < pmt) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

function resolvePmtWithInterestRows(params: {
  n: number;
  pmtVal: number;
  rateVal: number;
  decimals: number;
  extraKnowledge?: CreditCardInstallmentExtraKnowledge;
  buildRow: (
    offset: number,
    principal: number,
    interest: number,
  ) => ComputedCreditCardInstallmentRow;
  buildFrenchRows: (capital: number, monthlyRate: number) => ComputedCreditCardInstallmentRow[];
  resolveCapitalAndPmtRows: () => {
    rows: ComputedCreditCardInstallmentRow[];
    impliedAnnualRate: number;
  };
}): { rows: ComputedCreditCardInstallmentRow[]; impliedAnnualRate: number | null } {
  const { n, pmtVal, rateVal, decimals, extraKnowledge, buildRow, buildFrenchRows } = params;
  const knowledge = extraKnowledge ?? 'ONLY_PMT';
  if (knowledge === 'CAPITAL') {
    return params.resolveCapitalAndPmtRows();
  }
  if (knowledge === 'RATE' && rateVal > 0) {
    const monthlyRate = rateVal / 1200;
    const pv = roundCreditCardMoney(
      (pmtVal * (1 - Math.pow(1 + monthlyRate, -n))) / monthlyRate,
      decimals,
    );
    return { rows: buildFrenchRows(pv, monthlyRate), impliedAnnualRate: rateVal };
  }
  const perInst = roundCreditCardMoney(pmtVal, decimals);
  return {
    rows: Array.from({ length: n }, (_, i) => buildRow(i, perInst, 0)),
    impliedAnnualRate: knowledge === 'RATE' ? 0 : null,
  };
}

function resolveCapitalWithInterestRows(params: {
  capVal: number;
  rateVal: number;
  extraKnowledge?: CreditCardInstallmentExtraKnowledge;
  buildEqualCapitalRows: (capital: number) => ComputedCreditCardInstallmentRow[];
  buildFrenchRows: (capital: number, monthlyRate: number) => ComputedCreditCardInstallmentRow[];
  resolveCapitalAndPmtRows: () => {
    rows: ComputedCreditCardInstallmentRow[];
    impliedAnnualRate: number;
  };
}): { rows: ComputedCreditCardInstallmentRow[]; impliedAnnualRate: number } {
  const knowledge = params.extraKnowledge ?? 'RATE';
  if (knowledge === 'PMT') {
    return params.resolveCapitalAndPmtRows();
  }
  if (params.rateVal <= 0) {
    return { rows: params.buildEqualCapitalRows(params.capVal), impliedAnnualRate: 0 };
  }
  return {
    rows: params.buildFrenchRows(params.capVal, params.rateVal / 1200),
    impliedAnnualRate: params.rateVal,
  };
}

export function buildCreditCardInstallmentSchedule(
  input: BuildCreditCardInstallmentScheduleInput,
): ComputedCreditCardInstallmentSchedule {
  const n = Math.max(1, Math.min(60, Math.floor(input.installmentsCount || 1)));
  const startNum = Math.max(1, Math.floor(input.startInstallmentNumber ?? 1));
  const decimals = Math.max(0, Math.min(4, Math.floor(input.decimalPlaces ?? 0)));

  const buildRow = (
    offset: number,
    principal: number,
    interest: number,
  ): ComputedCreditCardInstallmentRow => {
    const targetStatementPeriod = addMonthsToPeriod(input.firstStatementPeriod, offset);
    const dueDate =
      offset === 0 && input.firstCycleDueDateOverride
        ? input.firstCycleDueDateOverride
        : computeCycleDatesForPeriod(
            targetStatementPeriod,
            input.defaultClosingDay,
            input.defaultDueDay,
          ).dueDate;
    const principalAmount = roundCreditCardMoney(Math.max(0, principal), decimals);
    const interestAmount = roundCreditCardMoney(Math.max(0, interest), decimals);
    return {
      installmentNumber: startNum + offset,
      targetStatementPeriod,
      dueDate,
      principalAmount,
      interestAmount,
      totalAmount: roundCreditCardMoney(principalAmount + interestAmount, decimals),
    };
  };

  const buildEqualCapitalRows = (capital: number): ComputedCreditCardInstallmentRow[] => {
    const factor = Math.pow(10, decimals);
    const totalUnits = Math.round(Math.max(0, capital) * factor);
    const baseUnits = Math.floor(totalUnits / n);
    const remainderUnits = totalUnits - baseUnits * n;
    const result: ComputedCreditCardInstallmentRow[] = [];
    for (let i = 0; i < n; i += 1) {
      const units = i === n - 1 ? baseUnits + remainderUnits : baseUnits;
      result.push(buildRow(i, units / factor, 0));
    }
    return result;
  };

  const buildFrenchRows = (
    capital: number,
    monthlyRate: number,
  ): ComputedCreditCardInstallmentRow[] => {
    const roundedCap = roundCreditCardMoney(Math.max(0, capital), decimals);
    if (monthlyRate <= 0) {
      return buildEqualCapitalRows(roundedCap);
    }
    const pmt = (roundedCap * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -n));
    let remaining = roundedCap;
    const result: ComputedCreditCardInstallmentRow[] = [];

    for (let i = 0; i < n; i += 1) {
      const interest = roundCreditCardMoney(remaining * monthlyRate, decimals);
      const principal =
        i === n - 1
          ? roundCreditCardMoney(remaining, decimals)
          : Math.max(0, Math.min(remaining, roundCreditCardMoney(pmt - interest, decimals)));
      result.push(buildRow(i, principal, interest));
      remaining = roundCreditCardMoney(Math.max(0, remaining - principal), decimals);
    }
    return result;
  };

  const pmtVal = Math.max(0, Number(input.installmentAmount ?? 0));
  const capVal = Math.max(0, Number(input.capitalAmount ?? 0));
  const rateVal = Math.max(0, Number(input.annualRate ?? 0));

  const resolveCapitalAndPmtRows = (): {
    rows: ComputedCreditCardInstallmentRow[];
    impliedAnnualRate: number;
  } => {
    if (n === 1) {
      const principal = roundCreditCardMoney(capVal, decimals);
      const interest = roundCreditCardMoney(Math.max(0, pmtVal - principal), decimals);
      return {
        rows: [buildRow(0, principal, interest)],
        impliedAnnualRate:
          principal > 0 ? roundCreditCardMoney((interest / principal) * 1200, 2) : 0,
      };
    }
    if (pmtVal * n <= capVal + CREDIT_CARD_BALANCE_TOLERANCE) {
      return { rows: buildEqualCapitalRows(capVal), impliedAnnualRate: 0 };
    }
    const monthlyRate = solveImpliedMonthlyRate(capVal, pmtVal, n);
    return {
      rows: buildFrenchRows(capVal, monthlyRate),
      impliedAnnualRate: roundCreditCardMoney(monthlyRate * 1200, 2),
    };
  };

  let resolved: { rows: ComputedCreditCardInstallmentRow[]; impliedAnnualRate: number | null };
  if (!input.hasInterest) {
    if (input.baseInput === 'PMT') {
      const perInst = roundCreditCardMoney(pmtVal, decimals);
      resolved = {
        rows: Array.from({ length: n }, (_, i) => buildRow(i, perInst, 0)),
        impliedAnnualRate: 0,
      };
    } else {
      resolved = { rows: buildEqualCapitalRows(capVal), impliedAnnualRate: 0 };
    }
  } else if (input.baseInput === 'PMT') {
    resolved = resolvePmtWithInterestRows({
      n,
      pmtVal,
      rateVal,
      decimals,
      extraKnowledge: input.extraKnowledge,
      buildRow,
      buildFrenchRows,
      resolveCapitalAndPmtRows,
    });
  } else {
    resolved = resolveCapitalWithInterestRows({
      capVal,
      rateVal,
      extraKnowledge: input.extraKnowledge,
      buildEqualCapitalRows,
      buildFrenchRows,
      resolveCapitalAndPmtRows,
    });
  }

  const { rows, impliedAnnualRate } = resolved;
  const totalCapital = roundCreditCardMoney(
    rows.reduce((sum, r) => sum + r.principalAmount, 0),
    decimals,
  );
  const totalInterest = roundCreditCardMoney(
    rows.reduce((sum, r) => sum + r.interestAmount, 0),
    decimals,
  );
  const totalPayable = roundCreditCardMoney(totalCapital + totalInterest, decimals);

  return { rows, totalCapital, totalInterest, totalPayable, impliedAnnualRate };
}

export interface PersistedStatementSnapshot {
  id: string | null;
  statementPeriod: string;
  closingDate: string;
  dueDate: string;
  nextClosingDate: string | null;
  nextDueDate: string | null;
  minimumPayment: number | null;
  closingCharges: CreditCardClosingChargeItemDto[];
  closingChargesTransactionId: string | null;
  balanceAdjustmentMeta: CreditCardBalanceAdjustmentMetaDto | null;
  balanceAdjustmentTransactionId: string | null;
  balanceAdjustmentAmount: number;
  closedAt: string | null;
  closedByCatchup: boolean;
  needsReview: boolean;
  lastClosedTotal: number | null;
}

export interface CreditCardCycleWindow {
  period: string;
  startDateExclusive: string | null;
  closingDate: string;
  dueDate: string;
  persisted: PersistedStatementSnapshot | null;
}

export function resolvePeriodForDate(dateIso: string, windows: CreditCardCycleWindow[]): string {
  if (windows.length === 0) {
    return String(dateIso).substring(0, 7);
  }
  for (let i = 0; i < windows.length; i++) {
    const win = windows[i];
    if (i === 0 && dateIso <= win.closingDate) {
      return win.period;
    }
    if (
      (!win.startDateExclusive || dateIso > win.startDateExclusive) &&
      dateIso <= win.closingDate
    ) {
      return win.period;
    }
  }
  return windows[windows.length - 1].period;
}

function resolveCycleWindowBounds(params: {
  openingDate: string;
  defaultClosingDay: number;
  defaultDueDay: number;
  todayIso: string;
  persistedStatements: PersistedStatementSnapshot[];
  persistedByPeriod: Map<string, PersistedStatementSnapshot>;
  earliestMovementDate?: string | null;
  latestRequiredPeriod?: string | null;
}): { startPeriod: string; endPeriod: string } {
  const {
    openingDate,
    defaultClosingDay,
    defaultDueDay,
    todayIso,
    persistedStatements,
    persistedByPeriod,
    earliestMovementDate,
    latestRequiredPeriod,
  } = params;

  const minDate =
    earliestMovementDate && earliestMovementDate < openingDate ? earliestMovementDate : openingDate;
  let startPeriod = minDate.substring(0, 7);
  let endPeriod = addMonthsToPeriod(todayIso.substring(0, 7), 2);
  if (latestRequiredPeriod && latestRequiredPeriod > endPeriod) {
    endPeriod = latestRequiredPeriod;
  }

  for (const st of persistedStatements) {
    if (st.statementPeriod < startPeriod) startPeriod = st.statementPeriod;
    if (st.statementPeriod > endPeriod) endPeriod = st.statementPeriod;
  }

  // If the earliest movement/opening date falls strictly after startPeriod's closingDate
  // and startPeriod has no persisted statement, start directly at the next cycle
  const startBaseDates = computeCycleDatesForPeriod(startPeriod, defaultClosingDay, defaultDueDay);
  const startPersisted = persistedByPeriod.get(startPeriod);
  const effectiveStartClosing = startPersisted?.closingDate || startBaseDates.closingDate;
  if (!startPersisted && minDate > effectiveStartClosing) {
    startPeriod = addMonthsToPeriod(startPeriod, 1);
  }

  return { startPeriod, endPeriod };
}

function computeNextCycleWindowDates(params: {
  cursor: string;
  prevClosingDate: string | null;
  persisted: PersistedStatementSnapshot | null;
  prevPersisted: PersistedStatementSnapshot | null;
  defaultClosingDay: number;
  defaultDueDay: number;
}): { closingDate: string; dueDate: string } {
  const { cursor, prevClosingDate, persisted, prevPersisted, defaultClosingDay, defaultDueDay } =
    params;
  const fallbackDates = computeCycleDatesForPeriod(cursor, defaultClosingDay, defaultDueDay);

  let closingDate =
    persisted?.closingDate || prevPersisted?.nextClosingDate || fallbackDates.closingDate;
  let dueDate = persisted?.dueDate || prevPersisted?.nextDueDate || fallbackDates.dueDate;

  if (prevClosingDate && closingDate <= prevClosingDate) {
    const [cy, cm] = cursor.split('-').map(Number);
    const lastDayIso = clampDayToMonth(cy, cm, 31);
    closingDate =
      fallbackDates.closingDate > prevClosingDate ? fallbackDates.closingDate : lastDayIso;
  }
  if (dueDate < closingDate) {
    dueDate = fallbackDates.dueDate >= closingDate ? fallbackDates.dueDate : closingDate;
  }

  return { closingDate, dueDate };
}

export function buildCreditCardCycleWindows(params: {
  openingDate: string;
  defaultClosingDay: number;
  defaultDueDay: number;
  todayIso: string;
  persistedStatements: PersistedStatementSnapshot[];
  earliestMovementDate?: string | null;
  latestRequiredPeriod?: string | null;
}): CreditCardCycleWindow[] {
  const { defaultClosingDay, defaultDueDay, persistedStatements } = params;
  const persistedByPeriod = new Map<string, PersistedStatementSnapshot>();
  for (const st of persistedStatements) {
    persistedByPeriod.set(st.statementPeriod, st);
  }

  const { startPeriod, endPeriod } = resolveCycleWindowBounds({
    ...params,
    persistedByPeriod,
  });

  const windows: CreditCardCycleWindow[] = [];
  let cursor = startPeriod;
  let prevClosingDate: string | null = null;
  let guard = 0;

  while (comparePeriods(cursor, endPeriod) <= 0 && guard < 240) {
    guard += 1;
    const persisted = persistedByPeriod.get(cursor) || null;
    const prevPersisted = windows.length > 0 ? windows[windows.length - 1].persisted : null;
    const { closingDate, dueDate } = computeNextCycleWindowDates({
      cursor,
      prevClosingDate,
      persisted,
      prevPersisted,
      defaultClosingDay,
      defaultDueDay,
    });

    windows.push({
      period: cursor,
      startDateExclusive: prevClosingDate,
      closingDate,
      dueDate,
      persisted,
    });

    prevClosingDate = closingDate;
    cursor = addMonthsToPeriod(cursor, 1);
  }

  return windows;
}

export function deriveCreditCardStatementStatus(params: {
  todayIso: string;
  closingDate: string;
  closedAt: string | null;
  closedByCatchup: boolean;
  needsReview: boolean;
  hasActivityOrBalance: boolean;
}): CreditCardStatementDerivedStatus {
  const { todayIso, closingDate, closedAt, closedByCatchup, needsReview, hasActivityOrBalance } =
    params;

  if (closedAt !== null) {
    if (needsReview) return 'NEEDS_REVIEW';
    if (closedByCatchup) return 'CLOSED_BY_CATCHUP';
    return 'CLOSED';
  }

  if (todayIso <= closingDate) {
    return 'OPEN';
  }

  return hasActivityOrBalance ? 'PENDING_CLOSE' : 'INACTIVE';
}

export interface RawCardLedgerMovement {
  id: string;
  transactionId: string;
  kind: 'OPENING_BALANCE' | 'PURCHASE' | 'PAYMENT' | 'REFUND' | 'BALANCE_ADJUSTMENT';
  date: string;
  description: string;
  counterpartAccountId: string | null;
  counterpartAccountName: string | null;
  amount: number; // Signed native impact: > 0 for purchase/opening, < 0 for payment/refund
  touchesCash: boolean;
}

export interface RawCardInstallmentPlan {
  id: string;
  purchaseTransactionId: string;
  description: string;
  categoryAccountId: string;
  categoryAccountName: string;
  interestExpenseAccountId: string | null;
  interestExpenseAccountName: string | null;
  purchaseDate: string;
  totalCapital: number;
  startInstallmentNumber: number;
  installmentsCount: number;
  withInterest: boolean;
  isPreexisting: boolean;
  status: CreditCardInstallmentPlanStatus;
  terminatedAtDate: string | null;
  terminatedStatementPeriod: string | null;
  acceleratedCapitalAmount: number | null;
  refundedBilledCapital: number | null;
  decayFeeTransactionId: string | null;
  decayFeeAmount?: number;
  decayFeeAccountId?: string | null;
  decayFeeAccountName?: string | null;
  refundTransactionId: string | null;
  canUndoTermination: boolean;
  createdAt: string;
  installments: Array<{
    id: string;
    installmentNumber: number;
    targetStatementPeriod: string;
    principalAmount: number;
    interestAmount: number;
    interestTransactionId: string | null;
    absorbedByCatchup: boolean;
    status: CreditCardInstallmentStatus;
  }>;
}

export interface ComputedStatementChainResult {
  cycles: CreditCardStatementDetailDto[];
  cycleMap: Map<string, CreditCardStatementDetailDto>;
}

interface ScheduledInstallmentEntry {
  targetStatementPeriod: string;
  principalAmount: number;
  interestAmount: number;
  interestTransactionId: string | null;
  absorbedByCatchup: boolean;
}

function resolveMovementOriginModule(
  kind: RawCardLedgerMovement['kind'],
): CreditCardMovementDto['originModule'] {
  if (kind === 'OPENING_BALANCE') return 'CREDIT_CARD';
  return 'MANUAL';
}

function appendLedgerMovements(params: {
  windows: CreditCardCycleWindow[];
  windowByPeriod: Map<string, CreditCardCycleWindow>;
  ledgerMovements: RawCardLedgerMovement[];
  cycleOverrides?: Map<string, string>;
  decimalPlaces: number;
  movementsByPeriod: Map<string, CreditCardMovementDto[]>;
  deferredOutByPeriod: Map<string, number>;
}): void {
  const {
    windows,
    windowByPeriod,
    ledgerMovements,
    cycleOverrides,
    decimalPlaces,
    movementsByPeriod,
    deferredOutByPeriod,
  } = params;

  for (const mv of ledgerMovements) {
    const naturalPeriod = resolvePeriodForDate(mv.date, windows);
    const overridePeriod = cycleOverrides?.get(mv.transactionId) || null;
    const effectivePeriod =
      overridePeriod && windowByPeriod.has(overridePeriod) ? overridePeriod : naturalPeriod;
    const isSystemKind = mv.kind === 'OPENING_BALANCE' || mv.kind === 'BALANCE_ADJUSTMENT';
    const isOverridden = !isSystemKind && effectivePeriod !== naturalPeriod;

    if (isOverridden && comparePeriods(effectivePeriod, naturalPeriod) > 0) {
      deferredOutByPeriod.set(
        naturalPeriod,
        roundCreditCardMoney(
          (deferredOutByPeriod.get(naturalPeriod) || 0) + mv.amount,
          decimalPlaces,
        ),
      );
    }

    const list = movementsByPeriod.get(effectivePeriod);
    if (!list) continue;

    list.push({
      id: mv.id,
      kind: mv.kind,
      transactionId: mv.transactionId,
      date: mv.date,
      description: mv.description,
      counterpartAccountId: mv.counterpartAccountId,
      counterpartAccountName: mv.counterpartAccountName,
      amount: roundCreditCardMoney(mv.amount, decimalPlaces),
      touchesCash: mv.touchesCash,
      originModule: resolveMovementOriginModule(mv.kind),
      naturalPeriod,
      effectivePeriod,
      isOverridden,
      canEditInline: mv.kind !== 'OPENING_BALANCE',
      canDeferToNext:
        !isSystemKind && !isOverridden && windowByPeriod.has(addMonthsToPeriod(naturalPeriod, 1)),
      canRevertDefer: !isSystemKind && isOverridden,
    });
  }
}

function appendScheduledInstallmentMovements(
  plan: RawCardInstallmentPlan,
  windowByPeriod: Map<string, CreditCardCycleWindow>,
  movementsByPeriod: Map<string, CreditCardMovementDto[]>,
  decimalPlaces: number,
  allScheduledInstallments: ScheduledInstallmentEntry[],
): void {
  for (const inst of plan.installments) {
    if (inst.status !== 'SCHEDULED') continue;

    allScheduledInstallments.push({
      targetStatementPeriod: inst.targetStatementPeriod,
      principalAmount: Number(inst.principalAmount),
      interestAmount: Number(inst.interestAmount || 0),
      interestTransactionId: inst.interestTransactionId,
      absorbedByCatchup: Boolean(inst.absorbedByCatchup),
    });

    const win = windowByPeriod.get(inst.targetStatementPeriod);
    const list = movementsByPeriod.get(inst.targetStatementPeriod);
    if (!list || !win) continue;

    const lineDate = plan.purchaseDate <= win.closingDate ? plan.purchaseDate : win.closingDate;
    list.push({
      id: `inst-cap-${inst.id}`,
      kind: 'INSTALLMENT_PRINCIPAL',
      transactionId: plan.purchaseTransactionId,
      installmentId: inst.id,
      planId: plan.id,
      installmentNumber: inst.installmentNumber,
      installmentsCount: plan.installmentsCount,
      date: lineDate,
      description: `${plan.description} — Cuota ${inst.installmentNumber}/${plan.installmentsCount} (Capital)`,
      counterpartAccountId: plan.categoryAccountId,
      counterpartAccountName: plan.categoryAccountName,
      amount: roundCreditCardMoney(Number(inst.principalAmount), decimalPlaces),
      touchesCash: false,
      originModule: 'CREDIT_CARD',
      naturalPeriod: inst.targetStatementPeriod,
      effectivePeriod: inst.targetStatementPeriod,
      isOverridden: false,
      canEditInline: false,
      canDeferToNext: false,
      canRevertDefer: false,
    });

    if (plan.withInterest || Number(inst.interestAmount || 0) > 0 || inst.interestTransactionId) {
      list.push({
        id: `inst-int-${inst.id}`,
        kind: 'INSTALLMENT_INTEREST',
        transactionId: inst.interestTransactionId,
        installmentId: inst.id,
        planId: plan.id,
        installmentNumber: inst.installmentNumber,
        installmentsCount: plan.installmentsCount,
        date: win.closingDate,
        description: `${plan.description} — Interés cuota ${inst.installmentNumber}/${plan.installmentsCount}`,
        counterpartAccountId: plan.interestExpenseAccountId,
        counterpartAccountName: plan.interestExpenseAccountName,
        amount: roundCreditCardMoney(Number(inst.interestAmount || 0), decimalPlaces),
        touchesCash: false,
        originModule: 'CREDIT_CARD',
        naturalPeriod: inst.targetStatementPeriod,
        effectivePeriod: inst.targetStatementPeriod,
        isOverridden: false,
        canEditInline: true,
        canDeferToNext: false,
        canRevertDefer: false,
        interestPosted: Boolean(inst.interestTransactionId),
        absorbedByCatchup: Boolean(inst.absorbedByCatchup),
      });
    }
  }
}

function appendTerminatedPlanMovements(
  plan: RawCardInstallmentPlan,
  movementsByPeriod: Map<string, CreditCardMovementDto[]>,
  decimalPlaces: number,
): void {
  if (!plan.terminatedStatementPeriod) return;
  const list = movementsByPeriod.get(plan.terminatedStatementPeriod);
  if (!list) return;

  if (plan.status === 'DECAYED' && Number(plan.acceleratedCapitalAmount || 0) > 0) {
    list.push({
      id: `plan-decay-${plan.id}`,
      kind: 'PLAN_DECAY',
      transactionId: plan.purchaseTransactionId,
      planId: plan.id,
      date: plan.terminatedAtDate || plan.purchaseDate,
      description: `Adelanto de cuotas — ${plan.description}`,
      counterpartAccountId: plan.categoryAccountId,
      counterpartAccountName: plan.categoryAccountName,
      amount: roundCreditCardMoney(Number(plan.acceleratedCapitalAmount), decimalPlaces),
      touchesCash: false,
      originModule: 'CREDIT_CARD',
      naturalPeriod: plan.terminatedStatementPeriod,
      effectivePeriod: plan.terminatedStatementPeriod,
      isOverridden: false,
      canEditInline: false,
      canDeferToNext: false,
      canRevertDefer: false,
    });
    if (plan.decayFeeTransactionId && Number(plan.decayFeeAmount || 0) > 0) {
      list.push({
        id: `plan-decay-fee-${plan.id}`,
        kind: 'PLAN_DECAY_FEE',
        transactionId: plan.decayFeeTransactionId,
        planId: plan.id,
        date: plan.terminatedAtDate || plan.purchaseDate,
        description: `Comisión por decaimiento — ${plan.description}`,
        counterpartAccountId: plan.decayFeeAccountId || null,
        counterpartAccountName: plan.decayFeeAccountName || null,
        amount: roundCreditCardMoney(Number(plan.decayFeeAmount), decimalPlaces),
        touchesCash: false,
        originModule: 'CREDIT_CARD',
        naturalPeriod: plan.terminatedStatementPeriod,
        effectivePeriod: plan.terminatedStatementPeriod,
        isOverridden: false,
        canEditInline: false,
        canDeferToNext: false,
        canRevertDefer: false,
      });
    }
  } else if (plan.status === 'REFUNDED' && Number(plan.refundedBilledCapital || 0) > 0) {
    list.push({
      id: `plan-refund-${plan.id}`,
      kind: 'PLAN_REFUND',
      transactionId: plan.refundTransactionId,
      planId: plan.id,
      date: plan.terminatedAtDate || plan.purchaseDate,
      description: `Devolución / Anulación — ${plan.description}`,
      counterpartAccountId: plan.categoryAccountId,
      counterpartAccountName: plan.categoryAccountName,
      amount: roundCreditCardMoney(-Math.abs(Number(plan.refundedBilledCapital)), decimalPlaces),
      touchesCash: false,
      originModule: 'CREDIT_CARD',
      naturalPeriod: plan.terminatedStatementPeriod,
      effectivePeriod: plan.terminatedStatementPeriod,
      isOverridden: false,
      canEditInline: false,
      canDeferToNext: false,
      canRevertDefer: false,
    });
  }
}

function appendPersistedCycleMovements(
  win: CreditCardCycleWindow,
  persisted: PersistedStatementSnapshot,
  movements: CreditCardMovementDto[],
  decimalPlaces: number,
): void {
  for (const charge of persisted.closingCharges) {
    if (Math.abs(Number(charge.amount || 0)) < CREDIT_CARD_BALANCE_TOLERANCE) continue;
    movements.push({
      id: `charge-${win.period}-${charge.id}`,
      kind: 'CLOSING_CHARGE',
      transactionId: persisted.closingChargesTransactionId,
      date: win.closingDate,
      description: charge.concept,
      counterpartAccountId: charge.expenseAccountId,
      counterpartAccountName: charge.expenseAccountName || null,
      amount: roundCreditCardMoney(Number(charge.amount), decimalPlaces),
      touchesCash: false,
      originModule: 'CREDIT_CARD',
      naturalPeriod: win.period,
      effectivePeriod: win.period,
      isOverridden: false,
      canEditInline: false,
      canDeferToNext: false,
      canRevertDefer: false,
    });
  }

  if (Math.abs(Number(persisted.balanceAdjustmentAmount || 0)) >= CREDIT_CARD_BALANCE_TOLERANCE) {
    movements.push({
      id: `bal-adj-${win.period}`,
      kind: 'BALANCE_ADJUSTMENT',
      transactionId: persisted.balanceAdjustmentTransactionId,
      date: win.closingDate,
      description: 'Ajuste de saldo al cierre',
      counterpartAccountId: persisted.balanceAdjustmentMeta?.counterpartAccountId || null,
      counterpartAccountName: persisted.balanceAdjustmentMeta?.counterpartAccountName || null,
      amount: roundCreditCardMoney(Number(persisted.balanceAdjustmentAmount), decimalPlaces),
      touchesCash: false,
      originModule: 'CREDIT_CARD',
      naturalPeriod: win.period,
      effectivePeriod: win.period,
      isOverridden: false,
      canEditInline: false,
      canDeferToNext: false,
      canRevertDefer: false,
    });
  }
}

function tallyCycleMovements(movements: CreditCardMovementDto[]): {
  paymentsRealized: number;
  purchasesAndInstallmentsGross: number;
  refundsAndCredits: number;
  financialCharges: number;
  balanceAdjustment: number;
} {
  let paymentsRealized = 0;
  let purchasesAndInstallmentsGross = 0;
  let refundsAndCredits = 0;
  let financialCharges = 0;
  let balanceAdjustment = 0;

  for (const mv of movements) {
    switch (mv.kind) {
      case 'PAYMENT':
        paymentsRealized += mv.amount; // <= 0
        break;
      case 'OPENING_BALANCE':
      case 'PURCHASE':
      case 'INSTALLMENT_PRINCIPAL':
      case 'PLAN_DECAY':
        purchasesAndInstallmentsGross += mv.amount;
        break;
      case 'REFUND':
      case 'PLAN_REFUND':
        refundsAndCredits += mv.amount; // <= 0
        break;
      case 'INSTALLMENT_INTEREST':
        if (!mv.absorbedByCatchup) {
          financialCharges += mv.amount;
        }
        break;
      case 'CLOSING_CHARGE':
      case 'PLAN_DECAY_FEE':
        financialCharges += mv.amount;
        break;
      case 'BALANCE_ADJUSTMENT':
        balanceAdjustment += mv.amount;
        break;
    }
  }

  return {
    paymentsRealized,
    purchasesAndInstallmentsGross,
    refundsAndCredits,
    financialCharges,
    balanceAdjustment,
  };
}

export function computeCreditCardStatementChain(params: {
  windows: CreditCardCycleWindow[];
  ledgerMovements: RawCardLedgerMovement[];
  installmentPlans: RawCardInstallmentPlan[];
  cycleOverrides?: Map<string, string>; // transactionId -> targetStatementPeriod
  todayIso: string;
  decimalPlaces: number;
}): ComputedStatementChainResult {
  const { windows, ledgerMovements, installmentPlans, cycleOverrides, todayIso, decimalPlaces } =
    params;

  const movementsByPeriod = new Map<string, CreditCardMovementDto[]>();
  const deferredOutByPeriod = new Map<string, number>();
  const windowByPeriod = new Map<string, CreditCardCycleWindow>();

  for (const w of windows) {
    movementsByPeriod.set(w.period, []);
    deferredOutByPeriod.set(w.period, 0);
    windowByPeriod.set(w.period, w);
  }

  // 1. Place manual/opening ledger movements respecting cycleOverrides
  appendLedgerMovements({
    windows,
    windowByPeriod,
    ledgerMovements,
    cycleOverrides,
    decimalPlaces,
    movementsByPeriod,
    deferredOutByPeriod,
  });

  // 2. Place installment principal & interest lines (A1) + DECAYED / REFUNDED plan impacts
  const allScheduledInstallments: ScheduledInstallmentEntry[] = [];
  for (const plan of installmentPlans) {
    appendScheduledInstallmentMovements(
      plan,
      windowByPeriod,
      movementsByPeriod,
      decimalPlaces,
      allScheduledInstallments,
    );
    appendTerminatedPlanMovements(plan, movementsByPeriod, decimalPlaces);
  }

  // 3. Inject persisted closing charges & balance adjustments per cycle and chain balances
  const cycles: CreditCardStatementDetailDto[] = [];
  const cycleMap = new Map<string, CreditCardStatementDetailDto>();
  let runningClosingBalance = 0;

  for (const win of windows) {
    const persisted = win.persisted;
    const movements = [...(movementsByPeriod.get(win.period) || [])];
    if (persisted) {
      appendPersistedCycleMovements(win, persisted, movements, decimalPlaces);
    }

    movements.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

    const previousClosingBalance = roundCreditCardMoney(runningClosingBalance, decimalPlaces);
    const rawTotals = tallyCycleMovements(movements);

    const paymentsRealized = roundCreditCardMoney(rawTotals.paymentsRealized, decimalPlaces);
    const financedBalance = roundCreditCardMoney(
      previousClosingBalance + paymentsRealized,
      decimalPlaces,
    );
    const purchasesAndInstallmentsGross = roundCreditCardMoney(
      rawTotals.purchasesAndInstallmentsGross,
      decimalPlaces,
    );
    const refundsAndCredits = roundCreditCardMoney(rawTotals.refundsAndCredits, decimalPlaces);
    const netPurchasesAndInstallments = roundCreditCardMoney(
      purchasesAndInstallmentsGross + refundsAndCredits,
      decimalPlaces,
    );
    const financialCharges = roundCreditCardMoney(rawTotals.financialCharges, decimalPlaces);
    const balanceAdjustment = roundCreditCardMoney(rawTotals.balanceAdjustment, decimalPlaces);

    const totalStatement = roundCreditCardMoney(
      financedBalance + netPurchasesAndInstallments + financialCharges + balanceAdjustment,
      decimalPlaces,
    );

    const futureInstallments = roundCreditCardMoney(
      allScheduledInstallments
        .filter((inst) => comparePeriods(inst.targetStatementPeriod, win.period) > 0)
        .reduce((sum, inst) => sum + inst.principalAmount, 0),
      decimalPlaces,
    );

    const unpostedInstallmentInterest = roundCreditCardMoney(
      allScheduledInstallments
        .filter(
          (inst) =>
            comparePeriods(inst.targetStatementPeriod, win.period) <= 0 &&
            !inst.interestTransactionId &&
            !inst.absorbedByCatchup &&
            inst.interestAmount > 0,
        )
        .reduce((sum, inst) => sum + inst.interestAmount, 0),
      decimalPlaces,
    );

    // Invariant 2.8: totalDebt reflects pure Ledger debt (excludes unposted estimated A1 interest)
    const totalDebt = roundCreditCardMoney(
      totalStatement - unpostedInstallmentInterest + futureInstallments,
      decimalPlaces,
    );
    const forecastPayable = roundCreditCardMoney(Math.max(0, totalStatement), decimalPlaces);

    const hasActivityOrBalance =
      Math.abs(previousClosingBalance) >= CREDIT_CARD_BALANCE_TOLERANCE ||
      Math.abs(paymentsRealized) >= CREDIT_CARD_BALANCE_TOLERANCE ||
      Math.abs(purchasesAndInstallmentsGross) >= CREDIT_CARD_BALANCE_TOLERANCE ||
      Math.abs(refundsAndCredits) >= CREDIT_CARD_BALANCE_TOLERANCE ||
      Math.abs(financialCharges) >= CREDIT_CARD_BALANCE_TOLERANCE ||
      Math.abs(balanceAdjustment) >= CREDIT_CARD_BALANCE_TOLERANCE ||
      movements.length > 0;

    const derivedStatus = deriveCreditCardStatementStatus({
      todayIso,
      closingDate: win.closingDate,
      closedAt: persisted?.closedAt || null,
      closedByCatchup: Boolean(persisted?.closedByCatchup),
      needsReview: Boolean(persisted?.needsReview),
      hasActivityOrBalance,
    });

    const cycleDetail: CreditCardStatementDetailDto = {
      id: persisted?.id || null,
      period: win.period,
      label: formatStatementPeriodLabel(win.period),
      closingDate: win.closingDate,
      dueDate: win.dueDate,
      nextClosingDate: persisted?.nextClosingDate || null,
      nextDueDate: persisted?.nextDueDate || null,
      minimumPayment: persisted?.minimumPayment ?? null,
      closedAt: persisted?.closedAt || null,
      closedByCatchup: Boolean(persisted?.closedByCatchup),
      needsReview: Boolean(persisted?.needsReview),
      lastClosedTotal: persisted?.lastClosedTotal ?? null,
      derivedStatus,
      previousClosingBalance,
      paymentsRealized,
      financedBalance,
      purchasesAndInstallmentsGross,
      refundsAndCredits,
      netPurchasesAndInstallments,
      financialCharges,
      balanceAdjustment,
      totalStatement,
      futureInstallments,
      totalDebt,
      forecastPayable,
      unpostedInstallmentInterest,
      deferredMovedOutAmount: roundCreditCardMoney(
        deferredOutByPeriod.get(win.period) || 0,
        decimalPlaces,
      ),
      closingCharges: persisted?.closingCharges || [],
      closingChargesTransactionId: persisted?.closingChargesTransactionId || null,
      balanceAdjustmentTransactionId: persisted?.balanceAdjustmentTransactionId || null,
      balanceAdjustmentMeta: persisted?.balanceAdjustmentMeta || null,
      movementsCount: movements.length,
      movements,
    };

    cycles.push(cycleDetail);
    cycleMap.set(win.period, cycleDetail);
    runningClosingBalance = totalStatement;
  }

  return { cycles, cycleMap };
}

export interface ResolvedCreditCardNextPaymentDue {
  period: string;
  label: string;
  dueDate: string;
  amount: number;
  amountBase: number;
  isOverdue: boolean;
}

export function resolveCreditCardNextPaymentDue(
  card: Pick<
    CreditCardListItemDto,
    'nextPaymentDue' | 'activeStatement' | 'rateToBase' | 'totalDebt'
  >,
  todayIso: string,
  options?: { fallbackToTotalDebt?: boolean },
): ResolvedCreditCardNextPaymentDue | null {
  const rate = card.rateToBase > 0 ? card.rateToBase : 1;
  if (card.nextPaymentDue !== undefined) {
    if (!card.nextPaymentDue) return null;
    return {
      period: card.nextPaymentDue.period,
      label: card.nextPaymentDue.label || card.nextPaymentDue.period,
      dueDate: card.nextPaymentDue.dueDate,
      amount: card.nextPaymentDue.amount,
      amountBase:
        card.nextPaymentDue.amountBase !== undefined
          ? card.nextPaymentDue.amountBase
          : roundCreditCardMoney(card.nextPaymentDue.amount * rate, 4),
      isOverdue: card.nextPaymentDue.isOverdue ?? card.nextPaymentDue.dueDate < todayIso,
    };
  }

  if (!card.activeStatement || !card.activeStatement.dueDate) {
    return null;
  }

  let amount = 0;
  if (card.activeStatement.forecastPayable > 0) {
    amount = card.activeStatement.forecastPayable;
  } else if (options?.fallbackToTotalDebt) {
    amount = card.totalDebt;
  }

  if (amount <= 0) return null;

  return {
    period: card.activeStatement.period,
    label: card.activeStatement.label || card.activeStatement.period,
    dueDate: card.activeStatement.dueDate,
    amount,
    amountBase: roundCreditCardMoney(amount * rate, 4),
    isOverdue: card.activeStatement.dueDate < todayIso,
  };
}

function shouldReplaceNextDue(
  candidate: ResolvedCreditCardNextPaymentDue,
  current: CreditCardsPortfolioKpisDto['nextDue'],
): boolean {
  if (!current) return true;
  if (candidate.dueDate < current.dueDate) return true;
  return candidate.dueDate === current.dueDate && candidate.amountBase > current.amountBase;
}

export function computeCreditCardsPortfolioKpis(
  cards: CreditCardListItemDto[],
  archivedCardsCount: number,
  todayIso: string,
): CreditCardsPortfolioKpisDto {
  const activeCards = cards.filter((c) => c.status === 'ACTIVE');

  let totalDebtBase = 0;
  let totalCreditLimitSum = 0;
  let totalAvailableCreditSum = 0;
  let hasAnyLimit = false;
  let totalPendingCloseCount = 0;
  let nextDue: CreditCardsPortfolioKpisDto['nextDue'] = null;

  for (const card of activeCards) {
    const rate = card.rateToBase > 0 ? card.rateToBase : 1;
    totalDebtBase += card.totalDebtBase;
    totalPendingCloseCount += card.pendingCloseCount;

    if (card.creditLimit !== null && card.creditLimit > 0) {
      hasAnyLimit = true;
      totalCreditLimitSum += roundCreditCardMoney(card.creditLimit * rate, 4);
      totalAvailableCreditSum += roundCreditCardMoney(
        Math.max(0, card.creditLimit - Math.max(0, card.totalDebt)) * rate,
        4,
      );
    }

    const dueSource = resolveCreditCardNextPaymentDue(card, todayIso);
    if (dueSource && dueSource.amount > 0 && shouldReplaceNextDue(dueSource, nextDue)) {
      nextDue = {
        creditCardId: card.id,
        creditCardName: card.name,
        period: dueSource.period,
        dueDate: dueSource.dueDate,
        amount: dueSource.amount,
        amountBase: dueSource.amountBase,
        currencyCode: card.currencyCode,
        currencySymbol: card.currencySymbol,
        decimalPlaces: card.decimalPlaces,
        isOverdue: dueSource.isOverdue,
      };
    }
  }

  totalDebtBase = roundCreditCardMoney(totalDebtBase, 4);
  const totalCreditLimitBase = hasAnyLimit ? roundCreditCardMoney(totalCreditLimitSum, 4) : null;
  const totalAvailableCreditBase = hasAnyLimit
    ? roundCreditCardMoney(totalAvailableCreditSum, 4)
    : null;

  const utilizationPct =
    totalCreditLimitBase && totalCreditLimitBase > 0
      ? Math.round((Math.max(0, totalDebtBase) / totalCreditLimitBase) * 1000) / 10
      : null;

  return {
    totalDebtBase,
    totalAvailableCreditBase,
    totalCreditLimitBase,
    utilizationPct,
    activeCardsCount: activeCards.length,
    archivedCardsCount,
    totalPendingCloseCount,
    nextDue,
  };
}

export interface ComputeCreditCardPaymentPlanInput {
  creditCardId: string;
  creditCardName: string;
  currencyCode: string;
  currencySymbol: string;
  decimalPlaces: number;
  rateToBase: number;
  creditLimit: number | null;
  defaultClosingDay: number;
  defaultDueDay: number;
  todayIso: string;
  monthsCount?: number;
  cycles: CreditCardStatementSummaryDto[];
  installmentPlans: RawCardInstallmentPlan[];
  cashPayments: Array<{ date: string; amount: number }>;
  calendarMonthNetPurchases: Record<string, number>;
  persistedPlanItems: CreditCardPaymentPlanItemInput[];
  q2BudgetOutflowBaseByPeriod?: Record<string, number>;
}

function getEndOfMonthIso(period: string): string {
  const [y, m] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${period}-${String(lastDay).padStart(2, '0')}`;
}

interface PaymentPlanInstallmentEntry {
  targetStatementPeriod: string;
  principalAmount: number;
  interestAmount: number;
}

function collectActiveScheduledInstallments(
  installmentPlans: RawCardInstallmentPlan[],
): PaymentPlanInstallmentEntry[] {
  const result: PaymentPlanInstallmentEntry[] = [];
  for (const plan of installmentPlans) {
    for (const inst of plan.installments) {
      if (inst.status === 'SCHEDULED') {
        result.push({
          targetStatementPeriod: inst.targetStatementPeriod,
          principalAmount: Number(inst.principalAmount),
          interestAmount: Number(inst.interestAmount || 0),
        });
      }
    }
  }
  return result;
}

function computeCashPaymentWindows(
  cashPayments: Array<{ date: string; amount: number }>,
  closingDate0: string,
  closingDate1: string,
  endOfM0: string,
  decimals: number,
): { paidInWindow0: number; paidAfterClosing1InM0: number } {
  let paidInWindow0 = 0;
  let paidAfterClosing1InM0 = 0;
  for (const pay of cashPayments) {
    const amt = Math.max(0, Number(pay.amount || 0));
    if (amt <= 0) continue;
    if (pay.date > closingDate0 && pay.date <= closingDate1) {
      paidInWindow0 += amt;
    } else if (endOfM0 > closingDate1 && pay.date > closingDate1 && pay.date <= endOfM0) {
      paidAfterClosing1InM0 += amt;
    }
  }
  return {
    paidInWindow0: roundCreditCardMoney(paidInWindow0, decimals),
    paidAfterClosing1InM0: roundCreditCardMoney(paidAfterClosing1InM0, decimals),
  };
}

function resolveCycleRawBaseDue(params: {
  index: number;
  statementPeriod: string;
  cycle: CreditCardStatementSummaryDto | null;
  activeScheduledInstallments: PaymentPlanInstallmentEntry[];
  decimals: number;
}): { rawBaseDue: number; extraCreditBalance: number } {
  const { index, statementPeriod, cycle, activeScheduledInstallments, decimals } = params;
  if (index === 0) {
    if (!cycle) return { rawBaseDue: 0, extraCreditBalance: 0 };
    if (cycle.totalStatement < 0) {
      return {
        rawBaseDue: 0,
        extraCreditBalance: Math.abs(cycle.totalStatement),
      };
    }
    return {
      rawBaseDue: roundCreditCardMoney(cycle.totalStatement, decimals),
      extraCreditBalance: 0,
    };
  }

  // For P_1 and subsequent periods, only newly posted activity (never double-count previousClosingBalance!)
  if (cycle) {
    return {
      rawBaseDue: roundCreditCardMoney(
        Math.max(
          0,
          cycle.netPurchasesAndInstallments + cycle.financialCharges + cycle.balanceAdjustment,
        ),
        decimals,
      ),
      extraCreditBalance: 0,
    };
  }
  const scheduledSum = activeScheduledInstallments
    .filter((inst) => inst.targetStatementPeriod === statementPeriod)
    .reduce((s, inst) => s + inst.principalAmount + inst.interestAmount, 0);
  return { rawBaseDue: roundCreditCardMoney(scheduledSum, decimals), extraCreditBalance: 0 };
}

function computePaymentPlanRowCashflow(params: {
  index: number;
  debtOfMonth: number;
  effectivePayment: number;
  paidInWindow0: number;
  paidAfterClosing1InM0: number;
  earlyPaidForM1: number;
  decimals: number;
}): {
  paidAfterClosing: number;
  forecastOutflowNative: number;
  endingFinanced: number;
  creditGenerated: number;
  nextEarlyPaidForM1: number;
} {
  const {
    index,
    debtOfMonth,
    effectivePayment,
    paidInWindow0,
    paidAfterClosing1InM0,
    earlyPaidForM1,
    decimals,
  } = params;

  let paidAfterClosing = 0;
  let forecastOutflowNative = effectivePayment;
  let settled = effectivePayment;
  let nextEarlyPaidForM1 = earlyPaidForM1;

  if (index === 0) {
    const remAfterWin0 = roundCreditCardMoney(
      Math.max(0, effectivePayment - paidInWindow0),
      decimals,
    );
    const appliedLateInM0 = roundCreditCardMoney(
      Math.min(remAfterWin0, paidAfterClosing1InM0),
      decimals,
    );
    nextEarlyPaidForM1 = roundCreditCardMoney(
      Math.max(0, paidAfterClosing1InM0 - appliedLateInM0),
      decimals,
    );
    paidAfterClosing = roundCreditCardMoney(paidInWindow0 + appliedLateInM0, decimals);
    forecastOutflowNative = roundCreditCardMoney(
      Math.max(0, remAfterWin0 - appliedLateInM0),
      decimals,
    );
    settled = Math.max(effectivePayment, paidAfterClosing);
  } else if (index === 1) {
    const appliedEarly1 = roundCreditCardMoney(
      Math.min(effectivePayment, earlyPaidForM1),
      decimals,
    );
    paidAfterClosing = appliedEarly1;
    forecastOutflowNative = roundCreditCardMoney(
      Math.max(0, effectivePayment - appliedEarly1),
      decimals,
    );
    settled = Math.max(effectivePayment, earlyPaidForM1);
  }

  return {
    paidAfterClosing,
    forecastOutflowNative,
    endingFinanced: roundCreditCardMoney(Math.max(0, debtOfMonth - settled), decimals),
    creditGenerated: roundCreditCardMoney(Math.max(0, settled - debtOfMonth), decimals),
    nextEarlyPaidForM1,
  };
}

function collectPaymentPlanRowWarnings(params: {
  duePeriod: string;
  projectedTotalBalance: number;
  creditLimit: number | null;
  minimumPayment: number | null;
  debtOfMonth: number;
  preCreditDebt: number;
  creditApplied: number;
  effectivePayment: number;
  plannedUsage: number;
  rateToBase: number;
  q2BudgetOutflowBaseByPeriod?: Record<string, number>;
}): { warnings: CreditCardPaymentPlanWarningDto[]; exceedsCreditLimit: boolean } {
  const {
    duePeriod,
    projectedTotalBalance,
    creditLimit,
    minimumPayment,
    debtOfMonth,
    preCreditDebt,
    creditApplied,
    effectivePayment,
    plannedUsage,
    rateToBase,
    q2BudgetOutflowBaseByPeriod,
  } = params;
  const warnings: CreditCardPaymentPlanWarningDto[] = [];
  const label = formatStatementPeriodLabel(duePeriod);
  let exceedsCreditLimit = false;

  if (
    creditLimit !== null &&
    creditLimit > 0 &&
    projectedTotalBalance > creditLimit + CREDIT_CARD_BALANCE_TOLERANCE
  ) {
    exceedsCreditLimit = true;
    warnings.push({
      code: 'EXCEEDS_CREDIT_LIMIT',
      duePeriod,
      severity: 'warning',
      message: `El saldo proyectado en ${label} supera tu línea de crédito.`,
    });
  }

  if (
    minimumPayment !== null &&
    minimumPayment > 0 &&
    debtOfMonth > CREDIT_CARD_BALANCE_TOLERANCE &&
    effectivePayment + creditApplied + CREDIT_CARD_BALANCE_TOLERANCE <
      Math.min(minimumPayment, preCreditDebt)
  ) {
    warnings.push({
      code: 'BELOW_MINIMUM_PAYMENT',
      duePeriod,
      severity: 'warning',
      message: `El pago planificado en ${label} es menor al pago mínimo del extracto.`,
    });
  }

  const q2BudgetBase = q2BudgetOutflowBaseByPeriod?.[duePeriod];
  if (
    plannedUsage > 0 &&
    q2BudgetBase !== undefined &&
    plannedUsage * rateToBase > q2BudgetBase + CREDIT_CARD_BALANCE_TOLERANCE
  ) {
    warnings.push({
      code: 'USAGE_EXCEEDS_Q2_BUDGET',
      duePeriod,
      severity: 'info',
      message: `Los consumos estimados en ${label} superan tu presupuesto de gastos para ese mes.`,
    });
  }

  return { warnings, exceedsCreditLimit };
}

function resolvePaymentPlanStatusLabel(
  exceedsCreditLimit: boolean,
  endingFinanced: number,
  endingCreditBalance: number,
): CreditCardPaymentPlanRowDto['statusLabel'] {
  if (exceedsCreditLimit) return 'EXCEEDS_LIMIT';
  if (endingFinanced > CREDIT_CARD_BALANCE_TOLERANCE) return 'FINANCED';
  if (endingCreditBalance > CREDIT_CARD_BALANCE_TOLERANCE) return 'PREPAID';
  return 'TOTALERO';
}

function resolveStatementForDueMonth(params: {
  dueMonth: string;
  cycleByDueMonth: Map<string, CreditCardStatementSummaryDto>;
  cycleByPeriod: Map<string, CreditCardStatementSummaryDto>;
  defaultClosingDay: number;
  defaultDueDay: number;
}): {
  statementPeriod: string;
  closingDate: string;
  dueDate: string;
  cycle: CreditCardStatementSummaryDto | null;
} {
  const { dueMonth, cycleByDueMonth, cycleByPeriod, defaultClosingDay, defaultDueDay } = params;
  const existing = cycleByDueMonth.get(dueMonth);
  if (existing) {
    return {
      statementPeriod: existing.period,
      closingDate: existing.closingDate,
      dueDate: existing.dueDate,
      cycle: existing,
    };
  }

  const candidates = [addMonthsToPeriod(dueMonth, -1), dueMonth, addMonthsToPeriod(dueMonth, 1)];
  for (const candidate of candidates) {
    const dates = computeCycleDatesForPeriod(candidate, defaultClosingDay, defaultDueDay);
    if (dates.dueDate.substring(0, 7) === dueMonth) {
      return {
        statementPeriod: candidate,
        closingDate: dates.closingDate,
        dueDate: dates.dueDate,
        cycle: cycleByPeriod.get(candidate) || null,
      };
    }
  }

  const fallbackPeriod = addMonthsToPeriod(dueMonth, -1);
  const fallbackDates = computeCycleDatesForPeriod(
    fallbackPeriod,
    defaultClosingDay,
    defaultDueDay,
  );
  return {
    statementPeriod: fallbackPeriod,
    closingDate: fallbackDates.closingDate,
    dueDate: fallbackDates.dueDate,
    cycle: null,
  };
}

function resolveSavedPlanAmounts(
  savedItem: CreditCardPaymentPlanItemInput | undefined,
  debtOfMonth: number,
  decimals: number,
): {
  plannedUsage: number;
  plannedPayment: number | null;
  isTotalero: boolean;
  effectivePayment: number;
} {
  const plannedUsage = roundCreditCardMoney(Math.max(0, savedItem?.plannedUsage ?? 0), decimals);
  const plannedPayment =
    savedItem && savedItem.plannedPayment !== null && savedItem.plannedPayment !== undefined
      ? roundCreditCardMoney(Math.max(0, savedItem.plannedPayment), decimals)
      : null;
  const isTotalero = plannedPayment === null;
  // Do NOT silently truncate explicit plannedPayment — excess generates endingCreditBalance.
  const effectivePayment =
    plannedPayment !== null
      ? roundCreditCardMoney(Math.max(0, plannedPayment), decimals)
      : debtOfMonth;
  return { plannedUsage, plannedPayment, isTotalero, effectivePayment };
}

export interface CreditCardPaymentPlanBaseRowDescriptor {
  duePeriod: string;
  duePeriodLabel: string;
  statementPeriod: string;
  statementClosingDate: string;
  statementDueDate: string;
  periodStatus: 'ACTUAL' | 'PROYECTADO';
  baseDue: number;
  realCardPurchasesInMonth: number;
  futureInstallmentsCapital: number;
  minimumPayment: number | null;
}

export interface RunCreditCardPaymentPlanCascadeInput {
  creditCardId: string;
  currencyCode: string;
  currencySymbol: string;
  decimalPlaces: number;
  rateToBase: number;
  creditLimit: number | null;
  monthsCount: number;
  baseRows: CreditCardPaymentPlanBaseRowDescriptor[];
  planByDuePeriod: Map<string, CreditCardPaymentPlanItemInput>;
  cascadeBaseState: CreditCardPaymentPlanCascadeBaseState;
}

export function runCreditCardPaymentPlanCascade(
  input: RunCreditCardPaymentPlanCascadeInput,
): CreditCardPaymentPlanResponse {
  const decimals = input.decimalPlaces ?? 0;
  const rateToBase = input.rateToBase > 0 ? input.rateToBase : 1;
  const {
    initialCreditBalance,
    paidInWindow0,
    paidAfterClosing1InM0,
    q2BudgetOutflowBaseByPeriod,
  } = input.cascadeBaseState;

  const rows: CreditCardPaymentPlanRowDto[] = [];
  const allWarnings: CreditCardPaymentPlanWarningDto[] = [];

  let carryFinanced = 0;
  let carryPlannedUsage = 0;
  let carryCreditBalance = roundCreditCardMoney(Math.max(0, initialCreditBalance), decimals);
  let earlyPaidForM1 = 0;

  let totalPlannedUsageNative = 0;
  let totalPlannedPaymentsNative = 0;
  let monthsWithFinancingCount = 0;
  let monthsExceedingLimitCount = 0;
  const rowsCount = input.baseRows.length;

  for (let i = 0; i < rowsCount; i++) {
    const desc = input.baseRows[i];
    const isActual = desc.periodStatus === 'ACTUAL';

    const carryFinancedIn = roundCreditCardMoney(carryFinanced, decimals);
    const carryPlannedUsageIn = roundCreditCardMoney(carryPlannedUsage, decimals);
    const carryCreditIn = roundCreditCardMoney(carryCreditBalance, decimals);

    const preCreditDebt = roundCreditCardMoney(
      Math.max(0, carryFinancedIn + carryPlannedUsageIn + desc.baseDue),
      decimals,
    );
    const creditApplied = roundCreditCardMoney(Math.min(preCreditDebt, carryCreditIn), decimals);
    const remainingCreditAfterDebt = roundCreditCardMoney(
      Math.max(0, carryCreditIn - creditApplied),
      decimals,
    );
    const debtOfMonth = roundCreditCardMoney(Math.max(0, preCreditDebt - creditApplied), decimals);

    const { plannedUsage, plannedPayment, isTotalero, effectivePayment } = resolveSavedPlanAmounts(
      input.planByDuePeriod.get(desc.duePeriod),
      debtOfMonth,
      decimals,
    );

    const cashflow = computePaymentPlanRowCashflow({
      index: i,
      debtOfMonth,
      effectivePayment,
      paidInWindow0,
      paidAfterClosing1InM0,
      earlyPaidForM1,
      decimals,
    });
    earlyPaidForM1 = cashflow.nextEarlyPaidForM1;
    const endingCreditBalance = roundCreditCardMoney(
      remainingCreditAfterDebt + cashflow.creditGenerated,
      decimals,
    );

    const realCardPurchasesInMonth = isActual
      ? roundCreditCardMoney(Math.max(0, desc.realCardPurchasesInMonth || 0), decimals)
      : 0;
    const effectivePlannedUsage = isActual
      ? roundCreditCardMoney(Math.max(0, plannedUsage - realCardPurchasesInMonth), decimals)
      : plannedUsage;
    const futureInstallmentsCapital = roundCreditCardMoney(
      desc.futureInstallmentsCapital || 0,
      decimals,
    );
    const projectedTotalBalance = roundCreditCardMoney(
      cashflow.endingFinanced -
        endingCreditBalance +
        effectivePlannedUsage +
        futureInstallmentsCapital,
      decimals,
    );

    const { warnings: rowWarnings, exceedsCreditLimit } = collectPaymentPlanRowWarnings({
      duePeriod: desc.duePeriod,
      projectedTotalBalance,
      creditLimit: input.creditLimit,
      minimumPayment: desc.minimumPayment,
      debtOfMonth,
      preCreditDebt,
      creditApplied,
      effectivePayment,
      plannedUsage,
      rateToBase,
      q2BudgetOutflowBaseByPeriod,
    });

    if (i === rowsCount - 1 && endingCreditBalance > CREDIT_CARD_BALANCE_TOLERANCE) {
      rowWarnings.push({
        code: 'UNAPPLIED_CREDIT_BALANCE',
        duePeriod: desc.duePeriod,
        severity: 'warning',
        message: `Los pagos planificados superan la deuda proyectada de los próximos ${input.monthsCount} meses y dejan un saldo a favor al final del período.`,
      });
    }

    allWarnings.push(...rowWarnings);
    monthsExceedingLimitCount += exceedsCreditLimit ? 1 : 0;
    monthsWithFinancingCount += cashflow.endingFinanced > CREDIT_CARD_BALANCE_TOLERANCE ? 1 : 0;

    totalPlannedUsageNative = roundCreditCardMoney(
      totalPlannedUsageNative + plannedUsage,
      decimals,
    );
    totalPlannedPaymentsNative = roundCreditCardMoney(
      totalPlannedPaymentsNative + effectivePayment,
      decimals,
    );

    rows.push({
      duePeriod: desc.duePeriod,
      duePeriodLabel: desc.duePeriodLabel,
      statementPeriod: desc.statementPeriod,
      statementClosingDate: desc.statementClosingDate,
      statementDueDate: desc.statementDueDate,
      periodStatus: desc.periodStatus,
      baseDue: desc.baseDue,
      carryFinancedIn,
      carryPlannedUsageIn,
      carryCreditIn,
      creditApplied,
      debtOfMonth,
      plannedUsage,
      realCardPurchasesInMonth,
      effectivePlannedUsage,
      plannedPayment,
      effectivePayment,
      isTotalero,
      paidAfterClosing: cashflow.paidAfterClosing,
      forecastOutflowNative: cashflow.forecastOutflowNative,
      forecastOutflowBase: roundCreditCardMoney(cashflow.forecastOutflowNative * rateToBase, 4),
      forecastInflowNative: effectivePlannedUsage,
      forecastInflowBase: roundCreditCardMoney(effectivePlannedUsage * rateToBase, 4),
      endingFinanced: cashflow.endingFinanced,
      endingCreditBalance,
      futureInstallmentsCapital,
      projectedTotalBalance,
      minimumPayment: desc.minimumPayment,
      statusLabel: resolvePaymentPlanStatusLabel(
        exceedsCreditLimit,
        cashflow.endingFinanced,
        endingCreditBalance,
      ),
      warnings: rowWarnings,
    });

    carryFinanced = cashflow.endingFinanced;
    carryPlannedUsage = effectivePlannedUsage;
    carryCreditBalance = endingCreditBalance;
  }

  return {
    creditCardId: input.creditCardId,
    currencyCode: input.currencyCode,
    currencySymbol: input.currencySymbol,
    decimalPlaces: decimals,
    rateToBase,
    creditLimit: input.creditLimit,
    monthsCount: input.monthsCount,
    cascadeBaseState: {
      initialCreditBalance,
      paidInWindow0,
      paidAfterClosing1InM0,
      q2BudgetOutflowBaseByPeriod,
    },
    rows,
    warnings: allWarnings,
    summary: {
      totalPlannedUsageNative,
      totalPlannedUsageBase: roundCreditCardMoney(totalPlannedUsageNative * rateToBase, 4),
      totalPlannedPaymentsNative,
      totalPlannedPaymentsBase: roundCreditCardMoney(totalPlannedPaymentsNative * rateToBase, 4),
      monthsWithFinancingCount,
      monthsExceedingLimitCount,
      endingCreditBalanceNative: rows.length > 0 ? rows[rows.length - 1].endingCreditBalance : 0,
    },
  };
}

export function recalculateCreditCardPaymentPlanPreview(
  basePlan: CreditCardPaymentPlanResponse,
  overrides: CreditCardPaymentPlanItemInput[],
): CreditCardPaymentPlanResponse {
  const overrideMap = new Map<string, CreditCardPaymentPlanItemInput>();
  for (const item of overrides) {
    overrideMap.set(item.duePeriod, item);
  }

  const planByDuePeriod = new Map<string, CreditCardPaymentPlanItemInput>();
  const baseRows: CreditCardPaymentPlanBaseRowDescriptor[] = basePlan.rows.map((row) => {
    const ov = overrideMap.get(row.duePeriod);
    planByDuePeriod.set(
      row.duePeriod,
      ov ?? {
        duePeriod: row.duePeriod,
        plannedUsage: row.plannedUsage,
        plannedPayment: row.plannedPayment,
      },
    );
    return {
      duePeriod: row.duePeriod,
      duePeriodLabel: row.duePeriodLabel,
      statementPeriod: row.statementPeriod,
      statementClosingDate: row.statementClosingDate,
      statementDueDate: row.statementDueDate,
      periodStatus: row.periodStatus,
      baseDue: row.baseDue,
      realCardPurchasesInMonth: row.realCardPurchasesInMonth,
      futureInstallmentsCapital: row.futureInstallmentsCapital,
      minimumPayment: row.minimumPayment,
    };
  });

  const cascadeBaseState: CreditCardPaymentPlanCascadeBaseState = basePlan.cascadeBaseState ?? {
    initialCreditBalance: basePlan.rows[0]?.carryCreditIn ?? 0,
    paidInWindow0: basePlan.rows[0]?.paidAfterClosing ?? 0,
    paidAfterClosing1InM0: 0,
  };

  return runCreditCardPaymentPlanCascade({
    creditCardId: basePlan.creditCardId,
    currencyCode: basePlan.currencyCode,
    currencySymbol: basePlan.currencySymbol,
    decimalPlaces: basePlan.decimalPlaces,
    rateToBase: basePlan.rateToBase,
    creditLimit: basePlan.creditLimit,
    monthsCount: basePlan.monthsCount,
    baseRows,
    planByDuePeriod,
    cascadeBaseState,
  });
}

export interface CreditCardDeleteBlockContext {
  hasClosedStatements: boolean;
  postedPlanInterests: boolean;
  nonPreexistingPlansCount: number;
  additionalMovementsCount: number;
}

function formatItemCount(count: number, singular: string, plural: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

export function buildCreditCardDeleteBlockReason(ctx: CreditCardDeleteBlockContext): string | null {
  const {
    hasClosedStatements,
    postedPlanInterests,
    nonPreexistingPlansCount,
    additionalMovementsCount,
  } = ctx;

  if (hasClosedStatements || postedPlanInterests) {
    return 'Tiene extractos cerrados y no se puede eliminar. Puedes archivarla cuando su deuda sea 0.';
  }

  const totalItems = nonPreexistingPlansCount + additionalMovementsCount;
  if (totalItems === 0) return null;

  if (totalItems === 1) {
    const label =
      nonPreexistingPlansCount === 1 ? '1 compra en cuotas registrada' : '1 movimiento registrado';
    return `Tiene ${label}. Elimínala primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.`.replace(
      'Elimínala',
      nonPreexistingPlansCount === 1 ? 'Elimínala' : 'Elimínalo',
    );
  }

  const parts: string[] = [];
  if (nonPreexistingPlansCount > 0) {
    parts.push(formatItemCount(nonPreexistingPlansCount, 'compra en cuotas', 'compras en cuotas'));
  }
  if (additionalMovementsCount > 0) {
    parts.push(formatItemCount(additionalMovementsCount, 'movimiento', 'movimientos'));
  }

  return `Tiene ${parts.join(' y ')} registrados. Elimínalos primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.`;
}

export function computeCreditCardPaymentPlan(
  input: ComputeCreditCardPaymentPlanInput,
): CreditCardPaymentPlanResponse {
  const decimals = input.decimalPlaces ?? 0;
  const rateToBase = input.rateToBase > 0 ? input.rateToBase : 1;
  const monthsCount = Math.max(1, Math.min(24, Math.floor(input.monthsCount ?? 12)));
  const startMonth = input.todayIso.substring(0, 7);

  const cycleByDueMonth = new Map<string, CreditCardStatementSummaryDto>();
  const cycleByPeriod = new Map<string, CreditCardStatementSummaryDto>();
  for (const c of input.cycles) {
    cycleByPeriod.set(c.period, c);
    const dueMonth = c.dueDate.substring(0, 7);
    if (!cycleByDueMonth.has(dueMonth)) {
      cycleByDueMonth.set(dueMonth, c);
    }
  }

  const planByDuePeriod = new Map<string, CreditCardPaymentPlanItemInput>();
  for (const item of input.persistedPlanItems) {
    planByDuePeriod.set(item.duePeriod, item);
  }

  const activeScheduledInstallments = collectActiveScheduledInstallments(input.installmentPlans);
  const lookupStatement = (dueMonth: string) =>
    resolveStatementForDueMonth({
      dueMonth,
      cycleByDueMonth,
      cycleByPeriod,
      defaultClosingDay: input.defaultClosingDay,
      defaultDueDay: input.defaultDueDay,
    });

  const monthDescriptors = Array.from({ length: monthsCount }, (_, i) => {
    const duePeriod = addMonthsToPeriod(startMonth, i);
    return { index: i, duePeriod, ...lookupStatement(duePeriod) };
  });

  const desc0 = monthDescriptors[0];
  const desc1 = monthDescriptors[1] || lookupStatement(addMonthsToPeriod(startMonth, 1));
  const { paidInWindow0, paidAfterClosing1InM0 } = computeCashPaymentWindows(
    input.cashPayments,
    desc0.closingDate,
    desc1.closingDate,
    getEndOfMonthIso(startMonth),
    decimals,
  );

  let initialCreditBalance = 0;
  const baseRows: CreditCardPaymentPlanBaseRowDescriptor[] = monthDescriptors.map((desc) => {
    const isActual = desc.index === 0;
    const { rawBaseDue, extraCreditBalance } = resolveCycleRawBaseDue({
      index: desc.index,
      statementPeriod: desc.statementPeriod,
      cycle: desc.cycle,
      activeScheduledInstallments,
      decimals,
    });
    if (isActual) {
      initialCreditBalance = roundCreditCardMoney(Math.max(0, extraCreditBalance), decimals);
    }
    const realCardPurchasesInMonth = isActual
      ? roundCreditCardMoney(
          Math.max(0, input.calendarMonthNetPurchases[desc.duePeriod] || 0),
          decimals,
        )
      : 0;
    const futureInstallmentsCapital = roundCreditCardMoney(
      activeScheduledInstallments
        .filter((inst) => comparePeriods(inst.targetStatementPeriod, desc.statementPeriod) > 0)
        .reduce((s, inst) => s + inst.principalAmount, 0),
      decimals,
    );

    return {
      duePeriod: desc.duePeriod,
      duePeriodLabel: formatStatementPeriodLabel(desc.duePeriod),
      statementPeriod: desc.statementPeriod,
      statementClosingDate: desc.closingDate,
      statementDueDate: desc.dueDate,
      periodStatus: isActual ? 'ACTUAL' : 'PROYECTADO',
      baseDue: rawBaseDue,
      realCardPurchasesInMonth,
      futureInstallmentsCapital,
      minimumPayment: desc.cycle?.minimumPayment ?? null,
    };
  });

  return runCreditCardPaymentPlanCascade({
    creditCardId: input.creditCardId,
    currencyCode: input.currencyCode,
    currencySymbol: input.currencySymbol,
    decimalPlaces: decimals,
    rateToBase,
    creditLimit: input.creditLimit,
    monthsCount,
    baseRows,
    planByDuePeriod,
    cascadeBaseState: {
      initialCreditBalance,
      paidInWindow0,
      paidAfterClosing1InM0,
      q2BudgetOutflowBaseByPeriod: input.q2BudgetOutflowBaseByPeriod,
    },
  });
}
