import { Router } from 'express';
import { extractContext } from './identityRoutes.js';

export function createTelemetryRoutes(telemetryPrivacy) {
  const router = Router();

  // UC12 / BR10: Privacy-Safe Regional KPIs (k >= 5)
  router.get('/kpis', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const region = req.query.region || 'EMEA';
      const minimumCohort = req.query.minimumCohort !== undefined ? Number(req.query.minimumCohort) : 5;
      const kpis = telemetryPrivacy.getRegionalKPIs(ctx, region, minimumCohort);
      res.json(kpis);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
