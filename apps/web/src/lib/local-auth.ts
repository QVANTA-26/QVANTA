import type { User } from '@qvanta/types';

/**
 * Device-local accounts. QVANTA keeps sign-in, profile and progress entirely in
 * the browser so the app never needs a hosted database. The trade-off is
 * explicit: an account exists only in the browser profile that created it.
 *
 * Passwords are never stored in clear text — each account keeps a salted
 * PBKDF2-SHA256 digest produced with the Web Crypto API.
 */

const USERS_KEY = 'qvanta.local.users.v1';
const SESSION_KEY = 'qvanta.local.session.v1';
const PBKDF2_ITERATIONS = 120_000;
const PBKDF2_HASH = 'SHA-256';

interface LocalCredential {
  salt: string;
  hash: string;
  iterations: number;
  algorithm: 'PBKDF2-SHA256' | 'fnv1a-fallback';
}

interface LocalUserRecord {
  user: User;
  credential: LocalCredential;
}

type UserDirectory = Record<string, LocalUserRecord>;

export interface LocalSession {
  email: string;
  userId: string;
  createdAt: string;
}

export class LocalAuthError extends Error {
  constructor(
    public readonly code: 'EMAIL_IN_USE' | 'INVALID_CREDENTIALS' | 'WEAK_PASSWORD' | 'STORAGE_UNAVAILABLE',
    message: string,
  ) {
    super(message);
    this.name = 'LocalAuthError';
  }
}

const hasWebCrypto = (): boolean =>
  typeof globalThis.crypto !== 'undefined' && Boolean(globalThis.crypto.subtle);

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
};

const fromBase64 = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

/**
 * Deterministic fallback used when `crypto.subtle` is unavailable (for example
 * an insecure `http://` origin on the local network). It is a keyed FNV-1a
 * stretch — weak by design, but it keeps local sign-in working offline.
 */
const fallbackHash = (password: string, salt: string): string => {
  const input = `${salt}:${password}`;
  let hash = 0x811c9dc5;
  for (let round = 0; round < 4096; round += 1) {
    for (let i = 0; i < input.length; i += 1) {
      hash ^= input.charCodeAt(i) + round;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return hash.toString(16).padStart(8, '0');
};

const createSalt = (): string => {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return toBase64(bytes);
};

const derivePassword = async (
  password: string,
  salt: string,
  iterations: number,
): Promise<LocalCredential> => {
  if (!hasWebCrypto()) {
    return {
      salt,
      hash: fallbackHash(password, salt),
      iterations,
      algorithm: 'fnv1a-fallback',
    };
  }

  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: fromBase64(salt),
      iterations,
      hash: PBKDF2_HASH,
    },
    key,
    256,
  );

  return {
    salt,
    hash: toBase64(new Uint8Array(bits)),
    iterations,
    algorithm: 'PBKDF2-SHA256',
  };
};

const verifyPassword = async (password: string, credential: LocalCredential): Promise<boolean> => {
  if (credential.algorithm === 'fnv1a-fallback' || !hasWebCrypto()) {
    return fallbackHash(password, credential.salt) === credential.hash;
  }

  const candidate = await derivePassword(password, credential.salt, credential.iterations);
  return candidate.hash === credential.hash;
};

const readDirectory = (): UserDirectory => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as UserDirectory) : {};
  } catch {
    return {};
  }
};

const writeDirectory = (directory: UserDirectory): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USERS_KEY, JSON.stringify(directory));
  } catch {
    throw new LocalAuthError('STORAGE_UNAVAILABLE', 'This browser blocked local storage, so accounts cannot be saved.');
  }
};

const readRawSession = (): LocalSession | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalSession;
    return parsed && typeof parsed.email === 'string' ? parsed : null;
  } catch {
    return null;
  }
};

const writeSession = (session: LocalSession | null): void => {
  if (typeof window === 'undefined') return;
  try {
    if (session) {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Session persistence is best-effort.
  }
};

const currentMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const createUserRecord = (email: string, displayName?: string): User => {
  const now = new Date().toISOString();
  const localPart = email.split('@')[0];
  return {
    id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    email,
    displayName: displayName?.trim() || localPart,
    emailVerified: true,
    role: 'student',
    tier: 'pro',
    usageMonth: currentMonth(),
    usageSims: 0,
    avatarPreset: 0,
    createdAt: now,
  };
};

/** The signed-in learner for the current browser profile, if the session is valid. */
export const getLocalUser = (): User | null => {
  const session = readRawSession();
  if (!session) return null;
  const record = readDirectory()[normalizeEmail(session.email)];
  return record?.user ?? null;
};

/**
 * Id of the signed-in local account, or `null` when nobody is signed in. Used to
 * namespace per-learner device storage (progress, activity, logs).
 */
export const getActiveUserId = (): string | null => readRawSession()?.userId ?? null;

export const listLocalUsers = (): User[] =>
  Object.values(readDirectory()).map((record) => record.user);

export const signUpLocal = async (input: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<User> => {
  const email = normalizeEmail(input.email);
  if (!email || !input.password) {
    throw new LocalAuthError('INVALID_CREDENTIALS', 'Enter your email and password.');
  }
  if (input.password.length < 8) {
    throw new LocalAuthError('WEAK_PASSWORD', 'Use at least 8 characters for your password.');
  }

  const directory = readDirectory();
  if (directory[email]) {
    throw new LocalAuthError('EMAIL_IN_USE', 'An account already exists for this email on this device. Try signing in.');
  }

  const user = createUserRecord(email, input.displayName);
  const credential = await derivePassword(input.password, createSalt(), PBKDF2_ITERATIONS);
  directory[email] = { user, credential };
  writeDirectory(directory);
  writeSession({ email, userId: user.id, createdAt: new Date().toISOString() });
  return user;
};

export const signInLocal = async (input: { email: string; password: string }): Promise<User> => {
  const email = normalizeEmail(input.email);
  const record = readDirectory()[email];
  if (!record) {
    throw new LocalAuthError('INVALID_CREDENTIALS', 'No account was found for this email on this device.');
  }

  const ok = await verifyPassword(input.password, record.credential);
  if (!ok) {
    throw new LocalAuthError('INVALID_CREDENTIALS', 'Incorrect password. Please try again.');
  }

  writeSession({ email, userId: record.user.id, createdAt: new Date().toISOString() });
  return record.user;
};

export const signOutLocal = (): void => {
  writeSession(null);
};

/** Persist profile changes (name, avatar, preset) for the signed-in learner. */
export const saveLocalUser = (user: User): User => {
  const email = normalizeEmail(user.email);
  const directory = readDirectory();
  const existing = directory[email];
  if (!existing) {
    return user;
  }
  directory[email] = { ...existing, user };
  writeDirectory(directory);
  return user;
};
