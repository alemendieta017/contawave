'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { authService } from '@/services/auth.service';
import { APP_ROUTES } from '@/lib/routes';
import AuthShell, {
  AUTH_ERROR_ALERT_CLASS,
  AUTH_INPUT_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_LINK_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_SUCCESS_ALERT_CLASS,
} from '@/components/auth/AuthShell';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return;

    setError(null);
    setMessage(null);
    setIsLoading(true);

    try {
      const res = await authService.forgotPassword({ email: trimmedEmail });
      setMessage(
        res.message || 'Si el correo está registrado, te enviamos un enlace de recuperación.',
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Ocurrió un error al solicitar el enlace de recuperación.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title="Recuperar contraseña"
      subtitle="Te enviaremos un enlace para restablecer tu acceso."
      footer={
        <Link href={APP_ROUTES.LOGIN} className={AUTH_LINK_CLASS}>
          ← Volver a iniciar sesión
        </Link>
      }
    >
      {error && (
        <div role="alert" className={AUTH_ERROR_ALERT_CLASS}>
          {error}
        </div>
      )}

      {message && (
        <div role="status" className={AUTH_SUCCESS_ALERT_CLASS}>
          {message}
        </div>
      )}

      {!message && (
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="email" className={AUTH_LABEL_CLASS}>
              Correo electrónico
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={AUTH_INPUT_CLASS}
              placeholder="correo@ejemplo.com"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading || !email.trim()}
            className={AUTH_PRIMARY_BUTTON_CLASS}
          >
            {isLoading ? 'Enviando enlace...' : 'Enviar enlace'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
