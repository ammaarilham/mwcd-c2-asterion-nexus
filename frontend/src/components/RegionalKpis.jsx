import React, { useEffect, useState } from 'react';
import { EyeOff, RotateCcw, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../services/apiClient.js';

export default function RegionalKpis({
  context,
  isOffline,
  bootstrapData,
  onBootstrapRefresh,
  onNotify,
}) {
  const [region, setRegion] = useState('EMEA');
  const [kpiData, setKpiData] = useState(null);
  const [errorBanner, setErrorBanner] = useState(null);

  const fetchKpis = async (targetRegion = region) => {
    setErrorBanner(null);
    try {
      const data = await apiRequest(`/telemetry/kpis?region=${targetRegion}&minimumCohort=5`, {
        context,
      });
      setKpiData(data);
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  useEffect(() => {
    if (context?.globalUserId && context?.projectId) {
      fetchKpis(region);
    }
  }, [region, context.globalUserId, context.projectId, context.clientCleared, isOffline]);

  const handleToggleClearance = async (globalUserId, projectId, currentCleared) => {
    try {
      await apiRequest('/identity/enterprise/clearance', {
        method: 'POST',
        body: { globalUserId, projectId, isCleared: !currentCleared },
      });
      onNotify(`Clearance (${globalUserId}): ${!currentCleared}`, 'warning');
      onBootstrapRefresh?.();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleToggleCertSuspension = async (certId, currentSuspended) => {
    try {
      await apiRequest('/identity/enterprise/certification-suspend', {
        method: 'POST',
        body: { certId, isSuspended: !currentSuspended },
      });
      onNotify(`Cert ${certId} suspended: ${!currentSuspended}`, 'warning');
      onBootstrapRefresh?.();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleResetDemo = async () => {
    if (!window.confirm('Reset the SQLite database to the initial demo seed state?')) {
      return;
    }
    try {
      await apiRequest('/system/reset-demo', { method: 'POST' });
      onNotify('Demo state reset.', 'success');
      onBootstrapRefresh?.();
      fetchKpis(region);
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-2 flex-1">
          {['EMEA', 'APAC'].map((r) => (
            <button
              key={r}
              onClick={() => setRegion(r)}
              className={`flex-1 py-2 rounded-lg text-xs font-semibold border transition ${
                region === r
                  ? 'bg-zinc-950 border-zinc-950 text-white'
                  : 'bg-white border-zinc-300 text-zinc-600 hover:text-zinc-950'
              }`}
            >
              {r} {r === 'EMEA' ? '(k=7)' : '(k=3)'}
            </button>
          ))}
        </div>
        <button
          onClick={handleResetDemo}
          className="flex items-center gap-1.5 px-3 py-2 bg-white border border-zinc-300 hover:border-zinc-900 rounded-lg text-xs font-medium text-zinc-800 transition"
        >
          <RotateCcw className="w-3.5 h-3.5 text-red-600" />
          Reset
        </button>
      </div>

      {errorBanner && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs">
            <div className="font-semibold text-red-900">{errorBanner.code}</div>
            <div className="text-red-700 mt-0.5">{errorBanner.message}</div>
          </div>
        </div>
      )}

      {kpiData && kpiData.suppressed && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
          <EyeOff className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="text-sm font-semibold text-red-900">
              Suppressed ({kpiData.region})
            </div>
            <p className="text-xs text-red-700">{kpiData.reason}</p>
          </div>
        </div>
      )}

      {kpiData && !kpiData.suppressed && kpiData.metrics && (
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white border border-zinc-200 rounded-xl p-3.5">
            <div className="text-[11px] text-zinc-500">Cohort Size</div>
            <div className="text-2xl font-bold text-zinc-950 mt-0.5">k = {kpiData.cohortSize}</div>
          </div>
          <div className="bg-white border border-zinc-200 rounded-xl p-3.5">
            <div className="text-[11px] text-zinc-500">Procedure Reuse</div>
            <div className="text-2xl font-bold text-red-600 mt-0.5">
              {kpiData.metrics.procedureReuseRatePct}%
            </div>
          </div>
          <div className="bg-white border border-zinc-200 rounded-xl p-3.5">
            <div className="text-[11px] text-zinc-500">Inspections</div>
            <div className="text-2xl font-bold text-zinc-950 mt-0.5">
              {kpiData.metrics.totalInspections}
            </div>
          </div>
          <div className="bg-white border border-zinc-200 rounded-xl p-3.5">
            <div className="text-[11px] text-zinc-500">Compliance Alerts</div>
            <div className="text-2xl font-bold text-red-600 mt-0.5">
              {kpiData.metrics.complianceAlerts}
            </div>
          </div>
        </div>
      )}

      {/* Enterprise Feed Simulator */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Enterprise Feeds
        </h3>

        {bootstrapData?.clearances &&
          (() => {
            const rec = bootstrapData.clearances.find(
              (c) => c.globalUserId === context.globalUserId && c.projectId === context.projectId
            );
            const cleared = rec ? rec.isCleared : false;
            return (
              <button
                onClick={() =>
                  handleToggleClearance(context.globalUserId, context.projectId, cleared)
                }
                className={`w-full py-2 px-3 rounded-lg text-xs font-medium border flex items-center justify-between transition ${
                  cleared
                    ? 'bg-zinc-50 border-zinc-300 text-zinc-900 hover:border-zinc-900'
                    : 'bg-red-600 border-red-600 text-white'
                }`}
              >
                <span>
                  Clearance ({context.globalUserId} · {context.projectId})
                </span>
                <span className="font-mono">{cleared ? 'CLEARED' : 'REVOKED'}</span>
              </button>
            );
          })()}

        {bootstrapData?.certifications && (
          <div className="space-y-2">
            {bootstrapData.certifications.map((cert) => (
              <button
                key={cert.certId}
                onClick={() => handleToggleCertSuspension(cert.certId, cert.isSuspended)}
                className={`w-full py-2 px-3 rounded-lg text-xs font-medium border flex items-center justify-between transition ${
                  cert.isSuspended
                    ? 'bg-red-600 border-red-600 text-white'
                    : 'bg-zinc-50 border-zinc-300 text-zinc-900 hover:border-zinc-900'
                }`}
              >
                <span>
                  {cert.specialistId} · {cert.certCode}
                </span>
                <span className="font-mono">{cert.isSuspended ? 'SUSPENDED' : 'ACTIVE'}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
