/**
 * <<CoreType>> Domain Entities
 * All 13 CoreType classes mapped 1:1 to the Coursework 1 Type Model Class Diagram.
 */

import { IPStatus, VersionStatus } from './enums.js';
import { TimeSlot } from './valueObjects.js';

export class Organization {
  constructor({ orgId, name, orgType }) {
    this.orgId = orgId;
    this.name = name;
    this.orgType = orgType;
  }
}

export class UserIdentity {
  constructor({ globalUserId, legacyIds = [], fullName, role, orgId, isActive = true }) {
    this.globalUserId = globalUserId;
    this.legacyIds = Array.isArray(legacyIds) ? [...legacyIds] : [];
    this.fullName = fullName;
    this.role = role;
    this.orgId = orgId;
    this.isActive = Boolean(isActive);
  }
}

export class Project {
  constructor({ projectId, title, region, clientOrgId, isRestricted = false }) {
    this.projectId = projectId;
    this.title = title;
    this.region = region;
    this.clientOrgId = clientOrgId;
    this.isRestricted = Boolean(isRestricted);
  }
}

export class Procedure {
  constructor({ procedureId, canonicalTitle, domain }) {
    this.procedureId = procedureId;
    this.canonicalTitle = canonicalTitle;
    this.domain = domain;
  }
}

export class ProcedureVersion {
  constructor({
    versionId,
    procedureId,
    parentVersionId = null,
    region = 'GLOBAL',
    versionNumber,
    contentHash,
    status = VersionStatus.DRAFT,
    authorId,
    sections = [],
  }) {
    this.versionId = versionId;
    this.procedureId = procedureId;
    this.parentVersionId = parentVersionId;
    this.region = region;
    this.versionNumber = versionNumber;
    this.contentHash = contentHash;
    this.status = status;
    this.authorId = authorId;
    this.sections = sections;
  }
}

export class ProcedureSection {
  constructor({
    sectionId,
    versionId,
    heading,
    content,
    ownerOrgId,
    ipStatus = IPStatus.ACTIVE,
    isSingleSiteAppendix = false,
    allowedProjectId = null,
  }) {
    this.sectionId = sectionId;
    this.versionId = versionId;
    this.heading = heading;
    this.content = content;
    this.ownerOrgId = ownerOrgId;
    this.ipStatus = ipStatus;
    this.isSingleSiteAppendix = Boolean(isSingleSiteAppendix);
    this.allowedProjectId = allowedProjectId;
  }
}

export class ReviewSignOff {
  constructor({ signOffId, versionId, reviewerId, approvedHash, reviewedAt }) {
    this.signOffId = signOffId;
    this.versionId = versionId;
    this.reviewerId = reviewerId;
    this.approvedHash = approvedHash;
    this.reviewedAt = reviewedAt;
  }
}

export class SpecialistProfile {
  constructor({ specialistId, globalUserId, homeOffice, skills = [] }) {
    this.specialistId = specialistId;
    this.globalUserId = globalUserId;
    this.homeOffice = homeOffice;
    this.skills = Array.isArray(skills) ? [...skills] : [];
  }
}

export class Certification {
  constructor({ certId, specialistId, certCode, validUntil, isSuspended = false }) {
    this.certId = certId;
    this.specialistId = specialistId;
    this.certCode = certCode;
    this.validUntil = validUntil;
    this.isSuspended = Boolean(isSuspended);
  }
}

export class Booking {
  constructor({
    bookingId,
    projectId,
    specialistId,
    requestedByUserId,
    slot,
    clientApproved = false,
  }) {
    this.bookingId = bookingId;
    this.projectId = projectId;
    this.specialistId = specialistId;
    this.requestedByUserId = requestedByUserId;
    this.slot = slot instanceof TimeSlot ? slot : new TimeSlot(slot);
    this.clientApproved = Boolean(clientApproved);
  }
}

export class InspectionRecord {
  constructor({
    inspectionId,
    projectId,
    versionId,
    engineerId,
    idempotencyKey,
    findings,
    clientSignatureHash,
    isImmutable = true,
    syncedAt,
    complianceAlert = false,
  }) {
    this.inspectionId = inspectionId;
    this.projectId = projectId;
    this.versionId = versionId;
    this.engineerId = engineerId;
    this.idempotencyKey = idempotencyKey;
    this.findings = findings;
    this.clientSignatureHash = clientSignatureHash;
    this.isImmutable = Boolean(isImmutable);
    this.syncedAt = syncedAt;
    this.complianceAlert = Boolean(complianceAlert);
  }
}

export class FieldException {
  constructor({ exceptionId, inspectionId, supervisorId, rationale, expiresAt, supervisorSignature }) {
    this.exceptionId = exceptionId;
    this.inspectionId = inspectionId;
    this.supervisorId = supervisorId;
    this.rationale = rationale;
    this.expiresAt = expiresAt;
    this.supervisorSignature = supervisorSignature;
  }
}

export class ConsolidatedAmendment {
  constructor({ amendmentId, inspectionId, authorUserId, revisedFindings, amendedAt }) {
    this.amendmentId = amendmentId;
    this.inspectionId = inspectionId;
    this.authorUserId = authorUserId;
    this.revisedFindings = revisedFindings;
    this.amendedAt = amendedAt;
  }
}
