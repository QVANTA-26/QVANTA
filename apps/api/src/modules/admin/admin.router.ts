import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../lib/errors';
import { createAdminSession, verifyAdminToken } from './admin.service';

export const adminRouter = Router();

const credentialsSchema = z.object({
  email: z.string().trim().min(3).max(320),
  password: z.string().min(1).max(200),
});

const bearerToken = (header?: string): string | null => {
  const match = /^Bearer\s+(.+)$/i.exec(header ?? '');
  return match?.[1]?.trim() || null;
};

/**
 * Exchanges the admin credential for a signed session token. The web app keeps
 * that token on the device, which is what makes a browser an admin device.
 */
adminRouter.post('/session', (req, res, next) => {
  try {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.validation('Enter the admin email and password', parsed.error.flatten());
    }

    res.status(200).json(createAdminSession(parsed.data.email, parsed.data.password));
  } catch (err) {
    next(err);
  }
});

/** Re-checks a stored token so an expired session cannot keep the logs open. */
adminRouter.get('/session', (req, res, next) => {
  const token = bearerToken(req.headers.authorization);
  const session = token ? verifyAdminToken(token) : null;

  if (!session) {
    next(AppError.unauthorized('Admin session is missing or expired'));
    return;
  }

  res.status(200).json(session);
});
