import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'asterion_nexus.sqlite');

let SQL = null;
let dbInstance = null;

/**
 * Wrapper around sql.js providing a clean API (run, get, all, exec, transaction)
 * and automatic persistence to disk.
 *
 * ARCHITECTURE LIMITATIONS (sql.js):
 * - Single-process only: sql.js holds the database in process memory and exports
 *   the full binary snapshot to disk on persist(). Running multiple server processes
 *   or horizontal replicas against the same file will cause lost writes.
 * - Concurrency: Within a single Node.js process, synchronous transaction(fn) calls
 *   execute atomically without yielding to the event loop, so BEGIN/COMMIT/ROLLBACK
 *   is safe for single-process concurrency. Multi-process production deployments must
 *   migrate to PostgreSQL or a single-writer native SQLite (WAL) service.
 */
class DatabaseWrapper {
  constructor(sqlJsDb, filePath) {
    this.db = sqlJsDb;
    this.filePath = filePath;
    this.inTransaction = false;
  }

  persist() {
    if (this.inTransaction || !this.filePath) return;
    const data = this.db.export();
    fs.writeFileSync(this.filePath, Buffer.from(data));
  }

  exec(sql) {
    this.db.run(sql);
    this.persist();
  }

  run(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      stmt.step();
      return { changes: this.db.getRowsModified() };
    } finally {
      stmt.free();
      this.persist();
    }
  }

  get(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      let row = undefined;
      if (stmt.step()) {
        row = stmt.getAsObject();
      }
      return row;
    } finally {
      stmt.free();
    }
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  transaction(fn) {
    if (this.inTransaction) {
      return fn();
    }
    this.inTransaction = true;
    this.db.run('BEGIN TRANSACTION;');
    try {
      const result = fn();
      this.db.run('COMMIT;');
      this.inTransaction = false;
      this.persist();
      return result;
    } catch (err) {
      try {
        this.db.run('ROLLBACK;');
      } catch {
        // SQLite may have already rolled back on constraint error
      }
      throw err;
    } finally {
      this.inTransaction = false;
    }
  }
}

export async function initDatabase({ inMemory = false, dbPath = DB_PATH } = {}) {
  if (!inMemory && dbInstance) return dbInstance;

  if (!SQL) {
    SQL = await initSqlJs();
  }
  let sqlJsDb;
  if (!inMemory && dbPath && fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    sqlJsDb = new SQL.Database(fileBuffer);
  } else {
    sqlJsDb = new SQL.Database();
  }

  const wrapper = new DatabaseWrapper(sqlJsDb, inMemory ? null : dbPath);
  createSchema(wrapper);
  if (!inMemory) {
    dbInstance = wrapper;
  }
  return wrapper;
}

