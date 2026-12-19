import {
  isNavItemActive,
  navSections,
  footerNavItems,
  navigationRegistry,
  mobileBottomNavItems,
  mobileDrawerSections,
  headerTabsRegistry,
  getActiveRouteMeta,
  NavItem,
} from '../config/navigation';
import { Table } from 'lucide-react';

describe('Navigation Helpers & Flat Registry', () => {
  const dummyItem: NavItem = {
    id: 'test-item',
    name: 'Test Item',
    href: '/test',
    icon: Table,
    aliasHrefs: ['/test-alias'],
  };

  const dummyExactItem: NavItem = {
    id: 'test-exact',
    name: 'Exact Item',
    href: '/exact',
    icon: Table,
    matchExact: true,
  };

  describe('isNavItemActive', () => {
    test('matches exact href', () => {
      expect(isNavItemActive(dummyItem, '/test')).toBe(true);
      expect(isNavItemActive(dummyItem, '/other')).toBe(false);
    });

    test('matches alias hrefs and subpaths', () => {
      expect(isNavItemActive(dummyItem, '/test-alias')).toBe(true);
      expect(isNavItemActive(dummyItem, '/test/sub-page')).toBe(true);
    });

    test('respects matchExact flag', () => {
      expect(isNavItemActive(dummyExactItem, '/exact')).toBe(true);
      expect(isNavItemActive(dummyExactItem, '/exact/sub-page')).toBe(false);
    });

    test('handles empty pathname gracefully', () => {
      expect(isNavItemActive(dummyItem, '')).toBe(false);
    });
  });

  describe('Flat navigation sections', () => {
    test('renders 4 static sections without /stats', () => {
      expect(navSections.map((s) => s.title)).toEqual([
        'PRINCIPAL',
        'PLANIFICACIÓN',
        'OBLIGACIONES',
        'INFORMES',
      ]);
      expect(navigationRegistry.find((item) => item.href === '/stats')).toBeUndefined();
      expect(footerNavItems.map((i) => i.href)).toEqual(['/settings']);
    });

    test('includes /dashboard, /categories, and promotes /reports/cash-flow', () => {
      expect(navSections[0].items.map((i) => i.href)).toEqual([
        '/dashboard',
        '/transactions',
        '/accounts',
        '/categories',
      ]);
      expect(navSections[1].items.map((i) => i.href)).toEqual([
        '/reports/cash-flow',
        '/budgets/matrix',
      ]);
      expect(navSections[2].items.map((i) => i.href)).toEqual([
        '/commitments',
        '/credit-cards',
        '/loans',
      ]);
      expect(navSections[3].items.map((i) => i.href)).toEqual([
        '/reports/income-statement/forecast',
        '/reports/balance-sheet',
      ]);
    });

    test('configures mobile bottom nav and drawer sections cleanly', () => {
      expect(mobileBottomNavItems.map((i) => i.name)).toEqual(['Inicio', 'Registro', 'Cuentas']);
      expect(mobileDrawerSections.map((s) => s.title)).toEqual([
        'Patrimonio y plan',
        'Obligaciones',
        'Informes',
      ]);
    });

    test('maps /periods alias under Ajustes', () => {
      const settings = footerNavItems.find((i) => i.id === 'settings')!;
      expect(isNavItemActive(settings, '/settings')).toBe(true);
      expect(isNavItemActive(settings, '/periods')).toBe(true);
    });
  });

  describe('getActiveRouteMeta', () => {
    test('enables contextual search on transactions, accounts, and categories', () => {
      expect(getActiveRouteMeta('/transactions')).toEqual({
        kind: 'search',
        title: 'Transacciones',
        searchPlaceholder: 'Buscar transacciones...',
      });
      expect(getActiveRouteMeta('/accounts')).toEqual({
        kind: 'search',
        title: 'Cuentas',
        searchPlaceholder: 'Buscar cuentas...',
      });
      expect(getActiveRouteMeta('/categories')).toEqual({
        kind: 'search',
        title: 'Categorías',
        searchPlaceholder: 'Buscar categorías...',
      });
    });

    test('returns contextual tabs for Presupuesto and Resultados', () => {
      const budgetMeta = getActiveRouteMeta('/budgets/matrix');
      expect(budgetMeta.kind).toBe('tabs');
      if (budgetMeta.kind === 'tabs') {
        expect(budgetMeta.title).toBe('Presupuesto');
        expect(budgetMeta.tabs.map((t) => t.label)).toEqual(['Planificación', 'Control']);
      }

      const incomeMeta = getActiveRouteMeta('/reports/income-statement/forecast');
      expect(incomeMeta.kind).toBe('tabs');
      if (incomeMeta.kind === 'tabs') {
        expect(incomeMeta.title).toBe('Resultados');
        expect(incomeMeta.tabs.map((t) => t.label)).toEqual(['Proyección', 'Resumen mensual']);
      }

      // Exact matching prevents Resumen mensual from activating on forecast route
      const incomeTabs = headerTabsRegistry.find((c) => c.id === 'income-statement-tabs')!.tabs;
      const forecastTab = incomeTabs.find((t) => t.id === 'income-statement-forecast')!;
      const summaryTab = incomeTabs.find((t) => t.id === 'income-statement-summary')!;
      expect(isNavItemActive(forecastTab, '/reports/income-statement/forecast')).toBe(true);
      expect(isNavItemActive(summaryTab, '/reports/income-statement/forecast')).toBe(false);
      expect(isNavItemActive(summaryTab, '/reports/income-statement')).toBe(true);
      expect(isNavItemActive(forecastTab, '/reports/income-statement')).toBe(false);
    });

    test('returns Flujo de Caja badge without anglicism', () => {
      expect(getActiveRouteMeta('/reports/cash-flow')).toEqual({
        kind: 'title',
        title: 'Flujo de Caja',
        badge: 'Proyectado',
      });
    });
  });
});
