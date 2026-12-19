'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { APP_ROUTES, getPostAuthRoute } from '@/lib/routes';
import AuthShell, {
  AUTH_ERROR_ALERT_CLASS,
  AUTH_INPUT_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_LINK_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
} from '@/components/auth/AuthShell';
import { GoogleAuthDividerSection } from '@/components/auth/GoogleSignInButton';

export default function SignupPage() {
  const router = useRouter();
  const { signup } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const rules = [{ label: 'Al menos 6 caracteres', valid: password.length >= 6 }];
  const isPasswordValid = rules.every((r) => r.valid);
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const isFormValid =
    fullName.trim().length > 0 &&
    email.trim().length > 0 &&
    isPasswordValid &&
    password === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) return;

    setError(null);
    setIsLoading(true);

    try {
      const createdUser = await signup(fullName.trim(), email.trim(), password);
      router.replace(getPostAuthRoute(createdUser));
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Ocurrió un error al crear la cuenta.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title="Crear cuenta"
      subtitle="Completa tus datos para comenzar."
      footer={
        <>
          ¿Ya tienes cuenta?{' '}
          <Link href={APP_ROUTES.LOGIN} className={AUTH_LINK_CLASS}>
            Iniciar sesión
          </Link>
        </>
      }
    >
      {error && (
        <div role="alert" className={AUTH_ERROR_ALERT_CLASS}>
          {error}
        </div>
      )}

      <form className="space-y-4" onSubmit={handleSubmit}>
        <div>
          <label htmlFor="fullName" className={AUTH_LABEL_CLASS}>
            Nombre completo
          </label>
          <input
            id="fullName"
            name="fullName"
            type="text"
            autoComplete="name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={AUTH_INPUT_CLASS}
            placeholder="Juan Pérez"
          />
        </div>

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

        <div>
          <label htmlFor="password" className={AUTH_LABEL_CLASS}>
            Contraseña
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={AUTH_INPUT_CLASS}
            placeholder="••••••••"
          />
          {password.length > 0 && (
            <div className="mt-2 p-3 bg-muted/60 rounded-lg border border-border space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Requisitos de contraseña</p>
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
          {isLoading ? 'Creando cuenta...' : 'Crear cuenta'}
        </button>
      </form>

      <GoogleAuthDividerSection
        onSuccess={(loggedUser) => {
          router.replace(getPostAuthRoute(loggedUser));
          router.refresh();
        }}
        onError={(msg) => setError(msg)}
        onLoadingChange={(loading) => {
          if (loading) setError(null);
          setIsLoading(loading);
        }}
        text="signup_with"
        disabled={isLoading}
      />
    </AuthShell>
  );
}
