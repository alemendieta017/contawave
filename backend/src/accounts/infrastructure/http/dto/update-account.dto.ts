import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import { AccountStatus, UpdateAccountRequest } from '@sistema-contable/shared';

export class UpdateAccountDto implements UpdateAccountRequest {
  @IsString()
  @IsOptional()
  name?: string;

  @IsBoolean()
  @IsOptional()
  isCashOrBank?: boolean;

  @IsEnum(AccountStatus)
  @IsOptional()
  status?: AccountStatus;
}
