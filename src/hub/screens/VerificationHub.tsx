import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Filter,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { hubApi } from '../api';
import {
  computeVerifiedUntilDate,
  filterVerificationQueue,
  getReviewStalenessStatus,
  isPendingPublishWorkflowStatus,
} from '../../utils/knowledgeEngine';
import type { HubDocument, HubNotification, HubUser } from '../types';
import {
  DocumentFileIcon,
  formatDateTime,
  formatShortDate,
  getDocumentFileTypeDisplay,
  getSourceMeta,
} from '../sourceMeta';
import { VerificationBadge } from '../components/GleanBrand';
import { hasPermission } from '../../utils/rbac';

interface VerificationHubProps {
  user: HubUser;
  documents: HubDocument[];
  notifications?: HubNotification[];
  previewMode: boolean;
  embedded?: boolean;
  onOpenDocument: (docId: number, mode?: 'doc-preview' | 'doc-details') => void;
  onDocumentUpdated: (doc: HubDocument) => void;
  onDocumentsBulkUpdated?: (docs: HubDocument[]) => void;
  onNotificationsUpdated?: (next: HubNotification[]) => void;
  onRequireSignIn?: () => void;
  onShowToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const VerificationHub: React.FC<VerificationHubProps> = ({
  user,
  documents,
  notifications = [],
  previewMode,
  embedded = false,
  onOpenDocument,
  onDocumentUpdated,
  onDocumentsBulkUpdated,
  onNotificationsUpdated,
  onRequireSignIn,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<'tasks' | 'all_live' | 'your_content'>('tasks');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unverified' | 'verified' | 'deprecated'>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [busyDocId, setBusyDocId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkPeriod, setBulkPeriod] = useState<string>('3 months');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [escalationBusy, setEscalationBusy] = useState(false);
  const [remindingDocId, setRemindingDocId] = useState<number | null>(null);
  const [lastRemindedByDocId, setLastRemindedByDocId] = useState<Record<number, string>>({});
  const [showNotificationLog, setShowNotificationLog] = useState(false);
  const canVerify = hasPermission(user.role, 'verify_content');

  useEffect(() => {
    if (!canVerify || previewMode) return;
    let active = true;
    hubApi
      .getStalenessReminders()
      .then((res) => {
        if (active && res.lastRemindedByDocId) {
          setLastRemindedByDocId(res.lastRemindedByDocId);
        }
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [canVerify, previewMode]);

  const liveDocs = useMemo(
    () => documents.filter((d) => !isPendingPublishWorkflowStatus(d.status)),
    [documents],
  );

  const stalenessStats = useMemo(() => {
    const now = new Date();
    const overdue: HubDocument[] = [];
    const expiringSoon: HubDocument[] = [];
    const unverified: HubDocument[] = [];
    const deprecated: HubDocument[] = [];

    for (const d of liveDocs) {
      const vStatus = d.verificationStatus || (d.status === 'published' ? 'verified' : 'unverified');
      const st = getReviewStalenessStatus(d.nextReviewDate, now, 21, d.status);
      if (d.isOutdated || st.state === 'overdue') overdue.push(d);
      else if (st.state === 'due_soon') expiringSoon.push(d);
      if (vStatus === 'unverified') unverified.push(d);
      if (vStatus === 'deprecated') deprecated.push(d);
    }
    return { overdue, expiringSoon, unverified, deprecated };
  }, [liveDocs]);

  const tasksCount = useMemo(
    () =>
      filterVerificationQueue(documents, {
        tab: 'tasks',
        statusFilter: 'all',
        sourceFilter: 'all',
        userFullName: user.fullName,
        userUid: user.uid,
      }).length,
    [documents, user.fullName, user.uid],
  );

  const yourContentCount = useMemo(
    () =>
      filterVerificationQueue(documents, {
        tab: 'your_content',
        statusFilter: 'all',
        sourceFilter: 'all',
        userFullName: user.fullName,
        userUid: user.uid,
      }).length,
    [documents, user.fullName, user.uid],
  );

  const rows = useMemo(
    () =>
      filterVerificationQueue(documents, {
        tab: activeTab,
        statusFilter,
        sourceFilter,
        userFullName: user.fullName,
        userUid: user.uid,
      }),
    [documents, activeTab, statusFilter, sourceFilter, user.fullName, user.uid],
  );

  const sourceOptions = useMemo(() => {
    const apps = Array.from(new Set(liveDocs.map((d) => d.sourceApp))).filter(Boolean);
    return apps.map((app) => ({ app, label: getSourceMeta(app).shortLabel }));
  }, [liveDocs]);

  const handleAction = async (doc: HubDocument, action: 'verify' | 'deprecate') => {
    if (previewMode && onRequireSignIn) {
      onRequireSignIn();
      return;
    }
    const reminder = doc.verificationReminder || '3 months';
    setBusyDocId(doc.id);
    try {
      if (previewMode) {
        const until = computeVerifiedUntilDate(reminder);
        const updated: HubDocument = {
          ...doc,
          verificationStatus: action === 'verify' ? 'verified' : 'deprecated',
          verifiedByUid: user.uid,
          verifiedByName: user.fullName,
          verifiedAt: new Date().toISOString(),
          verifiedUntil: action === 'verify' ? until : null,
          nextReviewDate: action === 'verify' ? until : doc.nextReviewDate,
          isOutdated: action === 'verify' ? false : doc.isOutdated,
          verificationReminder: reminder,
        };
        onDocumentUpdated(updated);
        onShowToast(
          action === 'verify'
            ? `Verified "${doc.title}" until ${formatShortDate(until)}`
            : `Marked "${doc.title}" as deprecated`,
          action === 'verify' ? 'success' : 'info',
        );
      } else {
        const res = await hubApi.verifyDocument(doc.id, {
          action,
          reminderPeriod: reminder,
        });
        onDocumentUpdated(res.document);
        onShowToast(
          action === 'verify'
            ? `Verified "${res.document.title}" until ${formatShortDate(res.document.verifiedUntil)}`
            : `Marked "${res.document.title}" as deprecated`,
          action === 'verify' ? 'success' : 'info',
        );
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to update verification.', 'error');
    } finally {
      setBusyDocId(null);
    }
  };

  const visibleRowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allVisibleSelected =
    visibleRowIds.length > 0 && visibleRowIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleRowIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleRowIds])));
    }
  };

