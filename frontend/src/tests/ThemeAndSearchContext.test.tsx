import React from 'react';
import { render, screen, act, renderHook } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, useTheme } from '../lib/theme-context';
import { SearchProvider, useSearch } from '../lib/search-context';

function ThemeConsumer() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button type="button" onClick={toggleTheme}>
      {theme}
    </button>
  );
}

function SearchConsumer() {
  const { searchQuery, setSearchQuery } = useSearch();
  return (
    <div>
      <span data-testid="query">{searchQuery}</span>
      <button type="button" onClick={() => setSearchQuery('alquiler')}>
        Set
      </button>
      <button type="button" onClick={() => setSearchQuery('')}>
        Reset
      </button>
    </div>
  );
}

describe('ThemeProvider and useTheme', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  function mockMatchMedia(prefersDark: boolean) {
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: prefersDark && query === '(prefers-color-scheme: dark)',
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
  }

  function renderWithTheme(ui: React.ReactElement) {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = render(
      <ThemeProvider>
        <span data-testid="theme-shell" />
      </ThemeProvider>,
    );
    view.rerender(<ThemeProvider>{ui}</ThemeProvider>);
    consoleError.mockRestore();
    return view;
  }

  it('throws when useTheme is used outside ThemeProvider', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useTheme())).toThrow(
      'useTheme must be used within a ThemeProvider',
    );
    consoleError.mockRestore();
  });

  it('reads saved dark theme from localStorage and toggles to light', () => {
    mockMatchMedia(false);
    localStorage.setItem('theme', 'dark');

    renderWithTheme(<ThemeConsumer />);

    const button = screen.getByRole('button');
    expect(button).toHaveTextContent('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    act(() => {
      button.click();
    });

    expect(button).toHaveTextContent('light');
    expect(localStorage.getItem('theme')).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('falls back to system dark preference when localStorage is empty and toggles back', () => {
    mockMatchMedia(true);

    renderWithTheme(<ThemeConsumer />);

    const button = screen.getByRole('button');
    expect(button).toHaveTextContent('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    act(() => {
      button.click();
    });

    expect(button).toHaveTextContent('light');
    expect(localStorage.getItem('theme')).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    act(() => {
      button.click();
    });

    expect(button).toHaveTextContent('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('falls back to light theme when system prefers light', () => {
    mockMatchMedia(false);

    renderWithTheme(<ThemeConsumer />);

    expect(screen.getByRole('button')).toHaveTextContent('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});

describe('SearchProvider and useSearch', () => {
  it('throws when useSearch is used outside SearchProvider', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useSearch())).toThrow(
      'useSearch must be used within a SearchProvider',
    );
    consoleError.mockRestore();
  });

  it('updates and resets searchQuery inside SearchProvider', () => {
    render(
      <SearchProvider>
        <SearchConsumer />
      </SearchProvider>,
    );

    expect(screen.getByTestId('query')).toHaveTextContent('');

    act(() => {
      screen.getByRole('button', { name: 'Set' }).click();
    });
    expect(screen.getByTestId('query')).toHaveTextContent('alquiler');

    act(() => {
      screen.getByRole('button', { name: 'Reset' }).click();
    });
    expect(screen.getByTestId('query')).toHaveTextContent('');
  });
});
