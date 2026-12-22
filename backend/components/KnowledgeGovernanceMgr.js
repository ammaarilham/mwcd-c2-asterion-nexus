import { v4 as uuidv4 } from 'uuid';
import { IPStatus, OrgType, VersionStatus } from '../domain/enums.js';
import {
  Procedure,
  ProcedureSection,
  ProcedureVersion,
  ReviewSignOff,
} from '../domain/coreTypes.js';
import { computeContentHash } from '../database/seed.js';
import { DomainError } from './EnterpriseIntegrationAdapter.js';

/**
 * <<BusinessComponent>> KnowledgeGovernanceMgr
 * Implements IKnowledgeGovernance (BR3-BR6).
 * Requires IIdentityAccess.
 */
export class KnowledgeGovernanceMgr {
  constructor(db, identityAccess) {
    this.db = db;
    this.identityAccess = identityAccess;
  }

  _hydrateVersion(versionRow) {
    if (!versionRow) return null;
    const sectionRows = this.db.all(
      'SELECT * FROM procedure_sections WHERE versionId = ? ORDER BY rowid ASC',
      [versionRow.versionId]
    );
    const signOffRows = this.db.all(
      'SELECT * FROM review_sign_offs WHERE versionId = ? ORDER BY reviewedAt ASC',
      [versionRow.versionId]
    );
    const version = new ProcedureVersion({
      ...versionRow,
      sections: sectionRows.map((s) => new ProcedureSection(s)),
    });
    version.signOffs = signOffRows.map((r) => new ReviewSignOff(r));
    return version;
  }

  /**
   * Discover procedures & versions under validated ProjectContext (BR2).
   */
  discoverProcedures(rawCtx, query = '') {
    const ctx = this.identityAccess.validateContext(rawCtx);
    const user = this.identityAccess.resolveGlobalUser(ctx.globalUserId);
    const org = this.db.get('SELECT * FROM organizations WHERE orgId = ?', [user.orgId]);
    const project = this.db.get('SELECT * FROM projects WHERE projectId = ?', [ctx.projectId]);

    const q = `%${(query || '').trim()}%`;
    const procRows = this.db.all(
      'SELECT * FROM procedures WHERE canonicalTitle LIKE ? OR domain LIKE ? OR procedureId LIKE ?',
      [q, q, q]
    );

    return procRows.map((p) => {
      const proc = new Procedure(p);
      const versionRows = this.db.all(
        'SELECT * FROM procedure_versions WHERE procedureId = ? ORDER BY versionNumber ASC',
        [proc.procedureId]
      );
      const versions = versionRows
        .map((v) => this._hydrateVersion(v))
        .map((v) => {
          // BR2/BR5: Single-site appendices are scoped to their allowedProjectId;
          // External Partners on restricted projects also cannot view other sites' appendices.
          v.sections = v.sections.filter((s) => {
            if (s.isSingleSiteAppendix && s.allowedProjectId && s.allowedProjectId !== ctx.projectId) {
              return false;
            }
            if (org?.orgType === OrgType.EXTERNAL_PARTNER && project?.isRestricted && s.isSingleSiteAppendix) {
              return s.allowedProjectId === ctx.projectId;
            }
            return true;
          });
          return v;
        });
      return { ...proc, versions };
    });
  }

  /**
   * BR3: Submit a new DRAFT revision (v+1) from a procedure or existing version.
   * Published versions are strictly immutable; modifications always create a new DRAFT.
   */
  submitRevision(rawCtx, rev) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(
      ctx,
      ['Author', 'Regional Engineering Lead', 'Knowledge Steward'],
      'submit a procedure revision'
    );
    const { procedureId, sections, region = 'GLOBAL', parentVersionId = null } = rev;

    const proc = this.db.get('SELECT * FROM procedures WHERE procedureId = ?', [procedureId]);
    if (!proc) {
      throw new DomainError(`Procedure '${procedureId}' not found.`, 404, 'PROC_NOT_FOUND');
    }

    if (!Array.isArray(sections) || sections.length === 0) {
      throw new DomainError('Revision must contain at least one ProcedureSection.', 400, 'EMPTY_SECTIONS');
    }

