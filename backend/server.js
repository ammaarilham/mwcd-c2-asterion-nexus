import express from 'express';
import cors from 'cors';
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

const PORT = process.env.PORT || 5000;

async function startServer() {
  const db = await initDatabase();
  const seeded = seedIfEmpty(db);
  if (seeded) {
    console.log('[Asterion Nexus] SQLite database initialized and seeded with demo data.');
  } else {
    console.log('[Asterion Nexus] SQLite database loaded.');
  }

  // Instantiate Ball-and-Socket Component Architecture
  const enterpriseFeeds = new EnterpriseIntegrationAdapter(db);
  const identityAccess = new IdentityAccessMgr(db, enterpriseFeeds);
  const knowledgeGovernance = new KnowledgeGovernanceMgr(db, identityAccess);
  const specialistScheduler = new SpecialistSchedulerMgr(db, identityAccess, enterpriseFeeds);
  const fieldSync = new FieldSyncMgr(db, identityAccess, knowledgeGovernance, enterpriseFeeds);
  const telemetryPrivacy = new TelemetryPrivacyMgr(db, identityAccess, knowledgeGovernance);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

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

  app.post('/api/system/reset-demo', (req, res) => {
    resetAndSeed(db);
    res.json({ reset: true, message: 'Demo SQLite database reset to clean initial state.' });
  });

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
    return res.status(500).json({
      error: err.message || 'Internal Server Error',
      code: 'INTERNAL_ERROR',
      statusCode: 500,
    });
  });

  app.listen(PORT, () => {
    console.log(`[Asterion Nexus] Backend listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Asterion Nexus backend:', err);
  process.exit(1);
});
