import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { OrgType } from '../domain/enums.js';
import {
  ConsolidatedAmendment,
  FieldException,
  InspectionRecord,
} from '../domain/coreTypes.js';
import { DomainError } from './EnterpriseIntegrationAdapter.js';

function resolveAuthSecret() {
  if (process.env.ASTERION_AUTH_SECRET) {
    return process.env.ASTERION_AUTH_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: ASTERION_AUTH_SECRET environment variable must be set in production.');
  }
  // Ephemeral per-process random secret for local dev/test (never a static fallback)
  return crypto.randomBytes(32).toString('hex');
}

const SERVER_AUTH_SECRET = resolveAuthSecret();

/**
 * <<BusinessComponent>> FieldSyncMgr
 * Implements IFieldSync (BR9, UC09-UC11).
 * Requires IIdentityAccess, IKnowledgeGovernance, and IEnterpriseFeeds.
 */
export class FieldSyncMgr {
  constructor(db, identityAccess, knowledgeGovernance, enterpriseFeeds) {
    this.db = db;
    this.identityAccess = identityAccess;
    this.knowledgeGovernance = knowledgeGovernance;
    this.enterpriseFeeds = enterpriseFeeds;
  }

  _signSupervisorAuth({ authId, supervisorId, projectId, rationale, expiresAt }) {
    const payload = `${authId}::${supervisorId}::${projectId}::${rationale}::${expiresAt}`;
    return crypto.createHmac('sha256', SERVER_AUTH_SECRET).update(payload).digest('hex');
  }

  /**
   * Issues an independently authorized Supervisor token for an offline FieldException.
   * Note: HMAC verifies token integrity from this server issuer; in production,
   * the Supervisor's identity must first be established via genuine authentication.
   */
  issueSupervisorAuthToken(rawSupCtx, { rationale, expiresAt }) {
    const supCtx = this.identityAccess.validateContext(rawSupCtx);
    this.identityAccess.requireRole(supCtx, ['Supervisor'], 'authorize a field exception');
    if (!rationale || !rationale.trim()) {
      throw new DomainError('FieldException requires a rationale.', 400, 'MISSING_RATIONALE');
    }
    const cleanRationale = rationale.trim();
    const cleanExpiresAt = expiresAt || new Date(Date.now() + 7 * 86400000).toISOString();
    const expMs = Date.parse(cleanExpiresAt);
    if (Number.isNaN(expMs) || expMs <= Date.now()) {
      throw new DomainError('FieldException expiresAt must be a valid future ISO timestamp.', 400, 'INVALID_EXPIRES_AT');
    }

    const authId = `AUTH-${uuidv4().slice(0, 8).toUpperCase()}`;
    const supervisorSignature = this._signSupervisorAuth({
      authId,
      supervisorId: supCtx.globalUserId,
      projectId: supCtx.projectId,
      rationale: cleanRationale,
      expiresAt: cleanExpiresAt,
    });
    return {
      authId,
      supervisorId: supCtx.globalUserId,
      projectId: supCtx.projectId,
      rationale: cleanRationale,
      expiresAt: cleanExpiresAt,
      supervisorSignature,
    };
  }

  _hydrateInspection(row) {
    if (!row) return null;
    const exceptions = this.db.all(
      'SELECT * FROM field_exceptions WHERE inspectionId = ? ORDER BY expiresAt ASC',
      [row.inspectionId]
    );
    const amendments = this.db.all(
      'SELECT * FROM consolidated_amendments WHERE inspectionId = ? ORDER BY amendedAt ASC',
      [row.inspectionId]
    );
    return {
      ...new InspectionRecord(row),
      exceptions: exceptions.map((e) => new FieldException(e)),
      amendments: amendments.map((a) => new ConsolidatedAmendment(a)),
    };
  }

