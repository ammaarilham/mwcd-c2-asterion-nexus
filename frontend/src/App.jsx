import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  ClipboardCheck,
  ShieldCheck,
  ShieldX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { apiRequest, setSimulatedOffline } from './services/apiClient.js';
import { OfflineIndexedDBStore } from './store/OfflineIndexedDBStore.js';
import KnowledgeHub from './components/KnowledgeHub.jsx';
import SpecialistBooking from './components/SpecialistBooking.jsx';
import FieldInspection from './components/FieldInspection.jsx';
import RegionalKpis from './components/RegionalKpis.jsx';

const TABS = [
  { id: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { id: 'scheduler', label: 'Scheduler', icon: CalendarClock },
  { id: 'field', label: 'Field Sync', icon: ClipboardCheck },
  { id: 'kpis', label: 'KPIs & Feeds', icon: BarChart3 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('knowledge');
  const [bootstrap, setBootstrap] = useState({
    users: [],
    projects: [],
    clearances: [],
    certifications: [],
  });
  const [selectedUserId, setSelectedUserId] = useState('USR-001');
  const [selectedProjectId, setSelectedProjectId] = useState('PRJ-THAMES-01');
  const [isOffline, setIsOffline] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [toast, setToast] = useState(null);

  const notify = (message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev && Date.now() - prev.id >= 3800 ? null : prev));
    }, 4000);
  };

  const loadBootstrap = async () => {
    try {
      const data = await apiRequest('/system/bootstrap');
      setBootstrap(data);
    } catch (err) {
      notify(`Backend unreachable: ${err.message}`, 'warning');
    }
  };

  const refreshQueueCount = async () => {
    const queue = await OfflineIndexedDBStore.getPendingQueue();
    setPendingCount(queue.length);
  };

  useEffect(() => {
    loadBootstrap();
    refreshQueueCount();
  }, []);

  const toggleOffline = () => {
    const next = !isOffline;
    setIsOffline(next);
    setSimulatedOffline(next);
    notify(
      next
        ? 'Offline Field Mode ENABLED — reads/writes routed to IndexedDB.'
        : 'Back Online — ready to sync queued records.',
      next ? 'warning' : 'success'
    );
  };

  const activeUser = useMemo(
    () => bootstrap.users.find((u) => u.globalUserId === selectedUserId) || null,
    [bootstrap.users, selectedUserId]
  );

  const clientCleared = useMemo(() => {
    const rec = bootstrap.clearances.find(
      (c) => c.globalUserId === selectedUserId && c.projectId === selectedProjectId
    );
    return rec ? rec.isCleared : false;
  }, [bootstrap.clearances, selectedUserId, selectedProjectId]);

  const context = useMemo(
    () => ({
      projectId: selectedProjectId,
      globalUserId: selectedUserId,
      role: activeUser?.role || 'Field Engineer',
      clientCleared,
    }),
    [selectedProjectId, selectedUserId, activeUser, clientCleared]
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24">
      {/* Top Context & Governance Bar */}
      <header className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur border-b border-slate-800">
        <div className="max-w-2xl mx-auto px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-xs text-white">
                AN
              </div>
              <div>
                <h1 className="text-sm font-bold text-white leading-tight">Asterion Nexus</h1>
                <p className="text-[10px] text-slate-400">Mobile Governance &amp; Field Sync</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {pendingCount > 0 && (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-indigo-950 text-indigo-300 border border-indigo-700/60">
                  Queue: {pendingCount}
                </span>
              )}
              <button
                onClick={toggleOffline}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                  isOffline
                    ? 'bg-amber-950 text-amber-300 border-amber-600/70'
                    : 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
                }`}
              >
                {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
                {isOffline ? 'Offline Field Mode' : 'Online'}
              </button>
            </div>
          </div>

          {/* Role / User Switcher & ProjectContext Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                <span>Active Identity (BR1)</span>
                {activeUser && (
                  <span className="font-mono text-indigo-400">
                    {activeUser.globalUserId} [{(activeUser.legacyIds || []).join(', ')}]
                  </span>
                )}
              </div>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="w-full bg-transparent text-xs font-medium text-white focus:outline-none"
              >
                {bootstrap.users.slice(0, 13).map((u) => (
                  <option key={u.globalUserId} value={u.globalUserId} className="bg-slate-900">
                    {u.fullName} — {u.role}
                  </option>
                ))}
              </select>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                <span>ProjectContext (BR2)</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    clientCleared ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {clientCleared ? (
                    <>
                      <ShieldCheck className="w-3 h-3" /> Cleared
                    </>
                  ) : (
                    <>
                      <ShieldX className="w-3 h-3" /> Blocked
                    </>
                  )}
                </span>
              </div>
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full bg-transparent text-xs font-medium text-white focus:outline-none"
              >
                {bootstrap.projects.map((p) => (
                  <option key={p.projectId} value={p.projectId} className="bg-slate-900">
                    {p.projectId} — {p.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="max-w-2xl mx-auto px-3 pt-3">
          <div
            className={`rounded-xl px-3 py-2 text-xs font-medium border ${
              toast.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-700 text-emerald-200'
                : toast.type === 'warning'
                ? 'bg-amber-950/80 border-amber-700 text-amber-200'
                : 'bg-indigo-950/80 border-indigo-700 text-indigo-200'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-2xl mx-auto px-3 py-4">
        {activeTab === 'knowledge' && (
          <KnowledgeHub
            context={context}
            isOffline={isOffline}
            onNotify={notify}
            onCacheUpdated={refreshQueueCount}
          />
        )}
        {activeTab === 'scheduler' && (
          <SpecialistBooking context={context} isOffline={isOffline} onNotify={notify} />
        )}
        {activeTab === 'field' && (
          <FieldInspection
            context={context}
            isOffline={isOffline}
            onNotify={notify}
            onQueueChange={setPendingCount}
          />
        )}
        {activeTab === 'kpis' && (
          <RegionalKpis
            context={context}
            isOffline={isOffline}
            bootstrapData={bootstrap}
            onBootstrapRefresh={loadBootstrap}
            onNotify={notify}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-slate-900/95 backdrop-blur border-t border-slate-800">
        <div className="max-w-2xl mx-auto grid grid-cols-4">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center py-2.5 text-[11px] font-medium transition ${
                  active ? 'text-indigo-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{tab.label}</span>
                {tab.id === 'field' && pendingCount > 0 && (
                  <span className="absolute top-1.5 right-6 w-4 h-4 rounded-full bg-indigo-600 text-[10px] text-white flex items-center justify-center">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
