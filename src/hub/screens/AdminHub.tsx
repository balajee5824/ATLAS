import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderTree,
  ListChecks,
  Plus,
  Save,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import { isSessionExpiredError } from '../../lib/firebase';
import { ONE_CLOUD_HUB_TAXONOMY } from '../../utils/taxonomy';
import type {
  HubAuditLog,
  HubCategory,
  HubOrgPerson,
  HubOrgSettings,
  HubRolloutMilestone,
  HubScreen,
  HubUser,
  HubUserPermissions,
} from '../types';
import { StatusIndicator, formatDateTime } from '../sourceMeta';
import { PermissionsModal } from '../components/PermissionsModal';
import { UserManagementPanel } from '../components/UserManagementPanel';
import { hasPermission } from '../../utils/rbac';

interface AdminHubProps {
  screen: 'admin' | 'admin-users' | 'admin-taxonomy' | 'admin-rollout';
  currentUser: HubUser;
  users: HubUser[];
  orgDirectory: HubOrgPerson[];
  categories: HubCategory[];
  auditLogs: HubAuditLog[];
  rolloutMilestones: HubRolloutMilestone[];
  settings: HubOrgSettings;
  previewMode: boolean;
  onNavigate: (screen: HubScreen) => void;
  onAdminUpdated: (payload: {
    users?: HubUser[];
    orgDirectory?: HubOrgPerson[];
    categories?: HubCategory[];
    settings?: HubOrgSettings;
    rolloutMilestones?: HubRolloutMilestone[];
  }) => void;
  onShowToast?: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn: () => void;
}

const ROLLOUT_PHASES: Array<{ key: string; label: string; subtitle: string }> = [
  {
    key: 'foundation',
    label: 'Stage 1 · Foundation',
    subtitle: 'Taxonomy A–F setup, roles, ownership rules, and governance policies',
  },
  {
    key: 'migration',
    label: 'Stage 2 · Migration & Tagging',
    subtitle: 'Legacy ingestion from SharePoint/Teams/OneDrive, deduplication, and metadata tagging',
  },
  {
    key: 'governance_activation',
    label: 'Stage 3 · Governance Activation',
    subtitle: 'Enforce 6-stage approvals, publish locks, localization review, and read-only legacy freeze',
  },
  {
    key: 'ongoing_operations',
    label: 'Stage 4 · Ongoing Operations',
    subtitle: 'Quarterly 90-day review cycles, KPI monitoring, and continuous knowledge adoption',
  },
];

