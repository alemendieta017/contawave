'use client';

import React from 'react';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { AuthErrorCode } from '@sistema-contable/shared';
import GoogleSignInButton from '../auth/GoogleSignInButton';

export function isDangerZoneReauthReady(
  isPasswordless: boolean,
  currentPassword: string,
  googleIdToken: string,
): boolean {
  return isPasswordless ? googleIdToken.trim().length > 0 : currentPassword.trim().length > 0;
}

export function buildDangerZoneReauthPayload<T extends string>(
  confirmationPhrase: T,
  isPasswordless: boolean,
  currentPassword: string,
  googleIdToken: string,
): { confirmationPhrase: T; currentPassword?: string; googleIdToken?: string } {
  return isPasswordless
    ? { confirmationPhrase, googleIdToken }
    : { confirmationPhrase, currentPassword };
}

export function resolveDangerZoneErrorMessage(err: any, fallbackMessage: string): string {
  if (
    err?.code === AuthErrorCode.INVALID_CURRENT_PASSWORD ||
    (typeof err?.message === 'string' &&
      (err.message.includes(AuthErrorCode.INVALID_CURRENT_PASSWORD) ||
        err.message.toLowerCase().includes('contraseña actual incorrecta') ||
        err.message.toLowerCase().includes('invalid current password')))
  ) {
    return 'Contraseña actual incorrecta';
  }
  if (err?.code === AuthErrorCode.GOOGLE_TOKEN_INVALID) {
    return err.message || 'Se requiere reautenticación válida con Google';
  }
  if (err?.status === 401) {
    return err.message || 'Contraseña actual incorrecta';
  }
  return err?.message || fallbackMessage;
}

interface DangerZoneReauthFieldProps {
  isPasswordless: boolean;
  currentPassword: string;
  onPasswordChange: (value: string) => void;
  showPassword: boolean;
  onToggleShowPassword: () => void;
  googleIdToken: string;
  onGoogleCredential: (token: string) => void;
  onGoogleError: (message: string) => void;
  loading: boolean;
}

export default function DangerZoneReauthField({
  isPasswordless,
  currentPassword,
  onPasswordChange,
  showPassword,
  onToggleShowPassword,
  googleIdToken,
  onGoogleCredential,
  onGoogleError,
  loading,
}: DangerZoneReauthFieldProps) {
  if (isPasswordless) {
    return (
      <div className="space-y-2">
        <label className="block text-xs font-bold uppercase text-muted-foreground">
          Reautenticación con Google
        </label>
        {googleIdToken ? (
          <div className="p-3 rounded-lg border border-brand-teal/30 bg-brand-teal/10 flex items-center justify-between gap-2 text-xs text-brand-teal">
            <span className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-brand-teal shrink-0" />
              Reautenticación con Google lista
            </span>
            <button
              type="button"
              onClick={() => onGoogleCredential('')}
              disabled={loading}
              className="min-h-11 px-2 text-xs underline rounded-lg hover:opacity-80 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Cambiar
            </button>
          </div>
        ) : (
          <GoogleSignInButton
            onCredential={onGoogleCredential}
            onError={onGoogleError}
            text="continue_with"
            disabled={loading}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-bold uppercase text-muted-foreground">
        Contraseña actual
      </label>
      <div className="relative">
        <input
          type={showPassword ? 'text' : 'password'}
          value={currentPassword}
          onChange={(e) => onPasswordChange(e.target.value)}
          disabled={loading}
          placeholder="••••••••"
          className="w-full min-h-11 bg-background border border-input rounded-lg px-3 py-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring text-foreground placeholder-muted-foreground pr-11 transition"
        />
        <button
          type="button"
          onClick={onToggleShowPassword}
          aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
          className="absolute right-1 top-1/2 -translate-y-1/2 min-h-11 min-w-11 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
