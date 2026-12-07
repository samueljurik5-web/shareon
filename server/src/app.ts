import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { dbStorage, uploadDir } from './services/storage/index.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import itemRoutes from './routes/items.js';
import rentalRoutes from './routes/rentals.js';
import protectionRoutes from './routes/protection.js';
import reviewRoutes from './routes/reviews.js';
import reportRoutes from './routes/reports.js';
import adminRoutes from './routes/admin.js';
import uploadRoutes from './routes/uploads.js';
import notificationRoutes from './routes/notifications.js';
import settingsRoutes from './routes/settings.js';
import supportRoutes from './routes/support.js';
import launchRoutes from './routes/launch.js';
import pricingRoutes from './routes/pricing.js';

export const createApp = () => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Own domain: visitors of the default *.onrender.com address are sent to PUBLIC_APP_URL (e.g. https://shareon.sk).
  // The health check stays reachable on any host.
  const canonical = env.PUBLIC_APP_URL ? new URL(env.PUBLIC_APP_URL) : null;
  if (canonical) {
    app.use((req, res, next) => {
      if (req.hostname.endsWith('.onrender.com') && req.hostname !== canonical.hostname && req.path !== '/api/health' && ['GET', 'HEAD'].includes(req.method)) {
        return res.redirect(301, `${canonical.origin}${req.originalUrl}`);
      }
      next();
    });
  }
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      // OpenStreetMap tiles are refused without a Referer (tile usage policy) – send just the origin.
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'", "'unsafe-inline'"],
          // Fonts are bundled with the client (no third-party font requests).
          'font-src': ["'self'", 'data:'],
          // Map tiles and address search: OpenStreetMap
          'img-src': ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org'],
          'connect-src': ["'self'", 'https://nominatim.openstreetmap.org'],
          'object-src': ["'none'"],
          'frame-ancestors': ["'none'"],
        },
      },
    }),
  );

  const allowed = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  app.use(
    cors({
      origin: (origin, cb) => {
        // Allow same-origin / non-browser requests (no Origin header) and explicitly allowed origins only.
        if (!origin || allowed.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  // Uploaded images – from the database (survive redeploys), older local files as a fallback; nosniff is set by helmet.
  app.get('/uploads/:name', async (req, res, next) => {
    try {
      const img = await dbStorage.read(req.params.name);
      if (!img) return next();
      res.setHeader('Content-Type', img.mime);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.send(Buffer.from(img.data));
    } catch (err) {
      next(err);
    }
  });
  app.use(
    '/uploads',
    express.static(uploadDir, {
      index: false,
      dotfiles: 'deny',
      setHeaders: (res) => res.setHeader('Content-Security-Policy', "default-src 'none'"),
    }),
  );

  // Deployed commit (Render sets RENDER_GIT_COMMIT) – lets you verify which version is live.
  const version = (process.env.RENDER_GIT_COMMIT ?? process.env.APP_VERSION ?? 'dev').slice(0, 7);
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, version });
  });
  app.use('/api', apiLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/items', itemRoutes);
  app.use('/api/rental-requests', rentalRoutes);
  app.use('/api/protection', protectionRoutes);
  app.use('/api/reviews', reviewRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/launch', launchRoutes);
  app.use('/api/pricing', pricingRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api', notFoundHandler);

  // Optional: serve the built React app from the same origin (single-service hosting, no CORS needed).
  if (env.CLIENT_DIST_DIR) {
    const clientDir = path.resolve(process.cwd(), env.CLIENT_DIST_DIR);
    const indexHtml = path.join(clientDir, 'index.html');
    if (existsSync(indexHtml)) {
      app.use(
        express.static(clientDir, {
          index: false,
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('.html')) {
              // HTML must always be revalidated so a new deploy is picked up immediately.
              res.setHeader('Cache-Control', 'no-cache');
            } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              // Vite assets have content hashes in their names → safe to cache forever.
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else {
              res.setHeader('Cache-Control', 'public, max-age=3600');
            }
          },
        }),
      );
      // SPA fallback for client-side routes (everything except /api and /uploads).
      app.get(/^\/(?!api\/|uploads\/).*/, (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
      });
    } else {
      console.warn(`[client] CLIENT_DIST_DIR set but ${indexHtml} not found – frontend not served`);
    }
  }

  app.use(errorHandler);
  return app;
};
