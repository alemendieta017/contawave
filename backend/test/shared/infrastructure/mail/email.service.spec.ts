import { Logger } from '@nestjs/common';
import { EmailPort } from '@/shared/application/ports/email.port';
import { ConsoleEmailService, EmailService } from '@/shared/infrastructure/mail/email.service';

describe('ConsoleEmailService', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let service: ConsoleEmailService;

  beforeEach(() => {
    service = new ConsoleEmailService();
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    jest.restoreAllMocks();
  });

  it('implements EmailPort and exports EmailService alias', () => {
    expect(service).toBeInstanceOf(EmailPort);
    expect(EmailService).toBe(EmailPort);
  });

  it('logs reset URL in non-production environments', async () => {
    process.env.NODE_ENV = 'development';

    await service.sendPasswordResetEmail({
      to: 'ada@contawave.dev',
      fullName: 'Ada Lovelace',
      resetUrl: 'https://app.contawave.dev/reset?token=secret-token',
    });

    expect(logSpy).toHaveBeenCalledTimes(1);
    const loggedMessage = String(logSpy.mock.calls[0][0]);
    expect(loggedMessage).toContain('Ada Lovelace <ada@contawave.dev>');
    expect(loggedMessage).toContain('https://app.contawave.dev/reset?token=secret-token');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('suppresses sensitive reset URL and logs a warning in production', async () => {
    process.env.NODE_ENV = 'production';

    await service.sendPasswordResetEmail({
      to: 'ada@contawave.dev',
      fullName: 'Ada Lovelace',
      resetUrl: 'https://app.contawave.dev/reset?token=secret-token',
    });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain('PRODUCTION mode');
    expect(logSpy).not.toHaveBeenCalled();
  });
});
