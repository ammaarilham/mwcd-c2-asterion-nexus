import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FilePlus2,
  GitBranch,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient.js';
import { OfflineIndexedDBStore } from '../store/OfflineIndexedDBStore.js';
import { FloatingInput, FloatingSelect, FloatingTextarea } from './MaterialInputs.jsx';

export default function KnowledgeHub({ context, isOffline, onNotify, onCacheUpdated }) {
  const [procedures, setProcedures] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState(null);
  const [cachedIds, setCachedIds] = useState(new Set());
  const [expandedVersionIds, setExpandedVersionIds] = useState(new Set(['VER-100-V1', 'VER-100-V2']));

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

  const toggleExpanded = (versionId) => {
    setExpandedVersionIds((prev) => {
      const next = new Set(prev);
      if (next.has(versionId)) next.delete(versionId);
      else next.add(versionId);
      return next;
    });
  };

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
        if (snaps.length > 0) {
          setProcedures([
            {
              procedureId: 'OFFLINE-CACHE',
              canonicalTitle: 'Cached Baselines',
              domain: 'IndexedDB',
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
    onNotify(`Cached ${version.versionId} for offline inspection.`, 'success');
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
      onNotify(`Created ${data.version.versionId} (DRAFT).`, 'success');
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
      onNotify(`Signed off ${version.versionId}.`, 'success');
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
      onNotify(`Published ${versionId}.`, 'success');
      fetchProcedures();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleCreateVariant = async (e) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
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
      onNotify(`Created ${variantRegion} variant ${data.version.versionId}.`, 'success');
      setVariantParentId(null);
      fetchProcedures();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  const handleWithdrawIP = async (section) => {
    if (
      !window.confirm(
        `Withdraw Partner IP for "${section.heading}"? Future revisions and variants will block its reuse.`
      )
    ) {
      return;
    }
    setErrorBanner(null);
    try {
      await apiRequest(`/knowledge/sections/${section.sectionId}/withdraw-ip`, {
        method: 'POST',
        context,
        body: { orgId: section.ownerOrgId },
      });
      onNotify(`Withdrew IP for ${section.sectionId}.`, 'warning');
      fetchProcedures();
    } catch (err) {
      setErrorBanner({ code: err.code, message: err.message });
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          fetchProcedures(query);
        }}
        className="flex gap-2"
      >
        <FloatingInput
          id="proc-search"
          label="Search procedures"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1"
        />
        <button
          type="submit"
          className="px-4 bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-medium rounded-lg transition"
        >
          Search
        </button>
      </form>

      {errorBanner && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs">
            <div className="font-semibold text-red-900">{errorBanner.code}</div>
            <div className="text-red-700 mt-0.5">{errorBanner.message}</div>
          </div>
        </div>
      )}

      {loading && <div className="text-xs text-zinc-400 py-6 text-center">Loading...</div>}

      {!loading && procedures.length === 0 && !errorBanner && (
        <div className="bg-white border border-zinc-200 rounded-xl p-6 text-center text-xs text-zinc-500">
          No procedures match your search criteria.
        </div>
      )}

      <div className="space-y-4">
        {procedures.map((proc) => (
          <div
            key={proc.procedureId}
            className="bg-white border border-zinc-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-mono text-zinc-400">
                  {proc.procedureId} · {proc.domain}
                </div>
                <h2 className="text-sm font-semibold text-zinc-950 mt-0.5">
                  {proc.canonicalTitle}
                </h2>
              </div>
              {proc.procedureId !== 'OFFLINE-CACHE' && (
                <button
                  onClick={() => setRevProcId(proc.procedureId)}
                  className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 border border-zinc-300 hover:border-zinc-900 rounded-lg text-xs font-medium text-zinc-800 transition"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-red-600" />
                  New Draft
                </button>
              )}
            </div>

            <div className="divide-y divide-zinc-100 border-t border-zinc-100">
              {(proc.versions || []).map((ver) => {
                const isPublished = ver.status === 'PUBLISHED';
                const isCached = cachedIds.has(ver.versionId);
                const isExpanded = expandedVersionIds.has(ver.versionId);
                const signOffCount = (ver.signOffs || []).length;

                return (
                  <div key={ver.versionId} className="py-3 first:pt-3 last:pb-0 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleExpanded(ver.versionId)}
                        className="flex items-center gap-2 text-left"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-zinc-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-zinc-400" />
                        )}
                        <span className="text-xs font-mono font-semibold text-zinc-900">
                          {ver.versionId}
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          v{ver.versionNumber} · {ver.region}
                        </span>
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full ${
                            isPublished
                              ? 'bg-zinc-900 text-white'
                              : ver.status === 'UNDER_REVIEW'
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : 'bg-zinc-100 text-zinc-600'
                          }`}
                        >
                          {ver.status}
                        </span>
                      </button>

                      <button
                        onClick={() => handleCacheForOffline(ver, proc.canonicalTitle)}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition ${
                          isCached
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : 'bg-white text-zinc-700 border-zinc-300 hover:border-zinc-900'
                        }`}
                      >
                        <Download className="w-3 h-3" />
                        {isCached ? 'Cached' : 'Cache'}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="pl-6 space-y-2.5">
                        <div className="text-[11px] font-mono text-zinc-400 flex flex-wrap gap-x-4">
                          <span>Author: {ver.authorId}</span>
                          <span>Hash: {ver.contentHash?.slice(0, 14)}…</span>
                          {ver.parentVersionId && <span>Parent: {ver.parentVersionId}</span>}
                        </div>

                        <div className="space-y-1.5">
                          {(ver.sections || []).map((sec) => (
                            <div
                              key={sec.sectionId}
                              className="bg-zinc-50 border border-zinc-200/80 rounded-lg p-2.5 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-zinc-900">{sec.heading}</span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {Boolean(sec.isSingleSiteAppendix) && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-200 text-zinc-700">
                                      Single-Site
                                    </span>
                                  )}
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                      sec.ipStatus === 'WITHDRAWN'
                                        ? 'bg-red-600 text-white'
                                        : 'bg-white border border-zinc-200 text-zinc-600'
                                    }`}
                                  >
                                    {sec.ownerOrgId} · {sec.ipStatus}
                                  </span>
                                </div>
                              </div>
                              <p className="text-zinc-600 text-[11px] leading-relaxed">{sec.content}</p>
                              {sec.ownerOrgId === 'ORG-NORDIC' && sec.ipStatus === 'ACTIVE' && (
                                <button
                                  onClick={() => handleWithdrawIP(sec)}
                                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-red-600 hover:text-red-700"
                                >
                                  <XCircle className="w-3 h-3" />
                                  Withdraw Partner IP
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {!isPublished && ver.status !== 'SUPERSEDED' && (
                            <>
                              <button
                                onClick={() => handleApproveHash(ver)}
                                className="flex items-center gap-1.5 px-3 py-1.5 border border-zinc-300 hover:border-zinc-900 text-zinc-900 rounded-lg text-xs font-medium transition"
                              >
                                <ShieldCheck className="w-3.5 h-3.5 text-red-600" />
                                Sign Off ({signOffCount}/2)
                              </button>
                              <button
                                onClick={() => handlePublish(ver.versionId)}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-medium transition"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Publish
                              </button>
                            </>
                          )}

                          {isPublished && (
                            <>
                              <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                                <Lock className="w-3 h-3" />
                                Immutable
                              </span>
                              <button
                                onClick={() => setVariantParentId(ver.versionId)}
                                className="ml-auto flex items-center gap-1 px-2.5 py-1 border border-zinc-300 hover:border-zinc-900 text-zinc-800 rounded-lg text-xs font-medium transition"
                              >
                                <GitBranch className="w-3.5 h-3.5 text-red-600" />
                                Regional Variant
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Submit Revision Modal */}
      {revProcId && (
        <div className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitRevision}
            className="bg-white border border-zinc-200 rounded-xl p-5 w-full max-w-md space-y-4 shadow-xl"
          >
            <h3 className="text-sm font-semibold text-zinc-950">New Draft Revision</h3>
            <FloatingInput
              id="rev-heading"
              label="Section Heading"
              value={revHeading}
              onChange={(e) => setRevHeading(e.target.value)}
              required
            />
            <FloatingTextarea
              id="rev-content"
              label="Section Content"
              rows={3}
              value={revContent}
              onChange={(e) => setRevContent(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevProcId(null)}
                className="px-3.5 py-2 text-xs font-medium text-zinc-600 hover:text-zinc-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                Create Draft
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Regional Variant Modal */}
      {variantParentId && (
        <div className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVariant}
            className="bg-white border border-zinc-200 rounded-xl p-5 w-full max-w-md space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-sm font-semibold text-zinc-950">Create Regional Variant</h3>
              <p className="text-xs font-mono text-zinc-400 mt-0.5">{variantParentId}</p>
            </div>
            <FloatingSelect
              id="var-region"
              label="Target Region"
              value={variantRegion}
              onChange={(e) => setVariantRegion(e.target.value)}
            >
              <option value="EMEA">EMEA</option>
              <option value="APAC">APAC</option>
              <option value="AMERICAS">AMERICAS</option>
            </FloatingSelect>
            <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSingleSite}
                onChange={(e) => setIncludeSingleSite(e.target.checked)}
                className="accent-red-600"
              />
              Include Single-Site Appendix
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVariantParentId(null)}
                className="px-3.5 py-2 text-xs font-medium text-zinc-600 hover:text-zinc-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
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
