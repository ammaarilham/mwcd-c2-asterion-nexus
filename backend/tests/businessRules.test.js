import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initDatabase } from '../database/db.js';
import { resetAndSeed } from '../database/seed.js';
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

describe('Asterion Nexus — Business Rules (BR1–BR10), RBAC & DB Integrity', () => {
  let db;
  let svc;

  beforeEach(async () => {
    db = await initDatabase({ inMemory: true });
    resetAndSeed(db);
    svc = createTestContext(db);
  });

  it('BR1: Resolves duplicate legacy office IDs to canonical UserIdentity', () => {
    const u1 = svc.identityAccess.resolveGlobalUser('LON-101');
    const u2 = svc.identityAccess.resolveGlobalUser('ACQ-EU-09');
    assert.equal(u1.globalUserId, 'USR-001');
    assert.equal(u2.globalUserId, 'USR-001');
    assert.deepEqual(u1.legacyIds, ['LON-101', 'ACQ-EU-09']);
  });

  it('BR2 & RBAC: Enforces tenant isolation, server-derived role, and blocks cross-tenant access', () => {
    // External Partner USR-007 blocked on PRJ-DEFENCE-99
    assert.throws(
      () =>
        svc.knowledgeGovernance.discoverProcedures({
          projectId: 'PRJ-DEFENCE-99',
          globalUserId: 'USR-007',
          clientCleared: true,
        }),
      (err) => err.statusCode === 403 && err.code === 'BR2_CLIENT_CLEARANCE_DENIED'
    );

    // Role spoofing via rawCtx.role is ignored; server-side role (Field Engineer) is enforced
    assert.throws(
      () =>
        svc.knowledgeGovernance.publishVersion(
          {
            projectId: 'PRJ-THAMES-01',
            globalUserId: 'USR-001',
            role: 'Knowledge Steward',
            clientCleared: true,
          },
          'VER-100-V2'
        ),
      (err) => err.statusCode === 403 && err.code === 'RBAC_FORBIDDEN'
    );

    // Cross-tenant booking approval blocked (BKG-001 belongs to PRJ-THAMES-01, not PRJ-DEFENCE-99)
    assert.throws(
      () =>
        svc.specialistScheduler.approveBookingByClient(
          { projectId: 'PRJ-DEFENCE-99', globalUserId: 'USR-010' },
          'BKG-001'
        ),
      (err) => err.statusCode === 403 && err.code === 'BR2_CROSS_TENANT_ACCESS_DENIED'
    );

    // Cross-tenant audit report blocked (INSP-EMEA-1 belongs to PRJ-THAMES-01, not PRJ-DEFENCE-99)
    assert.throws(
      () =>
        svc.fieldSync.generateAuditEvidenceReport(
          { projectId: 'PRJ-DEFENCE-99', globalUserId: 'USR-001' },
          'INSP-EMEA-1'
        ),
      (err) => err.statusCode === 403 && err.code === 'BR2_CROSS_TENANT_ACCESS_DENIED'
    );
  });

  it('BR3 & BR4: Enforces immutability, prevents self-approval, spoofing, duplicates, and requires 2 independent reviewers', () => {
    const authorCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-002' };
    const rev1Ctx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-003' };
    const rev2Ctx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-004' };
    const stewardCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-005' };

    // Author (USR-002) cannot approve (even if they hold Reviewer or try to pass reviewerId)
    assert.throws(
      () => svc.knowledgeGovernance.approveHash(authorCtx, 'VER-100-V2', 'USR-002'),
      (err) => err.statusCode === 403
    );

    // Reviewer 1 cannot spoof Reviewer 2's ID in body
    assert.throws(
      () => svc.knowledgeGovernance.approveHash(rev1Ctx, 'VER-100-V2', 'USR-004'),
      (err) => err.statusCode === 403 && err.code === 'BR4_REVIEWER_MISMATCH'
    );

    // Reviewer 1 signs off
    svc.knowledgeGovernance.approveHash(rev1Ctx, 'VER-100-V2');

    // Reviewer 1 cannot sign off twice (duplicate approval)
    assert.throws(
      () => svc.knowledgeGovernance.approveHash(rev1Ctx, 'VER-100-V2'),
      (err) => err.statusCode === 409 && err.code === 'BR4_DUPLICATE_APPROVAL'
    );

    // Publishing with only 1 reviewer fails
    assert.throws(
      () => svc.knowledgeGovernance.publishVersion(stewardCtx, 'VER-100-V2'),
      (err) => err.statusCode === 409 && err.code === 'BR4_DUAL_REVIEW_REQUIRED'
    );

    // Reviewer 2 signs off -> Knowledge Steward publishes
    svc.knowledgeGovernance.approveHash(rev2Ctx, 'VER-100-V2');
    const pub = svc.knowledgeGovernance.publishVersion(stewardCtx, 'VER-100-V2');
    assert.equal(pub.version.status, 'PUBLISHED');
    assert.equal(pub.publishedBy, 'USR-005');

    // Published version is immutable
    assert.throws(
      () => svc.knowledgeGovernance.approveHash(rev1Ctx, 'VER-100-V2'),
      (err) => err.statusCode === 409 && err.code === 'BR3_ALREADY_PUBLISHED'
    );
  });

  it('BR5 & BR6: Blocks single-site appendix copy and partner IP reuse while preserving historical snapshots', () => {
    const leadCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-006' };
    const partnerCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-007' };

    const procs = svc.knowledgeGovernance.discoverProcedures(leadCtx, 'PROC-100');
    const v1 = procs[0].versions.find((v) => v.versionId === 'VER-100-V1');

    // BR5: Copying single-site appendix into regional variant is blocked
    assert.throws(
      () => svc.knowledgeGovernance.createRegionalVariant(leadCtx, 'VER-100-V1', 'APAC', v1.sections),
      (err) => err.statusCode === 403 && err.code === 'BR5_SINGLE_SITE_APPENDIX'
    );

    // BR6: Partner withdraws their IP section
    const withdrawn = svc.knowledgeGovernance.withdrawPartnerIP(partnerCtx, 'SEC-100-V1-3', 'ORG-NORDIC');
    assert.equal(withdrawn.ipStatus, 'WITHDRAWN');

    // Historical snapshot still accessible for audit
    const snap = svc.knowledgeGovernance.verifyVersionSnapshot('VER-100-V1');
    assert.equal(snap.status, 'PUBLISHED');

    // Reusing withdrawn section in new revision is blocked
    assert.throws(
      () =>
        svc.knowledgeGovernance.submitRevision(
          { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-002' },
          {
            procedureId: 'PROC-100',
            sections: [{ heading: 'Test', content: 'Test', sourceSectionId: 'SEC-100-V1-3' }],
          }
        ),
      (err) => err.statusCode === 403 && err.code === 'BR6_IP_WITHDRAWN'
    );
  });

  it('BR7 & BR8: Enforces atomic partial-day booking, cert expiry, and re-approval reset on replacement', () => {
    const pmCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-008' };
    const clientCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-010' };

    // Overlap with BKG-001 (2026-12-18 08:00-12:00)
    assert.throws(
      () =>
        svc.specialistScheduler.lockBooking(pmCtx, {
          specialistId: 'SPEC-01',
          slotStart: '2026-12-18T10:00:00.000Z',
          slotEnd: '2026-12-18T14:00:00.000Z',
        }),
      (err) => err.statusCode === 409 && err.code === 'BR7_SLOT_OVERLAP'
    );

    // Mid-assignment certification expiry for SPEC-02 (expires 2026-12-20)
    assert.throws(
      () =>
        svc.specialistScheduler.lockBooking(pmCtx, {
          specialistId: 'SPEC-02',
          slotStart: '2026-12-19T09:00:00.000Z',
          slotEnd: '2026-12-22T17:00:00.000Z',
        }),
      (err) => err.statusCode === 409 && err.code === 'BR7_CERT_EXPIRES_MID_ASSIGNMENT'
    );

    // Valid booking & replacement resets clientApproved = false
    const replaced = svc.specialistScheduler.replaceSpecialist(pmCtx, 'BKG-001', 'SPEC-02');
    assert.equal(replaced.specialistId, 'SPEC-02');
    assert.equal(replaced.clientApproved, false);

    // Client Representative re-approves
    const approved = svc.specialistScheduler.approveBookingByClient(clientCtx, 'BKG-001');
    assert.equal(approved.clientApproved, true);
  });

  it('BR9: Enforces idempotent offline sync, immutable findings, dual-record reconciliation, and UC11 redaction', () => {
    const engCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-001' };
    const pmCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-008' };
    const key = '22222222-2222-4222-8222-222222222222';

    const first = svc.fieldSync.syncOfflineRecord(engCtx, {
      versionId: 'VER-100-V1',
      idempotencyKey: key,
      findings: 'Weld scan nominal.',
      clientSignatureHash: 'SIG-CLIENT-99',
    });
    assert.equal(first.status, 'COMMITTED');
    assert.equal(first.receipt.isImmutable, true);
    // Pending office note NOTE-001 should be reconciled as ConsolidatedAmendment
    assert.equal(first.receipt.amendments.length, 1);

    // Duplicate retry with same idempotencyKey
    const dup = svc.fieldSync.syncOfflineRecord(engCtx, {
      versionId: 'VER-100-V1',
      idempotencyKey: key,
      findings: 'Weld scan nominal.',
      clientSignatureHash: 'SIG-CLIENT-99',
    });
    assert.equal(dup.status, 'DUPLICATE_IGNORED');
    assert.equal(dup.existingReceipt.inspectionId, first.receipt.inspectionId);

    // Office staff appends amendment without altering original findings
    svc.fieldSync.attachAmendment(pmCtx, first.receipt.inspectionId, 'Follow-up note');
    const report = svc.fieldSync.generateAuditEvidenceReport(pmCtx, first.receipt.inspectionId);
    assert.equal(report.clientSignedRecord.findings, 'Weld scan nominal.');
    assert.equal(report.consolidatedAmendments.length, 2);

    // UC11 Exc 2a: Restricted project redacts external partner metadata
    const defEngCtx = { projectId: 'PRJ-DEFENCE-99', globalUserId: 'USR-001' };
    const defSync = svc.fieldSync.syncOfflineRecord(defEngCtx, {
      versionId: 'VER-100-V1',
      idempotencyKey: '33333333-3333-4333-8333-333333333333',
      findings: 'Drydock hull check OK.',
      clientSignatureHash: 'SIG-DEF-1',
    });
    const defReport = svc.fieldSync.generateAuditEvidenceReport(
      defEngCtx,
      defSync.receipt.inspectionId
    );
    const extSec = defReport.procedureSnapshot.sections.find((s) => s.sectionId === 'SEC-100-V1-3');
    assert.equal(extSec.redacted, true);
  });

  it('BR10: Enforces k >= 5 privacy suppression and >= 70% reuse rate calculation', () => {
    const dirCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-011' };

    const emea = svc.telemetryPrivacy.getRegionalKPIs(dirCtx, 'EMEA', 5);
    assert.equal(emea.suppressed, false);
    assert.equal(emea.cohortSize, 7);
    assert.equal(emea.metrics.procedureReuseRatePct, 100);

    const apac = svc.telemetryPrivacy.getRegionalKPIs(dirCtx, 'APAC', 5);
    assert.equal(apac.suppressed, true);
    assert.equal(apac.cohortSize, 3);
    assert.equal(apac.metrics, null);

    assert.throws(
      () => svc.telemetryPrivacy.getRegionalKPIs(dirCtx, 'EMEA', 3),
      (err) => err.statusCode === 400 && err.code === 'BR10_INVALID_COHORT_THRESHOLD'
    );
  });

  it('DB Integrity: Enforces foreign keys and rolls back failed transactions cleanly', () => {
    assert.throws(() => {
      db.transaction(() => {
        db.run(
          'INSERT INTO procedure_versions (versionId, procedureId, parentVersionId, region, versionNumber, contentHash, status, authorId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          ['VER-BAD', 'NON-EXISTENT-PROC', null, 'GLOBAL', 1, 'abc', 'DRAFT', 'USR-002', '2026-12-22T00:00:00Z']
        );
      });
    });
    assert.equal(db.inTransaction, false);
    const row = db.get('SELECT * FROM procedure_versions WHERE versionId = ?', ['VER-BAD']);
    assert.equal(row, undefined);
  });

  it('Security: Blocks supervisor identity spoofing and unauthorized context manipulation', () => {
    const engCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-001' };
    const supCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-009' };
    const pmCtx = { projectId: 'PRJ-THAMES-01', globalUserId: 'USR-008' };

    // 1. Field Engineer cannot claim supervisor approval by supplying supervisorId alone
    assert.throws(
      () =>
        svc.fieldSync.syncOfflineRecord(engCtx, {
          versionId: 'VER-100-V1',
          idempotencyKey: '44444444-4444-4444-8444-444444444444',
          findings: 'Attempted unauthenticated exception.',
          clientSignatureHash: 'SIG-CLI-1',
          exception: {
            supervisorId: 'USR-009',
            rationale: 'Unverified tidal override',
          },
        }),
      (err) => err.statusCode === 403 && err.code === 'RBAC_SUPERVISOR_AUTH_REQUIRED'
    );

    // 2. Field Engineer cannot forge supervisorSignature
    assert.throws(
      () =>
        svc.fieldSync.syncOfflineRecord(engCtx, {
          versionId: 'VER-100-V1',
          idempotencyKey: '55555555-5555-4555-8555-555555555555',
          findings: 'Attempted forged signature.',
          clientSignatureHash: 'SIG-CLI-2',
          exception: {
            supervisorId: 'USR-009',
            rationale: 'Forged override',
            supervisorSignature: 'forged-hex-signature',
          },
        }),
      (err) => err.statusCode === 403 && err.code === 'RBAC_SUPERVISOR_AUTH_REQUIRED'
    );

    // 3. Non-Supervisor cannot issue a Supervisor auth token
    assert.throws(
      () => svc.fieldSync.issueSupervisorAuthToken(pmCtx, { rationale: 'Not a supervisor' }),
      (err) => err.statusCode === 403 && err.code === 'RBAC_FORBIDDEN'
    );

    // 4. Independently authenticated Supervisor issues HMAC token -> Field Engineer syncs validly
    const authToken = svc.fieldSync.issueSupervisorAuthToken(supCtx, {
      rationale: 'Authorized 48h tidal window override',
    });
    const synced = svc.fieldSync.syncOfflineRecord(engCtx, {
      versionId: 'VER-100-V1',
      idempotencyKey: '66666666-6666-4666-8666-666666666666',
      findings: 'Weld scan with authorized exception.',
      clientSignatureHash: 'SIG-CLI-3',
      exception: authToken,
    });
    assert.equal(synced.status, 'COMMITTED');
    assert.equal(synced.receipt.exceptions.length, 1);
    assert.equal(synced.receipt.exceptions[0].supervisorId, 'USR-009');

    // 5. Engineer spoofing in syncOfflineRecord is blocked
    assert.throws(
      () =>
        svc.fieldSync.syncOfflineRecord(engCtx, {
          versionId: 'VER-100-V1',
          idempotencyKey: '77777777-7777-4777-8777-777777777777',
          engineerId: 'USR-014',
          findings: 'Spoofed engineerId.',
          clientSignatureHash: 'SIG-CLI-4',
        }),
      (err) => err.statusCode === 403 && err.code === 'BR9_ENGINEER_MISMATCH'
    );

    // 6. Supervisor spoofing in grantFieldException is blocked
    assert.throws(
      () =>
        svc.fieldSync.grantFieldException(
          supCtx,
          synced.receipt.inspectionId,
          'USR-001',
          'Spoofed supervisorId'
        ),
      (err) => err.statusCode === 403 && err.code === 'RBAC_SUPERVISOR_MISMATCH'
    );
  });
});
