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
  logo_alignment?: 'left' | 'center';
  locale?: string;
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

function GoogleLogoIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={cn('w-4 h-4 shrink-0', className)}>
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

const GOOGLE_BUTTON_LABELS: Record<NonNullable<GoogleButtonOptions['text']>, string> = {
  continue_with: 'Continuar con Google',
  signin_with: 'Iniciar sesión con Google',
  signup_with: 'Registrarse con Google',
  signin: 'Acceder con Google',
};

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
          logo_alignment: 'left',
          locale: 'es',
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

  const sharedButtonClasses = cn(
    'w-full min-h-12 py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-card text-foreground text-sm font-semibold flex items-center justify-center gap-3 shadow-xs transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    className,
  );

  if (!clientId) {
    return (
      <button
        type="button"
        disabled
        title="Inicio de sesión con Google no disponible en este momento"
        className={cn(sharedButtonClasses, 'opacity-60 cursor-not-allowed')}
      >
        <GoogleLogoIcon />
        <span>{GOOGLE_BUTTON_LABELS[text]}</span>
      </button>
    );
  }

  if (scriptError) {
    return (
      <button
        type="button"
        disabled
        title="No se pudo cargar el inicio de sesión con Google"
        className={cn(sharedButtonClasses, 'opacity-60 cursor-not-allowed')}
      >
        <GoogleLogoIcon />
        <span>{GOOGLE_BUTTON_LABELS[text]}</span>
      </button>
    );
  }

  return (
    <div
      className={cn(
        'group relative w-full min-h-12 rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-ring',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none w-full min-h-12 py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-card text-foreground text-sm font-semibold flex items-center justify-center gap-3 shadow-xs transition duration-200',
          'group-hover:bg-slate-50 dark:group-hover:bg-slate-800',
        )}
      >
        <GoogleLogoIcon />
        <span>{GOOGLE_BUTTON_LABELS[text]}</span>
      </div>
      <div
        ref={containerRef}
        className="absolute inset-0 z-10 flex items-center justify-center opacity-0 scale-125 cursor-pointer"
      />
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
