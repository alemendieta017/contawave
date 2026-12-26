export interface SendPasswordResetEmailParams {
  to: string;
  fullName: string;
  resetUrl: string;
}

export abstract class EmailPort {
  abstract sendPasswordResetEmail(params: SendPasswordResetEmailParams): Promise<void>;
}