  listInspections(rawCtx) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    const rows = this.db.all(
      'SELECT * FROM inspection_records WHERE projectId = ? ORDER BY syncedAt DESC',
      [ctx.projectId]
    );
    return rows.map((r) => this._hydrateInspection(r));
  }

  /**
   * BR9: Idempotent offline sync & dual-record reconciliation.
   * - Validates ProjectContext
   * - Verifies ProcedureVersion snapshot (allows historical snapshots even if section WITHDRAWN per BR6)
   * - Verifies clientSignatureHash is present
   * - Checks idempotencyKey: if already committed, returns DUPLICATE_IGNORED without inserting
   * - Persists with isImmutable = true
   * - Reconciles any pending concurrent office notes as ConsolidatedAmendment
   * - Sets complianceAlert = true if engineer/specialist cert was suspended during offline window
   */
  syncOfflineRecord(rawCtx, rec) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(
      ctx,
      ['Field Engineer', 'Specialist', 'Supervisor'],
      'sync an offline field inspection record'
    );
    const {
      versionId,
      idempotencyKey,
      findings,
      clientSignatureHash,
      exception = null,
    } = rec;

    if (rec.engineerId && rec.engineerId !== ctx.globalUserId) {
      throw new DomainError(
        `BR9 Identity Integrity: Provided engineerId '${rec.engineerId}' does not match authenticated context '${ctx.globalUserId}'.`,
        403,
        'BR9_ENGINEER_MISMATCH'
      );
    }
    const engineerId = ctx.globalUserId;

    if (!idempotencyKey) {
      throw new DomainError('BR9 Idempotency: idempotencyKey (UUID) is required.', 400, 'BR9_MISSING_IDEMPOTENCY_KEY');
    }

    // 1. Idempotency check (BR9)
    const existing = this.db.get('SELECT * FROM inspection_records WHERE idempotencyKey = ?', [
      idempotencyKey,
    ]);
    if (existing) {
      return {
        status: 'DUPLICATE_IGNORED',
        existingReceipt: this._hydrateInspection(existing),
      };
    }

    if (!clientSignatureHash || !clientSignatureHash.trim()) {
      throw new DomainError(
        'BR9 Client Sign-Off Required: clientSignatureHash must be present for offline sync.',
        400,
        'BR9_MISSING_SIGNATURE'
      );
    }

    if (!findings || !findings.trim()) {
      throw new DomainError('Inspection findings cannot be empty.', 400, 'EMPTY_FINDINGS');
    }

    // 2. Verify ProcedureVersion snapshot (BR6: historical snapshots allowed even if IP withdrawn)
    this.knowledgeGovernance.verifyVersionSnapshot(versionId);

    // 3. Check if any specialist/engineer certification is suspended during offline window
    let complianceAlert = false;
    const spec = this.db.get('SELECT * FROM specialists WHERE globalUserId = ?', [engineerId]);
    if (spec) {
      const certStatus = this.enterpriseFeeds.verifyCertification(spec.specialistId, new Date().toISOString());
      if (certStatus.anySuspended) {
        complianceAlert = true;
      }
    } else {
      // Also check if any certification in system is suspended for demo visibility when Field Engineer submits
      const anySuspendedCert = this.db.get('SELECT COUNT(*) as cnt FROM certifications WHERE isSuspended = 1');
      if (anySuspendedCert && anySuspendedCert.cnt > 0 && rec.simulateSuspendedCheck) {
        complianceAlert = true;
      }
    }

    const inspectionId = `INSP-${uuidv4().slice(0, 8).toUpperCase()}`;
    const syncedAt = new Date().toISOString();

    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO inspection_records (inspectionId, projectId, versionId, engineerId, idempotencyKey, findings, clientSignatureHash, isImmutable, syncedAt, complianceAlert)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          inspectionId,
          ctx.projectId,
          versionId,
          engineerId,
          idempotencyKey,
          findings.trim(),
          clientSignatureHash.trim(),
          syncedAt,
          complianceAlert ? 1 : 0,
        ]
      );

      // Attach optional Supervisor FieldException captured offline (UC10)
      if (exception && (exception.rationale || exception.supervisorId)) {
        if (!exception.rationale || !exception.rationale.trim()) {
          throw new DomainError('FieldException requires a rationale.', 400, 'MISSING_RATIONALE');
        }
        const cleanRationale = exception.rationale.trim();
        const cleanExpiresAt = exception.expiresAt || new Date(Date.now() + 7 * 86400000).toISOString();
        const expMs = Date.parse(cleanExpiresAt);
        if (Number.isNaN(expMs) || expMs <= Date.now()) {
          throw new DomainError(
            'RBAC Forbidden: Supervisor FieldException authorization has expired.',
            403,
            'RBAC_SUPERVISOR_AUTH_EXPIRED'
          );
        }

        let authorizedSupervisorId;
        let verifiedSignature;
        let authIdToConsume = null;

        if (ctx.role === 'Supervisor' && (!exception.supervisorId || exception.supervisorId === ctx.globalUserId)) {
          // Authenticated Supervisor is submitting directly
          authorizedSupervisorId = ctx.globalUserId;
          authIdToConsume = `AUTH-${uuidv4().slice(0, 8).toUpperCase()}`;
          verifiedSignature = this._signSupervisorAuth({
            authId: authIdToConsume,
            supervisorId: authorizedSupervisorId,
            projectId: ctx.projectId,
            rationale: cleanRationale,
            expiresAt: cleanExpiresAt,
          });
        } else {
          // Non-supervisor (e.g. Field Engineer) cannot self-claim supervisor approval;
          // must supply a valid, unexpired, unconsumed HMAC-signed authorization token.
          if (!exception.authId || !exception.supervisorId || !exception.supervisorSignature) {
            throw new DomainError(
              'RBAC Forbidden: Embedded FieldException requires an independently authorized Supervisor token (authId, supervisorId, supervisorSignature).',
              403,
              'RBAC_SUPERVISOR_AUTH_REQUIRED'
            );
          }

          // Replay prevention: ensure authId has not already been consumed by another inspection
          const alreadyUsed = this.db.get(
            'SELECT authId FROM used_supervisor_auths WHERE authId = ?',
            [exception.authId]
          );
          if (alreadyUsed) {
            throw new DomainError(
              `RBAC Conflict: Supervisor authorization '${exception.authId}' has already been consumed.`,
              409,
              'RBAC_SUPERVISOR_AUTH_REPLAYED'
            );
          }

          const supCtx = this.identityAccess.validateContext({
            projectId: ctx.projectId,
            globalUserId: exception.supervisorId,
          });
          this.identityAccess.requireRole(supCtx, ['Supervisor'], 'authorize a field exception');

          const expectedSig = this._signSupervisorAuth({
            authId: exception.authId,
            supervisorId: supCtx.globalUserId,
            projectId: ctx.projectId,
            rationale: cleanRationale,
            expiresAt: cleanExpiresAt,
          });
          const providedBuf = Buffer.from(String(exception.supervisorSignature), 'utf8');
          const expectedBuf = Buffer.from(expectedSig, 'utf8');
          if (
            providedBuf.length !== expectedBuf.length ||
            !crypto.timingSafeEqual(providedBuf, expectedBuf)
          ) {
            throw new DomainError(
              'RBAC Forbidden: Invalid or forged Supervisor authorization signature on FieldException.',
              403,
              'RBAC_SUPERVISOR_AUTH_REQUIRED'
            );
          }
          authorizedSupervisorId = supCtx.globalUserId;
          verifiedSignature = expectedSig;
          authIdToConsume = exception.authId;
        }

        this.db.run(
          `INSERT INTO field_exceptions (exceptionId, inspectionId, supervisorId, rationale, expiresAt, supervisorSignature)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            `EXC-${uuidv4().slice(0, 6).toUpperCase()}`,
            inspectionId,
            authorizedSupervisorId,
            cleanRationale,
            cleanExpiresAt,
            verifiedSignature,
          ]
        );

        this.db.run(
          'INSERT INTO used_supervisor_auths (authId, inspectionId, usedAt) VALUES (?, ?, ?)',
          [authIdToConsume, inspectionId, syncedAt]
        );
      }

      // BR9 Dual-Record Reconciliation: attach any pending concurrent office notes
      const pendingNotes = this.db.all(
        'SELECT * FROM pending_office_notes WHERE projectId = ? AND versionId = ? AND consumed = 0',
        [ctx.projectId, versionId]
      );
      for (const note of pendingNotes) {
        this.db.run(
          `INSERT INTO consolidated_amendments (amendmentId, inspectionId, authorUserId, revisedFindings, amendedAt)
           VALUES (?, ?, ?, ?, ?)`,
          [
            `AMD-${uuidv4().slice(0, 6).toUpperCase()}`,
            inspectionId,
            note.authorUserId,
            `[Concurrent Office Reconciliation] ${note.noteText}`,
            syncedAt,
          ]
        );
        this.db.run('UPDATE pending_office_notes SET consumed = 1 WHERE noteId = ?', [note.noteId]);
      }
    });

    const created = this.db.get('SELECT * FROM inspection_records WHERE inspectionId = ?', [
      inspectionId,
    ]);
    return {
      status: 'COMMITTED',
      receipt: this._hydrateInspection(created),
    };
  }

  /**
   * BR9: Office staff can never overwrite InspectionRecord.findings.
   * Must append a linked ConsolidatedAmendment record instead.
   */
  attachAmendment(rawCtx, inspectionId, notes) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(
      ctx,
      ['Project Manager', 'Supervisor', 'Regional Engineering Lead', 'Knowledge Steward', 'Author'],
      'attach a consolidated amendment'
    );
    const insp = this.db.get('SELECT * FROM inspection_records WHERE inspectionId = ?', [
      inspectionId,
    ]);
    if (!insp) {
      throw new DomainError(`InspectionRecord '${inspectionId}' not found.`, 404, 'INSPECTION_NOT_FOUND');
    }
    if (insp.projectId !== ctx.projectId) {
      throw new DomainError(
        `BR2 Tenant Isolation: InspectionRecord '${inspectionId}' belongs to project '${insp.projectId}', not '${ctx.projectId}'.`,
        403,
        'BR2_CROSS_TENANT_ACCESS_DENIED'
      );
    }
    if (!notes || !notes.trim()) {
      throw new DomainError('Amendment notes cannot be empty.', 400, 'EMPTY_AMENDMENT');
    }

    const amendment = new ConsolidatedAmendment({
      amendmentId: `AMD-${uuidv4().slice(0, 8).toUpperCase()}`,
      inspectionId,
      authorUserId: ctx.globalUserId,
      revisedFindings: notes.trim(),
      amendedAt: new Date().toISOString(),
    });

    this.db.run(
      `INSERT INTO consolidated_amendments (amendmentId, inspectionId, authorUserId, revisedFindings, amendedAt)
       VALUES (?, ?, ?, ?, ?)`,
      [
        amendment.amendmentId,
        amendment.inspectionId,
        amendment.authorUserId,
        amendment.revisedFindings,
        amendment.amendedAt,
      ]
    );

    return amendment;
  }

  /**
   * UC10: Grant a time-bounded Supervisor FieldException on an inspection.
   */
  grantFieldException(rawCtx, inspectionId, supervisorId, rationale, expiresAt) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(ctx, ['Supervisor'], 'grant a field exception');
    const insp = this.db.get('SELECT * FROM inspection_records WHERE inspectionId = ?', [
      inspectionId,
    ]);
    if (!insp) {
      throw new DomainError(`InspectionRecord '${inspectionId}' not found.`, 404, 'INSPECTION_NOT_FOUND');
    }
    if (insp.projectId !== ctx.projectId) {
      throw new DomainError(
        `BR2 Tenant Isolation: InspectionRecord '${inspectionId}' belongs to project '${insp.projectId}', not '${ctx.projectId}'.`,
        403,
        'BR2_CROSS_TENANT_ACCESS_DENIED'
      );
    }
    if (!rationale || !rationale.trim()) {
      throw new DomainError('FieldException requires a rationale.', 400, 'MISSING_RATIONALE');
    }
    if (supervisorId && supervisorId !== ctx.globalUserId) {
      throw new DomainError(
        `Identity Integrity: Provided supervisorId '${supervisorId}' does not match authenticated context '${ctx.globalUserId}'.`,
        403,
        'RBAC_SUPERVISOR_MISMATCH'
      );
    }

    const effSupervisor = ctx.globalUserId;
    const exception = new FieldException({
      exceptionId: `EXC-${uuidv4().slice(0, 8).toUpperCase()}`,
      inspectionId,
      supervisorId: effSupervisor,
      rationale: rationale.trim(),
      expiresAt: expiresAt || new Date(Date.now() + 7 * 86400000).toISOString(),
      supervisorSignature: `SUP-SIG-${effSupervisor}-${Date.now().toString(36).toUpperCase()}`,
    });

    this.db.run(
      `INSERT INTO field_exceptions (exceptionId, inspectionId, supervisorId, rationale, expiresAt, supervisorSignature)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        exception.exceptionId,
        exception.inspectionId,
        exception.supervisorId,
        exception.rationale,
        exception.expiresAt,
        exception.supervisorSignature,
      ]
    );

    return exception;
  }

  /**
   * UC11: Generate Audit Evidence Report.
   * Compiles procedure snapshot, section IP statuses, supervisor FieldException log,
   * specialist qualification status, ClientSignedRecord, and ConsolidatedAmendments.
   * If project.isRestricted === true, redacts unapproved external partner metadata (UC11 Exc 2a).
   */
  generateAuditEvidenceReport(rawCtx, inspectionId) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    const inspRow = this.db.get('SELECT * FROM inspection_records WHERE inspectionId = ?', [
      inspectionId,
    ]);
    if (!inspRow) {
      throw new DomainError(`InspectionRecord '${inspectionId}' not found.`, 404, 'INSPECTION_NOT_FOUND');
    }
    if (inspRow.projectId !== ctx.projectId) {
      throw new DomainError(
        `BR2 Tenant Isolation: InspectionRecord '${inspectionId}' belongs to project '${inspRow.projectId}', not '${ctx.projectId}'.`,
        403,
        'BR2_CROSS_TENANT_ACCESS_DENIED'
      );
    }

    const project = this.db.get('SELECT * FROM projects WHERE projectId = ?', [inspRow.projectId]);
    const isRestricted = Boolean(project?.isRestricted);

    const inspection = this._hydrateInspection(inspRow);
    const version = this.knowledgeGovernance.verifyVersionSnapshot(inspRow.versionId);

    // Check which sections are owned by external partners
    const orgs = this.db.all('SELECT * FROM organizations');
    const orgMap = Object.fromEntries(orgs.map((o) => [o.orgId, o]));

    const sectionSnapshot = version.sections.map((s) => {
      const ownerOrg = orgMap[s.ownerOrgId];
      const isExternal = ownerOrg?.orgType === OrgType.EXTERNAL_PARTNER;
      if (isRestricted && isExternal) {
        return {
          sectionId: s.sectionId,
          heading: s.heading,
          ipStatus: s.ipStatus,
          ownerOrgId: '[REDACTED_RESTRICTED_PROJECT]',
          ownerOrgName: '[REDACTED EXTERNAL PARTNER]',
          content: '[REDACTED — UC11 Exc 2a: Unapproved external partner metadata redacted on restricted project]',
          redacted: true,
        };
      }
      return {
        sectionId: s.sectionId,
        heading: s.heading,
        ipStatus: s.ipStatus,
        ownerOrgId: s.ownerOrgId,
        ownerOrgName: ownerOrg?.name || s.ownerOrgId,
        content: s.content,
        redacted: false,
      };
    });

    // Engineer HR & Cert qualification snapshot
    const engineer = this.identityAccess.resolveGlobalUser(inspRow.engineerId);
    const hrStatus = this.enterpriseFeeds.fetchHRStatus(engineer.globalUserId);

    return {
      reportId: `AUD-${inspRow.inspectionId}`,
      generatedAt: new Date().toISOString(),
      generatedBy: ctx.globalUserId,
      project: {
        projectId: project.projectId,
        title: project.title,
        region: project.region,
        isRestricted,
      },
      clientSignedRecord: {
        inspectionId: inspection.inspectionId,
        idempotencyKey: inspection.idempotencyKey,
        findings: inspection.findings,
        clientSignatureHash: inspection.clientSignatureHash,
        isImmutable: inspection.isImmutable,
        syncedAt: inspection.syncedAt,
        complianceAlert: inspection.complianceAlert,
      },
      procedureSnapshot: {
        versionId: version.versionId,
        procedureId: version.procedureId,
        versionNumber: version.versionNumber,
        region: version.region,
        status: version.status,
        contentHash: version.contentHash,
        sections: sectionSnapshot,
      },
      qualificationStatus: {
        engineerId: engineer.globalUserId,
        fullName: engineer.fullName,
        hrEmploymentStatus: hrStatus.employmentStatus,
        complianceAlert: inspection.complianceAlert,
      },
      fieldExceptions: inspection.exceptions,
      consolidatedAmendments: inspection.amendments,
    };
  }
}
