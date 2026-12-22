import { DomainError } from './EnterpriseIntegrationAdapter.js';

/**
 * <<BusinessComponent>> TelemetryPrivacyMgr
 * Implements ITelemetryPrivacy (BR10, UC12).
 * Requires IIdentityAccess and IKnowledgeGovernance.
 */
export class TelemetryPrivacyMgr {
  constructor(db, identityAccess, knowledgeGovernance) {
    this.db = db;
    this.identityAccess = identityAccess;
    this.knowledgeGovernance = knowledgeGovernance;
  }

  /**
   * BR10: Privacy-Safe Regional KPIs & Reuse Attribution.
   * - Enforces minimumCohort >= 5 (k >= 5).
   * - If region's active cohort count < 5, suppresses granular breakdown metrics.
   * - Counts a regional variant toward Procedure Reuse Rate KPI only if retained
   *   section linkage to its parent baseline is >= 70%.
   */
  getRegionalKPIs(rawCtx, region = 'EMEA', minimumCohort = 5) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(
      ctx,
      ['Regional Director', 'Knowledge Steward', 'Project Manager'],
      'view regional KPI telemetry'
    );

    const minCohortNum = Number(minimumCohort);
    if (!Number.isInteger(minCohortNum) || minCohortNum < 5) {
      throw new DomainError(
        'BR10 Privacy Threshold: minimumCohort must be an integer >= 5 (k >= 5).',
        400,
        'BR10_INVALID_COHORT_THRESHOLD'
      );
    }
    const effectiveMinCohort = minCohortNum;

    // Count distinct active engineers with inspection records in this region
    const cohortRows = this.db.all(
      `SELECT DISTINCT ir.engineerId
       FROM inspection_records ir
       JOIN projects p ON ir.projectId = p.projectId
       WHERE p.region = ?`,
      [region]
    );
    const cohortSize = cohortRows.length;

    if (cohortSize < effectiveMinCohort) {
      return {
        region,
        minimumCohort: effectiveMinCohort,
        cohortSize,
        suppressed: true,
        reason: `Cohort size k = ${cohortSize} < ${effectiveMinCohort}; granular metrics suppressed to prevent activity inference.`,
        metrics: null,
      };
    }

    // Compute total inspections & compliance alerts in region
    const inspRows = this.db.all(
      `SELECT ir.*
       FROM inspection_records ir
       JOIN projects p ON ir.projectId = p.projectId
       WHERE p.region = ?`,
      [region]
    );
    const totalInspections = inspRows.length;
    const complianceAlerts = inspRows.filter((r) => Boolean(r.complianceAlert)).length;

    // Compute Procedure Reuse Rate KPI (>= 70% retained section linkage to parent baseline)
    const regionalVariants = this.db.all(
      `SELECT * FROM procedure_versions WHERE region = ? AND parentVersionId IS NOT NULL`,
      [region]
    );

    let qualifyingReuseCount = 0;
    const variantBreakdown = regionalVariants.map((variant) => {
      const parentSections = this.db.all(
        'SELECT heading FROM procedure_sections WHERE versionId = ? AND isSingleSiteAppendix = 0',
        [variant.parentVersionId]
      );
      const childSections = this.db.all(
        'SELECT heading FROM procedure_sections WHERE versionId = ?',
        [variant.versionId]
      );
      const parentHeadings = new Set(parentSections.map((s) => s.heading));
      const retainedCount = childSections.filter((s) => parentHeadings.has(s.heading)).length;
      const retentionPct =
        parentHeadings.size > 0 ? Math.round((retainedCount / parentHeadings.size) * 100) : 0;
      const qualifies = retentionPct >= 70;
      if (qualifies) qualifyingReuseCount += 1;
      return {
        versionId: variant.versionId,
        parentVersionId: variant.parentVersionId,
        retentionPct,
        qualifiesForReuseKpi: qualifies,
      };
    });

    const reuseRatePct =
      regionalVariants.length > 0
        ? Math.round((qualifyingReuseCount / regionalVariants.length) * 100)
        : 0;

    return {
      region,
      minimumCohort: effectiveMinCohort,
      cohortSize,
      suppressed: false,
      reason: null,
      metrics: {
        totalInspections,
        complianceAlerts,
        regionalVariantsCount: regionalVariants.length,
        qualifyingReuseCount,
        procedureReuseRatePct: reuseRatePct,
        variantBreakdown,
      },
    };
  }
}
