import { Router } from 'express';
import { extractContext } from './identityRoutes.js';

export function createKnowledgeRoutes(knowledgeGovernance) {
  const router = Router();

  // UC01: Discover procedures
  router.get('/procedures', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const procedures = knowledgeGovernance.discoverProcedures(ctx, req.query.q || '');
      res.json({ procedures });
    } catch (err) {
      next(err);
    }
  });

  // UC02 / BR3: Submit new DRAFT revision (v+1)
  router.post('/revisions', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const version = knowledgeGovernance.submitRevision(ctx, req.body);
      res.status(201).json({ version });
    } catch (err) {
      next(err);
    }
  });

  // UC03 / BR4: Reviewer approves contentHash
  router.post('/versions/:versionId/approve', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const { reviewerId, approvedHash } = req.body;
      const version = knowledgeGovernance.approveHash(
        ctx,
        req.params.versionId,
        reviewerId,
        approvedHash
      );
      res.json({ version });
    } catch (err) {
      next(err);
    }
  });

  // UC04 / BR3 & BR4: Publish version (requires 2 independent reviewers)
  router.post('/versions/:versionId/publish', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const result = knowledgeGovernance.publishVersion(
        ctx,
        req.params.versionId,
        req.body.stewardId
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // UC05 / BR5: Create regional variant
  router.post('/versions/:parentVersionId/regional-variant', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const { region, adaptedSections } = req.body;
      const version = knowledgeGovernance.createRegionalVariant(
        ctx,
        req.params.parentVersionId,
        region,
        adaptedSections
      );
      res.status(201).json({ version });
    } catch (err) {
      next(err);
    }
  });

  // UC06 / BR6: Withdraw Partner IP
  router.post('/sections/:sectionId/withdraw-ip', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const result = knowledgeGovernance.withdrawPartnerIP(
        ctx,
        req.params.sectionId,
        req.body.orgId
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
