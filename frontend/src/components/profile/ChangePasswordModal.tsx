'use client';

import React, { useState } from 'react';
import { PASSWORD_COMPLEXITY_MESSAGE, PASSWORD_REGEX } from '@sistema-contable/shared';
import { authService } from '@/services/auth.service';
import { useAuth } from '@/context/AuthContext';
import { getErrorMessage } from '@/lib/utils';

interface ChangePasswordModalProps {
  onClose: () => void;
}

export default function ChangePasswordModal({ onClose }: ChangePasswordModalProps) {
  const { user, setPassword } = useAuth();
  const isPasswordless = user?.hasPassword === false;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const rules = [{ label: PASSWORD_COMPLEXITY_MESSAGE, valid: PASSWORD_REGEX.test(newPassword) }];

  const isNewPasswordValid = rules.every((r) => r.valid);
  const isFormValid = isPasswordless
    ? isNewPasswordValid && newPassword === confirmNewPassword
    : currentPassword.length > 0 &&
      isNewPasswordValid &&
      newPassword === confirmNewPassword &&
      currentPassword !== newPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) return;

    setError(null);
    setSuccess(null);
    setIsLoading(true);

    try {
      if (isPasswordless) {
        await setPassword(newPassword);
        setSuccess('Local password set successfully!');
      } else {
        const res = await authService.changePassword({ currentPassword, newPassword });
        setSuccess(res.message || 'Password updated successfully!');
      }
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to update password.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-card border border-border rounded-xl shadow-2xl max-w-md w-full p-6 space-y-6 text-card-foreground">
        <div className="flex justify-between items-center border-b border-border pb-4">
          <h3 className="text-lg font-semibold">
            {isPasswordless ? 'Set Local Password' : 'Change Password'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground text-xl font-bold transition-colors rounded-lg p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="bg-destructive/10 border border-destructive/40 text-destructive px-4 py-3 rounded-lg text-sm">
            {error}
          </div>
        )}

        {success && (
          <div className="bg-brand-teal/10 border border-brand-teal/30 text-brand-teal px-4 py-3 rounded-lg text-sm">
            {success}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isPasswordless && (
            <div>
              <label className="block text-sm font-medium text-foreground">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 block w-full min-h-11 px-3 py-2 bg-background border border-input rounded-lg text-foreground placeholder-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-sm"
                placeholder="••••••••"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-foreground">New Password</label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 block w-full min-h-11 px-3 py-2 bg-background border border-input rounded-lg text-foreground placeholder-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-sm"
              placeholder="••••••••"
            />
          </div>

          {newPassword.length > 0 && (
            <div className="p-3 bg-muted/50 rounded-lg border border-border space-y-1">
              <p className="text-xs font-semibold text-muted-foreground mb-1">Requirements:</p>
              {rules.map((rule, idx) => (
                <div key={idx} className="flex items-center text-xs space-x-2">
                  <span className={rule.valid ? 'text-brand-teal' : 'text-muted-foreground'}>
                    {rule.valid ? '✓' : '○'}
                  </span>
                  <span className={rule.valid ? 'text-brand-teal' : 'text-muted-foreground'}>
                    {rule.label}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-foreground">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="mt-1 block w-full min-h-11 px-3 py-2 bg-background border border-input rounded-lg text-foreground placeholder-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-sm"
              placeholder="••••••••"
            />
            {confirmNewPassword.length > 0 && newPassword !== confirmNewPassword && (
              <p className="text-xs text-destructive mt-1">Passwords do not match</p>
            )}
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 px-4 py-2 bg-secondary hover:bg-secondary/80 text-secondary-foreground rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isFormValid || isLoading}
              className="min-h-11 px-4 py-2 bg-primary hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {(() => {
                if (isLoading) return 'Saving...';
                return isPasswordless ? 'Set Local Password' : 'Update Password';
              })()}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
