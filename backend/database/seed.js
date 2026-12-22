import crypto from 'crypto';
import { IPStatus, OrgType, VersionStatus } from '../domain/enums.js';

/**
 * Deterministic SHA-256 content hash for a ProcedureVersion's sections.
 * Used by both seed data and KnowledgeGovernanceMgr (BR3, BR4).
 */
export function computeContentHash(sections) {
  const canonical = sections
    .map((s) => `${s.heading}::${s.content}::${s.ownerOrgId}::${Boolean(s.isSingleSiteAppendix)}`)
    .join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function seedIfEmpty(db) {
  const row = db.get('SELECT COUNT(*) as count FROM organizations');
  if (row && row.count > 0) {
    return false;
  }
  resetAndSeed(db);
  return true;
}

export function resetAndSeed(db) {
  db.transaction(() => {
    // Clear in reverse FK order
    db.exec(`
      DELETE FROM used_supervisor_auths;
      DELETE FROM pending_office_notes;
      DELETE FROM consolidated_amendments;
      DELETE FROM field_exceptions;
      DELETE FROM inspection_records;
      DELETE FROM bookings;
      DELETE FROM certifications;
      DELETE FROM specialists;
      DELETE FROM review_sign_offs;
      DELETE FROM procedure_sections;
      DELETE FROM procedure_versions;
      DELETE FROM procedures;
      DELETE FROM client_clearances;
      DELETE FROM project_memberships;
      DELETE FROM hr_records;
      DELETE FROM projects;
      DELETE FROM legacy_id_map;
      DELETE FROM users;
      DELETE FROM organizations;
    `);

    const now = '2026-12-17T00:00:00.000Z';

    // 1. Organizations
    const orgs = [
      ['ORG-ASTERION', 'Asterion Global (HQ London)', OrgType.ASTERION_INTERNAL],
      ['ORG-NORDIC', 'Nordic Subsea Partners', OrgType.EXTERNAL_PARTNER],
      ['ORG-THAMES', 'Thames Estuary Energy', OrgType.CLIENT],
    ];
    for (const o of orgs) {
      db.run('INSERT INTO organizations (orgId, name, orgType) VALUES (?, ?, ?)', o);
    }

    // 2. Users (including duplicate legacy IDs for BR1 & regional cohort users for BR10)
    const users = [
      ['USR-001', ['LON-101', 'ACQ-EU-09'], 'Ammaar Ilham', 'Field Engineer', 'ORG-ASTERION', 1],
      ['USR-002', ['LON-202'], 'Dr. Elena Vance', 'Author', 'ORG-ASTERION', 1],
      ['USR-003', ['SGP-303'], 'Marcus Chen', 'Reviewer', 'ORG-ASTERION', 1],
      ['USR-004', ['DXB-404'], 'Priya Nair', 'Reviewer', 'ORG-ASTERION', 1],
      ['USR-005', ['LON-505'], 'Hannah Abbott', 'Knowledge Steward', 'ORG-ASTERION', 1],
      ['USR-006', ['DUB-606'], "Liam O'Connor", 'Regional Engineering Lead', 'ORG-ASTERION', 1],
      ['USR-007', ['NOR-707'], 'Soren Lindqvist', 'External Partner', 'ORG-NORDIC', 1],
      ['USR-008', ['LON-808'], 'Sarah Jenkins', 'Project Manager', 'ORG-ASTERION', 1],
      ['USR-009', ['LON-909'], 'David Thorne', 'Supervisor', 'ORG-ASTERION', 1],
      ['USR-010', ['TEE-010'], 'Claire Sterling', 'Client Representative', 'ORG-THAMES', 1],
      ['USR-011', ['LON-011'], 'Victor Sterling', 'Regional Director', 'ORG-ASTERION', 1],
      // Specialists
      ['USR-012', ['LON-012'], 'Dr. Aris Thorne', 'Specialist', 'ORG-ASTERION', 1],
      ['USR-013', ['TYO-013'], 'Kaito Tanaka', 'Specialist', 'ORG-ASTERION', 1],
      // Additional EMEA cohort engineers for k=7 (BR10)
      ['USR-014', ['LON-014'], 'Mateo Silva', 'Field Engineer', 'ORG-ASTERION', 1],
      ['USR-015', ['LON-015'], 'Freya Lindholm', 'Field Engineer', 'ORG-ASTERION', 1],
      ['USR-016', ['LON-016'], 'Nadia Al-Mansoor', 'Field Engineer', 'ORG-ASTERION', 1],
      ['USR-017', ['LON-017'], 'Tariq Hassan', 'Field Engineer', 'ORG-ASTERION', 1],
      ['USR-018', ['LON-018'], 'Chloe Dubois', 'Field Engineer', 'ORG-ASTERION', 1],
      ['USR-019', ['LON-019'], 'Jonas Weber', 'Field Engineer', 'ORG-ASTERION', 1],
      // APAC cohort engineers for k=3 < 5 (BR10 suppression demo)
      ['USR-020', ['SGP-020'], 'Mei Lin', 'Field Engineer', 'ORG-ASTERION', 1],
      ['USR-021', ['SGP-021'], 'Arjun Patel', 'Field Engineer', 'ORG-ASTERION', 1],
      ['USR-022', ['SYD-022'], 'Liam Nguyen', 'Field Engineer', 'ORG-ASTERION', 1],
    ];

    for (const [globalUserId, legacyIds, fullName, role, orgId, isActive] of users) {
      db.run(
        'INSERT INTO users (globalUserId, legacyIds, fullName, role, orgId, isActive) VALUES (?, ?, ?, ?, ?, ?)',
        [globalUserId, JSON.stringify(legacyIds), fullName, role, orgId, isActive]
      );
      for (const lid of legacyIds) {
        db.run('INSERT INTO legacy_id_map (legacyId, globalUserId) VALUES (?, ?)', [lid, globalUserId]);
      }
      db.run(
        'INSERT INTO hr_records (globalUserId, employmentStatus, updatedAt) VALUES (?, ?, ?)',
        [globalUserId, isActive ? 'ACTIVE' : 'INACTIVE', now]
      );
    }

    // 3. Projects
    const projects = [
      ['PRJ-THAMES-01', 'Offshore Wind Turbine Foundation Inspection', 'EMEA', 'ORG-THAMES', 0],
      ['PRJ-DEFENCE-99', 'Classified Naval Drydock Structural Audit', 'EMEA', 'ORG-THAMES', 1],
      ['PRJ-APAC-01', 'Singapore Strait Subsea Pipeline Survey', 'APAC', 'ORG-THAMES', 0],
    ];
    for (const p of projects) {
      db.run(
        'INSERT INTO projects (projectId, title, region, clientOrgId, isRestricted) VALUES (?, ?, ?, ?, ?)',
        p
      );
    }

    // 4. Project Memberships & Client Clearances
    // All core Asterion staff (USR-001..006, 008..013) cleared for PRJ-THAMES-01
    const thamesMembers = [
      'USR-001', 'USR-002', 'USR-003', 'USR-004', 'USR-005',
      'USR-006', 'USR-007', 'USR-008', 'USR-009', 'USR-010',
      'USR-011', 'USR-012', 'USR-013',
      'USR-014', 'USR-015', 'USR-016', 'USR-017', 'USR-018', 'USR-019',
    ];
    for (const uid of thamesMembers) {
      const u = users.find((x) => x[0] === uid);
      db.run(
        'INSERT INTO project_memberships (globalUserId, projectId, assignedRole) VALUES (?, ?, ?)',
        [uid, 'PRJ-THAMES-01', u[3]]
      );
      db.run(
        'INSERT INTO client_clearances (globalUserId, projectId, isCleared, clearanceLevel, updatedAt) VALUES (?, ?, ?, ?, ?)',
        [uid, 'PRJ-THAMES-01', 1, 'STANDARD', now]
      );
    }

    // PRJ-DEFENCE-99: Internal cleared staff only (USR-007 External Partner is explicitly BLOCKED!)
    const defenceCleared = ['USR-001', 'USR-002', 'USR-003', 'USR-004', 'USR-005', 'USR-008', 'USR-009', 'USR-010', 'USR-011', 'USR-012'];
    for (const uid of defenceCleared) {
      const u = users.find((x) => x[0] === uid);
      db.run(
        'INSERT INTO project_memberships (globalUserId, projectId, assignedRole) VALUES (?, ?, ?)',
        [uid, 'PRJ-DEFENCE-99', u[3]]
      );
      db.run(
        'INSERT INTO client_clearances (globalUserId, projectId, isCleared, clearanceLevel, updatedAt) VALUES (?, ?, ?, ?, ?)',
        [uid, 'PRJ-DEFENCE-99', 1, 'RESTRICTED_SC', now]
      );
    }
    // Explicitly record USR-007 as NOT cleared on PRJ-DEFENCE-99
    db.run(
      'INSERT INTO client_clearances (globalUserId, projectId, isCleared, clearanceLevel, updatedAt) VALUES (?, ?, ?, ?, ?)',
      ['USR-007', 'PRJ-DEFENCE-99', 0, 'NONE', now]
    );

    // APAC project memberships
    for (const uid of ['USR-020', 'USR-021', 'USR-022', 'USR-011']) {
      const u = users.find((x) => x[0] === uid);
      db.run(
        'INSERT INTO project_memberships (globalUserId, projectId, assignedRole) VALUES (?, ?, ?)',
        [uid, 'PRJ-APAC-01', u[3]]
      );
      db.run(
        'INSERT INTO client_clearances (globalUserId, projectId, isCleared, clearanceLevel, updatedAt) VALUES (?, ?, ?, ?, ?)',
        [uid, 'PRJ-APAC-01', 1, 'STANDARD', now]
      );
    }

    // 5. Procedures & Versions
    db.run(
      'INSERT INTO procedures (procedureId, canonicalTitle, domain) VALUES (?, ?, ?)',
      ['PROC-100', 'Subsea Welded Joint Ultrasonic Inspection Standard', 'Subsea Structural NDT']
    );
    db.run(
      'INSERT INTO procedures (procedureId, canonicalTitle, domain) VALUES (?, ?, ?)',
      ['PROC-200', 'High-Voltage Offshore Substation Earthing Verification', 'Electrical Safety']
    );

    // PROC-100 v1.0 (PUBLISHED)
    const v1Sections = [
      {
        sectionId: 'SEC-100-V1-1',
        heading: '1. Scope & Calibration Requirements',
        content: 'Calibrate phased-array UT probe to IIW V1 reference block at 20C +/- 5C prior to immersion.',
        ownerOrgId: 'ORG-ASTERION',
        ipStatus: IPStatus.ACTIVE,
        isSingleSiteAppendix: 0,
        allowedProjectId: null,
      },
      {
        sectionId: 'SEC-100-V1-2',
        heading: '2. Weld Root & Heat-Affected Zone Scan',
        content: 'Perform 45-degree and 60-degree shear wave scans along full circumferential weld toe.',
        ownerOrgId: 'ORG-ASTERION',
        ipStatus: IPStatus.ACTIVE,
        isSingleSiteAppendix: 0,
        allowedProjectId: null,
      },
      {
        sectionId: 'SEC-100-V1-3',
        heading: '3. Nordic Subsea Proprietary Acoustic Coupling Matrix',
        content: 'Apply Nordic Bio-Gel Grade IV couplant for bio-fouled monopile transition pieces.',
        ownerOrgId: 'ORG-NORDIC',
        ipStatus: IPStatus.ACTIVE,
        isSingleSiteAppendix: 0,
        allowedProjectId: null,
      },
      {
        sectionId: 'SEC-100-V1-4',
        heading: 'Appendix A: Thames Estuary Tidal Window Protocol (Single-Site)',
        content: 'Site-specific slack-water dive window constraints for Thames Array Sector B.',
        ownerOrgId: 'ORG-ASTERION',
        ipStatus: IPStatus.ACTIVE,
        isSingleSiteAppendix: 1,
        allowedProjectId: 'PRJ-THAMES-01',
      },
    ];
    const v1Hash = computeContentHash(v1Sections);

    db.run(
      `INSERT INTO procedure_versions (versionId, procedureId, parentVersionId, region, versionNumber, contentHash, status, authorId, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['VER-100-V1', 'PROC-100', null, 'GLOBAL', 1, v1Hash, VersionStatus.PUBLISHED, 'USR-002', '2026-10-01T09:00:00.000Z']
    );

    for (const s of v1Sections) {
      db.run(
        `INSERT INTO procedure_sections (sectionId, versionId, heading, content, ownerOrgId, ipStatus, isSingleSiteAppendix, allowedProjectId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.sectionId, 'VER-100-V1', s.heading, s.content, s.ownerOrgId, s.ipStatus, s.isSingleSiteAppendix, s.allowedProjectId]
      );
    }

    // Two historical sign-offs for VER-100-V1
    db.run(
      'INSERT INTO review_sign_offs (signOffId, versionId, reviewerId, approvedHash, reviewedAt) VALUES (?, ?, ?, ?, ?)',
      ['SIG-V1-1', 'VER-100-V1', 'USR-003', v1Hash, '2026-10-02T10:00:00.000Z']
    );
    db.run(
      'INSERT INTO review_sign_offs (signOffId, versionId, reviewerId, approvedHash, reviewedAt) VALUES (?, ?, ?, ?, ?)',
      ['SIG-V1-2', 'VER-100-V1', 'USR-004', v1Hash, '2026-10-02T14:30:00.000Z']
    );

    // PROC-100 v2.0 (DRAFT ready for dual-reviewer hash approval demo)
    const v2Sections = [
      {
        sectionId: 'SEC-100-V2-1',
        heading: '1. Scope & Calibration Requirements (Updated)',
        content: 'Calibrate phased-array UT probe to IIW V1 reference block at 15C +/- 5C with digital gain lock.',
        ownerOrgId: 'ORG-ASTERION',
        ipStatus: IPStatus.ACTIVE,
        isSingleSiteAppendix: 0,
        allowedProjectId: null,
      },
      {
        sectionId: 'SEC-100-V2-2',
        heading: '2. Weld Root & Heat-Affected Zone Scan',
        content: 'Perform 45-degree, 60-degree, and 70-degree shear wave scans along full circumferential weld toe.',
        ownerOrgId: 'ORG-ASTERION',
        ipStatus: IPStatus.ACTIVE,
        isSingleSiteAppendix: 0,
        allowedProjectId: null,
      },
    ];
    const v2Hash = computeContentHash(v2Sections);

    db.run(
      `INSERT INTO procedure_versions (versionId, procedureId, parentVersionId, region, versionNumber, contentHash, status, authorId, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['VER-100-V2', 'PROC-100', null, 'GLOBAL', 2, v2Hash, VersionStatus.DRAFT, 'USR-002', '2026-12-10T09:00:00.000Z']
    );
    for (const s of v2Sections) {
      db.run(
        `INSERT INTO procedure_sections (sectionId, versionId, heading, content, ownerOrgId, ipStatus, isSingleSiteAppendix, allowedProjectId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.sectionId, 'VER-100-V2', s.heading, s.content, s.ownerOrgId, s.ipStatus, s.isSingleSiteAppendix, s.allowedProjectId]
      );
    }

    // EMEA Regional Variant of VER-100-V1 (retains 3/3 non-appendix sections = 100% >= 70% reuse)
    const emeaSections = [
      { ...v1Sections[0], sectionId: 'SEC-100-EMEA-1' },
      { ...v1Sections[1], sectionId: 'SEC-100-EMEA-2' },
      { ...v1Sections[2], sectionId: 'SEC-100-EMEA-3' },
    ];
    const emeaHash = computeContentHash(emeaSections);
    db.run(
      `INSERT INTO procedure_versions (versionId, procedureId, parentVersionId, region, versionNumber, contentHash, status, authorId, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['VER-100-EMEA-1', 'PROC-100', 'VER-100-V1', 'EMEA', 1, emeaHash, VersionStatus.PUBLISHED, 'USR-006', '2026-11-05T11:00:00.000Z']
    );
    for (const s of emeaSections) {
      db.run(
        `INSERT INTO procedure_sections (sectionId, versionId, heading, content, ownerOrgId, ipStatus, isSingleSiteAppendix, allowedProjectId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.sectionId, 'VER-100-EMEA-1', s.heading, s.content, s.ownerOrgId, s.ipStatus, s.isSingleSiteAppendix, s.allowedProjectId]
      );
    }

    // PROC-200 v1.0 (PUBLISHED)
    const p200Sections = [
      {
        sectionId: 'SEC-200-V1-1',
        heading: '1. HV Isolation & Lockout/Tagout',
        content: 'Verify zero-potential state across 33kV busbars before earthing clamp attachment.',
        ownerOrgId: 'ORG-ASTERION',
        ipStatus: IPStatus.ACTIVE,
        isSingleSiteAppendix: 0,
        allowedProjectId: null,
      },
    ];
    const p200Hash = computeContentHash(p200Sections);
    db.run(
      `INSERT INTO procedure_versions (versionId, procedureId, parentVersionId, region, versionNumber, contentHash, status, authorId, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['VER-200-V1', 'PROC-200', null, 'GLOBAL', 1, p200Hash, VersionStatus.PUBLISHED, 'USR-002', '2026-09-15T08:00:00.000Z']
    );
    for (const s of p200Sections) {
      db.run(
        `INSERT INTO procedure_sections (sectionId, versionId, heading, content, ownerOrgId, ipStatus, isSingleSiteAppendix, allowedProjectId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.sectionId, 'VER-200-V1', s.heading, s.content, s.ownerOrgId, s.ipStatus, s.isSingleSiteAppendix, s.allowedProjectId]
      );
    }

    // 6. Specialists & Certifications
    db.run(
      'INSERT INTO specialists (specialistId, globalUserId, homeOffice, skills) VALUES (?, ?, ?, ?)',
      ['SPEC-01', 'USR-012', 'London HQ', JSON.stringify(['Phased-Array UT', 'Subsea NDT', 'ISO-9712'])]
    );
    db.run(
      'INSERT INTO specialists (specialistId, globalUserId, homeOffice, skills) VALUES (?, ?, ?, ?)',
      ['SPEC-02', 'USR-013', 'Tokyo Hub', JSON.stringify(['API-570 Piping', 'Corrosion Mapping'])]
    );

    db.run(
      'INSERT INTO certifications (certId, specialistId, certCode, validUntil, isSuspended) VALUES (?, ?, ?, ?, ?)',
      ['CERT-01', 'SPEC-01', 'ISO-9712-UT', '2027-12-31T23:59:59.000Z', 0]
    );
    db.run(
      'INSERT INTO certifications (certId, specialistId, certCode, validUntil, isSuspended) VALUES (?, ?, ?, ?, ?)',
      ['CERT-02', 'SPEC-02', 'API-570-PIPE', '2026-12-20T23:59:59.000Z', 0]
    );

    // 7. Initial Booking (for overlap & replacement demo)
    db.run(
      `INSERT INTO bookings (bookingId, projectId, specialistId, requestedByUserId, slotStart, slotEnd, clientApproved)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['BKG-001', 'PRJ-THAMES-01', 'SPEC-01', 'USR-008', '2026-12-18T08:00:00.000Z', '2026-12-18T12:00:00.000Z', 1]
    );

    // 8. Inspection Records (7 in EMEA for k=7, 3 in APAC for k=3 < 5)
    const emeaEngineers = ['USR-001', 'USR-014', 'USR-015', 'USR-016', 'USR-017', 'USR-018', 'USR-019'];
    emeaEngineers.forEach((engId, idx) => {
      db.run(
        `INSERT INTO inspection_records (inspectionId, projectId, versionId, engineerId, idempotencyKey, findings, clientSignatureHash, isImmutable, syncedAt, complianceAlert)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `INSP-EMEA-${idx + 1}`,
          'PRJ-THAMES-01',
          idx % 2 === 0 ? 'VER-100-EMEA-1' : 'VER-100-V1',
          engId,
          `00000000-0000-4000-8000-00000000010${idx + 1}`,
          `Monopile MP-0${idx + 1} circumferential weld UT scan passed within ISO 5817 Level B.`,
          `SIG-THAMES-0${idx + 1}-VERIFIED`,
          1,
          `2026-12-12T1${idx}:00:00.000Z`,
          0,
        ]
      );
    });

    const apacEngineers = ['USR-020', 'USR-021', 'USR-022'];
    apacEngineers.forEach((engId, idx) => {
      db.run(
        `INSERT INTO inspection_records (inspectionId, projectId, versionId, engineerId, idempotencyKey, findings, clientSignatureHash, isImmutable, syncedAt, complianceAlert)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `INSP-APAC-${idx + 1}`,
          'PRJ-APAC-01',
          'VER-100-V1',
          engId,
          `00000000-0000-4000-8000-00000000020${idx + 1}`,
          `Subsea riser weld scan #${idx + 1} nominal.`,
          `SIG-APAC-0${idx + 1}-VERIFIED`,
          1,
          `2026-12-13T0${idx + 1}:00:00.000Z`,
          0,
        ]
      );
    });

    // Pending concurrent office note for BR9 reconciliation demo
    db.run(
      `INSERT INTO pending_office_notes (noteId, projectId, versionId, authorUserId, noteText, consumed, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        'NOTE-001',
        'PRJ-THAMES-01',
        'VER-100-V1',
        'USR-008',
        'Office Engineering Note: Cross-check MP-08 grout seal thickness per revised tidal telemetry.',
        0,
        '2026-12-16T18:00:00.000Z',
      ]
    );
  });
}
