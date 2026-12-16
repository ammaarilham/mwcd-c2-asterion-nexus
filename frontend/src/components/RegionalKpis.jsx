import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  EyeOff,
  RotateCcw,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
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
      onNotify(
        `Enterprise Feed: ${globalUserId} clearance on ${projectId} set to ${!currentCleared}.`,
        'warning'
      );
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
      onNotify(
        `Enterprise Feed: Certification ${certId} suspended = ${!currentSuspended}.`,
        'warning'
      );
      onBootstrapRefresh?.();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleResetDemo = async () => {
    try {
      await apiRequest('/system/reset-demo', { method: 'POST' });
      onNotify('Demo SQLite database reset to clean initial state.', 'success');
      onBootstrapRefresh?.();
      fetchKpis(region);
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-indigo-400" />
            Regional KPIs &amp; Enterprise Feeds (UC12)
          </h2>
          <p className="text-xs text-slate-400">
            BR10 k-anonymity (k &ge; 5), &ge; 70% reuse attribution &amp; live feed simulator
          </p>
        </div>
        <button
          onClick={handleResetDemo}
          className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs text-slate-200"
        >
          <RotateCcw className="w-3.5 h-3.5 text-indigo-400" />
          Reset Demo
        </button>
      </div>

      {/* Region Switcher */}
      <div className="flex gap-2">
        {['EMEA', 'APAC'].map((r) => (
          <button
            key={r}
            onClick={() => setRegion(r)}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition ${
              region === r
                ? 'bg-indigo-600 border-indigo-500 text-white'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            {r} Region {r === 'EMEA' ? '(k = 7)' : '(k = 3 < 5)'}
          </button>
        ))}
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

      {/* KPI Display or BR10 Privacy Suppression */}
      {kpiData && kpiData.suppressed && (
        <div className="bg-amber-950/50 border border-amber-600/60 rounded-xl p-4 flex items-start gap-3">
          <EyeOff className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="text-sm font-semibold text-amber-300">
              BR10 Privacy Suppression Active ({kpiData.region})
            </div>
            <p className="text-xs text-amber-200/90">{kpiData.reason}</p>
          </div>
        </div>
      )}

      {kpiData && !kpiData.suppressed && kpiData.metrics && (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] text-slate-400">Active Cohort Size</div>
            <div className="text-xl font-bold text-white mt-0.5">
              k = {kpiData.cohortSize}
            </div>
            <div className="text-[10px] text-emerald-400 mt-0.5">Passes k &ge; 5 threshold</div>
          </div>
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] text-slate-400">Procedure Reuse Rate</div>
            <div className="text-xl font-bold text-indigo-400 mt-0.5">
              {kpiData.metrics.procedureReuseRatePct}%
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">&ge; 70% section linkage</div>
          </div>
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] text-slate-400">Total Inspections</div>
            <div className="text-xl font-bold text-white mt-0.5">
              {kpiData.metrics.totalInspections}
            </div>
          </div>
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] text-slate-400">Compliance Alerts</div>
            <div className="text-xl font-bold text-rose-400 mt-0.5">
              {kpiData.metrics.complianceAlerts}
            </div>
          </div>
        </div>
      )}

      {/* Enterprise Feed Simulator Panel */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-indigo-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Enterprise Feed Simulator (IEnterpriseFeeds)
          </h3>
        </div>
        <p className="text-[11px] text-slate-400">
          Simulate live client clearance revocation (BR2) or certification suspension (BR7/BR9).
        </p>

        {/* Client Clearance Toggle for active user */}
        {bootstrapData?.clearances && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-300">
              Active User Clearance ({context.globalUserId} on {context.projectId})
            </div>
            {(() => {
              const rec = bootstrapData.clearances.find(
                (c) => c.globalUserId === context.globalUserId && c.projectId === context.projectId
              );
              const cleared = rec ? rec.isCleared : false;
              return (
                <button
                  onClick={() =>
                    handleToggleClearance(context.globalUserId, context.projectId, cleared)
                  }
                  className={`w-full py-2 px-3 rounded-lg text-xs font-medium border flex items-center justify-between ${
                    cleared
                      ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300'
                      : 'bg-rose-950/50 border-rose-700/60 text-rose-300'
                  }`}
                >
                  <span>Client Clearance: {cleared ? 'CLEARED' : 'REVOKED'}</span>
                  <span className="underline">Toggle</span>
                </button>
              );
            })()}
          </div>
        )}

        {/* Specialist Certification Suspension Toggles */}
        {bootstrapData?.certifications && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-300">
              Specialist Certifications
            </div>
            {bootstrapData.certifications.map((cert) => (
              <button
                key={cert.certId}
                onClick={() => handleToggleCertSuspension(cert.certId, cert.isSuspended)}
                className={`w-full py-2 px-3 rounded-lg text-xs font-medium border flex items-center justify-between ${
                  cert.isSuspended
                    ? 'bg-rose-950/50 border-rose-700/60 text-rose-300'
                    : 'bg-slate-950 border-slate-800 text-slate-200'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-indigo-400" />
                  {cert.specialistId} · {cert.certCode}
                </span>
                <span>{cert.isSuspended ? 'SUSPENDED (Click to Restore)' : 'ACTIVE (Click to Suspend)'}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
