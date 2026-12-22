import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  ClipboardCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { apiRequest, setSimulatedOffline } from './services/apiClient.js';
import { OfflineIndexedDBStore } from './store/OfflineIndexedDBStore.js';
import { FloatingSelect } from './components/MaterialInputs.jsx';
import KnowledgeHub from './components/KnowledgeHub.jsx';
import SpecialistBooking from './components/SpecialistBooking.jsx';
import FieldInspection from './components/FieldInspection.jsx';
import RegionalKpis from './components/RegionalKpis.jsx';

const TABS = [
  { id: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { id: 'scheduler', label: 'Scheduler', icon: CalendarClock },
  { id: 'field', label: 'Field Sync', icon: ClipboardCheck },
  { id: 'kpis', label: 'Telemetry', icon: BarChart3 },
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
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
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

    const handleOnline = () => {
      setIsOffline(false);
      setSimulatedOffline(false);
      notify('Network reconnected — ready to sync queued records.', 'success');
    };
    const handleOffline = () => {
      setIsOffline(true);
      setSimulatedOffline(true);
      notify('Network disconnected — switched to Offline mode.', 'warning');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const toggleOffline = () => {
    const next = !isOffline;
    setIsOffline(next);
    setSimulatedOffline(next);
    notify(
      next ? 'Offline mode active — using IndexedDB.' : 'Online — ready to sync.',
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
    <div className="min-h-screen bg-zinc-50 text-zinc-950 pb-24">
      {/* Minimal Monochrome Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-zinc-200">
        <div className="max-w-2xl mx-auto px-4 py-3 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-md bg-zinc-950 flex items-center justify-center font-bold text-xs text-white tracking-tight">
                AN
              </div>
              <span className="text-sm font-semibold tracking-tight text-zinc-950">
                Asterion Nexus
              </span>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                  clientCleared
                    ? 'bg-zinc-100 text-zinc-700'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {clientCleared ? 'Cleared' : 'Blocked'}
              </span>
            </div>

            <button
              onClick={toggleOffline}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                isOffline
                  ? 'bg-red-600 text-white border-red-600'
                  : 'bg-white text-zinc-700 border-zinc-300 hover:border-zinc-400'
              }`}
            >
              {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              {isOffline ? 'Offline' : 'Online'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <FloatingSelect
              id="ctx-user"
              label={
                activeUser
                  ? `Identity · ${activeUser.globalUserId} (${(activeUser.legacyIds || []).join(', ')})`
                  : 'Identity'
              }
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
            >
              {bootstrap.users.slice(0, 13).map((u) => (
                <option key={u.globalUserId} value={u.globalUserId}>
                  {u.fullName} — {u.role}
                </option>
              ))}
            </FloatingSelect>

            <FloatingSelect
              id="ctx-project"
              label="Project Context"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
            >
              {bootstrap.projects.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  {p.projectId} — {p.title}
                </option>
              ))}
            </FloatingSelect>
          </div>
        </div>
      </header>

      {/* Minimal Toast */}
      {toast && (
        <div className="max-w-2xl mx-auto px-4 pt-3">
          <div
            className={`rounded-lg px-3.5 py-2 text-xs font-medium border ${
              toast.type === 'warning'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-zinc-900 border-zinc-900 text-white'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-2xl mx-auto px-4 py-5">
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

      {/* Minimal Monochrome Bottom Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-zinc-200">
        <div className="max-w-2xl mx-auto grid grid-cols-4">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center py-2.5 text-[11px] font-medium transition ${
                  active ? 'text-red-600' : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5 stroke-[1.75]" />
                <span>{tab.label}</span>
                {tab.id === 'field' && pendingCount > 0 && (
                  <span className="absolute top-1.5 right-6 w-4 h-4 rounded-full bg-red-600 text-[10px] text-white flex items-center justify-center">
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
