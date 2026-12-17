import { create } from 'zustand';
import type { User } from '@qvanta/types';
import { getLocalUser, saveLocalUser, signInLocal, signOutLocal, signUpLocal } from '@/lib/local-auth';
import { appendLearnerLog } from '@/lib/learner-logs';

/**
 * Auth is device-local by design: the learner's account lives in this browser's
 * storage and no server session or token is involved.
 */
interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  signIn: (email: string, password: string) => Promise<User>;
  signUp: (email: string, password: string) => Promise<User>;
  setUser: (user: User) => void;
  logout: () => void;
}

const initialUser = getLocalUser();

export const useAuthStore = create<AuthState>((set, get) => ({
  user: initialUser,
  isAuthenticated: Boolean(initialUser),

  signIn: async (email, password) => {
    const user = await signInLocal({ email, password });
    appendLearnerLog(user.id, { type: 'signed_in' });
    set({ user, isAuthenticated: true });
    return user;
  },

  signUp: async (email, password) => {
    const user = await signUpLocal({ email, password });
    appendLearnerLog(user.id, { type: 'account_created', detail: 'New device-local account' });
    set({ user, isAuthenticated: true });
    return user;
  },

  setUser: (user) => {
    const persisted = saveLocalUser(user);
    set({ user: persisted, isAuthenticated: true });
  },

  logout: () => {
    const current = get().user;
    if (current) appendLearnerLog(current.id, { type: 'signed_out' });
    signOutLocal();
    set({ user: null, isAuthenticated: false });
  },
}));
