import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.ts';
import { query } from './db/pool.ts';
import adminRoutes from './routes/admin.routes.ts';
import authRoutes from './routes/auth.routes.ts';
import inquiriesRoutes from './routes/inquiries.routes.ts';
import mediaRoutes from './routes/media.routes.ts';
import notificationsRoutes from './routes/notifications.routes.ts';
import ownerRoutes from './routes/owner.routes.ts';
import referenceRatesRoutes from './routes/referenceRates.routes.ts';
import rentalsRoutes from './routes/rentals.routes.ts';
import salesRoutes from './routes/sales.routes.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export interface AppOptions {
  authRateLimitMax?: number;
  apiRateLimitMax?: number;
  rateLimitWindowMs?: number;
}

function getSupabaseOrigin(): string | null {
  if (!env.supabaseUrl) return null;
  try {
    return new URL(env.supabaseUrl).origin;
  } catch {
    return null;
  }
}

function getAllowedOrigins(): string[] {
  const configured = env.clientOrigin
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (env.nodeEnv !== 'production') {
    for (const devOrigin of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
      if (!configured.includes(devOrigin)) {
        configured.push(devOrigin);
      }
    }
  }
  return configured;
}

function resolveDistDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(currentDir, '../../dist'),
    path.resolve(currentDir, '../../../dist'),
  ];
  return (
    candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? null
  );
}

export function createApp(options?: AppOptions) {
  const app = express();

  if (env.nodeEnv === 'production') {
    app.set('trust proxy', 1);
  }

  const supabaseOrigin = getSupabaseOrigin();
  const imgSrc = [
    "'self'",
    'data:',
    'blob:',
    'https://*.tile.openstreetmap.org',
    'https://*.openstreetmap.org',
    'https://*.googleusercontent.com',
    ...(supabaseOrigin ? [supabaseOrigin] : []),
  ];
  const connectSrc = [
    "'self'",
    ...(supabaseOrigin
      ? [supabaseOrigin, supabaseOrigin.replace(/^https:/, 'wss:')]
      : []),
  ];

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc,
          connectSrc,
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: getAllowedOrigins(),
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  const windowMs = options?.rateLimitWindowMs ?? 15 * 60 * 1000;
  const authMax =
    options?.authRateLimitMax ??
    env.authRateLimitMax ??
    (env.nodeEnv === 'production' ? 30 : env.nodeEnv === 'test' ? 1000 : 200);
  const apiMax =
    options?.apiRateLimitMax ??
    (env.nodeEnv === 'production' ? 300 : env.nodeEnv === 'test' ? 5000 : 2000);

  const authRateLimiter = rateLimit({
    windowMs,
    limit: authMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: 'Too many authentication attempts. Please try again later.',
    },
    skip: (req) => req.path === '/me' && req.method === 'GET',
  });

  const apiRateLimiter = rateLimit({
    windowMs,
    limit: apiMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: 'Too many requests. Please try again later.',
    },
  });

  app.use('/api', apiRateLimiter);

  app.get('/api/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({
        status: 'ok',
        service: 'directestate-api',
        database: 'connected',
        brokerMode: 'disabled',
      });
    } catch {
      res.status(503).json({ status: 'error', database: 'disconnected' });
    }
  });

  app.use('/api/auth', authRateLimiter, authRoutes);
  app.use('/api/reference-rates', referenceRatesRoutes);
  app.use('/api/sales', salesRoutes);
  app.use('/api/rentals', rentalsRoutes);
  app.use('/api/owner', ownerRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/inquiries', inquiriesRoutes);
  app.use('/api/media', mediaRoutes);
  app.use('/api/notifications', notificationsRoutes);

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (env.nodeEnv === 'production') {
    const distDir = resolveDistDir();
    if (distDir) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (req: Request, res: Response, next: NextFunction) => {
        if (req.path === '/api' || req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const bodyErr = err as { status?: number; statusCode?: number; type?: string };
    const status = bodyErr?.status ?? bodyErr?.statusCode;
    if (bodyErr?.type === 'entity.too.large' || status === 413) {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    if (
      bodyErr?.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && status === 400)
    ) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }

    console.error('Unhandled API error:', err);
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '22P02') {
      res.status(400).json({ error: 'Invalid input syntax.' });
      return;
    }
    if (pgCode === '23505') {
      res.status(409).json({ error: 'Duplicate record violates unique constraint.' });
      return;
    }
    if (pgCode === '23514') {
      res.status(400).json({ error: 'Data violates a database integrity constraint.' });
      return;
    }
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
