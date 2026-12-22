import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { initDatabase } from '../database/db.js';
import { resetAndSeed } from '../database/seed.js';
import { createApp } from '../server.js';
import { EnterpriseIntegrationAdapter } from '../components/EnterpriseIntegrationAdapter.js';
import { IdentityAccessMgr } from '../components/IdentityAccessMgr.js';
import { KnowledgeGovernanceMgr } from '../components/KnowledgeGovernanceMgr.js';
import { SpecialistSchedulerMgr } from '../components/SpecialistSchedulerMgr.js';
import { FieldSyncMgr } from '../components/FieldSyncMgr.js';
import { TelemetryPrivacyMgr } from '../components/TelemetryPrivacyMgr.js';

function createTestContext(db) {
  const enterpriseFeeds = new EnterpriseIntegrationAdapter(db);
  const identityAccess = new IdentityAccessMgr(db, enterpriseFeeds);
  const knowledgeGovernance = new KnowledgeGovernanceMgr(db, identityAccess);
  const specialistScheduler = new SpecialistSchedulerMgr(db, identityAccess, enterpriseFeeds);
  const fieldSync = new FieldSyncMgr(db, identityAccess, knowledgeGovernance, enterpriseFeeds);
  const telemetryPrivacy = new TelemetryPrivacyMgr(db, identityAccess, knowledgeGovernance);

  return {
    enterpriseFeeds,
    identityAccess,
    knowledgeGovernance,
    specialistScheduler,
    fieldSync,
    telemetryPrivacy,
  };
}

