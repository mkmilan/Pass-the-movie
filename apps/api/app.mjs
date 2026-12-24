import {servePilot} from './pilot-web.mjs';
import express from 'express';
import { createSceneRouter } from './scene-routes.mjs';

export function createApp(scene = null, databaseReady = null) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy','no-referrer');
    res.set('X-Robots-Tag','noindex, nofollow');
    res.set('X-Frame-Options','DENY');
    res.set('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    next();
  });
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  if (databaseReady) {
    // Coalesce concurrent probes. Never echo driver or configuration errors.
    let probe;
    app.get('/readyz', async (_req, res) => {
      probe ??= Promise.resolve().then(databaseReady).then(Boolean, () => false)
        .finally(() => { probe = null; });
      const ok = await probe;
      res.status(ok ? 200 : 503).json({ ok });
    });
  }
  if (scene) app.use('/v1', createSceneRouter(scene));
  if(scene?.config.mode==='pilot')servePilot(app);
  app.use((_req, res) => res.status(404).json({ code: 'NOT_FOUND' }));
  return app;
}
