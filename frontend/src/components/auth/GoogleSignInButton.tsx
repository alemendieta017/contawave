'use client';

import React, { useEffect, useRef, useState } from 'react';
import { UserProfile } from '@sistema-contable/shared';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleIdConfiguration {
  client_id: string;
  callback: (response: GoogleCredentialResponse) => void;
}

interface GoogleButtonOptions {
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  width?: number;
}

interface GoogleAccountsId {
  initialize: (config: GoogleIdConfiguration) => void;
  renderButton: (parent: HTMLElement, options: GoogleButtonOptions) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.resolve();
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_SRC}"]`,
    );
    if (existingScript) {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      existingScript.addEventListener('load', () => resolve(), { once: true });
      existingScript.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(new Error('No se pudo cargar Google Identity Services'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('No se pudo cargar Google Identity Services'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export interface GoogleSignInButtonProps {
  onCredential: (idToken: string) => void;
  onError?: (message: string) => void;
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  disabled?: boolean;
  className?: string;
}

export default function GoogleSignInButton({
  onCredential,
  onError,
  text = 'continue_with',
  disabled = false,
  className,
}: GoogleSignInButtonProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  const [scriptError, setScriptError] = useState(false);

  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;

  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();

  useEffect(() => {
    if (!clientId) return;

    let cancelled = false;

    void loadGoogleIdentityScript()
      .then(() => {
        if (cancelled) return;
        const gsi = window.google?.accounts?.id;
        const container = containerRef.current;
        if (!gsi || !container) return;

        gsi.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response?.credential) {
              onCredentialRef.current(response.credential);
            } else {
              onErrorRef.current?.('No se recibió credencial válida de Google.');
            }
          },
        });

        container.innerHTML = '';
        const measuredWidth = container.offsetWidth || 320;
        const buttonWidth = Math.min(Math.max(measuredWidth, 220), 400);
        gsi.renderButton(container, {
          theme: 'outline',
          size: 'large',
          shape: 'rectangular',
          text,
          width: buttonWidth,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setScriptError(true);
          onErrorRef.current?.('No se pudo cargar el inicio de sesión con Google.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, text]);

  if (!clientId) {
    return (
      <button
        type="button"
        disabled
        title="NEXT_PUBLIC_GOOGLE_CLIENT_ID no configurado"
        className={cn(
          'w-full min-h-11 px-4 py-2.5 rounded-lg border border-border bg-muted text-muted-foreground text-sm font-medium flex items-center justify-center gap-2 cursor-not-allowed opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        <span>Google Sign-In no configurado</span>
      </button>
    );
  }

  if (scriptError) {
    return (
      <button
        type="button"
        disabled
        className={cn(
          'w-full min-h-11 px-4 py-2.5 rounded-lg border border-border bg-muted text-muted-foreground text-sm font-medium flex items-center justify-center cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        <span>Google Sign-In no disponible</span>
      </button>
    );
  }

  return (
    <div
      className={cn(
        'w-full min-h-11 flex items-center justify-center rounded-lg overflow-hidden',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      <div ref={containerRef} className="w-full flex justify-center" />
    </div>
  );
}

export interface GoogleAuthDividerSectionProps {
  onSuccess: (user: UserProfile) => void;
  onError: (message: string) => void;
  onLoadingChange?: (loading: boolean) => void;
  text?: GoogleSignInButtonProps['text'];
  disabled?: boolean;
}

export function GoogleAuthDividerSection({
  onSuccess,
  onError,
  onLoadingChange,
  text = 'continue_with',
  disabled = false,
}: GoogleAuthDividerSectionProps) {
  const { loginWithGoogle } = useAuth();

  const handleCredential = async (idToken: string) => {
    onLoadingChange?.(true);
    try {
      const loggedUser = await loginWithGoogle(idToken);
      onSuccess(loggedUser);
    } catch (err: any) {
      onError(err?.message || 'No se pudo continuar con Google');
    } finally {
      onLoadingChange?.(false);
    }
  };

  return (
    <>
      <div className="relative flex items-center py-2">
        <div className="flex-grow border-t border-border" />
        <span className="mx-3 shrink-0 text-xs font-medium text-muted-foreground">
          o continúa con
        </span>
        <div className="flex-grow border-t border-border" />
      </div>
      <GoogleSignInButton
        onCredential={handleCredential}
        onError={onError}
        text={text}
        disabled={disabled}
      />
    </>
  );
}