    // BR6: Block reuse of WITHDRAWN partner IP in new revisions
    for (const s of sections) {
      if (s.sourceSectionId) {
        const src = this.db.get('SELECT * FROM procedure_sections WHERE sectionId = ?', [
          s.sourceSectionId,
        ]);
        if (src && src.ipStatus === IPStatus.WITHDRAWN) {
          throw new DomainError(
            `BR6 IP Withdrawal: Section '${src.heading}' has WITHDRAWN partner IP and cannot be reused in new revisions.`,
            403,
            'BR6_IP_WITHDRAWN'
          );
        }
        // BR5: Block copying single-site appendix to another project
        if (src && src.isSingleSiteAppendix && src.allowedProjectId !== ctx.projectId) {
          throw new DomainError(
            `BR5 Single-Site Appendix: Section '${src.heading}' is restricted to project '${src.allowedProjectId}' and cannot be reused.`,
            403,
            'BR5_SINGLE_SITE_APPENDIX'
          );
        }
      }
    }

    const maxVer = this.db.get(
      'SELECT MAX(versionNumber) as maxNum FROM procedure_versions WHERE procedureId = ? AND region = ?',
      [procedureId, region]
    );
    const nextVersionNumber = (maxVer?.maxNum || 0) + 1;
    const versionId = `VER-${procedureId.replace('PROC-', '')}-${region}-V${nextVersionNumber}-${uuidv4().slice(0, 4).toUpperCase()}`;

    const normalizedSections = sections.map((s) => ({
      sectionId: `SEC-${uuidv4().slice(0, 8).toUpperCase()}`,
      versionId,
      heading: s.heading,
      content: s.content,
      ownerOrgId: s.ownerOrgId || 'ORG-ASTERION',
      ipStatus: IPStatus.ACTIVE,
      isSingleSiteAppendix: s.isSingleSiteAppendix ? 1 : 0,
      allowedProjectId: s.isSingleSiteAppendix ? s.allowedProjectId || ctx.projectId : null,
    }));

