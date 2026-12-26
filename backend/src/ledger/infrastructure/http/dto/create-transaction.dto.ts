import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  ValidateNested,
} from 'class-validator';
import { CreateTransactionRequest, JournalEntryRequest } from '@sistema-contable/shared';

export class JournalEntryDto implements JournalEntryRequest {
  @IsString()
  @IsNotEmpty()
  accountId: string;

  @IsEnum(['DEBIT', 'CREDIT'])
  entryType: 'DEBIT' | 'CREDIT';

  @IsNumber()
  @IsPositive()
  amount: number;
}

export class CreateTransactionDto implements CreateTransactionRequest {
  @IsString()
  @IsNotEmpty()
  accountingDate: string;

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalEntryDto)
  entries: JournalEntryDto[];
}
