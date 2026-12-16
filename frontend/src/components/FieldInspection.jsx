import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Lock,
  PenTool,
  RefreshCw,
  ShieldAlert,
  UploadCloud,
  WifiOff,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient.js';
import { OfflineIndexedDBStore } from '../store/OfflineIndexedDBStore.js';

export default function FieldInspection({ context, isOffline, onNotify, onQueueChange }) {
  const [cachedSnapshots, setCachedSnapshots] = useState([]);
  const [pendingQueue, setPendingQueue] = useState([]);
  const [lastSyncedPayload, setLastSyncedPayload] = useState(null);
  const [inspections, setInspections] = useState([]);
  const [errorBanner, setErrorBanner] = useState(null);

  // Form state
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [findings, setFindings] = useState(
    'Monopile MP-12 circumferential weld UT scan completed: zero planar defects above 2mm DAC.'
  );
  const [clientSigHash, setClientSigHash] = useState('');
  const [includeException, setIncludeException] = useState(false);
  const [excRationale, setExcRationale] = useState(
    'Tidal current exceeded 2.5 knots; temporary 48h window extension granted.'
  );
  const [excSupervisorId, setExcSupervisorId] = useState('USR-009');
  const [simulateSuspendedCheck, setSimulateSuspendedCheck] = useState(true);

  // Amendment modal
  const [amendInspId, setAmendInspId] = useState(null);
  const [amendNotes, setAmendNotes] = useState('');

  // Audit Report modal
  const [auditReport, setAuditReport] = useState(null);

  const loadLocalStores = async () => {
    const [snaps, queue] = await Promise.all([
      OfflineIndexedDBStore.getCachedSnapshots(),
      OfflineIndexedDBStore.getPendingQueue(),
    ]);
    setCachedSnapshots(snaps);
    setPendingQueue(queue);
    if (snaps.length > 0 && !selectedVersionId) {
      setSelectedVersionId(snaps[0].versionId);
    }
    onQueueChange?.(queue.length);
  };

  const fetchInspections = async () => {
    if (isOffline) return;
    setErrorBanner(null);
    try {
      const res = await apiRequest('/field-sync/inspections', { context });
      setInspections(res.inspections || []);
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  useEffect(() => {
    loadLocalStores();
    fetchInspections();
  }, [context.globalUserId, context.projectId, context.clientCleared, isOffline]);

  const generateSignatureHash = () => {
    const hash = `CLI-SIG-${context.projectId}-${Date.now().toString(36).toUpperCase()}`;
    setClientSigHash(hash);
  };

  const handleCaptureInspection = async (e) => {
    e.preventDefault();
    setErrorBanner(null);

    if (!selectedVersionId) {
      setErrorBanner({
        code: 'NO_CACHED_VERSION',
        message: 'Cache a ProcedureVersion in Knowledge Hub first to inspect offline.',
      });
      return;
    }

    const payload = {
      versionId: selectedVersionId,
      idempotencyKey: crypto.randomUUID(),
      engineerId: context.globalUserId,
      findings,
      clientSignatureHash: clientSigHash,
      simulateSuspendedCheck,
      exception: includeException
        ? {
            supervisorId: excSupervisorId,
            rationale: excRationale,
            expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
          }
        : null,
    };

    if (isOffline) {
      await OfflineIndexedDBStore.enqueueInspection(payload);
      await loadLocalStores();
      onNotify(
        `Offline Capture: Queued inspection (${payload.idempotencyKey.slice(0, 8)}...) in IndexedDB.`,
        'info'
      );
      setClientSigHash('');
      return;
    }

    // Online direct sync
    try {
      const res = await apiRequest('/field-sync/sync', {
        method: 'POST',
        context,
        body: payload,
      });
      setLastSyncedPayload(payload);
      onNotify(`BR9 Sync: ${res.status} (${res.receipt?.inspectionId}).`, 'success');
      setClientSigHash('');
      fetchInspections();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleSyncQueue = async () => {
    setErrorBanner(null);
    const queue = await OfflineIndexedDBStore.getPendingQueue();
    if (queue.length === 0) {
      onNotify('Sync queue is empty.', 'info');
      return;
    }

    for (const item of queue) {
      try {
        const res = await apiRequest('/field-sync/sync', {
          method: 'POST',
          context,
          body: item,
        });
        await OfflineIndexedDBStore.markSynced(item.idempotencyKey);
        setLastSyncedPayload(item);
        onNotify(`Synced ${item.idempotencyKey.slice(0, 8)}... → ${res.status}`, 'success');
      } catch (err) {
        setErrorBanner({ code: err.code, message: err.message });
        break;
      }
    }
    await loadLocalStores();
    fetchInspections();
  };

  const handleSimulateDuplicateRetry = async () => {
    if (!lastSyncedPayload) {
      onNotify('Sync at least one record first to test duplicate UUID retry.', 'warning');
      return;
    }
    setErrorBanner(null);
    try {
      const res = await apiRequest('/field-sync/sync', {
        method: 'POST',
        context,
        body: lastSyncedPayload,
      });
      onNotify(
        `BR9 Idempotency Verified: Server returned ${res.status} for duplicate key ${lastSyncedPayload.idempotencyKey.slice(0, 8)}...`,
        'success'
      );
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleAttachAmendment = async (e) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
      await apiRequest(`/field-sync/inspections/${amendInspId}/amendments`, {
        method: 'POST',
        context,
        body: { notes: amendNotes },
      });
      onNotify(`BR9: Appended ConsolidatedAmendment to ${amendInspId}.`, 'success');
      setAmendInspId(null);
      setAmendNotes('');
      fetchInspections();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleViewAuditReport = async (inspectionId) => {
    setErrorBanner(null);
    try {
      const res = await apiRequest(`/field-sync/inspections/${inspectionId}/audit-report`, {
        context,
      });
      setAuditReport(res.report);
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-indigo-400" />
          Field Inspection &amp; Offline Sync (UC09–UC11)
        </h2>
        <p className="text-xs text-slate-400">
          Offline IndexedDB capture, idempotent sync, dual-record reconciliation &amp; audit evidence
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

      {/* Pending Offline Sync Queue Banner */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <WifiOff className={`w-4 h-4 ${isOffline ? 'text-amber-400' : 'text-slate-400'}`} />
          <span className="text-slate-200 font-medium">
            Offline Queue: <span className="text-indigo-400 font-mono">{pendingQueue.length}</span> pending
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleSyncQueue}
            disabled={isOffline || pendingQueue.length === 0}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-600 disabled:bg-slate-800 disabled:text-slate-500 hover:bg-indigo-500 text-white rounded-lg text-xs font-medium"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            Sync Now
          </button>
          <button
            onClick={handleSimulateDuplicateRetry}
            disabled={isOffline || !lastSyncedPayload}
            className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 disabled:text-slate-600 hover:bg-slate-700 border border-slate-700 text-amber-300 rounded-lg text-xs font-medium"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Simulate Duplicate Retry
          </button>
        </div>
      </div>

      {/* Offline Field Capture Form */}
      <form
        onSubmit={handleCaptureInspection}
        className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 space-y-3"
      >
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Capture Field Inspection (Works Offline)
        </h3>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            Cached ProcedureVersion Baseline ({cachedSnapshots.length} available offline)
          </label>
          <select
            value={selectedVersionId}
            onChange={(e) => setSelectedVersionId(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
          >
            <option value="">-- Select cached version --</option>
            {cachedSnapshots.map((s) => (
              <option key={s.versionId} value={s.versionId}>
                {s.versionId} — {s.procedureTitle || s.procedureId} (v{s.versionNumber})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Field Findings</label>
          <textarea
            rows={2}
            value={findings}
            onChange={(e) => setFindings(e.target.value)}
            required
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
          />
        </div>

        {/* Optional Supervisor Field Exception (UC10) */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5 space-y-2">
          <label className="flex items-center gap-2 text-xs text-amber-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeException}
              onChange={(e) => setIncludeException(e.target.checked)}
            />
            Attach Supervisor Temporary Field Exception (UC10)
          </label>
          {includeException && (
            <div className="space-y-1.5 pt-1">
              <input
                type="text"
                value={excSupervisorId}
                onChange={(e) => setExcSupervisorId(e.target.value)}
                placeholder="Supervisor ID (e.g. USR-009)"
                className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={excRationale}
                onChange={(e) => setExcRationale(e.target.value)}
                placeholder="Exception rationale..."
                className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white"
              />
            </div>
          )}
        </div>

        {/* Client Signature Hash */}
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            Client Representative Digital Signature Hash (BR9)
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={clientSigHash}
              onChange={(e) => setClientSigHash(e.target.value)}
              placeholder="Click Sign to generate client signature hash..."
              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-emerald-300"
            />
            <button
              type="button"
              onClick={generateSignatureHash}
              className="flex items-center gap-1 px-3 py-2 bg-emerald-700/30 hover:bg-emerald-700/50 border border-emerald-600/50 text-emerald-200 rounded-lg text-xs font-medium"
            >
              <PenTool className="w-3.5 h-3.5" />
              Client Sign
            </button>
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition"
        >
          {isOffline ? 'Save to Offline IndexedDB Queue' : 'Submit & Sync Inspection'}
        </button>
      </form>

      {/* Committed Inspection Records */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Committed ClientSignedRecords ({inspections.length})
        </h3>
        {inspections.map((insp) => (
          <div
            key={insp.inspectionId}
            className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-semibold text-indigo-400">
                  {insp.inspectionId}
                </span>
                <span className="text-[11px] text-slate-400">{insp.versionId}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {insp.complianceAlert && (
                  <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-950 text-rose-300 border border-rose-700/60">
                    <AlertTriangle className="w-3 h-3" />
                    BR9 Compliance Alert
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/50">
                  <Lock className="w-3 h-3" />
                  Immutable
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-200">{insp.findings}</p>
            <div className="text-[10px] font-mono text-slate-500">
              UUID: {insp.idempotencyKey} · Sig: {insp.clientSignatureHash}
            </div>

            {/* Exceptions & Amendments */}
            {(insp.exceptions || []).map((ex) => (
              <div
                key={ex.exceptionId}
                className="bg-amber-950/30 border border-amber-800/50 rounded-md p-2 text-[11px] text-amber-200"
              >
                <span className="font-semibold">FieldException ({ex.supervisorId}):</span> {ex.rationale}
              </div>
            ))}
            {(insp.amendments || []).map((am) => (
              <div
                key={am.amendmentId}
                className="bg-indigo-950/30 border border-indigo-800/50 rounded-md p-2 text-[11px] text-indigo-200"
              >
                <span className="font-semibold">Amendment ({am.authorUserId}):</span> {am.revisedFindings}
              </div>
            ))}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={() => setAmendInspId(insp.inspectionId)}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-[11px] text-slate-200"
              >
                + Attach Amendment (BR9)
              </button>
              <button
                onClick={() => handleViewAuditReport(insp.inspectionId)}
                className="flex items-center gap-1 px-2.5 py-1 bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/50 rounded-lg text-[11px] text-indigo-200"
              >
                <FileText className="w-3 h-3" />
                Audit Evidence Report (UC11)
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Attach Amendment Modal */}
      {amendInspId && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleAttachAmendment}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-md space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">
              Attach ConsolidatedAmendment (BR9)
            </h3>
            <p className="text-xs text-slate-400">
              Original signed findings remain immutable; amendment is appended as a linked record.
            </p>
            <textarea
              rows={3}
              value={amendNotes}
              onChange={(e) => setAmendNotes(e.target.value)}
              required
              placeholder="Enter office engineering review notes..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAmendInspId(null)}
                className="px-3 py-1.5 text-xs text-slate-300 bg-slate-800 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 rounded-lg"
              >
                Append Amendment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audit Evidence Report Modal (UC11) */}
      {auditReport && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-lg max-h-[85vh] overflow-y-auto space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Audit Evidence Report: {auditReport.reportId}
              </h3>
              <button
                onClick={() => setAuditReport(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="text-xs bg-slate-950 rounded-lg p-2.5 border border-slate-800 space-y-1">
              <div className="text-slate-300 font-medium">
                Project: {auditReport.project.projectId} — {auditReport.project.title}
              </div>
              {auditReport.project.isRestricted && (
                <div className="text-amber-300 text-[11px]">
                  Restricted Project: External partner metadata redacted (UC11 Exc 2a).
                </div>
              )}
            </div>

            <div className="text-xs bg-slate-950 rounded-lg p-2.5 border border-slate-800 space-y-1">
              <div className="font-semibold text-indigo-300">Procedure Snapshot ({auditReport.procedureSnapshot.versionId})</div>
              {auditReport.procedureSnapshot.sections.map((s) => (
                <div key={s.sectionId} className="border-t border-slate-800 pt-1.5 mt-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="font-medium text-slate-200">{s.heading}</span>
                    <span className={s.ipStatus === 'WITHDRAWN' ? 'text-rose-400' : 'text-emerald-400'}>
                      {s.ipStatus}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">{s.content}</div>
                </div>
              ))}
            </div>

            <div className="text-xs bg-slate-950 rounded-lg p-2.5 border border-slate-800 space-y-1">
              <div className="font-semibold text-emerald-300">ClientSignedRecord (Immutable)</div>
              <div className="text-slate-200">{auditReport.clientSignedRecord.findings}</div>
              <div className="text-[10px] font-mono text-slate-400">
                Sig: {auditReport.clientSignedRecord.clientSignatureHash}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
