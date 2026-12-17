import { create } from 'zustand';
import {
  clearStoredAdminSession,
  readStoredAdminSession,
  refreshAdminSession,
  requestAdminSession,
  type AdminSession,
} from '@/lib/admin-auth';

/**
 * Admin state for the learner-logs view. Learner data stays on the device, so
 * this store only tracks whether this browser may open it.
 */
type AdminStatus = 'unknown' | 'checking' | 'authenticated' | 'unauthenticated';

interface AdminState {
  session: AdminSession | null;
  status: AdminStatus;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
  restore: () => Promise<void>;
}

const initialSession = readStoredAdminSession();

const messageOf = (err: unknown): string => {
  const fallback = 'Admin sign-in failed. Please try again.';
  if (!err || typeof err !== 'object') return fallback;

  const response = (err as { response?: { data?: unknown; status?: number } }).response;
  const data = response?.data;
  if (data && typeof data === 'object') {
    const message = (data as { error?: { message?: unknown } }).error?.message;
    if (typeof message === 'string' && message.trim()) return message;
  }

  if (response?.status === 503) return 'Admin sign-in is not configured on the server yet.';
  if (!response && err instanceof Error) return err.message;

  return fallback;
};

export const useAdminStore = create<AdminState>((set) => ({
  session: initialSession,
  status: initialSession ? 'unknown' : 'unauthenticated',
  error: null,

  signIn: async (email, password) => {
    set({ status: 'checking', error: null });
    try {
      const session = await requestAdminSession(email, password);
      set({ session, status: 'authenticated', error: null });
    } catch (err) {
      set({ session: null, status: 'unauthenticated', error: messageOf(err) });
    }
  },

  signOut: () => {
    clearStoredAdminSession();
    set({ session: null, status: 'unauthenticated', error: null });
  },

  restore: async () => {
    if (!readStoredAdminSession()) {
      set({ session: null, status: 'unauthenticated' });
      return;
    }

    set({ status: 'checking' });
    const session = await refreshAdminSession();
    set({ session, status: session ? 'authenticated' : 'unauthenticated' });
  },
}));