export function getDb() {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

export function createSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS organizations (
      orgId TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      orgType TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      globalUserId TEXT PRIMARY KEY,
      legacyIds TEXT NOT NULL DEFAULT '[]',
      fullName TEXT NOT NULL,
      role TEXT NOT NULL,
      orgId TEXT NOT NULL,
      isActive INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (orgId) REFERENCES organizations(orgId)
    );

    CREATE TABLE IF NOT EXISTS legacy_id_map (
      legacyId TEXT PRIMARY KEY,
      globalUserId TEXT NOT NULL,
      FOREIGN KEY (globalUserId) REFERENCES users(globalUserId)
    );

    CREATE TABLE IF NOT EXISTS projects (
      projectId TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      region TEXT NOT NULL,
      clientOrgId TEXT NOT NULL,
      isRestricted INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (clientOrgId) REFERENCES organizations(orgId)
    );

    -- Enterprise Feed Reference Tables (IEnterpriseFeeds)
    CREATE TABLE IF NOT EXISTS hr_records (
      globalUserId TEXT PRIMARY KEY,
      employmentStatus TEXT NOT NULL DEFAULT 'ACTIVE',
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (globalUserId) REFERENCES users(globalUserId)
    );

    CREATE TABLE IF NOT EXISTS project_memberships (
      globalUserId TEXT NOT NULL,
      projectId TEXT NOT NULL,
      assignedRole TEXT NOT NULL,
      PRIMARY KEY (globalUserId, projectId),
      FOREIGN KEY (globalUserId) REFERENCES users(globalUserId),
      FOREIGN KEY (projectId) REFERENCES projects(projectId)
    );

    CREATE TABLE IF NOT EXISTS client_clearances (
      globalUserId TEXT NOT NULL,
      projectId TEXT NOT NULL,
      isCleared INTEGER NOT NULL DEFAULT 0,
      clearanceLevel TEXT NOT NULL DEFAULT 'STANDARD',
      updatedAt TEXT NOT NULL,
      PRIMARY KEY (globalUserId, projectId),
      FOREIGN KEY (globalUserId) REFERENCES users(globalUserId),
      FOREIGN KEY (projectId) REFERENCES projects(projectId)
    );

    CREATE TABLE IF NOT EXISTS procedures (
      procedureId TEXT PRIMARY KEY,
      canonicalTitle TEXT NOT NULL,
      domain TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS procedure_versions (
      versionId TEXT PRIMARY KEY,
      procedureId TEXT NOT NULL,
      parentVersionId TEXT,
      region TEXT NOT NULL DEFAULT 'GLOBAL',
      versionNumber INTEGER NOT NULL,
      contentHash TEXT NOT NULL,
      status TEXT NOT NULL,
      authorId TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (procedureId) REFERENCES procedures(procedureId),
      FOREIGN KEY (authorId) REFERENCES users(globalUserId)
    );

    CREATE TABLE IF NOT EXISTS procedure_sections (
      sectionId TEXT PRIMARY KEY,
      versionId TEXT NOT NULL,
      heading TEXT NOT NULL,
      content TEXT NOT NULL,
      ownerOrgId TEXT NOT NULL,
      ipStatus TEXT NOT NULL DEFAULT 'ACTIVE',
      isSingleSiteAppendix INTEGER NOT NULL DEFAULT 0,
      allowedProjectId TEXT,
      FOREIGN KEY (versionId) REFERENCES procedure_versions(versionId),
      FOREIGN KEY (ownerOrgId) REFERENCES organizations(orgId)
    );

    CREATE TABLE IF NOT EXISTS review_sign_offs (
      signOffId TEXT PRIMARY KEY,
      versionId TEXT NOT NULL,
      reviewerId TEXT NOT NULL,
      approvedHash TEXT NOT NULL,
      reviewedAt TEXT NOT NULL,
      UNIQUE (versionId, reviewerId),
      FOREIGN KEY (versionId) REFERENCES procedure_versions(versionId),
      FOREIGN KEY (reviewerId) REFERENCES users(globalUserId)
    );

    CREATE TABLE IF NOT EXISTS specialists (
      specialistId TEXT PRIMARY KEY,
      globalUserId TEXT NOT NULL,
      homeOffice TEXT NOT NULL,
      skills TEXT NOT NULL DEFAULT '[]',
      FOREIGN KEY (globalUserId) REFERENCES users(globalUserId)
    );

    CREATE TABLE IF NOT EXISTS certifications (
      certId TEXT PRIMARY KEY,
      specialistId TEXT NOT NULL,
      certCode TEXT NOT NULL,
      validUntil TEXT NOT NULL,
      isSuspended INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (specialistId) REFERENCES specialists(specialistId)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      bookingId TEXT PRIMARY KEY,
      projectId TEXT NOT NULL,
      specialistId TEXT NOT NULL,
      requestedByUserId TEXT NOT NULL,
      slotStart TEXT NOT NULL,
      slotEnd TEXT NOT NULL,
      clientApproved INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (projectId) REFERENCES projects(projectId),
      FOREIGN KEY (specialistId) REFERENCES specialists(specialistId),
      FOREIGN KEY (requestedByUserId) REFERENCES users(globalUserId)
    );

    CREATE TABLE IF NOT EXISTS inspection_records (
      inspectionId TEXT PRIMARY KEY,
      projectId TEXT NOT NULL,
      versionId TEXT NOT NULL,
      engineerId TEXT NOT NULL,
      idempotencyKey TEXT UNIQUE NOT NULL,
      findings TEXT NOT NULL,
      clientSignatureHash TEXT NOT NULL,
      isImmutable INTEGER NOT NULL DEFAULT 1,
      syncedAt TEXT NOT NULL,
      complianceAlert INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (projectId) REFERENCES projects(projectId),
      FOREIGN KEY (versionId) REFERENCES procedure_versions(versionId),
      FOREIGN KEY (engineerId) REFERENCES users(globalUserId)
    );

    CREATE TABLE IF NOT EXISTS field_exceptions (
      exceptionId TEXT PRIMARY KEY,
      inspectionId TEXT NOT NULL,
      supervisorId TEXT NOT NULL,
      rationale TEXT NOT NULL,
      expiresAt TEXT NOT NULL,
      supervisorSignature TEXT NOT NULL,
      FOREIGN KEY (inspectionId) REFERENCES inspection_records(inspectionId)
    );

    CREATE TABLE IF NOT EXISTS consolidated_amendments (
      amendmentId TEXT PRIMARY KEY,
      inspectionId TEXT NOT NULL,
      authorUserId TEXT NOT NULL,
      revisedFindings TEXT NOT NULL,
      amendedAt TEXT NOT NULL,
      FOREIGN KEY (inspectionId) REFERENCES inspection_records(inspectionId)
    );

    -- Pending concurrent office notes (for BR9 reconciliation demo)
    CREATE TABLE IF NOT EXISTS pending_office_notes (
      noteId TEXT PRIMARY KEY,
      projectId TEXT NOT NULL,
      versionId TEXT NOT NULL,
      authorUserId TEXT NOT NULL,
      noteText TEXT NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL
    );

    -- One-time consumed Supervisor HMAC authorizations (replay prevention)
    CREATE TABLE IF NOT EXISTS used_supervisor_auths (
      authId TEXT PRIMARY KEY,
      inspectionId TEXT NOT NULL,
      usedAt TEXT NOT NULL,
      FOREIGN KEY (inspectionId) REFERENCES inspection_records(inspectionId)
    );

    CREATE INDEX IF NOT EXISTS idx_proc_versions_proc_region ON procedure_versions(procedureId, region);
    CREATE INDEX IF NOT EXISTS idx_proc_sections_version ON procedure_sections(versionId);
    CREATE INDEX IF NOT EXISTS idx_bookings_spec ON bookings(specialistId);
    CREATE INDEX IF NOT EXISTS idx_bookings_proj ON bookings(projectId);
    CREATE INDEX IF NOT EXISTS idx_inspections_proj_ver ON inspection_records(projectId, versionId);
  `);
}
