import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { AccountType, CreateAccountRequest, SystemRole } from '@sistema-contable/shared';

export class CreateAccountDto implements CreateAccountRequest {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEnum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'])
  type: AccountType;

  @IsUUID()
  currencyId: string;

  @IsUUID()
  @IsOptional()
  parentId?: string | null;

  @IsBoolean()
  @IsOptional()
  isCashOrBank?: boolean;

  @IsOptional()
  metadata?: Record<string, unknown>;

  @IsEnum(['CAPITAL', 'NET_INCOME', 'RETAINED_EARNINGS'])
  @IsOptional()
  systemRole?: SystemRole | null;

  @IsNumber()
  @IsOptional()
  initialBalance?: number;
}
