import { api } from './api';

export const authService = {
  register: api.auth.register,
  login: api.auth.login,
  refresh: api.auth.refresh,
  me: api.auth.me,
  changePassword: api.auth.changePassword,
  forgotPassword: api.auth.forgotPassword,
  resetPassword: api.auth.resetPassword,
  logout: api.auth.logout,
  logoutAll: api.auth.logoutAll,
};
