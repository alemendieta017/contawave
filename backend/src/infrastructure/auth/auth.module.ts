import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UserEntity } from '../database/entities/user.entity';
import { PasswordResetTokenEntity } from '../database/entities/password-reset-token.entity';
import { RefreshTokenEntity } from '../database/entities/refresh-token.entity';
import { AccountEntity } from '../database/entities/account.entity';
import { CurrencyEntity } from '../database/entities/currency.entity';
import { AuthService } from './auth.service';
import { RefreshTokenService } from '../../application/auth/refresh-token.service';
import {
  GOOGLE_TOKEN_VERIFIER_PORT,
  GoogleTokenVerifierPort,
} from '../../application/auth/google-token-verifier.port';
import { GoogleTokenVerifierService } from './google-token-verifier.service';
import { JwtStrategy } from './jwt.strategy';
import { AuthController } from '../controllers/auth.controller';
import { EmailService, ConsoleEmailService } from '../mail/email.service';
import { CurrenciesModule } from '../currencies/currencies.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      PasswordResetTokenEntity,
      RefreshTokenEntity,
      AccountEntity,
      CurrencyEntity,
    ]),
    CurrenciesModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret && process.env.NODE_ENV === 'production') {
          throw new Error('JWT_SECRET environment variable must be set in production mode');
        }
        const expiresIn = (process.env.JWT_ACCESS_EXPIRES_IN ||
          '15m') as JwtSignOptions['expiresIn'];
        return {
          secret: secret || 'supersecretjwtkey1234!',
          signOptions: { expiresIn },
        };
      },
    }),
  ],
  providers: [
    AuthService,
    RefreshTokenService,
    GoogleTokenVerifierService,
    {
      provide: GoogleTokenVerifierPort,
      useExisting: GoogleTokenVerifierService,
    },
    {
      provide: GOOGLE_TOKEN_VERIFIER_PORT,
      useExisting: GoogleTokenVerifierService,
    },
    JwtStrategy,
    {
      provide: EmailService,
      useClass: ConsoleEmailService,
    },
  ],
  controllers: [AuthController],
  exports: [
    AuthService,
    RefreshTokenService,
    GoogleTokenVerifierService,
    GoogleTokenVerifierPort,
    GOOGLE_TOKEN_VERIFIER_PORT,
    JwtStrategy,
    PassportModule,
    EmailService,
  ],
})
export class AuthModule {}
