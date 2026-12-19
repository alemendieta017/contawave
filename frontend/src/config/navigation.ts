import {
  LucideIcon,
  LayoutDashboard,
  ReceiptText,
  Wallet,
  Tags,
  Banknote,
  PieChart,
  Handshake,
  CreditCard,
  Landmark,
  TrendingUp,
  FileText,
  Settings,
} from 'lucide-react';

/**
 * Individual flat navigation item.
 */
export interface NavItem {
  id: string;
  name: string;
  href: string;
  icon: LucideIcon;
  aliasHrefs?: string[];
  matchExact?: boolean;
  badge?: string;
}

/**
 * Static flat section rendered in the desktop sidebar.
 */
export interface NavSection {
  id: string;
  title: string;
  items: NavItem[];
}

/**
 * Categorized section for organizing the mobile drawer menu.
 */
export interface MobileNavSection {
  id: string;
  title: string;
  items: NavItem[];
}

/**
 * Tab definition rendered inside the contextual Header segmented control.
 */
export interface HeaderTabItem {
  id: string;
  label: string;
  href: string;
  aliasHrefs?: string[];
  matchExact?: boolean;
}

export interface HeaderTabsConfig {
  id: string;
  title: string;
  matchPrefixes: string[];
  tabs: HeaderTabItem[];
}

export type ActiveRouteMeta =
  | {
      kind: 'search';
      title: string;
      searchPlaceholder: string;
    }
  | {
      kind: 'tabs';
      title: string;
      tabs: HeaderTabItem[];
    }
  | {
      kind: 'title';
      title: string;
      badge?: string;
    };

/**
 * Determines whether a NavItem or HeaderTabItem is active given the current pathname.
 */
export function isNavItemActive(
  item: Pick<NavItem, 'href' | 'aliasHrefs' | 'matchExact'>,
  pathname: string,
): boolean {
  if (!pathname) return false;

  if (item.matchExact) {
    if (pathname === item.href) return true;
    return Boolean(item.aliasHrefs?.includes(pathname));
  }

  if (pathname === item.href) return true;

  if (item.aliasHrefs?.some((alias) => pathname === alias || pathname.startsWith(`${alias}/`))) {
    return true;
  }

  return pathname.startsWith(`${item.href}/`);
}

const navItemsById = {
  dashboard: {
    id: 'dashboard',
    name: 'Inicio',
    href: '/dashboard',
    icon: LayoutDashboard,
    matchExact: true,
  },
  transactions: {
    id: 'transactions',
    name: 'Transacciones',
    href: '/transactions',
    icon: ReceiptText,
  },
  accounts: {
    id: 'accounts',
    name: 'Cuentas',
    href: '/accounts',
    icon: Wallet,
  },
  categories: {
    id: 'categories',
    name: 'Categorías',
    href: '/categories',
    icon: Tags,
  },
  cashFlow: {
    id: 'reports-cash-flow',
    name: 'Flujo de Caja',
    href: '/reports/cash-flow',
    icon: Banknote,
  },
  budget: {
    id: 'budgets',
    name: 'Presupuesto',
    href: '/budgets/matrix',
    aliasHrefs: ['/budgets', '/budgets/control'],
    icon: PieChart,
  },
  commitments: {
    id: 'commitments',
    name: 'Pagos y Cobros',
    href: '/commitments',
    aliasHrefs: ['/compromisos', '/compromisos/nuevo'],
    icon: Handshake,
  },
  creditCards: {
    id: 'credit-cards',
    name: 'Tarjetas',
    href: '/credit-cards',
    aliasHrefs: ['/tarjetas'],
    icon: CreditCard,
  },
  loans: {
    id: 'loans',
    name: 'Préstamos',
    href: '/loans',
    aliasHrefs: ['/prestamos', '/prestamos/nuevo'],
    icon: Landmark,
  },
  incomeStatement: {
    id: 'reports-income-statement',
    name: 'Resultados',
    href: '/reports/income-statement/forecast',
    aliasHrefs: ['/reports/income-statement', '/reports/forecast'],
    icon: TrendingUp,
  },
  balanceSheet: {
    id: 'reports-balance-sheet',
    name: 'Balance General',
    href: '/reports/balance-sheet',
    icon: FileText,
  },
  settings: {
    id: 'settings',
    name: 'Ajustes',
    href: '/settings',
    aliasHrefs: ['/periods'],
    icon: Settings,
  },
} satisfies Record<string, NavItem>;

