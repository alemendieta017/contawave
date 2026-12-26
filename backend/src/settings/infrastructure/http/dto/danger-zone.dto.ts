import { IsNotEmpty, IsOptional, IsString, Equals } from 'class-validator';
import {
  FACTORY_RESET_PHRASE,
  DELETE_ACCOUNT_PHRASE,
  FactoryResetRequest,
  DeleteAccountRequest,
} from '@sistema-contable/shared';

export class FactoryResetDto implements FactoryResetRequest {
  @IsString()
  @IsNotEmpty()
  @Equals(FACTORY_RESET_PHRASE, {
    message: `Debe escribir exactamente "${FACTORY_RESET_PHRASE}"`,
  })
  confirmationPhrase: typeof FACTORY_RESET_PHRASE;

  @IsOptional()
  @IsString()
  currentPassword?: string;

  @IsOptional()
  @IsString()
  googleIdToken?: string;
}

export class DeleteAccountDto implements DeleteAccountRequest {
  @IsString()
  @IsNotEmpty()
  @Equals(DELETE_ACCOUNT_PHRASE, {
    message: `Debe escribir exactamente "${DELETE_ACCOUNT_PHRASE}"`,
  })
  confirmationPhrase: typeof DELETE_ACCOUNT_PHRASE;

  @IsOptional()
  @IsString()
  currentPassword?: string;

  @IsOptional()
  @IsString()
  googleIdToken?: string;
}
