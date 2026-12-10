import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import stateHandler from './api/state.ts';
import coordinateHandler from './api/coordinate.ts';
import ordersHandler from './api/orders.ts';
import simulationHandler from './api/simulation.ts';
import weatherHandler from './api/weather.ts';
import routeHandler from './api/route.ts';
import regionsHandler from './api/regions.ts';
import facilitiesHandler from './api/facilities.ts';
import alertsHandler from './api/alerts.ts';
import disastersHandler from './api/disasters.ts';
import sheltersHandler from './api/shelters.ts';
import campsHandler from './api/camps.ts';
import healthHandler from './api/health.ts';
import v1Handler from './api/v1.ts';

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(express.json({ limit: '256kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self)');
  next();
});

app.all('/api/health', (req: Request, res: Response) => {
  void healthHandler(req, res);
});

app.all('/api/state', (req, res) => {
  void stateHandler(req, res);
});
app.all('/api/coordinate', (req, res) => {
  void coordinateHandler(req, res);
});
app.all('/api/orders', (req, res) => {
  void ordersHandler(req, res);
});
app.all('/api/simulation', (req, res) => {
  void simulationHandler(req, res);
});
app.all('/api/weather', (req, res) => {
  void weatherHandler(req, res);
});
app.all('/api/route', (req, res) => {
  void routeHandler(req, res);
});
app.all('/api/regions', (req, res) => {
  void regionsHandler(req, res);
});
app.all('/api/facilities', (req, res) => {
  void facilitiesHandler(req, res);
});
app.all('/api/alerts', (req, res) => {
  void alertsHandler(req, res);
});
app.all('/api/disasters', (req, res) => {
  void disastersHandler(req, res);
});
app.all('/api/shelters', (req, res) => {
  void sheltersHandler(req, res);
});
app.all('/api/camps', (req, res) => {
  void campsHandler(req, res);
});
app.all('/api/v1/*', (req, res) => {
  void v1Handler(req, res);
});
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Safe JSON error handler — prevents leaking internal stack traces on malformed payloads
app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({ error: 'Request payload exceeds size limit.' });
    return;
  }
  if (res.headersSent) {
    next(err);
    return;
  }
  res.status(500).json({ error: 'Internal server error.' });
});

async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ReliefMesh AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
