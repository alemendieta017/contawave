import { Injectable } from '@nestjs/common';
import { CommitmentDto, CommitmentsListResponse } from '@sistema-contable/shared';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import {
  computeCommitmentsKpis,
  getTodayIsoDate,
} from '../../domain/calculators/commitment-calculator';
import { CommitmentRepository } from '../../domain/repositories/commitment.repository';
import { mapCommitmentToDto } from '../mappers/commitment.mapper';

@Injectable()
export class GetCommitmentsUseCase {
  constructor(private readonly commitmentRepository: CommitmentRepository) {}

  async list(userId: string, timezoneOffset?: number): Promise<CommitmentsListResponse> {
    const today = getTodayIsoDate(timezoneOffset);
    const commitmentsList = await this.commitmentRepository.findAllByUserWithDetails(userId);

    const commitments = commitmentsList.map((c) => mapCommitmentToDto(c, today));
    const kpis = computeCommitmentsKpis(commitments);

    return { kpis, commitments };
  }

  async getById(
    userId: string,
    commitmentId: string,
    timezoneOffset?: number,
  ): Promise<CommitmentDto> {
    const commitment = await this.commitmentRepository.findByIdWithDetails(commitmentId, userId);

    if (!commitment) {
      throw new EntityNotFoundException(`Compromiso con ID ${commitmentId} no encontrado`);
    }

    return mapCommitmentToDto(commitment, getTodayIsoDate(timezoneOffset));
  }
}
