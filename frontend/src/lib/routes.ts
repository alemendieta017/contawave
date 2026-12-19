import { UserProfile } from '@sistema-contable/shared';

export const APP_ROUTES = {
  HOME: '/',
  LOGIN: '/login',
  SIGNUP: '/signup',
  FORGOT_PASSWORD: '/forgot-password',
  RESET_PASSWORD: '/reset-password',
  ONBOARDING: '/onboarding',
  DASHBOARD: '/dashboard',
  ACCOUNTS: '/accounts',
  CATEGORIES: '/categories',
  TRANSACTIONS: '/transactions',
  NEW_TRANSACTION: '/transactions/new',
} as const;

export type AppRoute = (typeof APP_ROUTES)[keyof typeof APP_ROUTES];

export const PUBLIC_AUTH_ROUTES: readonly string[] = [
  APP_ROUTES.HOME,
  APP_ROUTES.LOGIN,
  APP_ROUTES.SIGNUP,
  APP_ROUTES.FORGOT_PASSWORD,
  APP_ROUTES.RESET_PASSWORD,
];

export function getPostAuthRoute(user: Pick<UserProfile, 'isOnboarded'>): string {
  return user.isOnboarded ? APP_ROUTES.DASHBOARD : APP_ROUTES.ONBOARDING;
}
