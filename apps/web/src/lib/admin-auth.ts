import { apiClient } from './api-client';

/**
 * Admin session for the learner-logs view.
 *
 * The credential itself lives in the API environment. This module only keeps
 * the short-lived token the API mints in return, so a browser that passed the
 * admin sign-in stays an "admin device" until that token expires.
 */

const ADMIN_SESSION_KEY = 'qvanta.admin.session.v1';

export interface AdminSession {
  token: string;
  email: string;
  expiresAt: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const asSession = (value: unknown): AdminSession | null => {
  if (!isRecord(value)) return null;

  const { token, email, expiresAt } = value;
  if (typeof token !== 'string' || !token) return null;
  if (typeof email !== 'string' || !email) return null;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;

  return { token, email, expiresAt };
};

export const readStoredAdminSession = (): AdminSession | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const session = asSession(JSON.parse(raw) as unknown);
    return session && session.expiresAt > Date.now() ? session : null;
  } catch {
    return null;
  }
};

export const storeAdminSession = (session: AdminSession): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage can be unavailable; the in-memory session still works.
  }
};

export const clearStoredAdminSession = (): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // best-effort
  }
};

/** Exchanges the admin credential for a signed session token. */
export const requestAdminSession = async (email: string, password: string): Promise<AdminSession> => {
  const response = await apiClient.post<AdminSession>('/admin/session', { email, password });
  const session = asSession(response.data);
  if (!session) throw new Error('The server returned an unexpected admin session.');

  storeAdminSession(session);
  return session;
};

/** Re-checks the stored token with the API so expired sessions stop working. */
export const refreshAdminSession = async (): Promise<AdminSession | null> => {
  const stored = readStoredAdminSession();
  if (!stored) {
    clearStoredAdminSession();
    return null;
  }

  try {
    const response = await apiClient.get<AdminSession>('/admin/session', {
      headers: { Authorization: `Bearer ${stored.token}` },
    });
    const session = asSession(response.data);
    if (!session) throw new Error('Invalid admin session payload');

    storeAdminSession(session);
    return session;
  } catch {
    clearStoredAdminSession();
    return null;
  }
};
