/**
 * <<Enumeration>> Domain Enumerations
 * Mapped 1:1 to Asterion Nexus UML Type Model.
 */

export const IPStatus = Object.freeze({
  ACTIVE: 'ACTIVE',
  WITHDRAWN: 'WITHDRAWN',
});

export const VersionStatus = Object.freeze({
  DRAFT: 'DRAFT',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  PUBLISHED: 'PUBLISHED',
  SUPERSEDED: 'SUPERSEDED',
});

export const OrgType = Object.freeze({
  ASTERION_INTERNAL: 'ASTERION_INTERNAL',
  EXTERNAL_PARTNER: 'EXTERNAL_PARTNER',
  CLIENT: 'CLIENT',
});
