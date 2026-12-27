import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  FolderSync,
  Lock,
  PauseCircle,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Unplug,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import { GoogleDriveLivePanel } from '../components/GoogleDriveLivePanel';
import { GmailLivePanel } from '../components/GmailLivePanel';
import type {
  HubCategory,
  HubConnector,
  HubDocument,
  HubScreen,
  HubSyncLog,
} from '../types';
import {
  StatusIndicator,
  formatDateTime,
  getSourceMeta,
  inferSourceAppFromName,
} from '../sourceMeta';

interface ConnectorsHubProps {
  screen: 'connectors' | 'connector-config' | 'connector-logs' | 'connector-migration';
  connectors: HubConnector[];
  syncLogs: HubSyncLog[];
  documents: HubDocument[];
  categories: HubCategory[];
  selectedConnectorId: number | null;
  previewMode: boolean;
  onSelectConnector: (id: number) => void;
  onNavigate: (screen: HubScreen) => void;
  onConnectorsUpdated: (connectors: HubConnector[], syncLogs: HubSyncLog[]) => void;
  onDocumentUpdated: (doc: HubDocument) => void;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onShowToast?: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn: () => void;
}

const LEGACY_PROVIDERS = new Set(['sharepoint', 'teams', 'onedrive']);

function normalizeSyncFrequency(raw?: string | null): string {
  const value = (raw || '').trim().toLowerCase();
  switch (value) {
    case '15m':
    case 'every_15m':
      return 'every_15m';
    case '1h':
    case 'hourly':
      return 'hourly';
    case '6h':
    case 'every_6h':
      return 'every_6h';
    case '24h':
    case 'daily':
      return 'daily';
    case 'manual':
      return 'manual';
    default:
      return 'hourly';
  }
}

