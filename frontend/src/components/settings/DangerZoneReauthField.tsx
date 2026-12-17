'use client';

import React from 'react';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { AuthErrorCode } from '@sistema-contable/shared';
import GoogleSignInButton from '../auth/GoogleSignInButton';

export function resolveDangerZoneErrorMessage(err: any, fallbackMessage: string): string {
  if (
    err?.code === AuthErrorCode.INVALID_CURRENT_PASSWORD ||
    (typeof err?.message === 'string' &&
      (err.message.includes('AUTH_INVALID_CURRENT_PASSWORD') ||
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
        <label className="block text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
          Reautenticación con Google
        </label>
        {googleIdToken ? (
          <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/20 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
            <span className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              Reautenticación con Google lista
            </span>
            <button
              type="button"
              onClick={() => onGoogleCredential('')}
              disabled={loading}
              className="text-xs underline hover:opacity-80 disabled:opacity-40"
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
      <label className="block text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
        Contraseña actual
      </label>
      <div className="relative">
        <input
          type={showPassword ? 'text' : 'password'}
          value={currentPassword}
          onChange={(e) => onPasswordChange(e.target.value)}
          disabled={loading}
          placeholder="••••••••"
          className="w-full min-h-11 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring text-slate-800 dark:text-slate-100 pr-10 transition"
        />
        <button
          type="button"
          onClick={onToggleShowPassword}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
        >
          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
