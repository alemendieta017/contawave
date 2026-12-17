'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, X, RotateCcw, ShieldAlert } from 'lucide-react';
import { FACTORY_RESET_PHRASE, FactoryResetRequest } from '@sistema-contable/shared';
import { api } from '../../services/api';
import { useAuth } from '@/context/AuthContext';
import DangerZoneReauthField, {
  buildDangerZoneReauthPayload,
  isDangerZoneReauthReady,
  resolveDangerZoneErrorMessage,
} from './DangerZoneReauthField';

interface FactoryResetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onError?: (error: string) => void;
}

export default function FactoryResetModal({
  isOpen,
  onClose,
  onSuccess,
  onError: onParentError,
}: FactoryResetModalProps) {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const isPasswordless = user?.hasPassword === false;

  const [confirmationPhrase, setConfirmationPhrase] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [googleIdToken, setGoogleIdToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleClose = () => {
    setConfirmationPhrase('');
    setCurrentPassword('');
    setGoogleIdToken('');
    setShowPassword(false);
    setError('');
    setLoading(false);
    onClose();
  };

  const isPhraseValid = confirmationPhrase === FACTORY_RESET_PHRASE;
  const isCredentialProvided = isDangerZoneReauthReady(
    isPasswordless,
    currentPassword,
    googleIdToken,
  );
  const canSubmit = isPhraseValid && isCredentialProvided && !loading;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    try {
      setLoading(true);
      setError('');

      const payload: FactoryResetRequest = buildDangerZoneReauthPayload(
        FACTORY_RESET_PHRASE as FactoryResetRequest['confirmationPhrase'],
        isPasswordless,
        currentPassword,
        googleIdToken,
      );

      const response = await api.dangerZone.resetData(payload);
      await refreshUser();

      handleClose();
      onSuccess(response.message || 'Datos contables restablecidos de fábrica con éxito.');
      router.push('/onboarding');
    } catch (err: any) {
      const errorMessage = resolveDangerZoneErrorMessage(err, 'Error al restablecer los datos.');
      setError(errorMessage);
      if (onParentError) {
        onParentError(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="bg-card text-card-foreground rounded-xl p-6 max-w-lg w-full border border-destructive/40 shadow-2xl space-y-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="factory-reset-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-destructive">
            <div className="p-2 bg-destructive/10 rounded-lg">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3 id="factory-reset-title" className="text-sm font-bold text-foreground">
                Restablecer datos de fábrica
              </h3>
              <p className="text-xs uppercase tracking-wider text-destructive font-semibold">
                Acción destructiva
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            aria-label="Cerrar"
            className="min-h-11 min-w-11 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-lg transition disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Warnings */}
        <div className="p-3.5 bg-destructive/10 border border-destructive/30 rounded-lg space-y-2 text-xs text-destructive">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="font-semibold text-xs leading-relaxed">
              Esta operación eliminará permanentemente todas las transacciones, asientos contables,
              períodos, presupuestos y cuentas personalizadas.
            </p>
          </div>
          <ul className="text-xs space-y-1 list-disc list-inside pl-1">
            <li>Se restablecerán las cuentas predeterminadas del sistema.</li>
            <li>Tu cuenta de usuario y credenciales se mantendrán intactas.</li>
            <li className="font-bold">Esta acción NO se puede deshacer.</li>
          </ul>
        </div>

        {/* Error message */}
        {error && (
          <div className="p-3 text-xs text-destructive bg-destructive/10 rounded-lg border border-destructive/30 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold uppercase text-muted-foreground">
              Para confirmar, escribe{' '}
              <span className="font-mono font-bold text-destructive select-all">
                {FACTORY_RESET_PHRASE}
              </span>
            </label>
            <input
              type="text"
              value={confirmationPhrase}
              onChange={(e) => setConfirmationPhrase(e.target.value)}
              disabled={loading}
              placeholder={FACTORY_RESET_PHRASE}
              className="w-full min-h-11 bg-background border border-input rounded-lg px-3 py-2 text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring text-foreground placeholder-muted-foreground transition"
              autoComplete="off"
            />
          </div>

          <DangerZoneReauthField
            isPasswordless={isPasswordless}
            currentPassword={currentPassword}
            onPasswordChange={setCurrentPassword}
            showPassword={showPassword}
            onToggleShowPassword={() => setShowPassword(!showPassword)}
            googleIdToken={googleIdToken}
            onGoogleCredential={setGoogleIdToken}
            onGoogleError={(msg) => setError(msg)}
            loading={loading}
          />

          {/* Action buttons */}
          <div className="flex gap-2.5 pt-2 border-t border-border">
            <button
              type="button"
              onClick={handleClose}
              disabled={loading}
              className="flex-1 min-h-11 py-2.5 bg-secondary hover:bg-secondary/80 text-secondary-foreground font-bold rounded-lg text-xs transition disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex-1 min-h-11 py-2.5 bg-destructive hover:opacity-95 text-destructive-foreground font-bold rounded-lg text-xs shadow-sm transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {loading ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                  <span>Restableciendo...</span>
                </>
              ) : (
                <span>Restablecer Datos</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
