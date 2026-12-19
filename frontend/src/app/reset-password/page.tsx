'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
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

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('El enlace de recuperación no es válido o está incompleto.');
    }
  }, [token]);

  const rules = [{ label: 'Al menos 6 caracteres', valid: newPassword.length >= 6 }];
  const isPasswordValid = rules.every((r) => r.valid);
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const isFormValid = isPasswordValid && newPassword === confirmPassword && Boolean(token);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) return;

    setError(null);
    setSuccessMessage(null);
    setIsLoading(true);

    try {
      const res = await authService.resetPassword({
        token,
        newPassword,
      });
      setSuccessMessage(
        res.message || 'Contraseña actualizada. Redirigiendo a inicio de sesión...',
      );
      setTimeout(() => {
        router.push(APP_ROUTES.LOGIN);
      }, 2000);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo restablecer la contraseña. El enlace puede haber vencido.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title="Restablecer contraseña"
      subtitle="Elige una nueva contraseña para tu cuenta."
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

      {successMessage && (
        <div role="status" className={AUTH_SUCCESS_ALERT_CLASS}>
          {successMessage}
        </div>
      )}

      {!successMessage && (
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="newPassword" className={AUTH_LABEL_CLASS}>
              Nueva contraseña
            </label>
            <input
              id="newPassword"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={AUTH_INPUT_CLASS}
              placeholder="••••••••"
            />
            {newPassword.length > 0 && (
              <div className="mt-2 p-3 bg-muted/60 rounded-lg border border-border space-y-1">
                <p className="text-xs font-medium text-muted-foreground">
                  Requisitos de contraseña
                </p>
                {rules.map((rule) => (
                  <div key={rule.label} className="flex items-center gap-2 text-xs">
                    <span className={rule.valid ? 'text-brand-teal' : 'text-muted-foreground'}>
                      {rule.valid ? '✓' : '○'}
                    </span>
                    <span className={rule.valid ? 'text-foreground' : 'text-muted-foreground'}>
                      {rule.label}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="confirmPassword" className={AUTH_LABEL_CLASS}>
              Confirmar contraseña
            </label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={AUTH_INPUT_CLASS}
              placeholder="••••••••"
            />
            {passwordsMismatch && (
              <p className="text-xs text-destructive mt-1.5">Las contraseñas no coinciden</p>
            )}
          </div>

          <button
            type="submit"
            disabled={!isFormValid || isLoading}
            className={AUTH_PRIMARY_BUTTON_CLASS}
          >
            {isLoading ? 'Guardando...' : 'Guardar contraseña'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center bg-background text-muted-foreground text-sm">
          Cargando...
        </main>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
