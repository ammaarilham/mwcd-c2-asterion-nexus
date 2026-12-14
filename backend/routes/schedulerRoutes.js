import { Router } from 'express';
import { extractContext } from './identityRoutes.js';

export function createSchedulerRoutes(specialistScheduler) {
  const router = Router();

  router.get('/specialists', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const specialists = specialistScheduler.listSpecialists(ctx);
      res.json({ specialists });
    } catch (err) {
      next(err);
    }
  });

  router.get('/bookings', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const bookings = specialistScheduler.listBookings(ctx);
      res.json({ bookings });
    } catch (err) {
      next(err);
    }
  });

  // UC07 / BR7: Lock partial-day booking with atomic overlap + cert expiry check
  router.post('/bookings', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const booking = specialistScheduler.lockBooking(ctx, req.body);
      res.status(201).json({ booking });
    } catch (err) {
      next(err);
    }
  });

  // UC08 / BR8: Replace specialist -> resets clientApproved = false
  router.post('/bookings/:bookingId/replace', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const result = specialistScheduler.replaceSpecialist(
        ctx,
        req.params.bookingId,
        req.body.newSpecialistId
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Client Representative approval / re-approval
  router.post('/bookings/:bookingId/approve', (req, res, next) => {
    try {
      const ctx = extractContext(req);
      const booking = specialistScheduler.approveBookingByClient(ctx, req.params.bookingId);
      res.json({ booking });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