/**
 * 100% flat desktop sidebar navigation organized into 4 static sections.
 */
export const navSections: NavSection[] = [
  {
    id: 'main',
    title: 'PRINCIPAL',
    items: [
      navItemsById.dashboard,
      navItemsById.transactions,
      navItemsById.accounts,
      navItemsById.categories,
    ],
  },
  {
    id: 'planning',
    title: 'PLANIFICACIÓN',
    items: [navItemsById.cashFlow, navItemsById.budget],
  },
  {
    id: 'obligations',
    title: 'OBLIGACIONES',
    items: [navItemsById.commitments, navItemsById.creditCards, navItemsById.loans],
  },
  {
    id: 'reports',
    title: 'INFORMES',
    items: [navItemsById.incomeStatement, navItemsById.balanceSheet],
  },
];

/**
 * Fixed footer navigation items rendered at the bottom of the desktop sidebar.
 */
export const footerNavItems: NavItem[] = [navItemsById.settings];

/**
 * Flat list of all registered navigation items.
 */
export const navigationRegistry: NavItem[] = [
  ...navSections.flatMap((section) => section.items),
  ...footerNavItems,
];

/**
 * Primary mobile bottom navigation items (excluding center + and Más button).
 */
export const mobileBottomNavItems: NavItem[] = [
  navItemsById.dashboard,
  { ...navItemsById.transactions, name: 'Registro' },
  navItemsById.accounts,
];

/**
 * Categorized sections rendered inside the mobile "Más" drawer sheet.
 */
export const mobileDrawerSections: MobileNavSection[] = [
  {
    id: 'wealth-and-plan',
    title: 'Patrimonio y plan',
    items: [navItemsById.cashFlow, navItemsById.categories, navItemsById.budget],
  },
  {
    id: 'obligations',
    title: 'Obligaciones',
    items: [navItemsById.commitments, navItemsById.creditCards, navItemsById.loans],
  },
  {
    id: 'reports',
    title: 'Informes',
    items: [navItemsById.incomeStatement, navItemsById.balanceSheet],
  },
];

/**
 * Contextual segmented tabs rendered inside the Header on matrix and report routes.
 */
export const headerTabsRegistry: HeaderTabsConfig[] = [
  {
    id: 'budget-tabs',
    title: 'Presupuesto',
    matchPrefixes: ['/budgets'],
    tabs: [
      {
        id: 'budget-matrix',
        label: 'Planificación',
        href: '/budgets/matrix',
        aliasHrefs: ['/budgets'],
      },
      {
        id: 'budget-control',
        label: 'Control',
        href: '/budgets/control',
      },
    ],
  },
  {
    id: 'income-statement-tabs',
    title: 'Resultados',
    matchPrefixes: ['/reports/income-statement', '/reports/forecast'],
    tabs: [
      {
        id: 'income-statement-forecast',
        label: 'Proyección',
        href: '/reports/income-statement/forecast',
        aliasHrefs: ['/reports/forecast'],
      },
      {
        id: 'income-statement-summary',
        label: 'Resumen mensual',
        href: '/reports/income-statement',
        matchExact: true,
      },
    ],
  },
];

/**
 * Resolves the contextual Header configuration for a given pathname.
 */
export function getActiveRouteMeta(pathname: string): ActiveRouteMeta {
  const path = pathname || '';

  if (path === '/transactions' || path.startsWith('/transactions/')) {
    return {
      kind: 'search',
      title: 'Transacciones',
      searchPlaceholder: 'Buscar transacciones...',
    };
  }

  if (path === '/accounts' || path.startsWith('/accounts/')) {
    return {
      kind: 'search',
      title: 'Cuentas',
      searchPlaceholder: 'Buscar cuentas...',
    };
  }

  if (path === '/categories' || path.startsWith('/categories/')) {
    return {
      kind: 'search',
      title: 'Categorías',
      searchPlaceholder: 'Buscar categorías...',
    };
  }

  for (const config of headerTabsRegistry) {
    if (config.matchPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
      return {
        kind: 'tabs',
        title: config.title,
        tabs: config.tabs,
      };
    }
  }

  if (path === '/reports/cash-flow' || path.startsWith('/reports/cash-flow/')) {
    return {
      kind: 'title',
      title: 'Flujo de Caja',
      badge: 'Proyectado',
    };
  }

  const matchedItem = navigationRegistry.find((item) => isNavItemActive(item, path));
  return {
    kind: 'title',
    title: matchedItem?.name ?? 'Inicio',
  };
}
