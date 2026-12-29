import { Injectable } from '@nestjs/common';
import { NetWorthEvolutionPoint, NetWorthEvolutionResponse } from '@sistema-contable/shared';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import { ReportsQueryPort } from '../ports/reports-query.port';

@Injectable()
export class NetWorthEvolutionUseCase {
  constructor(private readonly reportsQuery: ReportsQueryPort) {}

  async execute(
    userId: string,
    options: {
      startPeriod?: string;
      endPeriod?: string;
    } = {},
  ): Promise<NetWorthEvolutionResponse> {
    const periodRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

    if (options.startPeriod && !periodRegex.test(options.startPeriod)) {
      throw new DomainValidationException('Invalid startPeriod format. Must be YYYY-MM');
    }

    if (options.endPeriod && !periodRegex.test(options.endPeriod)) {
      throw new DomainValidationException('Invalid endPeriod format. Must be YYYY-MM');
    }

    if (options.startPeriod && options.endPeriod && options.startPeriod > options.endPeriod) {
      throw new DomainValidationException('startPeriod cannot be after endPeriod');
    }

    const rawRows = await this.reportsQuery.getNetWorthHistory(
      userId,
      options.startPeriod,
      options.endPeriod,
    );

    const history: NetWorthEvolutionPoint[] = rawRows.map((row) => {
      const assets = Number(Number(row.assets || 0).toFixed(4));
      const liabilities = Number(Number(row.liabilities || 0).toFixed(4));
      const netWorth = Number((assets - liabilities).toFixed(4));
      return {
        period: row.period,
        date: row.date,
        assets,
        liabilities,
        netWorth,
      };
    });

    if (history.length === 0) {
      return {
        history: [],
        latest: {
          assets: 0,
          liabilities: 0,
          netWorth: 0,
        },
        change12Months: 0,
        changePercentage: 0,
      };
    }

    const latestPoint = history[history.length - 1];
    const latest = {
      assets: latestPoint.assets,
      liabilities: latestPoint.liabilities,
      netWorth: latestPoint.netWorth,
    };

    // Calculate 12-month change compared to 12 periods prior (or oldest available)
    const priorIndex = Math.max(0, history.length - 1 - 12);
    const priorPoint = history[priorIndex];
    const change12Months = Number((latest.netWorth - priorPoint.netWorth).toFixed(4));

    // Calculate percentage change; if prior baseline is zero, default to +100% or -100% for directional display
    let changePercentage = 0;
    if (priorPoint.netWorth !== 0) {
      changePercentage = Number(
        ((change12Months / Math.abs(priorPoint.netWorth)) * 100).toFixed(2),
      );
    } else if (change12Months > 0) {
      changePercentage = 100;
    } else if (change12Months < 0) {
      changePercentage = -100;
    }

    return {
      history,
      latest,
      change12Months,
      changePercentage,
    };
  }
}
