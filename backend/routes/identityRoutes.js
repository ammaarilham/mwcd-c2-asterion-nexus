import { Router } from 'express';

/**
 * SIMULATED AUTHENTICATION (Coursework 2 Demo):
 * globalUserId and projectId are extracted from client-supplied headers/body/query
 * to support the mobile UI's interactive role/identity switcher.
 * This is NOT genuine authentication: production deployment requires verifying
 * a signed JWT or OIDC/OAuth2 session token on the server before deriving globalUserId.
 */
export function extractContext(req) {
  if (req.body && req.body.context) {
    return req.body.context;
  }
  const projectId = req.headers['x-project-id'] || req.query.projectId;
  const globalUserId = req.headers['x-global-user-id'] || req.query.globalUserId;
  const role = req.headers['x-user-role'] || req.query.role;
  const clientClearedHeader = req.headers['x-client-cleared'];
  const clientCleared =
    clientClearedHeader !== undefined ? clientClearedHeader === 'true' : undefined;

  return {
    projectId,
    globalUserId,
    role,
    clientCleared,
  };
}

export function createIdentityRoutes(identityAccess, enterpriseFeeds) {
  const router = Router();

  // Resolve legacy office ID or canonical ID -> UserIdentity (BR1)
  router.get('/resolve/:externalId', (req, res, next) => {
    try {
      const user = identityAccess.resolveGlobalUser(req.params.externalId);
      res.json(user);
    } catch (err) {
      next(err);
    }
  });

  // Validate ProjectContext (BR1 & BR2)
  router.post('/validate-context', (req, res, next) => {
    try {
      const ctx = identityAccess.validateContext(extractContext(req));
      res.json({ valid: true, context: ctx });
    } catch (err) {
      next(err);
    }
  });

  // Enterprise Feed Simulator endpoints (IEnterpriseFeeds)
  router.post('/enterprise/clearance', (req, res, next) => {
    try {
      const { globalUserId, projectId, isCleared } = req.body;
      const result = enterpriseFeeds.setClientClearance(globalUserId, projectId, Boolean(isCleared));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/enterprise/certification-suspend', (req, res, next) => {
    try {
      const { certId, isSuspended } = req.body;
      const result = enterpriseFeeds.setCertificationSuspended(certId, Boolean(isSuspended));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/enterprise/hr-status', (req, res, next) => {
    try {
      const { globalUserId, employmentStatus } = req.body;
      const result = enterpriseFeeds.setHRStatus(globalUserId, employmentStatus);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
