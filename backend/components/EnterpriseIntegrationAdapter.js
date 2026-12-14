import { Certification } from '../domain/coreTypes.js';

export class DomainError extends Error {
  constructor(message, statusCode = 400, code = 'DOMAIN_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * <<Adapter>> EnterpriseIntegrationAdapter
 * Implements IEnterpriseFeeds backed by SQLite enterprise reference tables.
 */
export class EnterpriseIntegrationAdapter {
  constructor(db) {
    this.db = db;
  }

  /**
   * Fetch HR employment status for a canonical user.
   * @param {string} globalUserId
   */
  fetchHRStatus(globalUserId) {
    const row = this.db.get(
      'SELECT globalUserId, employmentStatus, updatedAt FROM hr_records WHERE globalUserId = ?',
      [globalUserId]
    );
    if (!row) {
      return { globalUserId, employmentStatus: 'UNKNOWN', isActive: false };
    }
    return {
      globalUserId: row.globalUserId,
      employmentStatus: row.employmentStatus,
      isActive: row.employmentStatus === 'ACTIVE',
      updatedAt: row.updatedAt,
    };
  }

  /**
   * Verify specialist holds at least one active, non-suspended certification
   * valid through untilDate (BR7).
   * @param {string} specialistId
   * @param {string} untilDate - ISO DateTime
   */
  verifyCertification(specialistId, untilDate) {
    const rows = this.db.all(
      'SELECT certId, specialistId, certCode, validUntil, isSuspended FROM certifications WHERE specialistId = ?',
      [specialistId]
    );
    const certs = rows.map((r) => new Certification(r));
    const untilMs = Date.parse(untilDate);

    const validCert = certs.find(
      (c) => !c.isSuspended && Date.parse(c.validUntil) >= untilMs
    );

    const anySuspended = certs.some((c) => c.isSuspended);
    const expiringCert = certs.find((c) => !c.isSuspended && Date.parse(c.validUntil) < untilMs);

    return {
      isValid: Boolean(validCert),
      activeCert: validCert || null,
      anySuspended,
      expiringCert: expiringCert || null,
      allCerts: certs,
    };
  }

  /**
   * Check client clearance for a user on a specific project (BR1, BR2).
   * @param {string} globalUserId
   * @param {string} projectId
   */
  checkClientClearance(globalUserId, projectId) {
    const row = this.db.get(
      'SELECT globalUserId, projectId, isCleared, clearanceLevel, updatedAt FROM client_clearances WHERE globalUserId = ? AND projectId = ?',
      [globalUserId, projectId]
    );
    if (!row) {
      return {
        globalUserId,
        projectId,
        isCleared: false,
        clearanceLevel: 'NONE',
      };
    }
    return {
      globalUserId: row.globalUserId,
      projectId: row.projectId,
      isCleared: Boolean(row.isCleared),
      clearanceLevel: row.clearanceLevel,
      updatedAt: row.updatedAt,
    };
  }

  // --- Demo / Simulation Mutators for Viva Testing ---

  setClientClearance(globalUserId, projectId, isCleared) {
    const now = new Date().toISOString();
    const existing = this.db.get(
      'SELECT * FROM client_clearances WHERE globalUserId = ? AND projectId = ?',
      [globalUserId, projectId]
    );
    if (existing) {
      this.db.run(
        'UPDATE client_clearances SET isCleared = ?, updatedAt = ? WHERE globalUserId = ? AND projectId = ?',
        [isCleared ? 1 : 0, now, globalUserId, projectId]
      );
    } else {
      this.db.run(
        'INSERT INTO client_clearances (globalUserId, projectId, isCleared, clearanceLevel, updatedAt) VALUES (?, ?, ?, ?, ?)',
        [globalUserId, projectId, isCleared ? 1 : 0, isCleared ? 'STANDARD' : 'NONE', now]
      );
    }
    return this.checkClientClearance(globalUserId, projectId);
  }

  setCertificationSuspended(certId, isSuspended) {
    this.db.run('UPDATE certifications SET isSuspended = ? WHERE certId = ?', [
      isSuspended ? 1 : 0,
      certId,
    ]);
    return this.db.get('SELECT * FROM certifications WHERE certId = ?', [certId]);
  }

  setHRStatus(globalUserId, employmentStatus) {
    const now = new Date().toISOString();
    this.db.run('UPDATE hr_records SET employmentStatus = ?, updatedAt = ? WHERE globalUserId = ?', [
      employmentStatus,
      now,
      globalUserId,
    ]);
    this.db.run('UPDATE users SET isActive = ? WHERE globalUserId = ?', [
      employmentStatus === 'ACTIVE' ? 1 : 0,
      globalUserId,
    ]);
    return this.fetchHRStatus(globalUserId);
  }
}
