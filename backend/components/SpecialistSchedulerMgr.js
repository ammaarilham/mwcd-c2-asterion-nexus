import { v4 as uuidv4 } from 'uuid';
import { Booking } from '../domain/coreTypes.js';
import { TimeSlot } from '../domain/valueObjects.js';
import { DomainError } from './EnterpriseIntegrationAdapter.js';

/**
 * <<BusinessComponent>> SpecialistSchedulerMgr
 * Implements ISpecialistScheduler (BR7, BR8).
 * Requires IIdentityAccess and IEnterpriseFeeds.
 */
export class SpecialistSchedulerMgr {
  constructor(db, identityAccess, enterpriseFeeds) {
    this.db = db;
    this.identityAccess = identityAccess;
    this.enterpriseFeeds = enterpriseFeeds;
  }

  _hydrateBooking(row) {
    const specialist = this.db.get(
      `SELECT s.*, u.fullName FROM specialists s JOIN users u ON s.globalUserId = u.globalUserId WHERE s.specialistId = ?`,
      [row.specialistId]
    );
    return {
      bookingId: row.bookingId,
      projectId: row.projectId,
      specialistId: row.specialistId,
      specialistName: specialist?.fullName || row.specialistId,
      requestedByUserId: row.requestedByUserId,
      slot: new TimeSlot({ slotStart: row.slotStart, slotEnd: row.slotEnd }),
      clientApproved: Boolean(row.clientApproved),
    };
  }

  listSpecialists(rawCtx) {
    this.identityAccess.validateContext(rawCtx);
    const rows = this.db.all(
      `SELECT s.*, u.fullName FROM specialists s JOIN users u ON s.globalUserId = u.globalUserId`
    );
    return rows.map((r) => {
      const certs = this.db.all('SELECT * FROM certifications WHERE specialistId = ?', [
        r.specialistId,
      ]);
      return {
        specialistId: r.specialistId,
        globalUserId: r.globalUserId,
        fullName: r.fullName,
        homeOffice: r.homeOffice,
        skills: JSON.parse(r.skills || '[]'),
        certifications: certs.map((c) => ({ ...c, isSuspended: Boolean(c.isSuspended) })),
      };
    });
  }

