import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FilePlus2,
  GitBranch,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient.js';
import { OfflineIndexedDBStore } from '../store/OfflineIndexedDBStore.js';

export default function KnowledgeHub({ context, isOffline, onNotify, onCacheUpdated }) {
  const [procedures, setProcedures] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState(null);
  const [cachedIds, setCachedIds] = useState(new Set());

  // Revision modal state
  const [revProcId, setRevProcId] = useState(null);
  const [revHeading, setRevHeading] = useState('1. Updated Subsea Ultrasonic Calibration');
  const [revContent, setRevContent] = useState(
    'Calibrate phased-array UT probe to IIW V1 block with digital temperature compensation.'
  );

  // Regional Variant modal state
  const [variantParentId, setVariantParentId] = useState(null);
  const [variantRegion, setVariantRegion] = useState('APAC');
  const [includeSingleSite, setIncludeSingleSite] = useState(false);

  const loadCached = async () => {
    const snaps = await OfflineIndexedDBStore.getCachedSnapshots();
    setCachedIds(new Set(snaps.map((s) => s.versionId)));
  };

  const fetchProcedures = async (search = query) => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const data = await apiRequest(`/knowledge/procedures?q=${encodeURIComponent(search)}`, {
        context,
      });
      setProcedures(data.procedures || []);
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
      if (err.code === 'OFFLINE_MODE') {
        const snaps = await OfflineIndexedDBStore.getCachedSnapshots();
        onNotify('Offline Mode: Showing cached procedure baselines in Field Inspection tab.', 'info');
        if (snaps.length > 0) {
          setProcedures([
            {
              procedureId: 'CACHED-OFFLINE',
              canonicalTitle: 'Offline Cached Baselines (IndexedDB)',
              domain: 'Local Device Cache',
              versions: snaps,
            },
          ]);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCached();
    if (context?.globalUserId && context?.projectId) {
      fetchProcedures('');
    }
  }, [context.globalUserId, context.projectId, context.clientCleared, isOffline]);

  const handleCacheForOffline = async (version, procTitle) => {
    await OfflineIndexedDBStore.cacheProcedureSnapshot(version, procTitle);
    await loadCached();
    onCacheUpdated?.();
    onNotify(`Cached ${version.versionId} (${version.contentHash.slice(0, 10)}...) to IndexedDB.`, 'success');
  };

  const handleSubmitRevision = async (e) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
      const data = await apiRequest('/knowledge/revisions', {
        method: 'POST',
        context,
        body: {
          procedureId: revProcId,
          region: 'GLOBAL',
          sections: [
            {
              heading: revHeading,
              content: revContent,
              ownerOrgId: 'ORG-ASTERION',
              isSingleSiteAppendix: false,
            },
          ],
        },
      });
      onNotify(`BR3: Created new DRAFT ${data.version.versionId} (v${data.version.versionNumber}).`, 'success');
      setRevProcId(null);
      fetchProcedures();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleApproveHash = async (version) => {
    setErrorBanner(null);
    try {
      await apiRequest(`/knowledge/versions/${version.versionId}/approve`, {
        method: 'POST',
        context,
        body: {
          reviewerId: context.globalUserId,
          approvedHash: version.contentHash,
        },
      });
      onNotify(`BR4: Hash ${version.contentHash.slice(0, 10)}... signed off by ${context.globalUserId}.`, 'success');
      fetchProcedures();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handlePublish = async (versionId) => {
    setErrorBanner(null);
    try {
      await apiRequest(`/knowledge/versions/${versionId}/publish`, {
        method: 'POST',
        context,
        body: { stewardId: context.globalUserId },
      });
      onNotify(`BR3/BR4: Published ${versionId} (immutable read-only).`, 'success');
      fetchProcedures();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleCreateVariant = async (e) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
      // Find parent version sections
      let parentSections = [];
      for (const p of procedures) {
        const found = p.versions?.find((v) => v.versionId === variantParentId);
        if (found) {
          parentSections = found.sections;
          break;
        }
      }
      const adaptedSections = includeSingleSite
        ? parentSections
        : parentSections.filter((s) => !s.isSingleSiteAppendix);

      const data = await apiRequest(`/knowledge/versions/${variantParentId}/regional-variant`, {
        method: 'POST',
        context,
        body: {
          region: variantRegion,
          adaptedSections,
        },
      });
      onNotify(`BR5: Created ${variantRegion} regional variant ${data.version.versionId}.`, 'success');
      setVariantParentId(null);
      fetchProcedures();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleWithdrawIP = async (section) => {
    setErrorBanner(null);
    try {
      await apiRequest(`/knowledge/sections/${section.sectionId}/withdraw-ip`, {
        method: 'POST',
        context,
        body: { orgId: section.ownerOrgId },
      });
      onNotify(
        `BR6: Section '${section.heading}' marked WITHDRAWN. Historical snapshots preserved.`,
        'warning'
      );
      fetchProcedures();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-400" />
            Knowledge Hub (UC01–UC06)
          </h2>
          <p className="text-xs text-slate-400">
            Immutable baselines, dual-reviewer SHA-256 sign-off &amp; partner IP governance
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          fetchProcedures(query);
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search procedures (e.g. Subsea, HV)..."
            className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
        <button
          type="submit"
          className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition"
        >
          Search
        </button>
      </form>

      {/* Error / BR Violation Banner */}
      {errorBanner && (
        <div className="bg-rose-950/70 border border-rose-500/60 rounded-xl p-3 flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="text-xs">
            <div className="font-semibold text-rose-300">{errorBanner.code}</div>
            <div className="text-rose-200 mt-0.5">{errorBanner.message}</div>
          </div>
        </div>
      )}

      {loading && <div className="text-xs text-slate-400 py-4 text-center">Loading procedures...</div>}

      {/* Procedure List */}
      <div className="space-y-4">
        {procedures.map((proc) => (
          <div
            key={proc.procedureId}
            className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[11px] font-mono text-indigo-400">{proc.procedureId}</span>
                <h3 className="text-sm font-semibold text-white">{proc.canonicalTitle}</h3>
                <span className="text-xs text-slate-400">{proc.domain}</span>
              </div>
              {proc.procedureId !== 'CACHED-OFFLINE' && (
                <button
                  onClick={() => setRevProcId(proc.procedureId)}
                  className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs text-slate-200"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-indigo-400" />
                  New Draft
                </button>
              )}
            </div>

            {/* Versions */}
            <div className="space-y-2.5">
              {(proc.versions || []).map((ver) => {
                const isPublished = ver.status === 'PUBLISHED';
                const isCached = cachedIds.has(ver.versionId);
                const signOffCount = (ver.signOffs || []).length;

                return (
                  <div
                    key={ver.versionId}
                    className="bg-slate-950/80 border border-slate-800 rounded-lg p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-semibold text-slate-200">
                          {ver.versionId}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                          v{ver.versionNumber} · {ver.region}
                        </span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            isPublished
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50'
                              : ver.status === 'UNDER_REVIEW'
                              ? 'bg-amber-950 text-amber-300 border border-amber-700/50'
                              : ver.status === 'SUPERSEDED'
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-indigo-950 text-indigo-300 border border-indigo-700/50'
                          }`}
                        >
                          {ver.status}
                        </span>
                      </div>

                      <button
                        onClick={() => handleCacheForOffline(ver, proc.canonicalTitle)}
                        className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition ${
                          isCached
                            ? 'bg-emerald-900/40 text-emerald-300 border border-emerald-700/50'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                        }`}
                      >
                        <Download className="w-3 h-3" />
                        {isCached ? 'Cached Offline' : 'Cache Offline'}
                      </button>
                    </div>

                    <div className="text-[11px] font-mono text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                      <span>Author: {ver.authorId}</span>
                      <span>SHA-256: {ver.contentHash?.slice(0, 16)}...</span>
                      {ver.parentVersionId && <span>Parent: {ver.parentVersionId}</span>}
                    </div>

                    {/* Sections */}
                    <div className="space-y-1.5">
                      {(ver.sections || []).map((sec) => (
                        <div
                          key={sec.sectionId}
                          className="bg-slate-900/70 border border-slate-800/80 rounded-md p-2 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-200">{sec.heading}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {Boolean(sec.isSingleSiteAppendix) && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800/60">
                                  Single-Site ({sec.allowedProjectId})
                                </span>
                              )}
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                  sec.ipStatus === 'WITHDRAWN'
                                    ? 'bg-rose-950 text-rose-300 border border-rose-700/50'
                                    : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                {sec.ownerOrgId} · {sec.ipStatus}
                              </span>
                            </div>
                          </div>
                          <p className="text-slate-400 text-[11px]">{sec.content}</p>
                          {sec.ownerOrgId === 'ORG-NORDIC' && sec.ipStatus === 'ACTIVE' && (
                            <button
                              onClick={() => handleWithdrawIP(sec)}
                              className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 bg-rose-950/80 hover:bg-rose-900 border border-rose-700/60 rounded text-[11px] text-rose-200"
                            >
                              <XCircle className="w-3 h-3" />
                              Withdraw Partner IP (BR6)
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Governance Actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!isPublished && ver.status !== 'SUPERSEDED' && (
                        <>
                          <button
                            onClick={() => handleApproveHash(ver)}
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/50 text-amber-200 rounded-lg text-xs font-medium"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Sign Off Hash ({signOffCount}/2)
                          </button>
                          <button
                            onClick={() => handlePublish(ver.versionId)}
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/50 text-emerald-200 rounded-lg text-xs font-medium"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Publish Version
                          </button>
                        </>
                      )}

                      {isPublished && (
                        <>
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Lock className="w-3 h-3 text-emerald-400" />
                            Read-Only Snapshot (BR3)
                          </span>
                          <button
                            onClick={() => setVariantParentId(ver.versionId)}
                            className="ml-auto flex items-center gap-1 px-2.5 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/50 text-indigo-200 rounded-lg text-xs font-medium"
                          >
                            <GitBranch className="w-3.5 h-3.5" />
                            Create Regional Variant (BR5)
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Submit Revision Modal */}
      {revProcId && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitRevision}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-md space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">Submit New DRAFT Revision (BR3)</h3>
            <div className="space-y-2">
              <label className="block text-xs text-slate-300">Section Heading</label>
              <input
                type="text"
                value={revHeading}
                onChange={(e) => setRevHeading(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              />
              <label className="block text-xs text-slate-300">Section Content</label>
              <textarea
                rows={3}
                value={revContent}
                onChange={(e) => setRevContent(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRevProcId(null)}
                className="px-3 py-1.5 text-xs text-slate-300 bg-slate-800 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 rounded-lg"
              >
                Create DRAFT v+1
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Regional Variant Modal */}
      {variantParentId && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVariant}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-md space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">
              Create Regional Variant (UC05 / BR5)
            </h3>
            <p className="text-xs text-slate-400">Parent Baseline: {variantParentId}</p>
            <div className="space-y-2">
              <label className="block text-xs text-slate-300">Target Region</label>
              <select
                value={variantRegion}
                onChange={(e) => setVariantRegion(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              >
                <option value="EMEA">EMEA</option>
                <option value="APAC">APAC</option>
                <option value="AMERICAS">AMERICAS</option>
              </select>

              <label className="flex items-center gap-2 text-xs text-amber-300 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSingleSite}
                  onChange={(e) => setIncludeSingleSite(e.target.checked)}
                  className="rounded border-slate-600"
                />
                Attempt to copy Single-Site Appendix (tests BR5 403 block)
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVariantParentId(null)}
                className="px-3 py-1.5 text-xs text-slate-300 bg-slate-800 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 rounded-lg"
              >
                Create Variant
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
