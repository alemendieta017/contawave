'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle, ShieldAlert, LogOut } from 'lucide-react';
import { PASSWORD_COMPLEXITY_MESSAGE, PASSWORD_REGEX } from '@sistema-contable/shared';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/services/api';
import { cn, getErrorMessage } from '@/lib/utils';

export default function SecuritySettings() {
  const router = useRouter();
  const { user, logoutAll, refreshUser } = useAuth();
  const isPasswordless = user?.hasPassword === false;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!PASSWORD_REGEX.test(newPassword)) {
      setError(PASSWORD_COMPLEXITY_MESSAGE);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (isPasswordless) {
        const res = await api.auth.setPassword({ newPassword });
        await refreshUser();
        setSuccess(res.message || 'Contraseña local establecida con éxito.');
      } else {
        const res = await api.auth.changePassword({ currentPassword, newPassword });
        setSuccess(res.message || 'Contraseña actualizada con éxito.');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo actualizar la contraseña.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogoutAll = async () => {
    setError('');
    setSuccess('');
    setIsLoggingOutAll(true);
    try {
      await logoutAll();
      router.push('/login');
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudieron cerrar las sesiones activas.'));
    } finally {
      setIsLoggingOutAll(false);
    }
  };

  const canSubmit = isPasswordless
    ? Boolean(newPassword) && Boolean(confirmPassword) && !isSubmitting
    : Boolean(currentPassword) && Boolean(newPassword) && Boolean(confirmPassword) && !isSubmitting;

  return (
    <div className="bg-card text-card-foreground p-5 rounded-xl border border-border shadow-sm space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          {isPasswordless ? 'Establecer contraseña local' : 'Seguridad de la Cuenta'}
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {isPasswordless
            ? 'Tu cuenta usa acceso con Google. Agrega una contraseña local opcional para iniciar sesión también con correo.'
            : 'Modificar credenciales de acceso'}
        </p>
      </div>

      {success && (
        <div className="p-3 text-xs text-brand-teal bg-brand-teal/10 rounded-lg flex items-center gap-2 border border-brand-teal/30">
          <CheckCircle className="w-4 h-4 text-brand-teal shrink-0" />
          <span>{success}</span>
        </div>
      )}
      {error && (
        <div className="p-3 text-xs text-destructive bg-destructive/10 rounded-lg border border-destructive/30 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleUpdatePassword} className="space-y-4">
        {!isPasswordless && (
          <div>
            <label
              htmlFor="security-current-password"
              className="block text-xs font-medium text-muted-foreground mb-1.5"
            >
              Contraseña Actual
            </label>
            <input
              id="security-current-password"
              type={showPass ? 'text' : 'password'}
              value={currentPassword}
              required
              disabled={isSubmitting}
              placeholder="••••••••"
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full min-h-11 bg-background border border-input rounded-lg px-3 py-2 text-sm text-foreground placeholder-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="security-new-password"
              className="block text-xs font-medium text-muted-foreground mb-1.5"
            >
              Nueva Contraseña
            </label>
            <input
              id="security-new-password"
              type={showPass ? 'text' : 'password'}
              value={newPassword}
              required
              disabled={isSubmitting}
              placeholder="Mínimo 6 caracteres"
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full min-h-11 bg-background border border-input rounded-lg px-3 py-2 text-sm text-foreground placeholder-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
            />
          </div>
          <div>
            <label
              htmlFor="security-confirm-password"
              className="block text-xs font-medium text-muted-foreground mb-1.5"
            >
              Confirmar Contraseña
            </label>
            <input
              id="security-confirm-password"
              type={showPass ? 'text' : 'password'}
              value={confirmPassword}
              required
              disabled={isSubmitting}
              placeholder="Confirmar"
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full min-h-11 bg-background border border-input rounded-lg px-3 py-2 text-sm text-foreground placeholder-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => setShowPass(!showPass)}
            className="min-h-11 px-2 text-xs font-medium text-muted-foreground hover:text-foreground rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
          >
            {showPass ? 'Ocultar contraseña' : 'Ver contraseña'}
          </button>

          <button
            type="submit"
            disabled={!canSubmit}
            className={cn(
              'min-h-11 px-4 py-2 bg-primary text-primary-foreground font-semibold rounded-lg text-sm transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              !canSubmit ? 'opacity-50 cursor-not-allowed' : 'hover:opacity-95 cursor-pointer',
            )}
          >
            {(() => {
              if (isSubmitting) return 'Guardando...';
              return isPasswordless ? 'Establecer contraseña' : 'Actualizar';
            })()}
          </button>
        </div>
      </form>

      <div className="pt-4 border-t border-border space-y-3">
        <div>
          <h4 className="text-sm font-semibold text-foreground">Sesiones Activas</h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            Revoca inmediatamente todas las sesiones abiertas en otros navegadores o dispositivos.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLogoutAll}
          disabled={isLoggingOutAll}
          className="w-full min-h-11 px-4 py-2.5 bg-secondary hover:bg-secondary/80 text-secondary-foreground font-semibold rounded-lg text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <LogOut className="w-4 h-4" />
          <span>
            {isLoggingOutAll ? 'Cerrando sesiones...' : 'Cerrar sesión en todos los dispositivos'}
          </span>
        </button>
      </div>
    </div>
  );
}
