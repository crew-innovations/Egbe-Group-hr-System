import './env.js';
import cookieParser from 'cookie-parser';
import express from 'express';
import { migrate } from './db.js';
import { startCandidatePoll, syncStoredVacancies } from './website.js';
import { HttpError, registerRoutes } from './routes.js';

const app = express();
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

const databaseReady = Boolean(process.env.DATABASE_URL);

if (!databaseReady) {
  app.use('/api', (_req, res) => {
    res.status(503).json({
      message: 'The Neon database is not connected. Put DATABASE_URL in hr/server/.env and restart.',
    });
  });
} else {
  registerRoutes(app);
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
