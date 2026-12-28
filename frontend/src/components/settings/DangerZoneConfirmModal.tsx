'use client';

import React, { useState } from 'react';
import { X, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import DangerZoneReauthField, {
  buildDangerZoneReauthPayload,
  isDangerZoneReauthReady,
  resolveDangerZoneErrorMessage,
} from './DangerZoneReauthField';

export interface DangerZoneConfirmPayload<TPhrase extends string = string> {
  confirmationPhrase: TPhrase;
  currentPassword?: string;
  googleIdToken?: string;
}

interface DangerZoneConfirmModalProps<TPhrase extends string> {
  isOpen: boolean;
  onClose: () => void;
  onError?: (error: string) => void;
  title: string;
  titleId: string;
  subtitle: string;
  headerIcon: React.ReactNode;
  warningIcon: React.ReactNode;
  warningSummary: string;
  warningItems: Array<{ text: string; bold?: boolean }>;
  confirmationPhrase: TPhrase;
  submitLabel: string;
  submittingLabel: string;
  submittingIcon: React.ReactNode;
  fallbackErrorMessage: string;
  keepLoadingOnSuccess?: boolean;
  onConfirm: (payload: DangerZoneConfirmPayload<TPhrase>, closeModal: () => void) => Promise<void>;
}

export default function DangerZoneConfirmModal<TPhrase extends string>({
  isOpen,
  onClose,
  onError: onParentError,
  title,
  titleId,
  subtitle,
  headerIcon,
  warningIcon,
  warningSummary,
  warningItems,
  confirmationPhrase,
  submitLabel,
  submittingLabel,
  submittingIcon,
  fallbackErrorMessage,
  keepLoadingOnSuccess = false,
  onConfirm,
}: DangerZoneConfirmModalProps<TPhrase>) {
  const { user } = useAuth();
  const isPasswordless = user?.hasPassword === false;

  const [phraseInput, setPhraseInput] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [googleIdToken, setGoogleIdToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleClose = () => {
    setPhraseInput('');
    setCurrentPassword('');
    setGoogleIdToken('');
    setShowPassword(false);
    setError('');
    setLoading(false);
    onClose();
  };

  const isPhraseValid = phraseInput === confirmationPhrase;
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

      const payload = buildDangerZoneReauthPayload(
        confirmationPhrase,
        isPasswordless,
        currentPassword,
        googleIdToken,
      );

      await onConfirm(payload, handleClose);

      if (!keepLoadingOnSuccess) {
        setLoading(false);
      }
    } catch (err: unknown) {
      const errorMessage = resolveDangerZoneErrorMessage(err, fallbackErrorMessage);
      setError(errorMessage);
      if (onParentError) {
        onParentError(errorMessage);
      }
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="bg-card text-card-foreground rounded-xl p-6 max-w-lg w-full border border-destructive/40 shadow-2xl space-y-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-destructive">
            <div className="p-2 bg-destructive/10 rounded-lg">{headerIcon}</div>
            <div>
              <h3 id={titleId} className="text-sm font-bold text-foreground">
                {title}
              </h3>
              <p className="text-xs uppercase tracking-wider text-destructive font-semibold">
                {subtitle}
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

        {/* Warning Banner */}
        <div className="p-3.5 bg-destructive/10 border border-destructive/30 rounded-lg space-y-2 text-xs text-destructive">
          <div className="flex items-start gap-2">
            {warningIcon}
            <p className="font-semibold text-xs leading-relaxed">{warningSummary}</p>
          </div>
          <ul className="text-xs space-y-1 list-disc list-inside pl-1">
            {warningItems.map((item) => (
              <li key={item.text} className={item.bold ? 'font-bold' : undefined}>
                {item.text}
              </li>
            ))}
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
                {confirmationPhrase}
              </span>
            </label>
            <input
              type="text"
              value={phraseInput}
              onChange={(e) => setPhraseInput(e.target.value)}
              disabled={loading}
              placeholder={confirmationPhrase}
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
                  {submittingIcon}
                  <span>{submittingLabel}</span>
                </>
              ) : (
                <span>{submitLabel}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
