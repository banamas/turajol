/**
 * Авторизация по зонам. Каждый маршрут обёрнут в <AuthScope audience="…"> (это делает App.tsx),
 * внутри фичи достаточно:
 *   const { token, user, signIn, signOut } = useAuth();
 *   const api = useApi();   // или useApiQuery / useApiMutation из '@/lib/query'
 */
export { AuthScope } from './AuthScope';
export { useApi, useAuth, useOptionalAuth, type AuthContextValue } from './context';
export {
  AUDIENCES,
  clearToken,
  decodeToken,
  isStaffAudience,
  readUsableToken,
  saveToken,
  type Audience,
  type StaffAudience,
  type TokenPayload,
} from './tokens';
