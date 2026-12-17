'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, X, RotateCcw, ShieldAlert } from 'lucide-react';
import { FACTORY_RESET_PHRASE, FactoryResetRequest } from '@sistema-contable/shared';
import { api } from '../../services/api';
import { useAuth } from '@/context/AuthContext';
import DangerZoneReauthField, { resolveDangerZoneErrorMessage } from './DangerZoneReauthField';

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
  const isCredentialProvided = isPasswordless
    ? googleIdToken.trim().length > 0
    : currentPassword.trim().length > 0;
  const canSubmit = isPhraseValid && isCredentialProvided && !loading;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    try {
      setLoading(true);
      setError('');

      const payload: FactoryResetRequest = isPasswordless
        ? {
            confirmationPhrase: FACTORY_RESET_PHRASE as FactoryResetRequest['confirmationPhrase'],
            googleIdToken,
          }
        : {
            confirmationPhrase: FACTORY_RESET_PHRASE as FactoryResetRequest['confirmationPhrase'],
            currentPassword,
          };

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="bg-white dark:bg-slate-800 rounded-xl p-6 max-w-lg w-full border border-red-200 dark:border-red-900/60 shadow-2xl space-y-5 text-slate-800 dark:text-slate-100"
        role="dialog"
        aria-modal="true"
        aria-labelledby="factory-reset-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-red-600 dark:text-red-400">
            <div className="p-2 bg-red-100 dark:bg-red-950/50 rounded-xl">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3 id="factory-reset-title" className="text-sm font-bold">
                Restablecer datos de fábrica
              </h3>
              <p className="text-xs uppercase tracking-wider text-red-500 font-semibold">
                Acción destructiva
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-lg transition disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Warnings */}
        <div className="p-3.5 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 rounded-xl space-y-2 text-xs text-red-800 dark:text-red-300">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <p className="font-semibold text-xs leading-relaxed">
              Esta operación eliminará permanentemente todas las transacciones, asientos contables,
              períodos, presupuestos y cuentas personalizadas.
            </p>
          </div>
          <ul className="text-xs space-y-1 list-disc list-inside text-red-700/90 dark:text-red-300/80 pl-1">
            <li>Se restablecerán las cuentas predeterminadas del sistema.</li>
            <li>Tu cuenta de usuario y credenciales se mantendrán intactas.</li>
            <li className="font-bold">Esta acción NO se puede deshacer.</li>
          </ul>
        </div>

        {/* Error message */}
        {error && (
          <div className="p-3 text-xs text-red-700 bg-red-50 dark:bg-red-950/20 dark:text-red-400 rounded-xl border border-red-200 dark:border-red-900/50 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
              Para confirmar, escribe{' '}
              <span className="font-mono font-black text-red-600 dark:text-red-400 select-all">
                {FACTORY_RESET_PHRASE}
              </span>
            </label>
            <input
              type="text"
              value={confirmationPhrase}
              onChange={(e) => setConfirmationPhrase(e.target.value)}
              disabled={loading}
              placeholder={FACTORY_RESET_PHRASE}
              className="w-full min-h-11 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring text-slate-800 dark:text-slate-100 transition"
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
          <div className="flex gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-700">
            <button
              type="button"
              onClick={handleClose}
              disabled={loading}
              className="flex-1 min-h-11 py-2.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs transition disabled:opacity-40"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex-1 min-h-11 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs shadow-md shadow-red-600/10 transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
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
