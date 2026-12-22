import React, { useEffect, useState } from 'react';
import { Award, RefreshCw, ShieldAlert, UserCheck } from 'lucide-react';
import { apiRequest } from '../services/apiClient.js';
import { FloatingInput, FloatingSelect } from './MaterialInputs.jsx';

export default function SpecialistBooking({ context, isOffline, onNotify }) {
  const [specialists, setSpecialists] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [errorBanner, setErrorBanner] = useState(null);

  const [selectedSpec, setSelectedSpec] = useState('SPEC-01');
  const [slotStart, setSlotStart] = useState('2026-12-19T09:00');
  const [slotEnd, setSlotEnd] = useState('2026-12-19T13:00');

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
      onNotify(`Locked ${res.booking.bookingId} (${res.booking.specialistName}).`, 'success');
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
      onNotify(res.message || 'Specialist replaced; client re-approval required.', 'warning');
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
      onNotify(`Approved ${bookingId}.`, 'success');
      fetchData();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  return (
    <div className="space-y-4">
      {errorBanner && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs">
            <div className="font-semibold text-red-900">{errorBanner.code}</div>
            <div className="text-red-700 mt-0.5">{errorBanner.message}</div>
          </div>
        </div>
      )}

      {/* Specialist Roster */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {specialists.map((sp) => (
          <div
            key={sp.specialistId}
            className="bg-white border border-zinc-200 rounded-xl p-3.5 space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-zinc-950">{sp.fullName}</span>
              <span className="text-[11px] font-mono text-zinc-400">{sp.specialistId}</span>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {sp.certifications.map((c) => (
                <span
                  key={c.certId}
                  className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-medium ${
                    c.isSuspended
                      ? 'bg-red-600 text-white'
                      : 'bg-zinc-100 text-zinc-700'
                  }`}
                >
                  <Award className="w-3 h-3" />
                  {c.certCode} · {c.validUntil.slice(0, 10)}
                  {c.isSuspended ? ' (SUSPENDED)' : ''}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Lock Partial-Day Booking */}
      <form
        onSubmit={handleLockBooking}
        className="bg-white border border-zinc-200 rounded-xl p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Schedule Assignment
          </h2>
          <div className="flex gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setSelectedSpec('SPEC-01');
                setSlotStart('2026-12-18T10:00');
                setSlotEnd('2026-12-18T14:00');
              }}
              className="text-zinc-500 hover:text-red-600 underline"
            >
              Overlap Test
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedSpec('SPEC-02');
                setSlotStart('2026-12-19T09:00');
                setSlotEnd('2026-12-22T17:00');
              }}
              className="text-zinc-500 hover:text-red-600 underline"
            >
              Expiry Test
            </button>
          </div>
        </div>

        <FloatingSelect
          id="bkg-spec"
          label="Specialist"
          value={selectedSpec}
          onChange={(e) => setSelectedSpec(e.target.value)}
        >
          {specialists.map((s) => (
            <option key={s.specialistId} value={s.specialistId}>
              {s.fullName} ({s.specialistId})
            </option>
          ))}
        </FloatingSelect>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FloatingInput
            id="bkg-start"
            label="Slot Start"
            type="datetime-local"
            value={slotStart}
            onChange={(e) => setSlotStart(e.target.value)}
          />
          <FloatingInput
            id="bkg-end"
            label="Slot End"
            type="datetime-local"
            value={slotEnd}
            onChange={(e) => setSlotEnd(e.target.value)}
          />
        </div>

        <button
          type="submit"
          className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg transition"
        >
          Lock Booking
        </button>
      </form>

      {/* Bookings List */}
      <div className="space-y-2.5">
        {bookings.length === 0 && !errorBanner && (
          <div className="bg-white border border-zinc-200 rounded-xl p-5 text-center text-xs text-zinc-500">
            No specialist bookings for this project.
          </div>
        )}
        {bookings.map((b) => (
          <div
            key={b.bookingId}
            className="bg-white border border-zinc-200 rounded-xl p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-mono text-zinc-400">{b.bookingId}</span>
                <div className="text-sm font-semibold text-zinc-950">{b.specialistName}</div>
              </div>
              <span
                className={`text-[11px] px-2.5 py-0.5 rounded-full font-medium ${
                  b.clientApproved
                    ? 'bg-zinc-900 text-white'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {b.clientApproved ? 'Approved' : 'Re-Approval Required'}
              </span>
            </div>

            <div className="text-xs text-zinc-500 font-mono">
              {new Date(b.slot.slotStart).toLocaleString()} → {new Date(b.slot.slotEnd).toLocaleString()}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={() => {
                  setReplaceBookingId(b.bookingId);
                  setReplacementSpecId(b.specialistId === 'SPEC-01' ? 'SPEC-02' : 'SPEC-01');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-zinc-300 hover:border-zinc-900 rounded-lg text-xs font-medium text-zinc-800 transition"
              >
                <RefreshCw className="w-3.5 h-3.5 text-red-600" />
                Replace Specialist
              </button>
              {!b.clientApproved && (
                <button
                  onClick={() => handleClientApprove(b.bookingId)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 rounded-lg text-xs font-medium text-white transition"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Client Approve
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Replace Specialist Modal */}
      {replaceBookingId && (
        <div className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReplaceSpecialist}
            className="bg-white border border-zinc-200 rounded-xl p-5 w-full max-w-md space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-sm font-semibold text-zinc-950">Replace Specialist</h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Resets <code className="font-mono text-red-600">clientApproved = false</code>.
              </p>
            </div>
            <FloatingSelect
              id="rep-spec"
              label="Replacement Specialist"
              value={replacementSpecId}
              onChange={(e) => setReplacementSpecId(e.target.value)}
            >
              {specialists.map((s) => (
                <option key={s.specialistId} value={s.specialistId}>
                  {s.fullName} ({s.specialistId})
                </option>
              ))}
            </FloatingSelect>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReplaceBookingId(null)}
                className="px-3.5 py-2 text-xs font-medium text-zinc-600 hover:text-zinc-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                Confirm
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
