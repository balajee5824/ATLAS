import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Filter,
  Minus,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { hubApi } from '../api';
import {
  computeVerifiedUntilDate,
  filterVerificationQueue,
  isReviewApproaching,
} from '../../utils/knowledgeEngine';
import type { HubDocument, HubUser } from '../types';
import {
  DocumentFileIcon,
  formatShortDate,
  getDocumentFileTypeDisplay,
  getSourceMeta,
} from '../sourceMeta';
import { VerificationBadge } from '../components/GleanBrand';
import { hasPermission } from '../../utils/rbac';

interface VerificationHubProps {
  user: HubUser;
  documents: HubDocument[];
  previewMode: boolean;
  onOpenDocument: (docId: number, mode?: 'doc-preview' | 'doc-details') => void;
  onDocumentUpdated: (doc: HubDocument) => void;
  onDocumentsBulkUpdated?: (docs: HubDocument[]) => void;
  onShowToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

const REASON_STYLE: Record<string, string> = {
  'Popular document': 'bg-[#EEF0FF] text-[#4C4CDE] border-[#5B5BF5]/20',
  Incomplete: 'bg-amber-50 text-amber-800 border-amber-200',
  'Needs review': 'bg-sky-50 text-sky-800 border-sky-200',
  'Expiring soon': 'bg-orange-50 text-orange-800 border-orange-200',
  'Incorrect or Outdated': 'bg-red-50 text-red-700 border-red-200',
  Duplicate: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const VerificationHub: React.FC<VerificationHubProps> = ({
  user,
  documents,
  previewMode,
  onOpenDocument,
  onDocumentUpdated,
  onDocumentsBulkUpdated,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<'tasks' | 'your_content'>('tasks');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unverified' | 'verified' | 'deprecated'>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [busyDocId, setBusyDocId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkPeriod, setBulkPeriod] = useState<string>('3 months');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [remindingDocId, setRemindingDocId] = useState<number | null>(null);
  const [lastRemindedByDocId, setLastRemindedByDocId] = useState<Record<number, string>>({});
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

  const stalenessStats = useMemo(() => {
    const activeDocs = documents.filter((d) => d.status !== 'archived');
    const overdue = activeDocs.filter((d) => d.isOutdated);
    const expiringSoon = activeDocs.filter(
      (d) => !d.isOutdated && isReviewApproaching(d.nextReviewDate, 21),
    );
    const unverified = activeDocs.filter((d) => d.verificationStatus === 'unverified');
    return { overdue, expiringSoon, unverified };
  }, [documents]);

  const tasksCount = useMemo(
    () =>
      filterVerificationQueue(documents, {
        tab: 'tasks',
        statusFilter: 'unverified',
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
    const apps = Array.from(new Set(documents.map((d) => d.sourceApp))).filter(Boolean);
    return apps.map((app) => ({ app, label: getSourceMeta(app).shortLabel }));
  }, [documents]);

  const handleAction = async (doc: HubDocument, action: 'verify' | 'deprecate') => {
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
          verificationReminder: reminder,
        };
        onDocumentUpdated(updated);
        onShowToast(
          action === 'verify'
            ? `You verified "${doc.title}" until ${formatShortDate(until)}`
            : `You marked "${doc.title}" as deprecated`,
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
            ? `You verified "${res.document.title}" until ${formatShortDate(res.document.verifiedUntil)}`
            : `You marked "${res.document.title}" as deprecated`,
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
      onShowToast(res.message, res.remindersSent > 0 ? 'success' : 'info');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to send reminders.', 'error');
    } finally {
      if (isSingle) setRemindingDocId(null);
      else setReminderBusy(false);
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
    link.download = `1ch-atlas-governance-${new Date().toISOString().slice(0, 10)}.csv`;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onShowToast(`Exported ${rows.length} governance records to CSV.`, 'success');
  };

  return (
    <div className="min-h-full bg-[#F8F9FA]">
      <div className="max-w-[1320px] mx-auto px-5 md:px-8 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Verification Navigation Panel (Matches Video 2) */}
          <aside className="lg:col-span-3 bg-white rounded-[14px] border border-slate-200 p-4 space-y-4">
            <div className="flex items-center gap-2 px-2 pt-1">
              <ShieldCheck className="w-5 h-5 text-[#1E9E5A]" />
              <div>
                <h1 className="workspace-heading text-base font-semibold text-slate-900">
                  Verification
                </h1>
                <p className="text-[11px] text-slate-500">Keep trusted answers fresh</p>
              </div>
            </div>

            <nav className="space-y-1" aria-label="Verification sections">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('tasks');
                  setStatusFilter('all');
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === 'tasks'
                    ? 'bg-[#EEF0FF] text-[#4C4CDE]'
                    : 'text-slate-700 hover:bg-[#F5F6FA]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Tasks</span>
                </span>
                <span
                  className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center tabular-nums shrink-0 ${
                    activeTab === 'tasks'
                      ? 'bg-[#5B5BF5] text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {tasksCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('your_content');
                  setStatusFilter('all');
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === 'your_content'
                    ? 'bg-[#EEF0FF] text-[#4C4CDE]'
                    : 'text-slate-700 hover:bg-[#F5F6FA]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Your content</span>
                </span>
                <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                  {
                    filterVerificationQueue(documents, {
                      tab: 'your_content',
                      statusFilter: 'all',
                      sourceFilter: 'all',
                      userFullName: user.fullName,
                      userUid: user.uid,
                    }).length
                  }
                </span>
              </button>
            </nav>

            <div className="pt-3 border-t border-slate-100 px-2 space-y-2 text-[11px] text-slate-500">
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full bg-[#1E9E5A] text-white inline-flex items-center justify-center">
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
                <span>Verified content boosts search trust</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full bg-[#E0483E] text-white inline-flex items-center justify-center">
                  <Minus className="w-2.5 h-2.5 stroke-[3]" />
                </span>
                <span>Deprecated assets warn readers</span>
              </div>
            </div>
          </aside>

          {/* Main Verification Table */}
          <div className="lg:col-span-9 space-y-4">
            <div className="bg-white rounded-[14px] border border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="workspace-heading text-lg font-semibold text-slate-900">
                  {activeTab === 'tasks' ? 'Verification Tasks' : 'Your Content'}
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {activeTab === 'tasks'
                    ? 'Review popular or flagged documents and verify them as official up-to-date sources.'
                    : 'Manage verification state and scheduled reminders for documents you own or verified.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#FAFBFD] text-slate-600">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(
                        e.target.value as 'all' | 'unverified' | 'verified' | 'deprecated',
                      )
                    }
                    aria-label="Filter by verification status"
                    className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none cursor-pointer"
                  >
                    <option value="all">All statuses</option>
                    <option value="unverified">Not verified</option>
                    <option value="verified">Verified</option>
                    <option value="deprecated">Deprecated</option>
                  </select>
                </div>

                <select
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                  aria-label="Filter by source app"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer"
                >
                  <option value="all">All apps</option>
                  {sourceOptions.map((opt) => (
                    <option key={opt.app} value={opt.app}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                {canVerify && (
                  <button
                    type="button"
                    disabled={reminderBusy}
                    onClick={() => void handleSendReminders()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>{reminderBusy ? 'Sending...' : 'Send Reminders'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleExportGovernanceCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Automated Staleness & Owner Reminder Alert Strip */}
            {(stalenessStats.overdue.length > 0 ||
              stalenessStats.expiringSoon.length > 0 ||
              stalenessStats.unverified.length > 0) && (
              <div
                data-testid="verification-staleness-alert"
                className="bg-white rounded-[14px] border border-amber-200/90 atlas-surface-raised px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Freshness Monitor</span>
                  </span>
                  <span className="text-slate-600 tabular-nums">
                    <strong className="text-red-700">{stalenessStats.overdue.length}</strong> overdue
                  </span>
                  <span className="text-slate-600 tabular-nums">
                    <strong className="text-amber-700">{stalenessStats.expiringSoon.length}</strong> due within 21d
                  </span>
                  <span className="text-slate-600 tabular-nums">
                    <strong className="text-slate-900">{stalenessStats.unverified.length}</strong> unverified (gated from non-Admins)
                  </span>
                </div>
                {canVerify && stalenessStats.overdue.length > 0 && (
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
                        : `Remind ${stalenessStats.overdue.length} Overdue Owner${
                            stalenessStats.overdue.length === 1 ? '' : 's'
                          }`}
                    </span>
                  </button>
                )}
              </div>
            )}

            {canVerify && selectedIds.length > 0 && (
              <div
                className="bg-[#EEF2FF] border border-[#2F55FA]/30 rounded-[14px] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                data-testid="verification-bulk-bar"
              >
                <div className="font-semibold text-[#1E3A8A]">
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

            <div className="bg-white rounded-[14px] border border-slate-200/80 atlas-surface-raised atlas-table-wrap">
              <table className="w-full table-fixed text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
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
                    <th className="py-3 px-5 whitespace-nowrap w-[40%]">Name</th>
                    <th className="py-3 px-4 whitespace-nowrap w-[10%]">Views</th>
                    <th className="py-3 px-4 whitespace-nowrap w-[23%]">
                      {activeTab === 'tasks' ? 'Needed by' : 'Last verified'}
                    </th>
                    {canVerify && (
                      <th className="py-3 px-5 text-right whitespace-nowrap w-[23%]">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {rows.map((doc) => {
                    const src = getSourceMeta(doc.sourceApp);
                    const fileMeta = getDocumentFileTypeDisplay(doc);
                    const vStatus =
                      doc.verificationStatus ||
                      (doc.status === 'published' ? 'verified' : 'unverified');
                    const reason =
                      doc.verificationReason ||
                      ((doc.viewCount ?? 0) > 100 ? 'Popular document' : 'Needs periodic review');
                    const reasonClass =
                      REASON_STYLE[reason] || 'bg-slate-100 text-slate-700 border-slate-200';
                    const isBusy = busyDocId === doc.id;
                    const isChecked = selectedIds.includes(doc.id);

                    return (
                      <tr
                        key={doc.id}
                        className={`transition-colors ${
                          isChecked ? 'bg-[#EEF2FF]/60' : 'hover:bg-[#F8F9FC]'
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
                        <td className="py-3.5 px-5 align-middle overflow-hidden">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                              <DocumentFileIcon doc={doc} className="w-5 h-5" showSourceBadge />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0 leading-snug">
                                <button
                                  type="button"
                                  onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                                  className="font-semibold text-[#4C4CDE] hover:underline truncate min-w-0 text-left cursor-pointer"
                                >
                                  {doc.title}
                                </button>
                                <VerificationBadge
                                  status={vStatus}
                                  verifiedByName={doc.verifiedByName}
                                  verifiedUntil={doc.verifiedUntil}
                                />
                              </div>
                              <p className="text-[11px] text-slate-500 truncate mt-0.5 leading-snug">
                                {fileMeta.label} · {src.shortLabel} · {doc.ownerName || 'Unassigned'}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-middle text-slate-700 font-medium tabular-nums whitespace-nowrap">
                          {(doc.viewCount ?? 0).toLocaleString()}
                        </td>

                        <td className="py-3.5 px-4 align-middle overflow-hidden">
                          {activeTab === 'tasks' ? (
                            <div className="space-y-1 min-w-0">
                              <span
                                className={`inline-flex items-center px-2 py-1 rounded-md border text-[11px] leading-none font-medium whitespace-nowrap max-w-full truncate ${reasonClass}`}
                              >
                                {reason}
                              </span>
                              <p className="text-[11px] text-slate-500 truncate leading-snug">
                                {doc.verificationRequestedBy
                                  ? `Requested by ${doc.verificationRequestedBy}`
                                  : `Owner: ${doc.ownerName || 'Brand/Marketing'}`}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-0.5 min-w-0">
                              {vStatus === 'verified' ? (
                                <>
                                  <span className="block text-emerald-700 font-medium truncate leading-snug">
                                    Verified until {formatShortDate(doc.verifiedUntil)}
                                  </span>
                                  <p className="text-[11px] text-slate-400 truncate leading-snug">
                                    By {doc.verifiedByName || user.fullName}
                                  </p>
                                </>
                              ) : vStatus === 'deprecated' ? (
                                <span className="text-[#E0483E] font-medium leading-snug">Deprecated</span>
                              ) : (
                                <span className="text-slate-500 leading-snug">Never verified before</span>
                              )}
                            </div>
                          )}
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
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs leading-none font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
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
                                  vStatus === 'verified'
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
                        <p className="text-sm font-medium text-slate-900">All caught up!</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          No verification items match your current filter.
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