    const contentHash = computeContentHash(normalizedSections);
    const now = new Date().toISOString();

    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO procedure_versions (versionId, procedureId, parentVersionId, region, versionNumber, contentHash, status, authorId, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          versionId,
          procedureId,
          parentVersionId,
          region,
          nextVersionNumber,
          contentHash,
          VersionStatus.DRAFT,
          ctx.globalUserId,
          now,
        ]
      );
      for (const s of normalizedSections) {
        this.db.run(
          `INSERT INTO procedure_sections (sectionId, versionId, heading, content, ownerOrgId, ipStatus, isSingleSiteAppendix, allowedProjectId)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            s.sectionId,
            s.versionId,
            s.heading,
            s.content,
            s.ownerOrgId,
            s.ipStatus,
            s.isSingleSiteAppendix,
            s.allowedProjectId,
          ]
        );
      }
    });

    return this._hydrateVersion(
      this.db.get('SELECT * FROM procedure_versions WHERE versionId = ?', [versionId])
    );
  }

  /**
   * BR4: Reviewer approves a version's contentHash.
   * Derives reviewer identity strictly from server-validated ctx.globalUserId.
   * Blocks self-approval (reviewer === authorId) and duplicate approvals.
   */
  approveHash(rawCtx, versionId, reviewerId, hash) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(ctx, ['Reviewer'], 'approve a procedure version hash');

    if (reviewerId && reviewerId !== ctx.globalUserId) {
      throw new DomainError(
        `BR4 Identity Integrity: Provided reviewerId '${reviewerId}' does not match authenticated context '${ctx.globalUserId}'.`,
        403,
        'BR4_REVIEWER_MISMATCH'
      );
    }
    const effectiveReviewerId = ctx.globalUserId;

    const version = this.db.get('SELECT * FROM procedure_versions WHERE versionId = ?', [versionId]);
    if (!version) {
      throw new DomainError(`ProcedureVersion '${versionId}' not found.`, 404, 'VERSION_NOT_FOUND');
    }

    if (version.status === VersionStatus.PUBLISHED) {
      throw new DomainError(
        `BR3 Immutable Version: Version '${versionId}' is already PUBLISHED and cannot be modified.`,
        409,
        'BR3_ALREADY_PUBLISHED'
      );
    }

    // BR4: Conflict of interest check
    if (effectiveReviewerId === version.authorId) {
      throw new DomainError(
        `BR4 Conflict of Interest: Author (${version.authorId}) is blocked from approving their own ProcedureVersion.`,
        403,
        'BR4_SELF_APPROVAL_BLOCKED'
      );
    }

    const expectedHash = hash || version.contentHash;
    if (expectedHash !== version.contentHash) {
      throw new DomainError(
        `BR4 Hash Mismatch: Submitted hash does not match current ProcedureVersion contentHash.`,
        409,
        'BR4_HASH_MISMATCH'
      );
    }

    const existing = this.db.get(
      'SELECT * FROM review_sign_offs WHERE versionId = ? AND reviewerId = ?',
      [versionId, effectiveReviewerId]
    );
    if (existing) {
      throw new DomainError(
        `BR4 Duplicate Approval: Reviewer '${effectiveReviewerId}' has already signed off on '${versionId}'.`,
        409,
        'BR4_DUPLICATE_APPROVAL'
      );
    }

    const signOffId = `SIG-${uuidv4().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();

    this.db.transaction(() => {
      this.db.run(
        'INSERT INTO review_sign_offs (signOffId, versionId, reviewerId, approvedHash, reviewedAt) VALUES (?, ?, ?, ?, ?)',
        [signOffId, versionId, effectiveReviewerId, expectedHash, now]
      );
      if (version.status === VersionStatus.DRAFT) {
        this.db.run('UPDATE procedure_versions SET status = ? WHERE versionId = ?', [
          VersionStatus.UNDER_REVIEW,
          versionId,
        ]);
      }
    });

    return this._hydrateVersion(
      this.db.get('SELECT * FROM procedure_versions WHERE versionId = ?', [versionId])
    );
  }

  /**
   * BR3 & BR4: Publish a ProcedureVersion.
   * Requires >= 2 independent reviewers (reviewer1 !== reviewer2) whose approvedHash
   * matches current contentHash.
   */
  publishVersion(rawCtx, versionId) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(ctx, ['Knowledge Steward'], 'publish a procedure version');
    const version = this.db.get('SELECT * FROM procedure_versions WHERE versionId = ?', [versionId]);
    if (!version) {
      throw new DomainError(`ProcedureVersion '${versionId}' not found.`, 404, 'VERSION_NOT_FOUND');
    }

    if (version.status === VersionStatus.PUBLISHED) {
      throw new DomainError(
        `BR3 Immutable Version: '${versionId}' is already PUBLISHED.`,
        409,
        'BR3_ALREADY_PUBLISHED'
      );
    }

    const signOffs = this.db.all('SELECT * FROM review_sign_offs WHERE versionId = ?', [versionId]);
    const validMatchingSignOffs = signOffs.filter(
      (s) => s.approvedHash === version.contentHash && s.reviewerId !== version.authorId
    );
    const distinctReviewers = new Set(validMatchingSignOffs.map((s) => s.reviewerId));

    if (distinctReviewers.size < 2) {
      throw new DomainError(
        `BR4 Dual Review Required: Publishing requires at least 2 independent reviewers with matching contentHash (${distinctReviewers.size}/2 completed).`,
        409,
        'BR4_DUAL_REVIEW_REQUIRED'
      );
    }

    this.db.transaction(() => {
      // Mark prior PUBLISHED versions in same procedure+region as SUPERSEDED
      this.db.run(
        `UPDATE procedure_versions SET status = ? WHERE procedureId = ? AND region = ? AND status = ? AND versionId != ?`,
        [VersionStatus.SUPERSEDED, version.procedureId, version.region, VersionStatus.PUBLISHED, versionId]
      );
      this.db.run('UPDATE procedure_versions SET status = ? WHERE versionId = ?', [
        VersionStatus.PUBLISHED,
        versionId,
      ]);
    });

    return {
      publishedBy: ctx.globalUserId,
      version: this._hydrateVersion(
        this.db.get('SELECT * FROM procedure_versions WHERE versionId = ?', [versionId])
      ),
    };
  }

  /**
   * BR5: Create a regional variant linked via parentVersionId to an APPROVED/PUBLISHED global baseline.
   * Blocks copying any section with isSingleSiteAppendix = true.
   */
  createRegionalVariant(rawCtx, parentVersionId, region, adaptedSections) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(
      ctx,
      ['Regional Engineering Lead', 'Knowledge Steward'],
      'create a regional procedure variant'
    );
    const parent = this._hydrateVersion(
      this.db.get('SELECT * FROM procedure_versions WHERE versionId = ?', [parentVersionId])
    );

    if (!parent) {
      throw new DomainError(`Parent version '${parentVersionId}' not found.`, 404, 'VERSION_NOT_FOUND');
    }

    if (![VersionStatus.APPROVED, VersionStatus.PUBLISHED].includes(parent.status)) {
      throw new DomainError(
        'BR5 Regional Variant: Parent baseline must be APPROVED or PUBLISHED.',
        409,
        'BR5_PARENT_NOT_PUBLISHED'
      );
    }

    // Check if caller attempted to copy a single-site appendix
    const sectionsToUse =
      Array.isArray(adaptedSections) && adaptedSections.length > 0
        ? adaptedSections
        : parent.sections.filter((s) => !s.isSingleSiteAppendix);

    for (const s of sectionsToUse) {
      if (s.isSingleSiteAppendix) {
        throw new DomainError(
          `BR5 Single-Site Appendix: Section '${s.heading}' is a single-site appendix and cannot be copied into a regional variant.`,
          403,
          'BR5_SINGLE_SITE_APPENDIX'
        );
      }
      if (s.ipStatus === IPStatus.WITHDRAWN) {
        throw new DomainError(
          `BR6 IP Withdrawal: Section '${s.heading}' has WITHDRAWN partner IP and cannot be included in a new variant.`,
          403,
          'BR6_IP_WITHDRAWN'
        );
      }
    }

    return this.submitRevision(ctx, {
      procedureId: parent.procedureId,
      region: region || 'EMEA',
      parentVersionId: parent.versionId,
      sections: sectionsToUse,
    });
  }

  /**
   * BR6: Withdraw Partner IP on a section.
   * Marks ipStatus = 'WITHDRAWN' so future templates block reuse,
   * while preserving existing PUBLISHED historical snapshots & InspectionRecords.
   */
  withdrawPartnerIP(rawCtx, sectionId, orgId) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(
      ctx,
      ['External Partner', 'Knowledge Steward'],
      'withdraw partner IP'
    );
    const caller = this.identityAccess.resolveGlobalUser(ctx.globalUserId);
    const section = this.db.get('SELECT * FROM procedure_sections WHERE sectionId = ?', [sectionId]);
    if (!section) {
      throw new DomainError(`ProcedureSection '${sectionId}' not found.`, 404, 'SECTION_NOT_FOUND');
    }

    if (ctx.role === 'External Partner' && caller.orgId !== section.ownerOrgId) {
      throw new DomainError(
        `BR6 IP Withdrawal: External Partner '${caller.orgId}' does not own section '${sectionId}'.`,
        403,
        'BR6_ORG_MISMATCH'
      );
    }

    if (orgId && section.ownerOrgId !== orgId) {
      throw new DomainError(
        `BR6 IP Withdrawal: Organization '${orgId}' does not own section '${sectionId}'.`,
        403,
        'BR6_ORG_MISMATCH'
      );
    }

    this.db.run('UPDATE procedure_sections SET ipStatus = ? WHERE sectionId = ?', [
      IPStatus.WITHDRAWN,
      sectionId,
    ]);

    return {
      sectionId,
      ipStatus: IPStatus.WITHDRAWN,
      withdrawnBy: ctx.globalUserId,
      historicalSnapshotsPreserved: true,
    };
  }

  /**
   * Verify a version snapshot exists (used by FieldSyncMgr BR9).
   * Allows historical PUBLISHED/SUPERSEDED snapshots even if a section was later WITHDRAWN (BR6).
   */
  verifyVersionSnapshot(versionId) {
    const version = this._hydrateVersion(
      this.db.get('SELECT * FROM procedure_versions WHERE versionId = ?', [versionId])
    );
    if (!version) {
      throw new DomainError(`ProcedureVersion snapshot '${versionId}' not found.`, 404, 'VERSION_NOT_FOUND');
    }
    return version;
  }
}
