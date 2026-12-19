'use client';

import React from 'react';
import Link from 'next/link';
import { NavItem, isNavItemActive } from '../../config/navigation';
import { cn } from '../../lib/utils';

export interface SidebarNavItemProps {
  item: NavItem;
  pathname: string;
  isCollapsed?: boolean;
  onClick?: () => void;
}

export const SidebarNavItem: React.FC<SidebarNavItemProps> = ({
  item,
  pathname,
  isCollapsed = false,
  onClick,
}) => {
  const isActive = isNavItemActive(item, pathname);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      onClick={onClick}
      aria-current={isActive ? 'page' : undefined}
      title={isCollapsed ? item.name : undefined}
      className={cn(
        'flex items-center rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2',
        isActive
          ? 'bg-indigo-50 text-indigo-700 font-semibold dark:bg-indigo-950/60 dark:text-indigo-300'
          : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
      )}
    >
      <div className={cn('flex items-center min-w-0', isCollapsed ? 'justify-center' : 'gap-3')}>
        <Icon
          className={cn(
            'w-4 h-4 shrink-0',
            isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-muted-foreground',
          )}
        />
        {!isCollapsed && <span className="truncate">{item.name}</span>}
      </div>
      {!isCollapsed && item.badge && (
        <span className="ml-2 px-2 py-0.5 text-3xs font-semibold rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300 shrink-0">
          {item.badge}
        </span>
      )}
    </Link>
  );
};

export default SidebarNavItem;