export const ConnectorsHub: React.FC<ConnectorsHubProps> = ({
  screen,
  connectors,
  syncLogs,
  documents,
  categories,
  selectedConnectorId,
  previewMode,
  onSelectConnector,
  onNavigate,
  onConnectorsUpdated,
  onDocumentUpdated,
  onOpenDocument,
  onRequireSignIn,
}) => {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'configured' | 'legacy'>('all');
  const [busyDocId, setBusyDocId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [ownerDrafts, setOwnerDrafts] = useState<Record<number, string>>({});
  const [catDrafts, setCatDrafts] = useState<Record<number, string>>({});
  const [googleDriveLiveConnected, setGoogleDriveLiveConnected] = useState(false);
  const [gmailLiveConnected, setGmailLiveConnected] = useState(false);
  const [customScopeInput, setCustomScopeInput] = useState('');

  const selectedConnector =
    connectors.find((c) => c.id === selectedConnectorId) ?? connectors[0] ?? null;

  const [draftScopes, setDraftScopes] = useState<string[]>(selectedConnector?.selectedScopes ?? []);
  const [draftFreq, setDraftFreq] = useState<string>(
    normalizeSyncFrequency(selectedConnector?.syncFrequency),
  );
  const [draftRespectPerms, setDraftRespectPerms] = useState<boolean>(
    selectedConnector?.respectSourcePermissions ?? true,
  );
  const [draftLegacyReadOnly, setDraftLegacyReadOnly] = useState<boolean>(
    selectedConnector?.legacyReadOnly ?? false,
  );

  const openConfig = (conn: HubConnector) => {
    onSelectConnector(conn.id);
    setDraftScopes(conn.selectedScopes ?? []);
    setDraftFreq(normalizeSyncFrequency(conn.syncFrequency));
    setDraftRespectPerms(conn.respectSourcePermissions ?? true);
    setDraftLegacyReadOnly(conn.legacyReadOnly ?? false);
    setCustomScopeInput('');
    setFeedback(null);
    onNavigate('connector-config');
  };

  const handleAddCustomScope = (scopeToAdd?: string) => {
    const trimmed = (scopeToAdd ?? customScopeInput).trim();
    if (!trimmed) return;
    setDraftScopes((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    if (!scopeToAdd) setCustomScopeInput('');
  };

  const refreshFromServer = async () => {
    const fresh = await hubApi.getConnectors();
    onConnectorsUpdated(fresh.connectors, fresh.syncLogs);
  };

  const handleTriggerSync = async (
    conn: HubConnector,
    mode: 'initial' | 'delta_recovery' | 'manual' = 'manual',
  ) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusyId(conn.id);
    setFeedback(null);
    try {
      const res =
        mode === 'delta_recovery'
          ? await hubApi.reconcileConnector(conn.id)
          : await hubApi.syncConnector(conn.id, mode);
      await refreshFromServer();
      setFeedback({ type: 'ok', text: res.syncLog.message });
    } catch (err) {
      await refreshFromServer().catch(() => {});
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sync blocked or failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleActivateWebhook = async (conn: HubConnector) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusyId(conn.id);
    setFeedback(null);
    try {
      const res = await hubApi.subscribeConnectorWebhook(conn.id);
      await refreshFromServer();
      setFeedback({ type: 'ok', text: res.subscription.message });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to register webhook subscription.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncAllConfigured = async () => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    const ready = connectors.filter(
      (c) =>
        (c.status === 'connected' || c.status === 'active' || c.status === 'synced') &&
        c.provider !== 'google_drive' &&
        c.provider !== 'gmail',
    );
    if (ready.length === 0) {
      setFeedback({
        type: 'err',
        text: 'No server-side connectors are currently configured with active credentials. For Google Drive and Gmail, open their Live Sync panel.',
      });
      return;
    }
    setSyncingAll(true);
    setFeedback(null);
    let succeeded = 0;
    for (const conn of ready) {
      try {
        await hubApi.syncConnector(conn.id);
        succeeded += 1;
      } catch {
        // continue syncing remaining configured connectors
      }
    }
    await refreshFromServer().catch(() => {});
    setSyncingAll(false);
    setFeedback({
      type: succeeded > 0 ? 'ok' : 'err',
      text: `Completed batch sync for ${succeeded} of ${ready.length} configured connector${ready.length === 1 ? '' : 's'}.`,
    });
  };

  const handleSaveConfig = async (action?: 'pause' | 'disconnect' | 'reconnect') => {
    if (!selectedConnector) return;
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusyId(selectedConnector.id);
    setFeedback(null);
    try {
      await hubApi.updateConnector(selectedConnector.id, {
        selectedScopes: draftScopes,
        syncFrequency: draftFreq,
        respectSourcePermissions: draftRespectPerms,
        legacyReadOnly: draftLegacyReadOnly,
        action,
      });
      await refreshFromServer();
      setFeedback({
        type: 'ok',
        text: action
          ? `Connector state updated (${action}).`
          : `Saved scope, schedule, and retention controls for ${selectedConnector.name}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save connector settings.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleLegacyReadOnly = async (conn: HubConnector) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusyId(conn.id);
    setFeedback(null);
    try {
      const nextReadOnly = !conn.legacyReadOnly;
      await hubApi.updateConnector(conn.id, { legacyReadOnly: nextReadOnly });
      await refreshFromServer();
      setFeedback({
        type: 'ok',
        text: nextReadOnly
          ? `${conn.name} transitioned to Read-Only Retention mode. Legacy files remain preserved and will never be auto-deleted.`
          : `${conn.name} restored to active ingestion mode.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to toggle read-only state.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleTriage = async (
    doc: HubDocument,
    migrationStatus: 'triaged_approved' | 'duplicate_flagged' | 'obsolete_archived',
  ) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusyDocId(doc.id);
    setFeedback(null);
    try {
      const ownerName = (ownerDrafts[doc.id] ?? doc.ownerName ?? '').trim() || undefined;
      const catIdStr = catDrafts[doc.id] ?? (doc.categoryId ? String(doc.categoryId) : '');
      const res = await hubApi.triageMigrationDocument(doc.id, {
        migrationStatus,
        ownerName,
        categoryId: catIdStr ? Number(catIdStr) : undefined,
      });
      onDocumentUpdated(res.document);
      setFeedback({
        type: 'ok',
        text:
          migrationStatus === 'triaged_approved'
            ? `Migrated "${res.document.title}" into 1CH ATLAS review queue.`
            : migrationStatus === 'duplicate_flagged'
              ? `Flagged "${res.document.title}" as duplicate for consolidation.`
              : `Archived "${res.document.title}" as obsolete under retention (never auto-deleted).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Migration triage failed.',
      });
    } finally {
      setBusyDocId(null);
    }
  };

  const toggleScope = (scope: string) => {
    setDraftScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const initialConnectors = connectors.filter(
    (c) => c.category === 'initial' || c.tier === 'initial',
  );
  const filteredInitialConnectors = initialConnectors.filter((c) => {
    if (statusFilter === 'legacy') return LEGACY_PROVIDERS.has(c.provider) || c.legacyReadOnly;
    if (statusFilter === 'configured') {
      return c.status === 'connected' || c.status === 'active' || c.status === 'synced';
    }
    return true;
  });
  const configuredCount = connectors.filter(
    (c) => c.status === 'connected' || c.status === 'active' || c.status === 'synced',
  ).length;
  const futureConnectors = connectors.filter(
    (c) => c.category !== 'initial' && c.tier !== 'initial',
  );
  const legacyConnectors = useMemo(
    () => connectors.filter((c) => LEGACY_PROVIDERS.has(c.provider)),
    [connectors],
  );
  const migrationQueue = useMemo(
    () =>
      documents.filter(
        (d) =>
          (d.migrationStatus && d.migrationStatus !== 'native') ||
          !d.ownerName ||
          !d.ownerName.trim() ||
          Boolean(d.duplicateOfId) ||
          LEGACY_PROVIDERS.has(d.sourceApp),
      ),
    [documents],
  );

  return (
    <div className="space-y-6">
      {/* Header & Sub-navigation */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <p className="font-mono-identia text-[11px] uppercase tracking-wider text-neutral-500">
            Module 2 · Enterprise Integration Hub &amp; Legacy Migration
          </p>
          <h1 className="text-2xl font-normal tracking-[-0.02em] text-black mt-0.5">
            {screen === 'connector-config' && selectedConnector
              ? `${selectedConnector.name} Configuration`
              : screen === 'connector-logs'
                ? 'Connector Sync Activity & Logs'
                : screen === 'connector-migration'
                  ? 'Legacy Repository Migration & Triage'
                  : 'Connectors & Integrations'}
          </h1>
        </div>

        <div className="inline-flex flex-wrap rounded-xl border border-black/10 bg-white p-1 self-start xl:self-auto gap-0.5">
          <button
            type="button"
            onClick={() => onNavigate('connectors')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              screen === 'connectors' ? 'bg-black text-white' : 'text-neutral-600 hover:text-black'
            }`}
          >
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedConnector) openConfig(selectedConnector);
              else onNavigate('connector-config');
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              screen === 'connector-config'
                ? 'bg-black text-white'
                : 'text-neutral-600 hover:text-black'
            }`}
          >
            Configure
          </button>
          <button
            type="button"
            onClick={() => onNavigate('connector-migration')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              screen === 'connector-migration'
                ? 'bg-black text-white'
                : 'text-neutral-600 hover:text-black'
            }`}
          >
            Legacy Migration ({migrationQueue.length})
          </button>
          <button
            type="button"
            onClick={() => onNavigate('connector-logs')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              screen === 'connector-logs'
                ? 'bg-black text-white'
                : 'text-neutral-600 hover:text-black'
            }`}
          >
            Sync Logs ({syncLogs.length})
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            )}
            <p className="leading-relaxed break-words">{feedback.text}</p>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notice"
            className="p-0.5 rounded hover:bg-black/5 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* SCREEN 8: CONNECTORS DASHBOARD */}
      {screen === 'connectors' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-black/10 p-5 flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-[#ea7a3c] shrink-0 mt-0.5" />
            <div className="text-xs text-neutral-700 leading-relaxed">
              <strong className="text-black font-medium">
                Server-Managed OAuth &amp; Controlled Legacy Transition:
              </strong>{' '}
              External enterprise connectors stay honestly marked <em>Not Configured</em> until OAuth/API credentials are added to server environment secrets. Legacy SharePoint, Teams, and OneDrive repositories can be transitioned to Read-Only Retention mode in the <em>Legacy Migration</em> tab without deleting historical files.
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-black/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
              <span className="font-semibold text-slate-900">
                {configuredCount}/{connectors.length} configured
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>{legacyConnectors.length} legacy repositories</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                {(['all', 'configured', 'legacy'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusFilter(tab)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium capitalize cursor-pointer ${
                      statusFilter === tab
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              disabled={syncingAll}
              onClick={() => void handleSyncAllConfigured()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              <span>{syncingAll ? 'Syncing...' : 'Sync All Configured'}</span>
            </button>
          </div>

          <div>
            <h2 className="text-sm font-medium text-black mb-3">
              Initial Enterprise Connectors ({filteredInitialConnectors.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredInitialConnectors.map((conn) => {
                const meta = getSourceMeta(conn.provider);
                const Icon = meta.icon;
                return (
                  <div
                    key={conn.id}
                    className="bg-white rounded-2xl border border-black/10 p-5 flex flex-col justify-between gap-4 hover:border-black/25 transition-colors"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-center shrink-0">
                            <Icon className="w-6 h-6" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm font-medium text-black truncate">{conn.name}</h3>
                            <p className="text-[11px] text-neutral-500 truncate">
                              {conn.legacyReadOnly
                                ? 'Legacy Read-Only Archive'
                                : 'Core Enterprise Integration'}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0">
                          <StatusIndicator status={conn.status} />
                        </div>
                      </div>

                      <p className="text-xs text-neutral-600 leading-relaxed">{conn.description}</p>

                      <div className="text-[11px] text-neutral-500 space-y-1 pt-1">
                        <div>
                          Mode:{' '}
                          <span className="text-neutral-800 font-medium">
                            {(conn.provider === 'google_drive' || conn.provider === 'gmail') &&
                            conn.status === 'connected'
                              ? 'Browser Google OAuth (Live CRUD)'
                              : conn.realtime?.mode === 'webhook_plus_delta'
                                ? 'Real-time Webhook + Delta'
                                : conn.realtime?.mode === 'delta_fallback'
                                  ? 'Incremental Delta'
                                  : conn.provider === 'google_drive' || conn.provider === 'gmail'
                                    ? 'Browser Google OAuth'
                                    : 'Awaiting Credentials'}
                          </span>
                          {conn.realtime?.needsRecovery && (
                            <span className="ml-1.5 text-amber-700 font-medium">· Recovery needed</span>
                          )}
                        </div>
                        <div>
                          Scopes: {(conn.selectedScopes ?? []).length} selected · Pending:{' '}
                          <span className="tabular-nums">{conn.realtime?.pendingChanges ?? 0}</span>
                        </div>
                        <div>
                          Last sync: {formatDateTime(conn.lastSyncAt)} · Indexed:{' '}
                          <span className="tabular-nums">{conn.indexedItemsCount}</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-black/10 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openConfig(conn)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 text-xs font-medium text-black hover:bg-[#f4f2f1] cursor-pointer"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        <span>Configure</span>
                      </button>
                      {conn.provider === 'google_drive' || conn.provider === 'gmail' ? (
                        <button
                          type="button"
                          onClick={() => openConfig(conn)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black text-white text-xs font-medium hover:bg-neutral-800 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Open Live Sync</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === conn.id}
                          onClick={() => handleTriggerSync(conn)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black text-white text-xs font-medium hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${busyId === conn.id ? 'animate-spin' : ''}`}
                          />
                          <span>Sync Now</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {futureConnectors.length > 0 && (
            <div>
              <h2 className="text-sm font-medium text-black mb-3">
                Extensible Connectors ({futureConnectors.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {futureConnectors.map((conn) => {
                  const meta = getSourceMeta(conn.provider);
                  const Icon = meta.icon;
                  return (
                    <div
                      key={conn.id}
                      className="bg-white rounded-2xl border border-black/10 p-5 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-center shrink-0">
                            <Icon className="w-5 h-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm font-medium text-black truncate">{conn.name}</h3>
                            <p className="text-[11px] text-neutral-500 truncate">
                              Extensible API Integration
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0">
                          <StatusIndicator status={conn.status} />
                        </div>
                      </div>
                      <p className="text-xs text-neutral-600 leading-relaxed">{conn.description}</p>
                      <button
                        type="button"
                        onClick={() => openConfig(conn)}
                        className="self-start text-xs font-medium text-black hover:underline cursor-pointer"
                      >
                        {conn.provider === 'google_drive' || conn.provider === 'gmail'
                          ? 'Connect & test CRUD →'
                          : 'Configure scopes & schedule →'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SCREEN 9: INDIVIDUAL CONNECTOR CONFIGURATION */}
      {screen === 'connector-config' && selectedConnector && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <aside className="lg:col-span-3 bg-white rounded-2xl border border-black/10 p-3 space-y-1">
            <button
              type="button"
              onClick={() => onNavigate('connectors')}
              className="w-full flex items-center gap-1.5 px-2.5 py-2 text-xs text-neutral-500 hover:text-black cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Connectors</span>
            </button>
            {connectors.map((c) => {
              const cMeta = getSourceMeta(c.provider);
              const CIcon = cMeta.icon;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => openConfig(c)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs cursor-pointer ${
                    c.id === selectedConnector.id
                      ? 'bg-black text-white font-medium'
                      : 'text-neutral-700 hover:bg-[#f4f2f1]'
                  }`}
                >
                  <span className="w-5 h-5 rounded-md bg-white border border-slate-200/80 flex items-center justify-center shrink-0">
                    <CIcon className="w-3.5 h-3.5" />
                  </span>
                  <span className="truncate">{c.name}</span>
                </button>
              );
            })}
          </aside>

          <div className="lg:col-span-9 bg-white rounded-2xl border border-black/10 p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-black/10">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-center shrink-0 mt-0.5">
                  {React.createElement(getSourceMeta(selectedConnector.provider).icon, {
                    className: 'w-6 h-6',
                  })}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-lg font-medium text-black">{selectedConnector.name}</h2>
                    <StatusIndicator
                      status={
                        (selectedConnector.provider === 'google_drive' &&
                          googleDriveLiveConnected) ||
                        (selectedConnector.provider === 'gmail' && gmailLiveConnected)
                          ? 'connected'
                          : selectedConnector.status
                      }
                    />
                  </div>
                  <p className="text-xs text-neutral-500 mt-1 leading-relaxed">{selectedConnector.description}</p>
                </div>
              </div>
              {selectedConnector.provider !== 'google_drive' &&
                selectedConnector.provider !== 'gmail' && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === selectedConnector.id}
                    onClick={() => handleTriggerSync(selectedConnector, 'delta_recovery')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/15 bg-white text-black text-xs font-medium hover:bg-[#f4f2f1] whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <FolderSync className="w-3.5 h-3.5" />
                    <span>Reconcile Delta</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === selectedConnector.id}
                    onClick={() => handleTriggerSync(selectedConnector, 'initial')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black text-white text-xs font-medium hover:bg-neutral-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busyId === selectedConnector.id ? 'animate-spin' : ''}`} />
                    <span>Full Sync &amp; Subscribe</span>
                  </button>
                </div>
              )}
            </div>

            {selectedConnector.provider === 'google_drive' && (
              <GoogleDriveLivePanel
                previewMode={previewMode}
                onRequireSignIn={onRequireSignIn}
                onConnectionChange={setGoogleDriveLiveConnected}
                onSynced={() => {
                  void refreshFromServer();
                }}
                onOpenSearch={() => onNavigate('search')}
              />
            )}

            {selectedConnector.provider === 'gmail' && (
              <GmailLivePanel
                previewMode={previewMode}
                onRequireSignIn={onRequireSignIn}
                onConnectionChange={setGmailLiveConnected}
                onSynced={() => {
                  void refreshFromServer();
                }}
                onOpenSearch={() => onNavigate('search')}
              />
            )}

            {selectedConnector.provider !== 'google_drive' &&
              selectedConnector.provider !== 'gmail' && (
            <div className="p-4 rounded-xl bg-[#f8f6f5] border border-black/10 space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-black">
                <ShieldCheck className="w-4 h-4 text-[#ea7a3c]" />
                <span>
                  {selectedConnector.isConfigured
                    ? 'Server credentials detected'
                    : 'Server OAuth / API credentials required'}
                </span>
              </div>
              <p className="text-xs text-neutral-600">
                Configure these environment variables in your server Secrets panel (never pasted into browser UI):
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {(selectedConnector.requiredEnvVars ?? []).map((envName) => (
                  <code
                    key={envName}
                    className="px-2 py-1 rounded bg-white border border-black/10 font-mono-identia text-[11px] text-black"
                  >
                    {envName}
                  </code>
                ))}
                {selectedConnector.realtime?.webhookSecretEnvVar && (
                  <code className="px-2 py-1 rounded bg-white border border-black/10 font-mono-identia text-[11px] text-neutral-700">
                    {selectedConnector.realtime.webhookSecretEnvVar}{' '}
                    {selectedConnector.realtime.webhookSecretConfigured ? '✓' : '(webhook secret)'}
                  </code>
                )}
              </div>
              {selectedConnector.realtime?.webhookCallbackPath && (
                <div className="pt-2 mt-2 border-t border-black/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-700">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium text-black">
                      Native Change Notification ({selectedConnector.realtime.mechanism})
                    </div>
                    <div className="font-mono-identia text-[11px] text-neutral-600 break-all">
                      POST {typeof window !== 'undefined' ? window.location.origin : ''}
                      {selectedConnector.realtime.webhookCallbackPath}
                    </div>
                    <div className="text-neutral-500">
                      Subscription:{' '}
                      <span className="capitalize font-medium text-neutral-800">
                        {selectedConnector.realtime.subscriptionStatus.replace(/_/g, ' ')}
                      </span>
                      {selectedConnector.realtime.lastWebhookAt && (
                        <> · Last webhook: {formatDateTime(selectedConnector.realtime.lastWebhookAt)}</>
                      )}
                      {selectedConnector.realtime.subscriptionExpiresAt && (
                        <> · Expires: {formatDateTime(selectedConnector.realtime.subscriptionExpiresAt)}</>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === selectedConnector.id}
                    onClick={() => handleActivateWebhook(selectedConnector)}
                    className="px-3 py-1.5 rounded-lg border border-black/15 bg-white hover:bg-[#f4f2f1] text-xs font-medium text-black whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    Register / Renew Webhook
                  </button>
                </div>
              )}
            </div>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-black">
                  Ingestion Scopes (Sites, Channels, Folders, or Mailboxes)
                </h3>
                {!draftScopes.includes('*') && (
                  <button
                    type="button"
                    onClick={() => handleAddCustomScope('*')}
                    className="text-[11px] font-medium text-neutral-700 hover:text-black underline cursor-pointer"
                  >
                    + Allow all accessible scopes (*)
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Array.from(new Set([...(selectedConnector.availableScopes ?? []), ...draftScopes])).map(
                  (scope) => (
                    <label
                      key={scope}
                      className="flex items-center gap-2.5 p-3 rounded-xl border border-black/10 hover:bg-[#f8f6f5] text-xs text-black cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={draftScopes.includes(scope)}
                        onChange={() => toggleScope(scope)}
                        className="accent-black shrink-0"
                      />
                      <span className="leading-snug">
                        {scope === '*' ? 'All accessible sites / scopes (*)' : scope}
                      </span>
                    </label>
                  ),
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  aria-label="Add custom ingestion scope"
                  value={customScopeInput}
                  onChange={(e) => setCustomScopeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomScope();
                    }
                  }}
                  placeholder={
                    selectedConnector.provider === 'sharepoint'
                      ? 'Add SharePoint site name or URL segment (e.g. Sales, Engineering, or *)'
                      : 'Add custom scope name (site, channel, folder, or *)'
                  }
                  className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
                />
                <button
                  type="button"
                  onClick={() => handleAddCustomScope()}
                  disabled={!customScopeInput.trim()}
                  className="px-3 py-2 rounded-lg border border-black/15 bg-white hover:bg-[#f4f2f1] text-xs font-medium text-black disabled:opacity-40 cursor-pointer"
                >
                  Add Scope
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-black/10">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Fallback Delta Reconciliation Schedule (Primary: Real-Time Webhooks)
                </label>
                <select
                  value={draftFreq}
                  onChange={(e) => setDraftFreq(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white"
                >
                  <option value="every_15m">Every 15 minutes</option>
                  <option value="hourly">Hourly</option>
                  <option value="every_6h">Every 6 hours</option>
                  <option value="daily">Daily</option>
                  <option value="manual">Manual only</option>
                </select>
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex items-start gap-2 text-xs text-neutral-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftRespectPerms}
                    onChange={(e) => setDraftRespectPerms(e.target.checked)}
                    className="accent-black mt-0.5 shrink-0"
                  />
                  <span className="leading-relaxed">Enforce source-system ACLs &amp; user permissions in search</span>
                </label>
                <label className="flex items-start gap-2 text-xs text-neutral-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftLegacyReadOnly}
                    onChange={(e) => setDraftLegacyReadOnly(e.target.checked)}
                    className="accent-black mt-0.5 shrink-0"
                  />
                  <span className="leading-relaxed">Read-only legacy archive mode (preserve under retention)</span>
                </label>
              </div>
            </div>

            {selectedConnector.lastError &&
              !(
                (selectedConnector.provider === 'google_drive' ||
                  selectedConnector.provider === 'gmail') &&
                (selectedConnector.status === 'connected' ||
                  googleDriveLiveConnected ||
                  gmailLiveConnected)
              ) && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>Last sync notice: {selectedConnector.lastError}</span>
              </div>
            )}

            <div className="pt-4 border-t border-black/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyId === selectedConnector.id}
                  onClick={() => handleSaveConfig('pause')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-black/15 text-xs font-medium text-neutral-700 hover:bg-[#f4f2f1] cursor-pointer"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === selectedConnector.id}
                  onClick={() => handleSaveConfig('disconnect')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>

              <button
                type="button"
                disabled={busyId === selectedConnector.id}
                onClick={() => handleSaveConfig()}
                className="px-4 py-2 rounded-xl bg-black text-white text-xs font-medium hover:bg-neutral-800 cursor-pointer"
              >
                Save Configuration
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LEGACY REPOSITORY MIGRATION & CONTROLLED READ-ONLY TRANSITION */}
      {screen === 'connector-migration' && (
        <div className="space-y-6">
          {/* Controlled Read-Only Legacy Transition */}
          <div className="bg-white rounded-2xl border border-black/10 p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-[#ea7a3c] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-medium text-black">
                    Controlled Legacy Repository Read-Only Transition
                  </h2>
                  <p className="text-xs text-neutral-600 mt-0.5 leading-relaxed">
                    Once active collateral is migrated and tagged in 1CH ATLAS, transition legacy SharePoint, Teams, and OneDrive folders to Read-Only access. Legacy documents are never automatically deleted and remain preserved under enterprise retention policy.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              {legacyConnectors.map((conn) => {
                const meta = getSourceMeta(conn.provider);
                const Icon = meta.icon;
                return (
                  <div
                    key={conn.id}
                    className="p-4 rounded-xl border border-black/10 bg-[#f8f6f5] flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="w-7 h-7 rounded-lg bg-white border border-slate-200/90 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="text-xs font-medium text-black truncate">{conn.name}</span>
                      </div>
                      <span
                        className={`text-[10px] font-mono-identia uppercase shrink-0 ${
                          conn.legacyReadOnly ? 'text-emerald-700' : 'text-[#ea7a3c]'
                        }`}
                      >
                        {conn.legacyReadOnly ? 'Read-Only Locked' : 'Migration Active'}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-600 leading-relaxed">
                      {conn.legacyReadOnly
                        ? 'Edits disabled in legacy source; retained safely for audit & compliance.'
                        : 'Still ingesting legacy files for duplicate, obsolete, and ownership triage.'}
                    </p>
                    <button
                      type="button"
                      disabled={busyId === conn.id}
                      onClick={() => handleToggleLegacyReadOnly(conn)}
                      className={`w-full py-2 px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                        conn.legacyReadOnly
                          ? 'border border-black/15 bg-white text-black hover:bg-[#f4f2f1]'
                          : 'bg-black text-white hover:bg-neutral-800'
                      }`}
                    >
                      {conn.legacyReadOnly
                        ? 'Re-open for Migration'
                        : 'Set Legacy Source to Read-Only'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Migration & Triage Queue */}
          <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
            <div className="px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderSync className="w-4 h-4 text-black" />
                <h2 className="text-sm font-medium text-black">
                  Legacy Content Triage Queue (Duplicates, Obsolete &amp; Unowned Assets)
                </h2>
              </div>
              <span className="text-xs text-neutral-500 tabular-nums">
                {migrationQueue.length} item(s)
              </span>
            </div>

            <div className="divide-y divide-black/10">
              {migrationQueue.map((doc) => {
                const ownerVal = ownerDrafts[doc.id] ?? doc.ownerName ?? '';
                const catVal = catDrafts[doc.id] ?? (doc.categoryId ? String(doc.categoryId) : '');
                return (
                  <div key={doc.id} className="p-5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                          {(() => {
                            const srcMeta = getSourceMeta(doc.sourceApp);
                            const SrcIcon = srcMeta.icon;
                            return (
                              <span className="inline-flex items-center gap-1.5 font-mono-identia uppercase text-black">
                                <SrcIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>{srcMeta.shortLabel}</span>
                              </span>
                            );
                          })()}
                          <span>·</span>
                          <span className="capitalize text-[#ea7a3c] font-medium">
                            {doc.migrationStatus.replace(/_/g, ' ')}
                          </span>
                          {!doc.ownerName && (
                            <>
                              <span>·</span>
                              <span className="text-red-700 font-medium">No Owner Assigned</span>
                            </>
                          )}
                          {doc.duplicateOfId && (
                            <>
                              <span>·</span>
                              <span className="text-amber-700 font-medium">
                                Potential Duplicate of #{doc.duplicateOfId}
                              </span>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc.id, 'doc-details')}
                          className="text-sm font-medium text-black hover:underline text-left mt-1 break-words leading-snug cursor-pointer"
                        >
                          {doc.title}
                        </button>
                      </div>
                      <div className="shrink-0">
                        <StatusIndicator status={doc.status} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center pt-1">
                      <input
                        type="text"
                        value={ownerVal}
                        onChange={(e) =>
                          setOwnerDrafts((prev) => ({ ...prev, [doc.id]: e.target.value }))
                        }
                        placeholder="Assign accountable owner..."
                        className="md:col-span-3 px-3 py-1.5 rounded-lg border border-black/15 text-xs text-black bg-white"
                      />
                      <select
                        value={catVal}
                        onChange={(e) =>
                          setCatDrafts((prev) => ({ ...prev, [doc.id]: e.target.value }))
                        }
                        className="md:col-span-3 px-3 py-1.5 rounded-lg border border-black/15 text-xs text-black bg-white"
                      >
                        <option value="">Assign 1CloudHub Category...</option>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>

                      <div className="md:col-span-6 flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => handleTriage(doc, 'triaged_approved')}
                          className="px-3 py-1.5 rounded-lg bg-black text-white text-xs font-medium hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
                        >
                          Approve into Review
                        </button>
                        <button
                          type="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => handleTriage(doc, 'duplicate_flagged')}
                          className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-900 text-xs font-medium hover:bg-amber-50 disabled:opacity-40 cursor-pointer"
                        >
                          Flag Duplicate
                        </button>
                        <button
                          type="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => handleTriage(doc, 'obsolete_archived')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-black/15 text-neutral-700 text-xs font-medium hover:bg-[#f4f2f1] disabled:opacity-40 cursor-pointer"
                        >
                          <Archive className="w-3 h-3" />
                          <span>Archive (Retention)</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {migrationQueue.length === 0 && (
                <div className="px-6 py-10 text-center text-xs text-neutral-500">
                  All legacy assets have been triaged and assigned owners.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SCREEN 10: CONNECTOR SYNC ACTIVITY & LOGS */}
      {screen === 'connector-logs' && (
        <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-black shrink-0" />
              <h2 className="text-sm font-medium text-black">Synchronization Execution History</h2>
            </div>
            <span className="text-xs text-neutral-500 tabular-nums">{syncLogs.length} events</span>
          </div>
          <div className="atlas-table-wrap">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-black/10 text-[11px] font-mono-identia uppercase tracking-wider text-neutral-500">
                <th className="py-3 px-4 font-normal whitespace-nowrap atlas-sticky-col">Connector</th>
                <th className="py-3 px-4 font-normal whitespace-nowrap">Status</th>
                <th className="py-3 px-4 font-normal whitespace-nowrap">Delta (Scan / + / ~ / -)</th>
                <th className="py-3 px-4 font-normal whitespace-nowrap">Message</th>
                <th className="py-3 px-4 font-normal text-right whitespace-nowrap">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10 text-xs">
              {syncLogs.map((log) => {
                const logMeta = getSourceMeta(inferSourceAppFromName(log.connectorName));
                const LogIcon = logMeta.icon;
                return (
                  <tr key={log.id} className="hover:bg-[#f8f6f5]">
                    <td className="py-3 px-4 font-medium text-black whitespace-nowrap align-middle atlas-sticky-col">
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-lg bg-white border border-slate-200/90 flex items-center justify-center shrink-0">
                          <LogIcon className="w-4 h-4" />
                        </span>
                        <div>
                          <div className="leading-snug">{log.connectorName}</div>
                          <div className="text-[10px] text-neutral-400 uppercase font-mono-identia leading-snug mt-0.5">
                            {log.triggerType}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap align-middle">
                      <StatusIndicator status={log.status} />
                    </td>
                    <td className="py-3 px-4 font-mono-identia text-[11px] text-neutral-600 tabular-nums whitespace-nowrap align-middle">
                      {log.itemsScanned} / +{log.itemsAdded} / ~{log.itemsUpdated} / -
                      {log.itemsDeleted}
                    </td>
                    <td className="py-3 px-4 text-neutral-600 max-w-md align-middle leading-relaxed">
                      {log.message}
                    </td>
                    <td className="py-3 px-4 text-right text-neutral-500 tabular-nums whitespace-nowrap align-middle">
                      <div className="leading-snug">{formatDateTime(log.createdAt)}</div>
                      <div className="text-[10px] font-mono-identia text-neutral-400 leading-snug mt-0.5">
                        {log.durationMs} ms
                      </div>
                    </td>
                  </tr>
                );
              })}
              {syncLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-neutral-500">
                    No connector sync logs recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </div>
      )}
    </div>
  );
};