  const toggleRowSelection = (docId: number) => {
    setSelectedIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  const handleBulkVerify = async () => {
    if (!canVerify || selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      if (previewMode) {
        const until = computeVerifiedUntilDate(bulkPeriod);
        const updated = documents
          .filter((d) => selectedIds.includes(d.id))
          .map((d) => ({
            ...d,
            verificationStatus: 'verified' as const,
            verifiedByUid: user.uid,
            verifiedByName: user.fullName,
            verifiedAt: new Date().toISOString(),
            verifiedUntil: until,
            nextReviewDate: until,
            verificationReminder: bulkPeriod,
            isOutdated: false,
          }));
        if (onDocumentsBulkUpdated) onDocumentsBulkUpdated(updated);
        else updated.forEach((u) => onDocumentUpdated(u));
        onShowToast(
          `Verified ${updated.length} documents until ${formatShortDate(until)}`,
          'success',
        );
      } else {
        const res = await hubApi.bulkVerifyDocuments({
          documentIds: selectedIds,
          reminderPeriod: bulkPeriod,
        });
        if (onDocumentsBulkUpdated) onDocumentsBulkUpdated(res.documents);
        else res.documents.forEach((u) => onDocumentUpdated(u));
        onShowToast(
          `Verified ${res.updatedCount} document${res.updatedCount === 1 ? '' : 's'} until ${formatShortDate(res.verifiedUntil)}`,
          'success',
        );
      }
      setSelectedIds([]);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Bulk verification failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleSendReminders = async (explicitDocIds?: number[], force = false) => {
    if (!canVerify) return;
    const isSingle = Boolean(explicitDocIds && explicitDocIds.length === 1);
    if (isSingle) setRemindingDocId(explicitDocIds![0]);
    else setReminderBusy(true);
    try {
      if (previewMode) {
        onShowToast('Sign in to send live review reminders to document owners.', 'info');
        return;
      }
      const targetIds = explicitDocIds ?? (selectedIds.length > 0 ? selectedIds : undefined);
      const res = await hubApi.sendVerificationReminders(
        targetIds ? { documentIds: targetIds, force } : { force },
      );
      const nowIso = new Date().toISOString();
      if (res.remindedDocIds && res.remindedDocIds.length > 0) {
        setLastRemindedByDocId((prev) => {
          const next = { ...prev };
          for (const id of res.remindedDocIds!) next[id] = nowIso;
          return next;
        });
      }
      if (res.notifications && res.notifications.length > 0 && onNotificationsUpdated) {
        onNotificationsUpdated([...res.notifications, ...notifications]);
      }
      onShowToast(res.message, res.remindersSent > 0 ? 'success' : 'info');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to send reminders.', 'error');
    } finally {
      if (isSingle) setRemindingDocId(null);
      else setReminderBusy(false);
    }
  };

  const handleRunReviewEscalations = async () => {
    if (previewMode) {
      if (onRequireSignIn) onRequireSignIn();
      else onShowToast('Sign in to dispatch quarterly review escalations.', 'info');
      return;
    }
    setEscalationBusy(true);
    try {
      const res = await hubApi.triggerReviewEscalations();
      if (res.notifications.length > 0 && onNotificationsUpdated) {
        onNotificationsUpdated([...res.notifications, ...notifications]);
      }
      onShowToast(
        res.createdCount > 0
          ? `Dispatched ${res.createdCount} quarterly review reminder & escalation notification(s).`
          : 'All quarterly review schedules are currently up to date; no new escalations required.',
        res.createdCount > 0 ? 'success' : 'info',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to trigger review escalations.', 'error');
    } finally {
      setEscalationBusy(false);
    }
  };

  const handleMarkNotificationRead = async (notif: HubNotification) => {
    if (previewMode || notif.isRead || !onNotificationsUpdated) return;
    try {
      const res = await hubApi.markNotificationRead(notif.id);
      onNotificationsUpdated(
        notifications.map((n) => (n.id === notif.id ? res.notification : n)),
      );
    } catch {
      // non-fatal
    }
  };

  const handleExportGovernanceCsv = () => {
    const header = [
      'ID',
      'Title',
      'File Name',
      'Department',
      'Owner',
      'Workflow Status',
      'Verification Status',
      'Verified By',
      'Verified Until',
      'Next Review Date',
      'Views',
    ];
    const csvLines = [
      header.map(escapeCsvCell).join(','),
      ...rows.map((d) =>
        [
          d.id,
          d.title,
          d.fileName,
          d.department,
          d.ownerName || 'Unassigned',
          d.status,
          d.verificationStatus || 'unverified',
          d.verifiedByName || '',
          d.verifiedUntil || '',
          d.nextReviewDate || '',
          d.viewCount ?? 0,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `1ch-atlas-freshness-${new Date().toISOString().slice(0, 10)}.csv`;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onShowToast(`Exported ${rows.length} live document records to CSV.`, 'success');
  };

  const now = new Date();
  const reviewNotifications = useMemo(
    () =>
      notifications.filter(
        (n) =>
          n.eventType.includes('review') ||
          n.eventType.includes('verification') ||
          n.eventType.includes('outdated') ||
          n.eventType.includes('reminder'),
      ),
    [notifications],
  );

  const content = (
    <div className="space-y-4">
      {/* Scope clarity banner + Freshness Monitor */}
      <div
        data-testid="verification-staleness-alert"
        className="bg-white rounded-2xl border border-black/10 p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-black">
              <CalendarClock className="w-4 h-4 text-[#1E9E5A] shrink-0" />
              <span>Live &amp; Synced Content Freshness Monitor</span>
            </div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Tracks accuracy and 90-day review deadlines for already-published assets and synced external files. Unpublished drafts stay in Publish Approvals until approved.
            </p>
          </div>
          {canVerify && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {stalenessStats.overdue.length > 0 && (
                <button
                  type="button"
                  disabled={reminderBusy}
                  onClick={() =>
                    void handleSendReminders(
                      stalenessStats.overdue.map((d) => d.id),
                      false,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {reminderBusy
                      ? 'Dispatching...'
                      : `Remind Overdue (${stalenessStats.overdue.length})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={escalationBusy}
                onClick={() => void handleRunReviewEscalations()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white hover:bg-neutral-50 text-xs font-medium text-black whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{escalationBusy ? 'Checking...' : 'Run Quarterly Escalations'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportGovernanceCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-black/10 text-xs">
          <div className="px-3 py-2.5 rounded-xl bg-[#faf8f7]">
            <p className="text-[11px] text-neutral-500">Action Needed</p>
            <p className="text-lg font-medium text-black tabular-nums mt-0.5">{tasksCount}</p>
          </div>
          <div className="px-3 py-2.5 rounded-xl bg-[#faf8f7]">
            <p className="text-[11px] text-neutral-500">Overdue Quarterly</p>
            <p className="text-lg font-medium text-red-700 tabular-nums mt-0.5">
              {stalenessStats.overdue.length}
            </p>
          </div>
          <div className="px-3 py-2.5 rounded-xl bg-[#faf8f7]">
            <p className="text-[11px] text-neutral-500">Due Within 21 Days</p>
            <p className="text-lg font-medium text-amber-700 tabular-nums mt-0.5">
              {stalenessStats.expiringSoon.length}
            </p>
          </div>
          <div className="px-3 py-2.5 rounded-xl bg-[#faf8f7]">
            <p className="text-[11px] text-neutral-500">Unverified Synced</p>
            <p className="text-lg font-medium text-slate-900 tabular-nums mt-0.5">
              {stalenessStats.unverified.length}
            </p>
          </div>
        </div>
      </div>

      {/* Filter & View Controls */}
      <div className="bg-white rounded-2xl border border-black/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-neutral-100">
          <button
            type="button"
            onClick={() => {
              setActiveTab('tasks');
              setStatusFilter('all');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'tasks'
                ? 'bg-white text-black shadow-xs'
                : 'text-neutral-600 hover:text-black'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Action Needed ({tasksCount})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('all_live');
              setStatusFilter('all');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'all_live'
                ? 'bg-white text-black shadow-xs'
                : 'text-neutral-600 hover:text-black'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>All Live &amp; Synced ({liveDocs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('your_content');
              setStatusFilter('all');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'your_content'
                ? 'bg-white text-black shadow-xs'
                : 'text-neutral-600 hover:text-black'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
            <span>Your Content ({yourContentCount})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-black/15 bg-white text-neutral-700">
            <Filter className="w-3.5 h-3.5 text-neutral-400" />
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as 'all' | 'unverified' | 'verified' | 'deprecated',
                )
              }
              aria-label="Filter by verification status"
              className="bg-transparent text-xs font-medium text-neutral-800 focus:outline-none cursor-pointer"
            >
              <option value="all">All trust states</option>
              <option value="unverified">Not verified</option>
              <option value="verified">Verified</option>
              <option value="deprecated">Deprecated</option>
            </select>
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            aria-label="Filter by source app"
            className="px-2.5 py-1.5 rounded-lg border border-black/15 bg-white text-xs font-medium text-neutral-800 cursor-pointer"
          >
            <option value="all">All sources</option>
            {sourceOptions.map((opt) => (
              <option key={opt.app} value={opt.app}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowNotificationLog((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer ${
              showNotificationLog
                ? 'border-black bg-black text-white'
                : 'border-black/15 bg-white text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Reminder Log ({reviewNotifications.length || notifications.length})</span>
          </button>
        </div>
      </div>

      {/* Bulk Verify Bar */}
      {canVerify && selectedIds.length > 0 && (
        <div
          className="bg-[#EEF2FF] border border-[#2F55FA]/30 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
          data-testid="verification-bulk-bar"
        >
          <div className="font-semibold text-[#1E3A8A] tabular-nums">
            {selectedIds.length} document{selectedIds.length === 1 ? '' : 's'} selected
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkPeriod}
              onChange={(e) => setBulkPeriod(e.target.value)}
              aria-label="Bulk verification duration"
              className="rounded-lg border border-[#2F55FA]/30 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="3 months">Verify for 3 months</option>
              <option value="6 months">Verify for 6 months</option>
              <option value="1 year">Verify for 1 year</option>
            </select>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkVerify()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1E9E5A] hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{bulkBusy ? 'Verifying...' : `Verify Selected (${selectedIds.length})`}</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Unified Freshness & Verification Table */}
      <div className="bg-white rounded-2xl border border-black/10 atlas-table-wrap overflow-hidden">
        <table className="w-full table-fixed text-left border-collapse min-w-[780px]">
          <thead>
            <tr className="border-b border-black/10 text-[11px] font-mono-identia uppercase tracking-wider text-neutral-500">
              {canVerify && (
                <th className="py-3 pl-4 pr-1 w-[40px]">
                  <input
                    type="checkbox"
                    aria-label="Select all visible documents"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="rounded border-slate-300 text-[#2F55FA] cursor-pointer"
                  />
                </th>
              )}
              <th className="py-3 px-4 whitespace-nowrap w-[39%]">Document &amp; Owner</th>
              <th className="py-3 px-4 whitespace-nowrap w-[10%]">Views</th>
              <th className="py-3 px-4 whitespace-nowrap w-[25%]">Review State &amp; Schedule</th>
              {canVerify && (
                <th className="py-3 px-5 text-right whitespace-nowrap w-[22%]">Actions</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-black/10 text-xs">
            {rows.map((doc) => {
              const src = getSourceMeta(doc.sourceApp);
              const fileMeta = getDocumentFileTypeDisplay(doc);
              const vStatus =
                doc.verificationStatus ||
                (doc.status === 'published' ? 'verified' : 'unverified');
              const staleness = getReviewStalenessStatus(doc.nextReviewDate, now, 21, doc.status);
              const reasonLabel =
                staleness.state === 'overdue'
                  ? staleness.label
                  : staleness.state === 'due_soon'
                    ? staleness.label
                    : doc.verificationReason ||
                      (vStatus === 'unverified'
                        ? 'Synced / awaiting verification'
                        : vStatus === 'deprecated'
                          ? 'Marked deprecated'
                          : 'Verified');
              const isBusy = busyDocId === doc.id;
              const isChecked = selectedIds.includes(doc.id);

              return (
                <tr
                  key={doc.id}
                  className={`transition-colors ${
                    isChecked ? 'bg-[#EEF2FF]/60' : 'hover:bg-[#FAF8F7]'
                  }`}
                >
                  {canVerify && (
                    <td className="py-3.5 pl-4 pr-1 align-middle">
                      <input
                        type="checkbox"
                        aria-label={`Select ${doc.title}`}
                        checked={isChecked}
                        onChange={() => toggleRowSelection(doc.id)}
                        className="rounded border-slate-300 text-[#2F55FA] cursor-pointer"
                      />
                    </td>
                  )}
                  <td className="py-3.5 px-4 align-middle overflow-hidden">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                        <DocumentFileIcon doc={doc} className="w-5 h-5" showSourceBadge />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0 leading-snug">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                            className="font-medium text-black hover:underline truncate min-w-0 text-left cursor-pointer"
                          >
                            {doc.title}
                          </button>
                          <VerificationBadge
                            status={vStatus}
                            verifiedByName={doc.verifiedByName}
                            verifiedUntil={doc.verifiedUntil}
                          />
                        </div>
                        <p className="text-[11px] text-neutral-500 truncate mt-0.5 leading-snug">
                          {fileMeta.label} · {src.shortLabel} · {doc.ownerName || 'Unassigned'}
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-middle text-neutral-700 font-medium tabular-nums whitespace-nowrap">
                    {(doc.viewCount ?? 0).toLocaleString()}
                  </td>

                  <td className="py-3.5 px-4 align-middle overflow-hidden">
                    <div className="space-y-0.5 min-w-0">
                      <p
                        className={`font-medium truncate leading-snug ${
                          staleness.state === 'overdue' || vStatus === 'deprecated'
                            ? 'text-red-700'
                            : staleness.state === 'due_soon' || vStatus === 'unverified'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {reasonLabel}
                      </p>
                      <p className="text-[11px] text-neutral-500 truncate leading-snug tabular-nums">
                        {doc.nextReviewDate
                          ? `Next review: ${formatShortDate(doc.nextReviewDate)}`
                          : doc.verifiedUntil
                            ? `Valid until ${formatShortDate(doc.verifiedUntil)}`
                            : doc.verificationRequestedBy
                              ? `Requested by ${doc.verificationRequestedBy}`
                              : 'No review date set'}
                      </p>
                    </div>
                  </td>

                  {canVerify && (
                    <td className="py-3.5 px-5 align-middle text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={remindingDocId === doc.id}
                          onClick={() => void handleSendReminders([doc.id], true)}
                          title={
                            lastRemindedByDocId[doc.id]
                              ? `Last reminded ${formatShortDate(lastRemindedByDocId[doc.id])}`
                              : `Send review reminder to ${doc.ownerName || 'document owner'}`
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/15 bg-white hover:bg-neutral-50 text-neutral-700 text-xs leading-none font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Bell className="w-3 h-3" />
                          <span>
                            {remindingDocId === doc.id
                              ? '...'
                              : lastRemindedByDocId[doc.id]
                                ? 'Reminded'
                                : 'Remind'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAction(doc, 'verify')}
                          className={`inline-flex items-center justify-center px-3 py-1.5 rounded-lg text-xs leading-none font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 ${
                            vStatus === 'verified' && staleness.state === 'ok'
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'bg-[#1E9E5A] hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {vStatus === 'verified' ? 'Re-verify' : 'Verify'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAction(doc, 'deprecate')}
                          className={`inline-flex items-center justify-center px-3 py-1.5 rounded-lg text-xs leading-none font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 ${
                            vStatus === 'deprecated'
                              ? 'bg-[#E0483E] text-white'
                              : 'border border-red-200 bg-white text-[#E0483E] hover:bg-red-50'
                          }`}
                        >
                          Deprecate
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}

            {rows.length === 0 && (
              <tr>
                <td colSpan={canVerify ? 5 : 3} className="py-14 text-center">
                  <CheckCircle2 className="w-7 h-7 text-[#1E9E5A] mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-900">All live content is fresh</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    No published or synced items need verification right now.
                  </p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Collapsible In-App & Email Notification Log */}
      {showNotificationLog && (
        <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
          <div className="px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-black shrink-0" />
              <h3 className="text-sm font-medium text-black">
                In-App &amp; Email Review Notification Log
              </h3>
            </div>
            <span className="text-xs text-neutral-500 tabular-nums shrink-0">
              {notifications.length} alerts
            </span>
          </div>
          <div className="divide-y divide-black/10 max-h-[380px] overflow-y-auto">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`px-5 py-3.5 text-xs space-y-1.5 ${
                  n.isRead ? 'bg-white' : 'bg-[#fdf8f5]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-black leading-snug min-w-0 flex-1 break-words">
                    {n.title}
                  </span>
                  <span className="font-mono-identia text-[10px] text-neutral-400 uppercase whitespace-nowrap shrink-0 mt-0.5">
                    {n.channel === 'in_app_and_email'
                      ? 'In-App + Email'
                      : n.channel.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-neutral-600 leading-relaxed">{n.message}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-neutral-400">
                  <span className="tabular-nums">
                    {formatDateTime(n.createdAt)} · Email: {n.emailStatus}
                  </span>
                  <div className="flex items-center gap-3 shrink-0">
                    {n.documentId && (
                      <button
                        type="button"
                        onClick={() => onOpenDocument(n.documentId!, 'doc-details')}
                        className="text-black hover:underline cursor-pointer"
                      >
                        Open asset
                      </button>
                    )}
                    {!n.isRead && !previewMode && onNotificationsUpdated && (
                      <button
                        type="button"
                        onClick={() => handleMarkNotificationRead(n)}
                        className="text-neutral-600 hover:text-black underline cursor-pointer"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {notifications.length === 0 && (
              <div className="px-6 py-8 text-xs text-neutral-500 text-center">
                No review reminders or governance notifications recorded yet.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div className="min-h-full bg-[#F8F9FA]">
      <div className="max-w-[1320px] mx-auto px-5 md:px-8 py-6">{content}</div>
    </div>
  );
};
