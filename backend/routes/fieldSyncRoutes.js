import { Router } from 'express';
import { extractContext } from './identityRoutes.js';

export function createFieldSyncRoutes(fieldSync) {
  const router = Router();

  router.get('/inspections', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const inspections = fieldSync.listInspections(ctx);
      res.json({ inspections });
    } catch (err) {
      next(err);
    }
  });

  // UC09 / BR9: Idempotent offline sync & dual-record reconciliation
  router.post('/sync', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const result = fieldSync.syncOfflineRecord(ctx, req.body);
      res.status(result.status === 'COMMITTED' ? 201 : 200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // BR9: Attach ConsolidatedAmendment without altering immutable findings
  router.post('/inspections/:inspectionId/amendments', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const amendment = fieldSync.attachAmendment(ctx, req.params.inspectionId, req.body.notes);
      res.status(201).json({ amendment });
    } catch (err) {
      next(err);
    }
  });

  // UC10: Issue independently authenticated Supervisor authorization token for offline FieldException
  router.post('/supervisor-auth', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const { rationale, expiresAt } = req.body;
      const authToken = fieldSync.issueSupervisorAuthToken(ctx, { rationale, expiresAt });
      res.status(201).json({ authToken });
    } catch (err) {
      next(err);
    }
  });

  // UC10: Grant Supervisor FieldException
  router.post('/inspections/:inspectionId/exceptions', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const { supervisorId, rationale, expiresAt } = req.body;
      const exception = fieldSync.grantFieldException(
        ctx,
        req.params.inspectionId,
        supervisorId,
        rationale,
        expiresAt
      );
      res.status(201).json({ exception });
    } catch (err) {
      next(err);
    }
  });

  // UC11: Generate Audit Evidence Report (with UC11 Exc 2a redaction on restricted projects)
  router.get('/inspections/:inspectionId/audit-report', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const report = fieldSync.generateAuditEvidenceReport(ctx, req.params.inspectionId);
      res.json({ report });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
