import './env.js';
import cookieParser from 'cookie-parser';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from './db.js';
import { startCandidatePoll, syncStoredVacancies } from './website.js';
import { HttpError, registerRoutes } from './routes.js';

const app = express();
// Live reverse proxies (Hostinger / nginx) terminate TLS — trust X-Forwarded-* for secure cookies.
app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));
app.use(cookieParser());

function catchAsync(handler) {
  if (typeof handler !== 'function' || handler.length >= 4) return handler;
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

for (const method of ['get', 'post', 'patch', 'put', 'delete']) {
  const original = app[method].bind(app);
  app[method] = (path, ...handlers) => original(path, ...handlers.map(catchAsync));
}
const rawUse = app.use.bind(app);
app.use = (...args) => rawUse(...args.map((arg) => (typeof arg === 'function' ? catchAsync(arg) : arg)));

const databaseReady = Boolean(
  process.env.DATABASE_URL
  || process.env.DB_HOST
  || process.env.MYSQL_HOST
  || process.env.DB_NAME
  || process.env.MYSQL_DATABASE,
);

if (!databaseReady) {
  app.use('/api', (_req, res) => {
    res.status(503).json({
      message: 'The database is not connected. Put DB_HOST/DB_NAME/DB_USER/DB_PASSWORD (or DATABASE_URL) in hr/server/.env and restart.',
    });
  });
} else {
  registerRoutes(app);
}

// Serve the built React app (client/dist) in production.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(clientDist)) {
  rawUse(express.static(clientDist));
  rawUse((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

rawUse((error, _req, res, _next) => {
  const status = error instanceof HttpError ? error.status : 500;
  res.status(status).json({ message: error.message || 'Something went wrong.' });
});

const port = Number(process.env.PORT || 3001);

async function main() {
  if (databaseReady) await migrate();
  app.listen(port, () => {
    console.log(`API on http://localhost:${port}`);
    syncStoredVacancies().catch((error) => console.error(error.message));
    startCandidatePoll();
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