export const AdminHub: React.FC<AdminHubProps> = ({
  screen,
  currentUser,
  users,
  orgDirectory,
  categories,
  auditLogs,
  rolloutMilestones,
  settings,
  previewMode,
  onNavigate,
  onAdminUpdated,
  onShowToast,
  onRequireSignIn,
}) => {
  const rawOrgName = String(settings.organizationName || '').trim();
  const [orgName, setOrgName] = useState(
    !rawOrgName || /knowledgehub/i.test(rawOrgName) ? '1CH ATLAS' : rawOrgName,
  );
  const [reviewCycleDays, setReviewCycleDays] = useState(
    Number(settings.defaultReviewCycleDays || 90),
  );
  const [enforceApproval, setEnforceApproval] = useState(
    settings.enforceApprovalBeforePublish !== false,
  );
  const [aiStrictMode, setAiStrictMode] = useState(settings.aiCitationStrictMode !== false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [editingPermUser, setEditingPermUser] = useState<HubUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const nextOrgName = String(settings.organizationName || '').trim();
    setOrgName(!nextOrgName || /knowledgehub/i.test(nextOrgName) ? '1CH ATLAS' : nextOrgName);
    setReviewCycleDays(Number(settings.defaultReviewCycleDays || 90));
    setEnforceApproval(settings.enforceApprovalBeforePublish !== false);
    setAiStrictMode(settings.aiCitationStrictMode !== false);
  }, [
    settings.organizationName,
    settings.defaultReviewCycleDays,
    settings.enforceApprovalBeforePublish,
    settings.aiCitationStrictMode,
  ]);

  const isAdmin = hasPermission(currentUser.role, 'manage_settings');
  const pendingUsersCount = useMemo(
    () =>
      users.filter(
        (u) =>
          String(u.status || '').toLowerCase() === 'pending' ||
          String(u.role || '').toLowerCase() === 'pending',
      ).length,
    [users],
  );

  const overallRolloutPct = useMemo(() => {
    if (!rolloutMilestones.length) return 0;
    const sum = rolloutMilestones.reduce((acc, m) => acc + (m.progressPct || 0), 0);
    return Math.round(sum / rolloutMilestones.length);
  }, [rolloutMilestones]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const next: HubOrgSettings = {
        ...settings,
        organizationName: orgName,
        defaultReviewCycleDays: reviewCycleDays,
        enforceApprovalBeforePublish: enforceApproval,
        aiCitationStrictMode: aiStrictMode,
      };
      const res = await hubApi.updateSettings(next);
      onAdminUpdated({ settings: res.settings });
      setNotice('Organization governance settings saved.');
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Unable to save settings.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateUser = async (
    target: HubUser,
    patch: { role?: string; status?: string; permissions?: HubUserPermissions },
  ) => {
    if (previewMode) {
      const updatedUser: HubUser = { ...target, ...patch };
      onAdminUpdated({
        users: users.map((u) => (u.uid === target.uid ? updatedUser : u)),
      });
      const msg = `Updated permissions for ${target.fullName}.`;
      setNotice(msg);
      onShowToast?.(msg, 'success');
      return;
    }
    if (!target.id) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await hubApi.updateUser(target.id, patch);
      onAdminUpdated({
        users: users.map((u) => (u.id === target.id ? res.user : u)),
      });
      const msg = `Updated permissions for ${res.user.fullName}.`;
      setNotice(msg);
      onShowToast?.(msg, 'success');
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Unable to update user.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSavePermissionsModal = async (
    target: HubUser,
    role: string,
    permissions: HubUserPermissions,
  ) => {
    await handleUpdateUser(target, { role, permissions });
    setEditingPermUser(null);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    if (!newCatName.trim()) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await hubApi.createCategory({
        name: newCatName.trim(),
        description: newCatDesc.trim(),
      });
      onAdminUpdated({ categories: [...categories, res.category] });
      setNewCatName('');
      setNewCatDesc('');
      setNotice(`Created taxonomy category "${res.category.name}".`);
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Unable to create category.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCategory = async (catId: number) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await hubApi.deleteCategory(catId);
      onAdminUpdated({ categories: categories.filter((c) => c.id !== catId) });
      setNotice('Category removed.');
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Unable to remove category.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateMilestone = async (
    milestone: HubRolloutMilestone,
    nextStatus: 'pending' | 'in_progress' | 'completed',
  ) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const progressPct =
        nextStatus === 'completed' ? 100 : nextStatus === 'in_progress' ? 50 : 0;
      const res = await hubApi.updateRolloutMilestone(milestone.id, {
        status: nextStatus,
        progressPct,
      });
      onAdminUpdated({
        rolloutMilestones: rolloutMilestones.map((m) =>
          m.id === milestone.id ? res.milestone : m,
        ),
      });
      setNotice(`Updated milestone "${res.milestone.title}" → ${nextStatus.replace('_', ' ')}.`);
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Unable to update rollout milestone.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <p className="font-mono-identia text-[11px] uppercase tracking-wider text-neutral-500">
            Module 7 · RBAC, 1CloudHub Taxonomy, Audit &amp; 4-Stage Rollout
          </p>
          <h1 className="text-2xl font-normal tracking-[-0.02em] text-black mt-0.5">
            {screen === 'admin-users'
              ? 'User & Role Management'
              : screen === 'admin-taxonomy'
                ? '1CloudHub Taxonomy Management'
                : screen === 'admin-rollout'
                  ? '4-Stage Rollout & Migration Tracker'
                  : 'Administration Console'}
          </h1>
        </div>

        <div className="inline-flex flex-wrap rounded-xl border border-black/10 bg-white p-1 self-start xl:self-auto gap-0.5">
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              screen === 'admin' ? 'bg-black text-white' : 'text-neutral-600 hover:text-black'
            }`}
          >
            Console
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin-users')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              screen === 'admin-users' ? 'bg-black text-white' : 'text-neutral-600 hover:text-black'
            }`}
          >
            <span>Users &amp; Roles ({users.length})</span>
            {pendingUsersCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                  screen === 'admin-users'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-amber-100 text-amber-800 border border-amber-300'
                }`}
              >
                {pendingUsersCount} pending
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin-taxonomy')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              screen === 'admin-taxonomy'
                ? 'bg-black text-white'
                : 'text-neutral-600 hover:text-black'
            }`}
          >
            Taxonomy ({categories.length})
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin-rollout')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              screen === 'admin-rollout'
                ? 'bg-black text-white'
                : 'text-neutral-600 hover:text-black'
            }`}
          >
            Rollout Tracker ({overallRolloutPct}%)
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed break-words">{notice}</p>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="p-0.5 rounded hover:bg-emerald-100/70 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed break-words">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-0.5 rounded hover:bg-red-100/70 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* SCREEN 15: ADMIN CONSOLE */}
      {screen === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-5 bg-white rounded-2xl border border-black/10 p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-black" />
              <h2 className="text-sm font-medium text-black">Organization Governance Policies</h2>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">
                  Organization Name
                </label>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 text-black bg-white"
                />
              </div>

              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">
                  Quarterly Review Cycle (Days)
                </label>
                <input
                  type="number"
                  min={30}
                  max={365}
                  value={reviewCycleDays}
                  onChange={(e) => setReviewCycleDays(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 text-black bg-white tabular-nums"
                />
              </div>

              <label className="flex items-start gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enforceApproval}
                  onChange={(e) => setEnforceApproval(e.target.checked)}
                  className="accent-black mt-0.5 shrink-0"
                />
                <span className="text-neutral-800 leading-relaxed">
                  Block publishing without formal Approval &amp; mandatory accountable owner
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiStrictMode}
                  onChange={(e) => setAiStrictMode(e.target.checked)}
                  className="accent-black mt-0.5 shrink-0"
                />
                <span className="text-neutral-800 leading-relaxed">
                  Enforce strict AI citation grounding across official 1CH ATLAS sources
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={busy || (!isAdmin && !previewMode)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black text-white text-xs font-medium hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </form>

          {/* System Audit Log */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-black/10 overflow-hidden">
            <div className="px-6 py-4 border-b border-black/10 flex items-center justify-between">
              <h2 className="text-sm font-medium text-black">Enterprise Audit Log</h2>
              <span className="text-xs text-neutral-500 tabular-nums">
                {auditLogs.length} entries
              </span>
            </div>
            <div className="divide-y divide-black/10 max-h-[460px] overflow-y-auto">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="px-6 py-3 flex items-start justify-between gap-4 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-mono-identia text-[11px] font-medium text-black">
                      {log.action}
                    </p>
                    <p className="text-neutral-600 mt-0.5 truncate">
                      {log.actorName} ({log.actorEmail}) · {log.resourceType} #{log.resourceId}
                    </p>
                  </div>
                  <span className="text-[11px] text-neutral-400 tabular-nums whitespace-nowrap">
                    {formatDateTime(log.createdAt)}
                  </span>
                </div>
              ))}
              {auditLogs.length === 0 && (
                <div className="px-6 py-8 text-xs text-neutral-500 text-center">
                  No audit events recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SCREEN 16: USER & PERMISSION MANAGEMENT */}
      {screen === 'admin-users' && (
        <UserManagementPanel
          currentUser={currentUser}
          users={users}
          orgDirectory={orgDirectory}
          departments={Array.isArray(settings.departments) ? settings.departments : []}
          isAdmin={isAdmin}
          previewMode={previewMode}
          onUsersChange={(nextUsers) => onAdminUpdated({ users: nextUsers })}
          onOrgDirectoryChange={(nextOrgDirectory) =>
            onAdminUpdated({ orgDirectory: nextOrgDirectory })
          }
          onOpenPermissionsModal={(u) => setEditingPermUser(u)}
          onShowToast={onShowToast}
          onRequireSignIn={onRequireSignIn}
        />
      )}

      {/* SCREEN 17: CATEGORY & TAXONOMY MANAGEMENT */}
      {screen === 'admin-taxonomy' && (
        <div className="space-y-6">
          {/* Canonical A-F 1CloudHub Taxonomy Blueprint */}
          <div className="bg-white rounded-2xl border border-black/10 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-black">
                1CloudHub Official Content Taxonomy (A–F)
              </h2>
              <span className="text-xs text-neutral-500">
                Predefined subcategories &amp; ownership routing
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {ONE_CLOUD_HUB_TAXONOMY.map((def) => (
                <div
                  key={def.code}
                  className="p-4 rounded-xl border border-black/10 bg-[#f8f6f5] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-medium text-black min-w-0">
                      {def.code}. {def.name}
                    </span>
                    <span className="font-mono-identia text-[10px] text-neutral-500 shrink-0 text-right">
                      {def.defaultOwnerTeam}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-600 leading-relaxed">
                    {def.subcategories.join(' · ')}
                  </p>
                  <p className="text-[10px] text-neutral-500">
                    Reviewer: {def.defaultReviewerTeam}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleAddCategory}
              className="lg:col-span-4 bg-white rounded-2xl border border-black/10 p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-black" />
                <h2 className="text-sm font-medium text-black">Add Supplemental Category</h2>
              </div>

              <div className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-medium text-neutral-700 mb-1.5">Category Name</label>
                  <input
                    type="text"
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="e.g. Partner Enablement"
                    className="w-full px-3 py-2 rounded-lg border border-black/15 text-black bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 mb-1.5">Description</label>
                  <textarea
                    rows={3}
                    value={newCatDesc}
                    onChange={(e) => setNewCatDesc(e.target.value)}
                    placeholder="Scope of documents classified into this taxonomy..."
                    className="w-full px-3 py-2 rounded-lg border border-black/15 text-black bg-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || (!isAdmin && !previewMode)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black text-white text-xs font-medium hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Category</span>
              </button>
            </form>

            <div className="lg:col-span-8 bg-white rounded-2xl border border-black/10 overflow-hidden">
              <div className="px-6 py-4 border-b border-black/10">
                <h2 className="text-sm font-medium text-black">
                  Active Knowledge Taxonomy ({categories.length})
                </h2>
              </div>
              <div className="divide-y divide-black/10">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="px-6 py-4 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-black break-words">{cat.name}</p>
                      <p className="text-neutral-500 mt-0.5 leading-relaxed break-words">
                        {cat.description || 'No description'}
                      </p>
                      <p className="font-mono-identia text-[10px] text-neutral-400 mt-0.5">
                        slug: {cat.slug}
                      </p>
                    </div>
                    {(isAdmin || previewMode) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.id)}
                        title="Delete category"
                        className="p-2 rounded-lg text-neutral-400 hover:text-red-600 hover:bg-red-50 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4-STAGE GOVERNANCE ROLLOUT & MIGRATION TRACKER */}
      {screen === 'admin-rollout' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-black/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <ListChecks className="w-5 h-5 text-[#ea7a3c] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-medium text-black">
                  1CloudHub Governance Rollout Readiness
                </h2>
                <p className="text-xs text-neutral-600 mt-0.5 leading-relaxed">
                  Tracks implementation progress across Foundation, Migration &amp; Tagging, Governance Activation, and Ongoing Operations.
                </p>
              </div>
            </div>
            <div className="shrink-0 sm:text-right">
              <p className="text-2xl font-normal text-black tabular-nums">{overallRolloutPct}%</p>
              <p className="text-[11px] text-neutral-500">Overall Completion</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {ROLLOUT_PHASES.map((phase) => {
              const items = rolloutMilestones.filter((m) => m.phase === phase.key);
              const phasePct = items.length
                ? Math.round(
                    items.reduce((acc, m) => acc + (m.progressPct || 0), 0) / items.length,
                  )
                : 0;
              return (
                <div
                  key={phase.key}
                  className="bg-white rounded-2xl border border-black/10 overflow-hidden flex flex-col"
                >
                  <div className="px-6 py-4 border-b border-black/10 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-medium text-black">{phase.label}</h3>
                      <p className="text-[11px] text-neutral-500 mt-0.5 leading-relaxed">
                        {phase.subtitle}
                      </p>
                    </div>
                    <span className="font-mono-identia text-xs text-black tabular-nums shrink-0">
                      {phasePct}%
                    </span>
                  </div>

                  <div className="divide-y divide-black/10 flex-1">
                    {items.map((m) => (
                      <div
                        key={m.id}
                        className="px-6 py-4 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start gap-1.5">
                            {m.status === 'completed' && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            )}
                            <p className="font-medium text-black leading-snug">{m.title}</p>
                          </div>
                          <p className="text-[11px] text-neutral-600 leading-relaxed">
                            {m.description}
                          </p>
                          <p className="text-[10px] font-mono-identia text-neutral-400">
                            Owner: {m.ownerRole}
                          </p>
                        </div>

                        <select
                          value={m.status}
                          disabled={busy || (!isAdmin && !previewMode)}
                          onChange={(e) =>
                            handleUpdateMilestone(
                              m,
                              e.target.value as 'pending' | 'in_progress' | 'completed',
                            )
                          }
                          aria-label={`Status for ${m.title}`}
                          className="shrink-0 px-2.5 py-1.5 rounded-lg border border-black/15 bg-white text-xs text-black disabled:opacity-60"
                        >
                          <option value="pending">Pending</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                        </select>
                      </div>
                    ))}
                    {items.length === 0 && (
                      <div className="px-6 py-6 text-xs text-neutral-500">
                        No milestones configured for this stage yet.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <PermissionsModal
        user={editingPermUser}
        busy={busy}
        onClose={() => setEditingPermUser(null)}
        onSave={handleSavePermissionsModal}
      />
    </div>
  );
};
