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

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) return;

    setError(null);
    setIsLoading(true);

    try {
      const loggedUser = await login(trimmedEmail, password);
      router.replace(getPostAuthRoute(loggedUser));
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Correo o contraseña incorrectos');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title="Iniciar sesión"
      subtitle="Ingresa con tu correo o continúa con Google."
      footer={
        <>
          ¿No tienes cuenta?{' '}
          <Link href={APP_ROUTES.SIGNUP} className={AUTH_LINK_CLASS}>
            Crear cuenta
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
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label htmlFor="password" className="block text-sm font-medium text-foreground">
              Contraseña
            </label>
            <Link
              href={APP_ROUTES.FORGOT_PASSWORD}
              className="text-xs font-medium text-indigo-600 dark:text-brand-wave hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              ¿Olvidaste tu contraseña?
            </Link>
          </div>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={AUTH_INPUT_CLASS}
            placeholder="••••••••"
          />
        </div>

        <button
          type="submit"
          disabled={isLoading || !email.trim() || !password}
          className={AUTH_PRIMARY_BUTTON_CLASS}
        >
          {isLoading ? 'Iniciando sesión...' : 'Ingresar'}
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
        text="continue_with"
        disabled={isLoading}
      />
    </AuthShell>
  );
}
