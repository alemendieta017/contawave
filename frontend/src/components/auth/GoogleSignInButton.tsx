'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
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
let initializedGsiInstance: GoogleAccountsId | null = null;
let initializedClientId: string | null = null;
let activeCredentialHandler: ((idToken: string) => void) | null = null;
let activeErrorHandler: ((message: string) => void) | null = null;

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

function isDarkModeEnabled(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function getButtonWidth(container: HTMLElement): number {
  const measuredWidth = Math.round(
    container.getBoundingClientRect().width || container.offsetWidth || 320,
  );
  return Math.min(Math.max(measuredWidth, 200), 400);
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
  const lastRenderedWidthRef = useRef<number | null>(null);
  const lastRenderedThemeRef = useRef<GoogleButtonOptions['theme'] | null>(null);
  const hintId = useId();
  const [scriptError, setScriptError] = useState(false);
  const [isReady, setIsReady] = useState(false);

  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;

  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();

  const activateHandlers = () => {
    activeCredentialHandler = (idToken: string) => onCredentialRef.current(idToken);
    activeErrorHandler = (message: string) => onErrorRef.current?.(message);
  };

  useEffect(() => {
    if (!clientId) return;

    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;
    const handleCredential = (idToken: string) => onCredentialRef.current(idToken);
    const handleError = (message: string) => onErrorRef.current?.(message);

    setScriptError(false);
    setIsReady(false);
    lastRenderedWidthRef.current = null;
    lastRenderedThemeRef.current = null;

    const renderGsiButton = (gsi: GoogleAccountsId, container: HTMLElement, force = false) => {
      const buttonWidth = getButtonWidth(container);
      const theme: GoogleButtonOptions['theme'] = isDarkModeEnabled() ? 'filled_black' : 'outline';
      const widthChanged =
        lastRenderedWidthRef.current === null ||
        Math.abs(buttonWidth - lastRenderedWidthRef.current) >= 4;
      const themeChanged = lastRenderedThemeRef.current !== theme;

      if (!force && !widthChanged && !themeChanged) return;

      container.innerHTML = '';
      gsi.renderButton(container, {
        theme,
        size: 'large',
        shape: 'rectangular',
        text,
        logo_alignment: 'left',
        locale: 'es',
        width: buttonWidth,
      });
      lastRenderedWidthRef.current = buttonWidth;
      lastRenderedThemeRef.current = theme;
    };

    void loadGoogleIdentityScript()
      .then(() => {
        if (cancelled) return;
        const gsi = window.google?.accounts?.id;
        const container = containerRef.current;
        if (!gsi || !container) return;

        activeCredentialHandler = handleCredential;
        activeErrorHandler = handleError;

        if (initializedGsiInstance !== gsi || initializedClientId !== clientId) {
          gsi.initialize({
            client_id: clientId,
            callback: (response) => {
              if (response?.credential) {
                activeCredentialHandler?.(response.credential);
              } else {
                activeErrorHandler?.('No se recibió credencial válida de Google.');
              }
            },
          });
          initializedGsiInstance = gsi;
          initializedClientId = clientId;
        }

        renderGsiButton(gsi, container, true);
        setIsReady(true);

        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            if (!cancelled && containerRef.current) {
              renderGsiButton(gsi, containerRef.current);
            }
          });
          resizeObserver.observe(container);
        }

        if (typeof MutationObserver !== 'undefined') {
          themeObserver = new MutationObserver(() => {
            if (!cancelled && containerRef.current) {
              renderGsiButton(gsi, containerRef.current);
            }
          });
          themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setScriptError(true);
          onErrorRef.current?.('No se pudo cargar el inicio de sesión con Google.');
        }
      });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      if (activeCredentialHandler === handleCredential) {
        activeCredentialHandler = null;
      }
      if (activeErrorHandler === handleError) {
        activeErrorHandler = null;
      }
    };
  }, [clientId, text]);

  const unavailableMessage = !clientId
    ? 'Inicio de sesión con Google no disponible en este momento.'
    : 'No se pudo cargar el inicio de sesión con Google.';

  if (!clientId || scriptError) {
    return (
      <div className={cn('w-full space-y-1.5', className)}>
        <button
          type="button"
          disabled
          aria-describedby={hintId}
          title={unavailableMessage}
          className="w-full min-h-11 py-2.5 px-4 rounded-lg border border-border bg-card text-foreground text-sm font-medium flex items-center justify-center gap-3 shadow-xs opacity-60 cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <GoogleLogoIcon />
          <span>{GOOGLE_BUTTON_LABELS[text]}</span>
        </button>
        <p id={hintId} className="text-xs text-muted-foreground text-center">
          {unavailableMessage}
        </p>
      </div>
    );
  }

  return (
    <div
      onPointerDownCapture={activateHandlers}
      onFocusCapture={activateHandlers}
      className={cn(
        'relative w-full min-h-11 flex items-center justify-center rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-ring',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      {!isReady && (
        <div
          aria-hidden="true"
          className="absolute inset-0 h-11 rounded-lg bg-muted animate-pulse"
        />
      )}
      <div
        ref={containerRef}
        className={cn('w-full flex items-center justify-center', !isReady && 'invisible')}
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
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'No se pudo continuar con Google');
    } finally {
      onLoadingChange?.(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="relative flex items-center">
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
    </div>
  );
}
