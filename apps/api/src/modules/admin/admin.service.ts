import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../lib/errors';

/**
 * Admin sign-in for the learner-logs view.
 *
 * The platform keeps learner data device-local, so the API stores nothing here.
 * Its only job is to prove that whoever opens the logs view knows the single
 * admin credential, which lives in the server environment (`ADMIN_EMAIL` /
 * `ADMIN_PASSWORD`) and never reaches the browser bundle.
 */

/** How long a minted admin session stays valid. */
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export interface AdminSession {
  token: string;
  email: string;
  /** Epoch milliseconds at which the session expires. */
  expiresAt: number;
}

const configuredEmail = (): string => (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
const configuredPassword = (): string => process.env.ADMIN_PASSWORD ?? '';

export const isAdminConfigured = (): boolean => Boolean(configuredEmail() && configuredPassword());

/** Constant-time comparison that works for values of any length. */
const matches = (left: string, right: string): boolean =>
  timingSafeEqual(createHash('sha256').update(left).digest(), createHash('sha256').update(right).digest());

const sign = (payload: string): string =>
  createHmac('sha256', configuredPassword()).update(payload).digest('base64url');

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/**
 * Verifies the submitted credential and mints a signed, expiring token. The
 * signature is derived from the admin password, so a token cannot be forged
 * without knowing the server-side secret.
 */
export const createAdminSession = (email: string, password: string): AdminSession => {
  if (!isAdminConfigured()) {
    throw new AppError('INTERNAL_ERROR', 'Admin sign-in is not configured on this server', 503);
  }

  if (!matches(normalizeEmail(email), configuredEmail()) || !matches(password, configuredPassword())) {
    throw AppError.unauthorized('Invalid admin email or password');
  }

  const adminEmailAddress = configuredEmail();
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = `${adminEmailAddress}.${expiresAt}`;

  return {
    token: `${Buffer.from(adminEmailAddress).toString('base64url')}.${expiresAt}.${sign(payload)}`,
    email: adminEmailAddress,
    expiresAt,
  };
};

/** Returns the session carried by `token`, or `null` when it is invalid or expired. */
export const verifyAdminToken = (token: string): AdminSession | null => {
  if (!isAdminConfigured()) return null;

  const [encodedEmail, expiresAtRaw, signature] = token.split('.');
  if (!encodedEmail || !expiresAtRaw || !signature) return null;

  const email = Buffer.from(encodedEmail, 'base64url').toString();
  const expiresAt = Number(expiresAtRaw);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
  if (!matches(signature, sign(`${email}.${expiresAt}`))) return null;

  return { token, email, expiresAt };
};
