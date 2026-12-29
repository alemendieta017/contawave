import { Injectable } from '@nestjs/common';
import { CashFlowCommitmentSource, ScheduledCashFlowItem } from '@sistema-contable/shared';
import { calculateInstallmentDerived } from '../../domain/calculators/commitment-calculator';
import { CommitmentRepository } from '../../domain/repositories/commitment.repository';

@Injectable()
export class CommitmentCashFlowAdapter implements CashFlowCommitmentSource {
  constructor(private readonly commitmentRepository: CommitmentRepository) {}

  async getScheduledCashFlowItems(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<ScheduledCashFlowItem[]> {
    const installments = await this.commitmentRepository.findScheduledInstallments(
      userId,
      startDate,
      endDate,
    );

    const items: ScheduledCashFlowItem[] = [];

    for (const inst of installments) {
      const derived = calculateInstallmentDerived(inst);
      if (derived.pendingAmount <= 0 || !inst.dueDate) {
        continue;
      }

      const dueDateStr = String(inst.dueDate);
      const contactName = inst.commitmentContactName || 'Contacto';

      items.push({
        dueDate: dueDateStr,
        periodName: dueDateStr.substring(0, 7),
        amount: derived.pendingAmount,
        direction: inst.commitmentDirection,
        categoryAccountId: inst.commitmentCategoryAccountId || inst.commitmentControlAccountId,
        controlAccountId: inst.commitmentControlAccountId,
        sourceType: 'COMMITMENT',
        sourceId: inst.id,
        commitmentId: inst.commitmentId,
        contactId: inst.commitmentContactId,
        contactName,
        label: `${contactName} — ${inst.commitmentDescription} (Cuota ${inst.installmentNumber})`,
      });
    }

    return items;
  }
}