  listBookings(rawCtx) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    const rows = this.db.all('SELECT * FROM bookings WHERE projectId = ? ORDER BY slotStart ASC', [
      ctx.projectId,
    ]);
    return rows.map((r) => this._hydrateBooking(r));
  }

  /**
   * BR7: Atomically check:
   * 1. No overlapping booking for specialistId
   * 2. Active, non-suspended certification valid through slot.slotEnd
   * 3. Client clearance valid for project (via validateContext + specialist clearance check)
   */
  lockBooking(rawCtx, bookingInput) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(
      ctx,
      ['Project Manager', 'Supervisor', 'Regional Engineering Lead'],
      'lock a specialist booking'
    );
    const { specialistId, slotStart, slotEnd } = bookingInput;

    let slot;
    try {
      slot = new TimeSlot({ slotStart, slotEnd });
    } catch (err) {
      throw new DomainError(err.message, 400, 'INVALID_TIMESLOT');
    }

    const spec = this.db.get('SELECT * FROM specialists WHERE specialistId = ?', [specialistId]);
    if (!spec) {
      throw new DomainError(`Specialist '${specialistId}' not found.`, 404, 'SPECIALIST_NOT_FOUND');
    }

    const specHr = this.enterpriseFeeds.fetchHRStatus(spec.globalUserId);
    if (!specHr.isActive) {
      throw new DomainError(
        `BR1/BR7 HR Inactive: Specialist '${specialistId}' is inactive in HR (${specHr.employmentStatus}).`,
        403,
        'BR7_SPECIALIST_HR_INACTIVE'
      );
    }

    // Check full-duration certification (BR7)
    const certCheck = this.enterpriseFeeds.verifyCertification(specialistId, slot.slotEnd);
    if (!certCheck.isValid) {
      if (certCheck.anySuspended) {
        throw new DomainError(
          `BR7 Certification Suspended: Specialist '${specialistId}' has a suspended certification and cannot be booked.`,
          403,
          'BR7_CERT_SUSPENDED'
        );
      }
      if (certCheck.expiringCert) {
        throw new DomainError(
          `BR7 Mid-Assignment Certification Expiry: Certification '${certCheck.expiringCert.certCode}' expires at ${certCheck.expiringCert.validUntil}, before booking ends at ${slot.slotEnd}.`,
          409,
          'BR7_CERT_EXPIRES_MID_ASSIGNMENT'
        );
      }
      throw new DomainError(
        `BR7 Certification Invalid: Specialist '${specialistId}' has no valid certification through ${slot.slotEnd}.`,
        403,
        'BR7_NO_VALID_CERT'
      );
    }

    // Check client clearance for the specialist on this project
    const specClearance = this.enterpriseFeeds.checkClientClearance(spec.globalUserId, ctx.projectId);
    if (!specClearance.isCleared) {
      throw new DomainError(
        `BR7 Clearance Denied: Specialist '${specialistId}' lacks client clearance for project '${ctx.projectId}'.`,
        403,
        'BR7_SPECIALIST_NOT_CLEARED'
      );
    }

    // Atomic overlap check & insert
    const bookingId = `BKG-${uuidv4().slice(0, 6).toUpperCase()}`;
    const booking = this.db.transaction(() => {
      const existing = this.db.all('SELECT * FROM bookings WHERE specialistId = ?', [specialistId]);
      for (const row of existing) {
        const existingSlot = new TimeSlot({ slotStart: row.slotStart, slotEnd: row.slotEnd });
        if (slot.overlapsWith(existingSlot)) {
          throw new DomainError(
            `BR7 Overlap Conflict: Specialist '${specialistId}' already booked (${row.slotStart} to ${row.slotEnd}).`,
            409,
            'BR7_SLOT_OVERLAP'
          );
        }
      }

      const newBooking = new Booking({
        bookingId,
        projectId: ctx.projectId,
        specialistId,
        requestedByUserId: ctx.globalUserId,
        slot,
        clientApproved: false,
      });

      this.db.run(
        `INSERT INTO bookings (bookingId, projectId, specialistId, requestedByUserId, slotStart, slotEnd, clientApproved)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          newBooking.bookingId,
          newBooking.projectId,
          newBooking.specialistId,
          newBooking.requestedByUserId,
          newBooking.slot.slotStart,
          newBooking.slot.slotEnd,
          0,
        ]
      );
      return newBooking;
    });

    return this._hydrateBooking({
      bookingId: booking.bookingId,
      projectId: booking.projectId,
      specialistId: booking.specialistId,
      requestedByUserId: booking.requestedByUserId,
      slotStart: booking.slot.slotStart,
      slotEnd: booking.slot.slotEnd,
      clientApproved: 0,
    });
  }

  /**
   * BR8: Replace specialist on an existing booking.
   * Verifies new specialist eligibility/certification/overlap and resets clientApproved = false.
   */
  replaceSpecialist(rawCtx, bookingId, newSpecialistId) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(
      ctx,
      ['Project Manager', 'Supervisor', 'Regional Engineering Lead'],
      'replace a booked specialist'
    );
    const existingRow = this.db.get('SELECT * FROM bookings WHERE bookingId = ?', [bookingId]);
    if (!existingRow) {
      throw new DomainError(`Booking '${bookingId}' not found.`, 404, 'BOOKING_NOT_FOUND');
    }
    if (existingRow.projectId !== ctx.projectId) {
      throw new DomainError(
        `BR2 Tenant Isolation: Booking '${bookingId}' belongs to project '${existingRow.projectId}', not '${ctx.projectId}'.`,
        403,
        'BR2_CROSS_TENANT_ACCESS_DENIED'
      );
    }

    const spec = this.db.get('SELECT * FROM specialists WHERE specialistId = ?', [newSpecialistId]);
    if (!spec) {
      throw new DomainError(`Specialist '${newSpecialistId}' not found.`, 404, 'SPECIALIST_NOT_FOUND');
    }

    const specHr = this.enterpriseFeeds.fetchHRStatus(spec.globalUserId);
    if (!specHr.isActive) {
      throw new DomainError(
        `BR1/BR8 HR Inactive: Replacement specialist '${newSpecialistId}' is inactive in HR.`,
        403,
        'BR8_SPECIALIST_HR_INACTIVE'
      );
    }

    const slot = new TimeSlot({ slotStart: existingRow.slotStart, slotEnd: existingRow.slotEnd });

    const certCheck = this.enterpriseFeeds.verifyCertification(newSpecialistId, slot.slotEnd);
    if (!certCheck.isValid) {
      throw new DomainError(
        `BR7/BR8 Replacement Blocked: Specialist '${newSpecialistId}' lacks valid certification through ${slot.slotEnd}.`,
        409,
        'BR8_REPLACEMENT_CERT_INVALID'
      );
    }

    const specClearance = this.enterpriseFeeds.checkClientClearance(spec.globalUserId, ctx.projectId);
    if (!specClearance.isCleared) {
      throw new DomainError(
        `BR8 Replacement Blocked: Specialist '${newSpecialistId}' lacks client clearance for '${ctx.projectId}'.`,
        403,
        'BR8_REPLACEMENT_NOT_CLEARED'
      );
    }

    this.db.transaction(() => {
      const otherBookings = this.db.all(
        'SELECT * FROM bookings WHERE specialistId = ? AND bookingId != ?',
        [newSpecialistId, bookingId]
      );
      for (const row of otherBookings) {
        const otherSlot = new TimeSlot({ slotStart: row.slotStart, slotEnd: row.slotEnd });
        if (slot.overlapsWith(otherSlot)) {
          throw new DomainError(
            `BR7/BR8 Overlap Conflict: Replacement specialist '${newSpecialistId}' is already booked during this slot.`,
            409,
            'BR8_SLOT_OVERLAP'
          );
        }
      }

      // BR8: Automatically reset clientApproved = false
      this.db.run('UPDATE bookings SET specialistId = ?, clientApproved = 0 WHERE bookingId = ?', [
        newSpecialistId,
        bookingId,
      ]);
    });

    const updated = this.db.get('SELECT * FROM bookings WHERE bookingId = ?', [bookingId]);
    return {
      ...this._hydrateBooking(updated),
      reApprovalRequired: true,
      message: 'BR8: Specialist replaced; clientApproved reset to false pending Client Representative re-approval.',
    };
  }

  /**
   * Client Representative approves (or re-approves after BR8 reset) a booking.
   */
  approveBookingByClient(rawCtx, bookingId) {
    const ctx = this.identityAccess.validateContext(rawCtx);
    this.identityAccess.requireRole(ctx, ['Client Representative'], 'approve a specialist booking');
    const existingRow = this.db.get('SELECT * FROM bookings WHERE bookingId = ?', [bookingId]);
    if (!existingRow) {
      throw new DomainError(`Booking '${bookingId}' not found.`, 404, 'BOOKING_NOT_FOUND');
    }
    if (existingRow.projectId !== ctx.projectId) {
      throw new DomainError(
        `BR2 Tenant Isolation: Booking '${bookingId}' belongs to project '${existingRow.projectId}', not '${ctx.projectId}'.`,
        403,
        'BR2_CROSS_TENANT_ACCESS_DENIED'
      );
    }

    this.db.run('UPDATE bookings SET clientApproved = 1 WHERE bookingId = ?', [bookingId]);
    const updated = this.db.get('SELECT * FROM bookings WHERE bookingId = ?', [bookingId]);
    return this._hydrateBooking(updated);
  }
}
