import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'url';
import { initDatabase } from './database/db.js';
import { resetAndSeed, seedIfEmpty } from './database/seed.js';

import { EnterpriseIntegrationAdapter, DomainError } from './components/EnterpriseIntegrationAdapter.js';
import { IdentityAccessMgr } from './components/IdentityAccessMgr.js';
import { KnowledgeGovernanceMgr } from './components/KnowledgeGovernanceMgr.js';
import { SpecialistSchedulerMgr } from './components/SpecialistSchedulerMgr.js';
import { FieldSyncMgr } from './components/FieldSyncMgr.js';
import { TelemetryPrivacyMgr } from './components/TelemetryPrivacyMgr.js';

import { createIdentityRoutes } from './routes/identityRoutes.js';
import { createKnowledgeRoutes } from './routes/knowledgeRoutes.js';
import { createSchedulerRoutes } from './routes/schedulerRoutes.js';
import { createFieldSyncRoutes } from './routes/fieldSyncRoutes.js';
import { createTelemetryRoutes } from './routes/telemetryRoutes.js';

/**
 * Lightweight in-memory sliding-window rate limiter for sensitive endpoints.
 */
function createRateLimiter({ windowMs = 60_000, max = 60 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const entries = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (entries.length >= max) {
      return res.status(429).json({
        error: 'Too many requests. Please try again shortly.',
        code: 'RATE_LIMIT_EXCEEDED',
        statusCode: 429,
      });
    }
    entries.push(now);
    hits.set(key, entries);
    next();
  };
}

/**
 * Builds and configures the Express application with the 5 stateless Business Components.
 * Exported separately so integration tests can mount against an in-memory SQLite DB.
 */
export function createApp(db) {
  const enterpriseFeeds = new EnterpriseIntegrationAdapter(db);
  const identityAccess = new IdentityAccessMgr(db, enterpriseFeeds);
  const knowledgeGovernance = new KnowledgeGovernanceMgr(db, identityAccess);
  const specialistScheduler = new SpecialistSchedulerMgr(db, identityAccess, enterpriseFeeds);
  const fieldSync = new FieldSyncMgr(db, identityAccess, knowledgeGovernance, enterpriseFeeds);
  const telemetryPrivacy = new TelemetryPrivacyMgr(db, identityAccess, knowledgeGovernance);

  const app = express();
  app.disable('x-powered-by');

  // Security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  // CORS configuration
  const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
    : ['http://localhost:5173', 'http://127.0.0.1:5173'];

  app.use(
    cors({
      origin(origin, callback) {
        // Allow same-origin / server-to-server / curl requests with no Origin header
        if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
          return callback(null, true);
        }
        return callback(new DomainError(`CORS origin '${origin}' not allowed.`, 403, 'CORS_DENIED'));
      },
    })
  );

  app.use(express.json({ limit: '1mb' }));

  const sensitiveLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

  // Health Check
  app.get('/api/health', (req, res) => {
    res.json({
      service: 'Asterion Nexus Component Backend',
      status: 'OK',
      timestamp: new Date().toISOString(),
    });
  });

  // System Bootstrap & Demo Reset
  app.get('/api/system/bootstrap', (req, res) => {
    const users = db.all('SELECT * FROM users ORDER BY globalUserId ASC').map((u) => ({
      ...u,
      legacyIds: JSON.parse(u.legacyIds || '[]'),
      isActive: Boolean(u.isActive),
    }));
    const projects = db.all('SELECT * FROM projects ORDER BY projectId ASC').map((p) => ({
      ...p,
      isRestricted: Boolean(p.isRestricted),
    }));
    const clearances = db.all('SELECT * FROM client_clearances').map((c) => ({
      ...c,
      isCleared: Boolean(c.isCleared),
    }));
    const certifications = db.all('SELECT * FROM certifications').map((c) => ({
      ...c,
      isSuspended: Boolean(c.isSuspended),
    }));
    const organizations = db.all('SELECT * FROM organizations');
    res.json({ users, projects, clearances, certifications, organizations });
  });

  app.post('/api/system/reset-demo', sensitiveLimiter, (req, res) => {
    resetAndSeed(db);
    res.json({ reset: true, message: 'Demo SQLite database reset to clean initial state.' });
  });

  // Rate-limit sensitive simulation & token issuance endpoints
  app.use('/api/identity/enterprise', sensitiveLimiter);
  app.use('/api/field-sync/supervisor-auth', sensitiveLimiter);

  // 1:1 REST API mapping to Provided Interfaces
  app.use('/api/identity', createIdentityRoutes(identityAccess, enterpriseFeeds));
  app.use('/api/knowledge', createKnowledgeRoutes(knowledgeGovernance));
  app.use('/api/scheduler', createSchedulerRoutes(specialistScheduler));
  app.use('/api/field-sync', createFieldSyncRoutes(fieldSync));
  app.use('/api/telemetry', createTelemetryRoutes(telemetryPrivacy));

  // Global Domain & Server Error Handler
  app.use((err, req, res, next) => {
    if (err instanceof DomainError) {
      return res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        statusCode: err.statusCode,
      });
    }
    console.error('[Unhandled Error]', err);
    const isProd = process.env.NODE_ENV === 'production';
    return res.status(500).json({
      error: isProd ? 'Internal Server Error' : err.message || 'Internal Server Error',
      code: 'INTERNAL_ERROR',
      statusCode: 500,
    });
  });

  return app;
}

const PORT = process.env.PORT || 5000;

async function startServer() {
  const db = await initDatabase();
  const seeded = seedIfEmpty(db);
  if (seeded) {
    console.log('[Asterion Nexus] SQLite database initialized and seeded with demo data.');
  } else {
    console.log('[Asterion Nexus] SQLite database loaded.');
  }

  const app = createApp(db);
  const server = app.listen(PORT, () => {
    console.log(`[Asterion Nexus] Backend listening on http://localhost:${PORT}`);
  });

  const shutdown = (signal) => {
    console.log(`[Asterion Nexus] Received ${signal}, persisting database and shutting down...`);
    server.close(() => {
      try {
        db.persist();
      } catch (err) {
        console.error('[Shutdown Persist Error]', err);
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start Asterion Nexus backend:', err);
    process.exit(1);
  });
}
