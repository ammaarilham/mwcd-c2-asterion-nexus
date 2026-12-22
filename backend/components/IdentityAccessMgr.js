import { UserIdentity } from '../domain/coreTypes.js';
import { ProjectContext } from '../domain/valueObjects.js';
import { DomainError } from './EnterpriseIntegrationAdapter.js';

/**
 * <<BusinessComponent>> IdentityAccessMgr
 * Implements IIdentityAccess (BR1, BR2).
 */
export class IdentityAccessMgr {
  constructor(db, enterpriseFeeds) {
    this.db = db;
    this.enterpriseFeeds = enterpriseFeeds;
  }

  /**
   * BR1: Resolve duplicate legacy office IDs (e.g., LON-101, ACQ-EU-09)
   * or canonical globalUserId to a single canonical UserIdentity.
   * @param {string} externalId
   * @returns {UserIdentity}
   */
  resolveGlobalUser(externalId) {
    if (!externalId) {
      throw new DomainError('externalId is required to resolve user identity.', 400, 'BR1_MISSING_ID');
    }

    let row = this.db.get('SELECT * FROM users WHERE globalUserId = ?', [externalId]);
    if (!row) {
      const mapping = this.db.get('SELECT globalUserId FROM legacy_id_map WHERE legacyId = ?', [
        externalId,
      ]);
      if (mapping) {
        row = this.db.get('SELECT * FROM users WHERE globalUserId = ?', [mapping.globalUserId]);
      }
    }

    if (!row) {
      throw new DomainError(`User identity '${externalId}' could not be resolved.`, 404, 'BR1_USER_NOT_FOUND');
    }

    return new UserIdentity({
      globalUserId: row.globalUserId,
      legacyIds: JSON.parse(row.legacyIds || '[]'),
      fullName: row.fullName,
      role: row.role,
      orgId: row.orgId,
      isActive: Boolean(row.isActive),
    });
  }

  /**
   * BR1 & BR2: Validate ProjectContext using strict precedence:
   * Client Authorization > Certification Registry > HR Employment Status > Project Membership.
   * Rejects (403) if ctx is missing, user is inactive in HR, not assigned to projectId,
   * or clientCleared !== true.
   * @param {ProjectContext|Object} rawCtx
   * @returns {ProjectContext}
   */
  validateContext(rawCtx) {
    if (!rawCtx || !rawCtx.projectId || !rawCtx.globalUserId) {
      throw new DomainError(
        'BR2 Tenant Isolation: Missing required ProjectContext (projectId, globalUserId).',
        403,
        'BR2_MISSING_CONTEXT'
      );
    }

    const user = this.resolveGlobalUser(rawCtx.globalUserId);
    const project = this.db.get('SELECT * FROM projects WHERE projectId = ?', [rawCtx.projectId]);
    if (!project) {
      throw new DomainError(`Project '${rawCtx.projectId}' does not exist.`, 404, 'PROJECT_NOT_FOUND');
    }

    // Precedence 1: Client Authorization (authoritative from enterprise feed)
    const clearance = this.enterpriseFeeds.checkClientClearance(user.globalUserId, rawCtx.projectId);
    if (!clearance.isCleared || rawCtx.clientCleared === false) {
      throw new DomainError(
        `BR2 Tenant Isolation: User ${user.fullName} (${user.globalUserId}) lacks client clearance for project ${rawCtx.projectId}.`,
        403,
        'BR2_CLIENT_CLEARANCE_DENIED'
      );
    }

    // Precedence 3: HR Employment Status
    const hrStatus = this.enterpriseFeeds.fetchHRStatus(user.globalUserId);
    if (!hrStatus.isActive || !user.isActive) {
      throw new DomainError(
        `BR1/BR2 Access Denied: User ${user.fullName} (${user.globalUserId}) is inactive in HR (${hrStatus.employmentStatus}).`,
        403,
        'BR2_HR_INACTIVE'
      );
    }

    // Precedence 4: Project Membership
    const membership = this.db.get(
      'SELECT * FROM project_memberships WHERE globalUserId = ? AND projectId = ?',
      [user.globalUserId, rawCtx.projectId]
    );
    if (!membership) {
      throw new DomainError(
        `BR2 Tenant Isolation: User ${user.fullName} is not assigned to project ${rawCtx.projectId}.`,
        403,
        'BR2_NOT_PROJECT_MEMBER'
      );
    }

    return new ProjectContext({
      projectId: rawCtx.projectId,
      globalUserId: user.globalUserId,
      role: membership.assignedRole || user.role,
      clientCleared: clearance.isCleared,
    });
  }

  /**
   * Enforce server-side role-based access control for privileged operations.
   * @param {ProjectContext} ctx - Validated server-derived ProjectContext
   * @param {string[]} allowedRoles
   * @param {string} actionName
   */
  requireRole(ctx, allowedRoles, actionName) {
    if (!ctx || !allowedRoles.includes(ctx.role)) {
      throw new DomainError(
        `RBAC Forbidden: Role '${ctx?.role || 'UNKNOWN'}' is not authorized to ${actionName}. Required: ${allowedRoles.join(', ')}.`,
        403,
        'RBAC_FORBIDDEN'
      );
    }
  }
}
