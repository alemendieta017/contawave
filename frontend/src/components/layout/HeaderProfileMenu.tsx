'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, LogOut } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import ChangePasswordModal from '../profile/ChangePasswordModal';

export default function HeaderProfileMenu() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.avatarUrl]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => router.push('/login')}
          className="text-sm font-medium text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Iniciar sesión
        </button>
        <button
          type="button"
          onClick={() => router.push('/signup')}
          className="text-sm font-semibold text-white bg-brand-gradient hover:opacity-95 px-3.5 py-1.5 rounded-lg transition-opacity shadow-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Crear cuenta
        </button>
      </div>
    );
  }

  const getInitials = (name: string) => {
    if (!name) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  const handleLogout = async () => {
    await logout();
    setIsOpen(false);
    router.push('/login');
    router.refresh();
  };

  return (
    <>
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={`Menú de perfil de ${user.fullName}`}
          className="flex items-center justify-center w-9 h-9 rounded-full overflow-hidden bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition cursor-pointer"
          title={user.fullName}
        >
          {user.avatarUrl && !avatarLoadError ? (
            <img
              src={user.avatarUrl}
              alt={user.fullName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarLoadError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            getInitials(user.fullName)
          )}
        </button>

        {isOpen && (
          <div
            role="menu"
            className="absolute right-0 mt-2 w-64 bg-popover border border-border text-popover-foreground rounded-xl shadow-lg py-1.5 z-50 divide-y divide-border"
          >
            <div className="px-4 py-2.5">
              <p className="text-sm font-semibold text-foreground truncate">{user.fullName}</p>
              <p className="text-xs text-muted-foreground truncate mt-0.5">{user.email}</p>
            </div>

            <div className="py-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsOpen(false);
                  setIsChangePasswordOpen(true);
                }}
                className="w-full text-left px-4 py-2 text-sm text-popover-foreground hover:bg-muted flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-muted-foreground shrink-0" />
                <span>
                  {user.hasPassword === false
                    ? 'Seguridad / Configurar contraseña'
                    : 'Seguridad / Cambiar contraseña'}
                </span>
              </button>
            </div>

            <div className="py-1">
              <button
                type="button"
                role="menuitem"
                onClick={handleLogout}
                className="w-full text-left px-4 py-2 text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {isChangePasswordOpen && (
        <ChangePasswordModal onClose={() => setIsChangePasswordOpen(false)} />
      )}
    </>
  );
}
