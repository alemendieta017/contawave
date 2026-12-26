import { Injectable, Logger } from '@nestjs/common';
import { EmailPort, SendPasswordResetEmailParams } from '../../application/ports/email.port';

export { EmailPort as EmailService };
export type { SendPasswordResetEmailParams };

@Injectable()
export class ConsoleEmailService extends EmailPort {
  private readonly logger = new Logger(ConsoleEmailService.name);

  async sendPasswordResetEmail({
    to,
    fullName,
    resetUrl,
  }: SendPasswordResetEmailParams): Promise<void> {
    if (process.env.NODE_ENV === 'production') {
      this.logger.warn(
        'ConsoleEmailService is running in PRODUCTION mode. Sensitive URLs are suppressed in production logs.',
      );
      return;
    }

    this.logger.log(`
==================================================
[DEVELOPMENT EMAIL SERVICE]
To: ${fullName} <${to}>
Subject: Restablecer Contraseña - Sistema Contable

Estimado/a ${fullName},

Has solicitado restablecer tu contraseña. Haz clic en el siguiente enlace para continuar:
${resetUrl}

Este enlace expira en 60 minutos. Si no solicitaste este cambio, puedes ignorar este correo.
==================================================
    `);
  }
}
