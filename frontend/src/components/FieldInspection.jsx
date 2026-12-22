import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Lock,
  PenTool,
  RefreshCw,
  ShieldAlert,
  UploadCloud,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient.js';
import { OfflineIndexedDBStore } from '../store/OfflineIndexedDBStore.js';
import { FloatingInput, FloatingSelect, FloatingTextarea } from './MaterialInputs.jsx';

export default function FieldInspection({ context, isOffline, onNotify, onQueueChange }) {
  const [cachedSnapshots, setCachedSnapshots] = useState([]);
  const [pendingQueue, setPendingQueue] = useState([]);
  const [lastSyncedPayload, setLastSyncedPayload] = useState(null);
  const [inspections, setInspections] = useState([]);
  const [errorBanner, setErrorBanner] = useState(null);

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
  const [excAuthToken, setExcAuthToken] = useState(null);

  const [amendInspId, setAmendInspId] = useState(null);
  const [amendNotes, setAmendNotes] = useState('');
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
    setClientSigHash(`CLI-SIG-${context.projectId}-${Date.now().toString(36).toUpperCase()}`);
  };

  const handleCaptureInspection = async (e) => {
    e.preventDefault();
    setErrorBanner(null);

    if (!selectedVersionId) {
      setErrorBanner({
        code: 'NO_CACHED_VERSION',
        message: 'Cache a ProcedureVersion in Knowledge Hub first.',
      });
      return;
    }

    const payload = {
      versionId: selectedVersionId,
      idempotencyKey: crypto.randomUUID(),
      engineerId: context.globalUserId,
      findings,
      clientSignatureHash: clientSigHash,
      simulateSuspendedCheck: true,
      exception: includeException
        ? excAuthToken || {
            supervisorId: excSupervisorId,
            rationale: excRationale,
            expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
          }
        : null,
    };

    if (isOffline) {
      await OfflineIndexedDBStore.enqueueInspection(payload);
      await loadLocalStores();
      onNotify(`Queued offline (${payload.idempotencyKey.slice(0, 8)}…).`, 'info');
      setClientSigHash('');
      return;
    }

    try {
      const res = await apiRequest('/field-sync/sync', {
        method: 'POST',
        context,
        body: payload,
      });
      setLastSyncedPayload(payload);
      onNotify(`Synced: ${res.status} (${res.receipt?.inspectionId}).`, 'success');
      setClientSigHash('');
      fetchInspections();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleSyncQueue = async () => {
    setErrorBanner(null);
    const queue = await OfflineIndexedDBStore.getPendingQueue();
    if (queue.length === 0) return;

    for (const item of queue) {
      try {
        const res = await apiRequest('/field-sync/sync', {
          method: 'POST',
          context,
          body: item,
        });
        await OfflineIndexedDBStore.markSynced(item.idempotencyKey);
        setLastSyncedPayload(item);
        onNotify(`Synced ${item.idempotencyKey.slice(0, 8)}… → ${res.status}`, 'success');
      } catch (err) {
        setErrorBanner({ code: err.code, message: err.message });
        break;
      }
    }
    await loadLocalStores();
    fetchInspections();
  };

  const handleSimulateDuplicateRetry = async () => {
    if (!lastSyncedPayload) return;
    setErrorBanner(null);
    try {
      const res = await apiRequest('/field-sync/sync', {
        method: 'POST',
        context,
        body: lastSyncedPayload,
      });
      onNotify(
        `Idempotency: ${res.status} (${lastSyncedPayload.idempotencyKey.slice(0, 8)}…)`,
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
      onNotify(`Appended ConsolidatedAmendment to ${amendInspId}.`, 'success');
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
      {errorBanner && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs">
            <div className="font-semibold text-red-900">{errorBanner.code}</div>
            <div className="text-red-700 mt-0.5">{errorBanner.message}</div>
          </div>
        </div>
      )}

      {/* Sync Queue Bar */}
      {(pendingQueue.length > 0 || lastSyncedPayload) && (
        <div className="bg-white border border-zinc-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-zinc-600">
            Offline Queue: <strong className="font-mono text-zinc-950">{pendingQueue.length}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSyncQueue}
              disabled={isOffline || pendingQueue.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 disabled:bg-zinc-200 disabled:text-zinc-400 hover:bg-red-700 text-white rounded-lg text-xs font-medium transition"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Sync Now
            </button>
            {lastSyncedPayload && (
              <button
                onClick={handleSimulateDuplicateRetry}
                disabled={isOffline}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-zinc-300 hover:border-zinc-900 text-zinc-800 rounded-lg text-xs font-medium transition"
              >
                <RefreshCw className="w-3.5 h-3.5 text-red-600" />
                Retry Duplicate
              </button>
            )}
          </div>
        </div>
      )}

      {/* Field Capture Form */}
      <form
        onSubmit={handleCaptureInspection}
        className="bg-white border border-zinc-200 rounded-xl p-4 space-y-3.5"
      >
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Field Inspection Capture
        </h2>

        <FloatingSelect
          id="insp-ver"
          label={`Cached Baseline (${cachedSnapshots.length} offline)`}
          value={selectedVersionId}
          onChange={(e) => setSelectedVersionId(e.target.value)}
        >
          <option value="">Select cached version</option>
          {cachedSnapshots.map((s) => (
            <option key={s.versionId} value={s.versionId}>
              {s.versionId} — {s.procedureTitle || s.procedureId} (v{s.versionNumber})
            </option>
          ))}
        </FloatingSelect>

        <FloatingTextarea
          id="insp-findings"
          label="Field Observations"
          rows={2}
          value={findings}
          onChange={(e) => setFindings(e.target.value)}
          required
        />

        <div className="space-y-2.5">
          <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeException}
              onChange={(e) => setIncludeException(e.target.checked)}
              className="accent-red-600"
            />
            Supervisor Field Exception
          </label>
          {includeException && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <FloatingInput
                  id="exc-sup"
                  label="Supervisor ID"
                  value={excSupervisorId}
                  onChange={(e) => {
                    setExcSupervisorId(e.target.value);
                    setExcAuthToken(null);
                  }}
                />
                <FloatingInput
                  id="exc-rat"
                  label="Exception Rationale"
                  value={excRationale}
                  onChange={(e) => {
                    setExcRationale(e.target.value);
                    setExcAuthToken(null);
                  }}
                  className="sm:col-span-2"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    setErrorBanner(null);
                    try {
                      const res = await apiRequest('/field-sync/supervisor-auth', {
                        method: 'POST',
                        context,
                        body: {
                          rationale: excRationale,
                          expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
                        },
                      });
                      setExcAuthToken(res.authToken);
                      onNotify(`Supervisor token issued (${res.authToken.authId}).`, 'success');
                    } catch (err) {
                      setErrorBanner({ code: err.code, message: err.message });
                    }
                  }}
                  className="px-2.5 py-1 border border-zinc-300 hover:border-zinc-900 rounded-lg text-[11px] font-medium text-zinc-800 transition"
                >
                  Issue Supervisor Token
                </button>
                {excAuthToken && (
                  <span className="text-[11px] font-mono text-zinc-600">
                    Token: {excAuthToken.authId}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <FloatingInput
            id="insp-sig"
            label="Client Signature Hash"
            value={clientSigHash}
            onChange={(e) => setClientSigHash(e.target.value)}
            className="flex-1 font-mono"
          />
          <button
            type="button"
            onClick={generateSignatureHash}
            className="flex items-center gap-1.5 px-3.5 border border-zinc-300 hover:border-zinc-900 text-zinc-900 rounded-lg text-xs font-medium transition"
          >
            <PenTool className="w-3.5 h-3.5 text-red-600" />
            Sign
          </button>
        </div>

        <button
          type="submit"
          className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg transition"
        >
          {isOffline ? 'Queue Offline' : 'Submit & Sync'}
        </button>
      </form>

      {/* Committed Records */}
      <div className="space-y-2.5">
        {inspections.length === 0 && !errorBanner && (
          <div className="bg-white border border-zinc-200 rounded-xl p-5 text-center text-xs text-zinc-500">
            No committed inspection records for this project.
          </div>
        )}
        {inspections.map((insp) => (
          <div
            key={insp.inspectionId}
            className="bg-white border border-zinc-200 rounded-xl p-3.5 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-semibold text-zinc-950">
                  {insp.inspectionId}
                </span>
                <span className="text-[11px] text-zinc-400">{insp.versionId}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {insp.complianceAlert && (
                  <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-red-600 text-white font-medium">
                    <AlertTriangle className="w-3 h-3" />
                    Compliance Alert
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 font-medium">
                  <Lock className="w-3 h-3" />
                  Immutable
                </span>
              </div>
            </div>

            <p className="text-xs text-zinc-700 leading-relaxed">{insp.findings}</p>
            <div className="text-[10px] font-mono text-zinc-400">
              {insp.idempotencyKey} · {insp.clientSignatureHash}
            </div>

            {(insp.exceptions || []).map((ex) => (
              <div
                key={ex.exceptionId}
                className="bg-zinc-50 border-l-2 border-red-600 px-2.5 py-1.5 text-[11px] text-zinc-700"
              >
                <strong>Exception ({ex.supervisorId}):</strong> {ex.rationale}
              </div>
            ))}
            {(insp.amendments || []).map((am) => (
              <div
                key={am.amendmentId}
                className="bg-zinc-50 border-l-2 border-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-700"
              >
                <strong>Amendment ({am.authorUserId}):</strong> {am.revisedFindings}
              </div>
            ))}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={() => setAmendInspId(insp.inspectionId)}
                className="px-2.5 py-1 border border-zinc-300 hover:border-zinc-900 rounded-lg text-[11px] font-medium text-zinc-800 transition"
              >
                + Amendment
              </button>
              <button
                onClick={() => handleViewAuditReport(insp.inspectionId)}
                className="flex items-center gap-1 px-2.5 py-1 border border-zinc-300 hover:border-zinc-900 rounded-lg text-[11px] font-medium text-zinc-800 transition"
              >
                <FileText className="w-3 h-3 text-red-600" />
                Audit Report
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Amendment Modal */}
      {amendInspId && (
        <div className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAttachAmendment}
            className="bg-white border border-zinc-200 rounded-xl p-5 w-full max-w-md space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-sm font-semibold text-zinc-950">Attach Consolidated Amendment</h3>
              <p className="text-xs text-zinc-500 mt-0.5">Signed findings remain immutable.</p>
            </div>
            <FloatingTextarea
              id="amd-notes"
              label="Amendment Notes"
              rows={3}
              value={amendNotes}
              onChange={(e) => setAmendNotes(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAmendInspId(null)}
                className="px-3.5 py-2 text-xs font-medium text-zinc-600 hover:text-zinc-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                Append
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audit Evidence Report Modal */}
      {auditReport && (
        <div className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-zinc-200 rounded-xl p-5 w-full max-w-lg max-h-[85vh] overflow-y-auto space-y-3 shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
              <h3 className="text-sm font-semibold text-zinc-950 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-red-600" />
                {auditReport.reportId}
              </h3>
              <button
                onClick={() => setAuditReport(null)}
                className="text-xs font-medium text-zinc-500 hover:text-zinc-950"
              >
                Close
              </button>
            </div>

            <div className="text-xs bg-zinc-50 rounded-lg p-3 border border-zinc-200 space-y-1">
              <div className="font-medium text-zinc-900">
                {auditReport.project.projectId} — {auditReport.project.title}
              </div>
              {auditReport.project.isRestricted && (
                <div className="text-red-600 text-[11px] font-medium">
                  Restricted Project: External partner metadata redacted.
                </div>
              )}
            </div>

            <div className="text-xs bg-zinc-50 rounded-lg p-3 border border-zinc-200 space-y-2">
              <div className="font-semibold text-zinc-900">
                Snapshot: {auditReport.procedureSnapshot.versionId}
              </div>
              {auditReport.procedureSnapshot.sections.map((s) => (
                <div key={s.sectionId} className="border-t border-zinc-200 pt-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="font-medium text-zinc-900">{s.heading}</span>
                    <span className={s.ipStatus === 'WITHDRAWN' ? 'text-red-600 font-semibold' : 'text-zinc-500'}>
                      {s.ipStatus}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-600">{s.content}</div>
                </div>
              ))}
            </div>

            <div className="text-xs bg-zinc-50 rounded-lg p-3 border border-zinc-200 space-y-1">
              <div className="font-semibold text-zinc-900">ClientSignedRecord</div>
              <div className="text-zinc-700">{auditReport.clientSignedRecord.findings}</div>
              <div className="text-[10px] font-mono text-zinc-400">
                {auditReport.clientSignedRecord.clientSignatureHash}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
