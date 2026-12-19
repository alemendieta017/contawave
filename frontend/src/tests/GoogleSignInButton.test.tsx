import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import GoogleSignInButton from '../components/auth/GoogleSignInButton';

describe('GoogleSignInButton', () => {
  const originalClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    delete window.google;
    document.head
      .querySelectorAll('script[src*="accounts.google.com/gsi/client"]')
      .forEach((el) => {
        el.remove();
      });
  });

  afterAll(() => {
    if (originalClientId === undefined) {
      delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    } else {
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = originalClientId;
    }
  });

  it('renders disabled button with explanatory message when client id is missing', () => {
    render(<GoogleSignInButton onCredential={jest.fn()} text="continue_with" />);

    const button = screen.getByRole('button', { name: 'Continuar con Google' });
    expect(button).toBeDisabled();
    expect(
      screen.getByText('Inicio de sesión con Google no disponible en este momento.'),
    ).toBeInTheDocument();
  });

  it('renders an unobstructed GIS button and invokes credential callback when configured', async () => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

    let capturedCallback: ((response: { credential?: string }) => void) | undefined;
    const mockInitialize = jest.fn((config) => {
      capturedCallback = config.callback;
    });
    const mockRenderButton = jest.fn((parent: HTMLElement) => {
      const btn = document.createElement('button');
      btn.textContent = 'Google Official Button';
      parent.appendChild(btn);
    });

    window.google = {
      accounts: {
        id: {
          initialize: mockInitialize,
          renderButton: mockRenderButton,
        },
      },
    };

    const onCredential = jest.fn();
    render(<GoogleSignInButton onCredential={onCredential} text="signin_with" />);

    await waitFor(() => {
      expect(mockRenderButton).toHaveBeenCalledTimes(1);
    });

    expect(mockInitialize).toHaveBeenCalledWith(
      expect.objectContaining({
        client_id: 'test-client-id.apps.googleusercontent.com',
      }),
    );

    const renderedContainer = screen.getByText('Google Official Button').parentElement;
    expect(renderedContainer).not.toHaveClass('opacity-0');
    expect(renderedContainer).not.toHaveClass('scale-125');
    expect(renderedContainer).not.toHaveClass('invisible');
    expect(renderedContainer?.parentElement).toHaveClass('overflow-hidden');

    capturedCallback?.({ credential: 'mock-id-token' });
    expect(onCredential).toHaveBeenCalledWith('mock-id-token');
  });

  it('re-renders the GIS button when the container width changes', async () => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

    let resizeCallback: ResizeObserverCallback | undefined;
    const mockDisconnect = jest.fn();
    const originalResizeObserver = global.ResizeObserver;
    global.ResizeObserver = jest.fn((cb: ResizeObserverCallback) => {
      resizeCallback = cb;
      return {
        observe: jest.fn(),
        unobserve: jest.fn(),
        disconnect: mockDisconnect,
      };
    }) as unknown as typeof ResizeObserver;

    const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    let currentWidth = 382;
    HTMLElement.prototype.getBoundingClientRect = jest.fn(function () {
      return {
        width: currentWidth,
        height: 44,
        top: 0,
        left: 0,
        right: currentWidth,
        bottom: 44,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    });

    const mockRenderButton = jest.fn((parent: HTMLElement) => {
      const btn = document.createElement('button');
      btn.textContent = 'Google Official Button';
      parent.appendChild(btn);
    });

    window.google = {
      accounts: {
        id: {
          initialize: jest.fn(),
          renderButton: mockRenderButton,
        },
      },
    };

    try {
      const { unmount } = render(<GoogleSignInButton onCredential={jest.fn()} />);

      await waitFor(() => {
        expect(mockRenderButton).toHaveBeenCalledTimes(1);
      });
      expect(mockRenderButton).toHaveBeenLastCalledWith(
        expect.any(HTMLElement),
        expect.objectContaining({ width: 382 }),
      );

      currentWidth = 293;
      resizeCallback?.([], {} as ResizeObserver);

      expect(mockRenderButton).toHaveBeenCalledTimes(2);
      expect(mockRenderButton).toHaveBeenLastCalledWith(
        expect.any(HTMLElement),
        expect.objectContaining({ width: 293 }),
      );

      unmount();
      expect(mockDisconnect).toHaveBeenCalledTimes(1);
    } finally {
      global.ResizeObserver = originalResizeObserver;
      HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    }
  });

  it('reuses initialization across remounts and delivers credentials to the latest handler', async () => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

    let capturedCallback: ((response: { credential?: string }) => void) | undefined;
    const mockInitialize = jest.fn((config) => {
      capturedCallback = config.callback;
    });
    const mockRenderButton = jest.fn((parent: HTMLElement) => {
      const btn = document.createElement('button');
      btn.textContent = 'Google Official Button';
      parent.appendChild(btn);
    });

    window.google = {
      accounts: {
        id: {
          initialize: mockInitialize,
          renderButton: mockRenderButton,
        },
      },
    };

    const firstHandler = jest.fn();
    const secondHandler = jest.fn();

    const { unmount } = render(<GoogleSignInButton onCredential={firstHandler} />);
    await waitFor(() => {
      expect(mockRenderButton).toHaveBeenCalledTimes(1);
    });
    unmount();

    render(<GoogleSignInButton onCredential={secondHandler} />);
    await waitFor(() => {
      expect(mockRenderButton).toHaveBeenCalledTimes(2);
    });

    expect(mockInitialize).toHaveBeenCalledTimes(1);

    capturedCallback?.({ credential: 'fresh-token' });
    expect(firstHandler).not.toHaveBeenCalled();
    expect(secondHandler).toHaveBeenCalledWith('fresh-token');
  });
});