describe('Asterion Nexus — Core Business Rules & API', () => {
  let db;
  let svc;

  beforeEach(async () => {
    db = await initDatabase({ inMemory: true });
    resetAndSeed(db);
    svc = createTestContext(db);
  });

  it('BR1–BR6: Identity resolution, tenant isolation, dual-reviewer governance & IP protection', () => {
    // BR1: Legacy IDs resolve to canonical UserIdentity
    const u1 = svc.identityAccess.resolveGlobalUser('LON-101');
    const u2 = svc.identityAccess.resolveGlobalUser('ACQ-EU-09');
    assert.equal(u1.globalUserId, 'USR-001');
    assert.equal(u2.globalUserId, 'USR-001');

    // BR2 & RBAC: External Partner blocked on PRJ-DEFENCE-99 and role spoofing blocked
    assert.throws(
      () =>
        svc.knowledgeGovernance.discoverProcedures({
          projectId: 'PRJ-DEFENCE-99',
          globalUserId: 'USR-007',
          clientCleared: true,
        }),
      (err) => err.statusCode === 403 && err.code === 'BR2_CLIENT_CLEARANCE_DENIED'
    );
    assert.throws(
      () =>
        svc.knowledgeGovernance.publishVersion(
          { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-001', role: 'Knowledge Steward' },
          'VER-100-V2'
        ),
      (err) => err.statusCode === 403 && err.code === 'RBAC_FORBIDDEN'
    );

    // BR5 & BR6: Single-site appendix blocked in variants; Partner IP withdrawal preserves history
    const leadCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-006' };
    const partnerCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-007' };
    const v1 = svc.knowledgeGovernance
      .discoverProcedures(leadCtx, 'PROC-100')[0]
      .versions.find((v) => v.versionId === 'VER-100-V1');

    assert.throws(
      () => svc.knowledgeGovernance.createRegionalVariant(leadCtx, 'VER-100-V1', 'APAC', v1.sections),
      (e) => e.statusCode === 403 && e.code === 'BR5_SINGLE_SITE_APPENDIX'
    );
    svc.knowledgeGovernance.withdrawPartnerIP(partnerCtx, 'SEC-100-V1-3', 'ORG-NORDIC');
    assert.equal(svc.knowledgeGovernance.verifyVersionSnapshot('VER-100-V1').status, 'PUBLISHED');

    // BR3 & BR4: Self-approval, spoofing, duplicates blocked; 2 independent reviewers required
    const authorCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-002' };
    const rev1Ctx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-003' };
    const rev2Ctx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-004' };
    const stewardCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-005' };

    assert.throws(() => svc.knowledgeGovernance.approveHash(authorCtx, 'VER-100-V2'), (e) => e.statusCode === 403);
    assert.throws(
      () => svc.knowledgeGovernance.approveHash(rev1Ctx, 'VER-100-V2', 'USR-004'),
      (e) => e.statusCode === 403 && e.code === 'BR4_REVIEWER_MISMATCH'
    );
    svc.knowledgeGovernance.approveHash(rev1Ctx, 'VER-100-V2');
    assert.throws(
      () => svc.knowledgeGovernance.approveHash(rev1Ctx, 'VER-100-V2'),
      (e) => e.statusCode === 409 && e.code === 'BR4_DUPLICATE_APPROVAL'
    );
    assert.throws(
      () => svc.knowledgeGovernance.publishVersion(stewardCtx, 'VER-100-V2'),
      (e) => e.statusCode === 409 && e.code === 'BR4_DUAL_REVIEW_REQUIRED'
    );
    svc.knowledgeGovernance.approveHash(rev2Ctx, 'VER-100-V2');
    const pub = svc.knowledgeGovernance.publishVersion(stewardCtx, 'VER-100-V2');
    assert.equal(pub.version.status, 'PUBLISHED');
  });

  it('BR7–BR10: Specialist scheduling, offline sync idempotency, HMAC auth & KPI privacy', () => {
    const pmCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-008' };
    const clientCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-010' };
    const engCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-001' };
    const supCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-009' };
    const dirCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-011' };

    // BR7 & BR8: Overlap & cert expiry checks; replacement resets clientApproved
    assert.throws(
      () =>
        svc.specialistScheduler.lockBooking(pmCtx, {
          specialistId: 'SPEC-01',
          slotStart: '2026-12-18T10:00:00.000Z',
          slotEnd: '2026-12-18T14:00:00.000Z',
        }),
      (e) => e.statusCode === 409 && e.code === 'BR7_SLOT_OVERLAP'
    );
    const replaced = svc.specialistScheduler.replaceSpecialist(pmCtx, 'BKG-001', 'SPEC-02');
    assert.equal(replaced.clientApproved, false);
    assert.equal(svc.specialistScheduler.approveBookingByClient(clientCtx, 'BKG-001').clientApproved, true);

    // BR9 & HMAC Supervisor Auth: Unauthenticated exception blocked, valid HMAC token works & prevents replay
    assert.throws(
      () =>
        svc.fieldSync.syncOfflineRecord(engCtx, {
          versionId: 'VER-100-V1',
          idempotencyKey: '44444444-4444-4444-8444-444444444444',
          findings: 'Unverified exception.',
          clientSignatureHash: 'SIG-1',
          exception: { supervisorId: 'USR-009', rationale: 'Bypass' },
        }),
      (e) => e.statusCode === 403 && e.code === 'RBAC_SUPERVISOR_AUTH_REQUIRED'
    );

    const authToken = svc.fieldSync.issueSupervisorAuthToken(supCtx, { rationale: 'Valid 48h override' });
    const synced = svc.fieldSync.syncOfflineRecord(engCtx, {
      versionId: 'VER-100-V1',
      idempotencyKey: '66666666-6666-4666-8666-666666666666',
      findings: 'Weld scan OK.',
      clientSignatureHash: 'SIG-2',
      exception: authToken,
    });
    assert.equal(synced.status, 'COMMITTED');
    assert.equal(
      svc.fieldSync.syncOfflineRecord(engCtx, {
        versionId: 'VER-100-V1',
        idempotencyKey: '66666666-6666-4666-8666-666666666666',
        findings: 'Weld scan OK.',
        clientSignatureHash: 'SIG-2',
        exception: authToken,
      }).status,
      'DUPLICATE_IGNORED'
    );
    assert.throws(
      () =>
        svc.fieldSync.syncOfflineRecord(engCtx, {
          versionId: 'VER-100-V1',
          idempotencyKey: '66666666-6666-4666-8666-666666666667',
          findings: 'Replay attempt.',
          clientSignatureHash: 'SIG-3',
          exception: authToken,
        }),
      (e) => e.statusCode === 409 && e.code === 'RBAC_SUPERVISOR_AUTH_REPLAYED'
    );

    // BR10: k >= 5 privacy threshold
    assert.equal(svc.telemetryPrivacy.getRegionalKPIs(dirCtx, 'EMEA', 5).suppressed, false);
    assert.equal(svc.telemetryPrivacy.getRegionalKPIs(dirCtx, 'APAC', 5).suppressed, true);
  });

  it('REST API & DB Integrity: HTTP endpoints, security headers & transaction rollback', async () => {
    const app = createApp(db);
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const health = await fetch(`${baseUrl}/api/health`);
      assert.equal(health.status, 200);
      assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(health.headers.get('x-frame-options'), 'DENY');

      const blocked = await fetch(`${baseUrl}/api/knowledge/procedures`, {
        headers: { 'x-project-id': 'PRJ-DEFENCE-99', 'x-global-user-id': 'USR-007' },
      });
      assert.equal(blocked.status, 403);

      assert.throws(() => {
        db.transaction(() => {
          db.run(
            'INSERT INTO procedure_versions (versionId, procedureId, parentVersionId, region, versionNumber, contentHash, status, authorId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            ['VER-BAD', 'MISSING-PROC', null, 'GLOBAL', 1, 'abc', 'DRAFT', 'USR-002', '2026-12-22T00:00:00Z']
          );
        });
      });
      assert.equal(db.inTransaction, false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
