import 'dotenv/config';
import express, { type Request, type Response, type NextFunction, type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';

import { logger } from './lib/logger';
import { AppError } from './lib/errors';

import { adminRouter } from './modules/admin/admin.router';
import { tutorRouter } from './modules/tutor/tutor.router';
import { healthRouter } from './modules/health/health.router';
import { simulationsRouter } from './modules/simulations/simulations.router';
import { papersRouter } from './modules/papers/papers.router';

/**
 * QVANTA API — stateless compute only.
 *
 * Accounts, learning progress and conversations live entirely in the browser,
 * so this server keeps no database. It exposes just the endpoints the web app
 * needs: the AI tutor, the quantum simulator bridge and Paper Lab analysis.
 * It also verifies the admin credential for the learner-logs view, but still
 * stores no learner data itself.
 */
function createApp(): Express {
  const app = express();

  // `cross-origin` on the resource policy lets the separately hosted web app
  // render resources straight from this API.
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const webOrigin = process.env.WEB_ORIGIN ?? 'http://localhost:5173';
  const allowedOrigins = [
    webOrigin,
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5175',
    'http://localhost:5176',
  ].filter(Boolean);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          !origin ||
          allowedOrigins.includes(origin) ||
          origin.startsWith('http://localhost:') ||
          origin.startsWith('http://127.0.0.1:') ||
          origin.startsWith('http://[::1]:')
        ) {
          callback(null, true);
        } else {
          callback(new Error(`Origin ${origin} not allowed by CORS`));
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '10mb' }));

  app.use((req: Request, _res: Response, next: NextFunction) => {
    logger.http(`${req.method} ${req.path}`);
    next();
  });

  app.use('/tutor', tutorRouter);
  app.use('/simulations', simulationsRouter);
  app.use('/papers', papersRouter);
  app.use('/admin', adminRouter);
  app.use('/health', healthRouter);

  app.use((_req: Request, _res: Response, next: NextFunction) => {
    next(AppError.notFound('Route not found'));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      logger.warn(`AppError [${err.code}]: ${err.message}`);
      return res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    }

    if (err instanceof SyntaxError && 'body' in err && err.message.includes('JSON')) {
      return res.status(400).json({
        error: {
          code: 'BAD_REQUEST',
          message: 'Invalid JSON payload',
        },
      });
    }

    const message = err instanceof Error ? err.message : 'Unknown error';
    logger.error(`Unhandled error: ${message}`);
    if (err instanceof Error && err.stack) {
      logger.debug(err.stack);
    }

    return res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  });

  return app;
}

function bootstrap(): void {
  const port = Number(process.env.PORT ?? 3001);
  const app = createApp();

  app.listen(port, () => {
    logger.info(`Qvanta API server listening on port ${port}`);
    logger.info(`WEB_ORIGIN: ${process.env.WEB_ORIGIN ?? 'http://localhost:5173'}`);
  });
}

bootstrap();
