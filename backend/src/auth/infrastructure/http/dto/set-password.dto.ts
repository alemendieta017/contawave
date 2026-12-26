import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { PASSWORD_REGEX, PASSWORD_COMPLEXITY_MESSAGE } from '@sistema-contable/shared';

export class SetPasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'New password is required' })
  @Matches(PASSWORD_REGEX, { message: PASSWORD_COMPLEXITY_MESSAGE })
  newPassword: string;
}
