import { Period } from '../models/period.model';

export abstract class PeriodRepository {
  abstract findByIdAndUser(periodId: string, userId: string): Promise<Period | null>;
  abstract findByUserAndName(userId: string, name: string): Promise<Period | null>;
  abstract findLatestPriorByName(userId: string, targetMonthName: string): Promise<Period | null>;
  abstract findLatestBeforeStartDate(userId: string, startDate: string): Promise<Period | null>;
  abstract findAllByUserOrdered(userId: string): Promise<Period[]>;
  abstract save(period: Period): Promise<Period>;
  abstract saveMany(periods: Period[]): Promise<Period[]>;
}
