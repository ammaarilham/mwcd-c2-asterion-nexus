/**
 * <<ValueObject>> Immutable Value Objects
 * ProjectContext and TimeSlot enforce immutability via Object.freeze(this).
 */

export class ProjectContext {
  /**
   * @param {Object} params
   * @param {string} params.projectId
   * @param {string} params.globalUserId
   * @param {string} params.role
   * @param {boolean} params.clientCleared
   */
  constructor({ projectId, globalUserId, role, clientCleared }) {
    this.projectId = projectId;
    this.globalUserId = globalUserId;
    this.role = role;
    this.clientCleared = Boolean(clientCleared);
    Object.freeze(this);
  }
}

export class TimeSlot {
  /**
   * @param {Object} params
   * @param {string} params.slotStart - ISO DateTime String
   * @param {string} params.slotEnd - ISO DateTime String
   */
  constructor({ slotStart, slotEnd }) {
    if (!slotStart || !slotEnd) {
      throw new Error('TimeSlot requires both slotStart and slotEnd.');
    }
    const startMs = Date.parse(slotStart);
    const endMs = Date.parse(slotEnd);
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      throw new Error('TimeSlot requires valid ISO DateTime strings.');
    }
    if (startMs >= endMs) {
      throw new Error('TimeSlot slotStart must be strictly before slotEnd.');
    }
    this.slotStart = new Date(startMs).toISOString();
    this.slotEnd = new Date(endMs).toISOString();
    Object.freeze(this);
  }

  /**
   * Checks whether this TimeSlot overlaps with another TimeSlot.
   * @param {TimeSlot} otherSlot
   * @returns {boolean}
   */
  overlapsWith(otherSlot) {
    return this.slotStart < otherSlot.slotEnd && this.slotEnd > otherSlot.slotStart;
  }
}
