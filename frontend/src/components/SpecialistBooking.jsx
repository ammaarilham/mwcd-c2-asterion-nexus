import React, { useEffect, useState } from 'react';
import {
  Award,
  CalendarClock,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient.js';

export default function SpecialistBooking({ context, isOffline, onNotify }) {
  const [specialists, setSpecialists] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [errorBanner, setErrorBanner] = useState(null);

  const [selectedSpec, setSelectedSpec] = useState('SPEC-01');
  const [slotStart, setSlotStart] = useState('2026-12-19T09:00');
  const [slotEnd, setSlotEnd] = useState('2026-12-19T13:00');

  // Replacement modal state
  const [replaceBookingId, setReplaceBookingId] = useState(null);
  const [replacementSpecId, setReplacementSpecId] = useState('SPEC-02');

  const fetchData = async () => {
    setErrorBanner(null);
    try {
      const [specRes, bkgRes] = await Promise.all([
        apiRequest('/scheduler/specialists', { context }),
        apiRequest('/scheduler/bookings', { context }),
      ]);
      setSpecialists(specRes.specialists || []);
      setBookings(bkgRes.bookings || []);
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  useEffect(() => {
    if (context?.globalUserId && context?.projectId) {
      fetchData();
    }
  }, [context.globalUserId, context.projectId, context.clientCleared, isOffline]);

  const handleLockBooking = async (e) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
      const res = await apiRequest('/scheduler/bookings', {
        method: 'POST',
        context,
        body: {
          specialistId: selectedSpec,
          slotStart: new Date(slotStart).toISOString(),
          slotEnd: new Date(slotEnd).toISOString(),
        },
      });
      onNotify(`BR7: Locked booking ${res.booking.bookingId} for ${res.booking.specialistName}.`, 'success');
      fetchData();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleReplaceSpecialist = async (e) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
      const res = await apiRequest(`/scheduler/bookings/${replaceBookingId}/replace`, {
        method: 'POST',
        context,
        body: { newSpecialistId: replacementSpecId },
      });
      onNotify(res.message || 'BR8: Specialist replaced; client re-approval required.', 'warning');
      setReplaceBookingId(null);
      fetchData();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleClientApprove = async (bookingId) => {
    setErrorBanner(null);
    try {
      await apiRequest(`/scheduler/bookings/${bookingId}/approve`, {
        method: 'POST',
        context,
      });
      onNotify(`Booking ${bookingId} approved by Client Representative.`, 'success');
      fetchData();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-indigo-400" />
          Specialist Scheduler (UC07–UC08)
        </h2>
        <p className="text-xs text-slate-400">
          Atomic partial-day TimeSlot locking, full-duration cert validation &amp; BR8 re-approval
        </p>
      </div>

      {errorBanner && (
        <div className="bg-rose-950/70 border border-rose-500/60 rounded-xl p-3 flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="text-xs">
            <div className="font-semibold text-rose-300">{errorBanner.code}</div>
            <div className="text-rose-200 mt-0.5">{errorBanner.message}</div>
          </div>
        </div>
      )}

      {/* Specialist Roster */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {specialists.map((sp) => (
          <div
            key={sp.specialistId}
            className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white">{sp.fullName}</span>
              <span className="text-[11px] font-mono text-indigo-400">{sp.specialistId}</span>
            </div>
            <div className="text-[11px] text-slate-400">{sp.homeOffice}</div>
            <div className="flex flex-wrap gap-1">
              {sp.certifications.map((c) => (
                <span
                  key={c.certId}
                  className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-medium ${
                    c.isSuspended
                      ? 'bg-rose-950 text-rose-300 border border-rose-700/60'
                      : 'bg-emerald-950/70 text-emerald-300 border border-emerald-700/50'
                  }`}
                >
                  <Award className="w-3 h-3" />
                  {c.certCode} (until {c.validUntil.slice(0, 10)})
                  {c.isSuspended ? ' · SUSPENDED' : ''}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Lock Partial-Day Booking Form (UC07 / BR7) */}
      <form
        onSubmit={handleLockBooking}
        className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Lock Partial-Day Assignment (BR7)
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Specialist</label>
            <select
              value={selectedSpec}
              onChange={(e) => setSelectedSpec(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
            >
              {specialists.map((s) => (
                <option key={s.specialistId} value={s.specialistId}>
                  {s.fullName} ({s.specialistId})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Slot Start</label>
            <input
              type="datetime-local"
              value={slotStart}
              onChange={(e) => setSlotStart(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Slot End</label>
            <input
              type="datetime-local"
              value={slotEnd}
              onChange={(e) => setSlotEnd(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
            />
          </div>
        </div>

        {/* Quick Demo Presets */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedSpec('SPEC-01');
              setSlotStart('2026-12-18T10:00');
              setSlotEnd('2026-12-18T14:00');
            }}
            className="text-[11px] px-2 py-1 bg-slate-800 hover:bg-slate-700 text-amber-300 rounded-md"
          >
            Preset: Overlap Conflict (SPEC-01)
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedSpec('SPEC-02');
              setSlotStart('2026-12-19T09:00');
              setSlotEnd('2026-12-22T17:00');
            }}
            className="text-[11px] px-2 py-1 bg-slate-800 hover:bg-slate-700 text-rose-300 rounded-md"
          >
            Preset: Mid-Assignment Cert Expiry (SPEC-02)
          </button>
        </div>

        <button
          type="submit"
          className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition"
        >
          Lock Booking Atomically
        </button>
      </form>

      {/* Active Bookings */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5" />
          Project Bookings ({bookings.length})
        </h3>
        {bookings.map((b) => (
          <div
            key={b.bookingId}
            className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-mono text-indigo-400">{b.bookingId}</span>
                <div className="text-sm font-semibold text-white">{b.specialistName}</div>
              </div>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                  b.clientApproved
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50'
                    : 'bg-amber-950 text-amber-300 border border-amber-700/50'
                }`}
              >
                {b.clientApproved ? 'Client Approved' : 'Client Re-Approval Required (BR8)'}
              </span>
            </div>
            <div className="text-xs text-slate-400 font-mono">
              {new Date(b.slot.slotStart).toLocaleString()} → {new Date(b.slot.slotEnd).toLocaleString()}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={() => {
                  setReplaceBookingId(b.bookingId);
                  setReplacementSpecId(b.specialistId === 'SPEC-01' ? 'SPEC-02' : 'SPEC-01');
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                Replace Specialist (BR8)
              </button>
              {!b.clientApproved && (
                <button
                  onClick={() => handleClientApprove(b.bookingId)}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/50 rounded-lg text-xs text-emerald-200"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Approve as Client Rep
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Replace Specialist Modal */}
      {replaceBookingId && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleReplaceSpecialist}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-md space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">Replace Specialist (UC08 / BR8)</h3>
            <p className="text-xs text-slate-400">
              Replacing a specialist automatically resets <code className="text-amber-300">clientApproved = false</code>.
            </p>
            <select
              value={replacementSpecId}
              onChange={(e) => setReplacementSpecId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
            >
              {specialists.map((s) => (
                <option key={s.specialistId} value={s.specialistId}>
                  {s.fullName} ({s.specialistId})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReplaceBookingId(null)}
                className="px-3 py-1.5 text-xs text-slate-300 bg-slate-800 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-white bg-amber-600 rounded-lg"
              >
                Confirm Replacement
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
