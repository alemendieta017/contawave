import { Module } from '@nestjs/common';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { EmailPort } from '../../shared/application/ports/email.port';
import { ConsoleEmailService } from '../../shared/infrastructure/mail/email.service';
import { AuthService } from '../application/auth.service';
import {
  GOOGLE_TOKEN_VERIFIER_PORT,
  GoogleTokenVerifierPort,
} from '../application/ports/google-token-verifier.port';
import { TokenSignerPort } from '../application/ports/token-signer.port';
import { RefreshTokenService } from '../application/refresh-token.service';
import { UserProfileMapper } from '../application/user-profile.mapper';
import { PasswordResetTokenRepository } from '../domain/repositories/password-reset-token.repository';
import { RefreshTokenRepository } from '../domain/repositories/refresh-token.repository';
import { UserRepository } from '../domain/repositories/user.repository';
import { GoogleTokenVerifierService } from './google-token-verifier.service';
import { AuthController } from './http/auth.controller';
import { JwtStrategy } from './http/jwt.strategy';
import { JwtTokenSignerService } from './jwt-token-signer.service';
import { PasswordResetTokenEntity } from './persistence/entities/password-reset-token.entity';
import { RefreshTokenEntity } from './persistence/entities/refresh-token.entity';
import { UserEntity } from './persistence/entities/user.entity';
import { TypeOrmPasswordResetTokenRepository } from './persistence/repositories/typeorm-password-reset-token.repository';
import { TypeOrmRefreshTokenRepository } from './persistence/repositories/typeorm-refresh-token.repository';
import { TypeOrmUserRepository } from './persistence/repositories/typeorm-user.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, PasswordResetTokenEntity, RefreshTokenEntity]),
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
    UserProfileMapper,
    GoogleTokenVerifierService,
    {
      provide: GoogleTokenVerifierPort,
      useExisting: GoogleTokenVerifierService,
    },
    {
      provide: GOOGLE_TOKEN_VERIFIER_PORT,
      useExisting: GoogleTokenVerifierService,
    },
    JwtTokenSignerService,
    {
      provide: TokenSignerPort,
      useExisting: JwtTokenSignerService,
    },
    ConsoleEmailService,
    {
      provide: EmailPort,
      useExisting: ConsoleEmailService,
    },
    TypeOrmUserRepository,
    {
      provide: UserRepository,
      useExisting: TypeOrmUserRepository,
    },
    TypeOrmRefreshTokenRepository,
    {
      provide: RefreshTokenRepository,
      useExisting: TypeOrmRefreshTokenRepository,
    },
    TypeOrmPasswordResetTokenRepository,
    {
      provide: PasswordResetTokenRepository,
      useExisting: TypeOrmPasswordResetTokenRepository,
    },
    JwtStrategy,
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
    EmailPort,
    UserRepository,
    UserProfileMapper,
  ],
})
export class AuthModule {}
