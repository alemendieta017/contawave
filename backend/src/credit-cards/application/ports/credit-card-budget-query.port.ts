export abstract class CreditCardBudgetQueryPort {
  abstract loadQ2BudgetOutflowsByPeriod(
    userId: string,
    startMonth: string,
    monthsCount: number,
  ): Promise<Record<string, number>>;
}
