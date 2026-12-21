import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Globe,
  History,
  Send,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserX,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import { isSessionExpiredError } from '../../lib/firebase';
import {
  getLiveVerificationTasksCount,
  isPendingPublishWorkflowStatus,
  isReviewApproaching,
} from '../../utils/knowledgeEngine';
import { PRIORITY_COUNTRIES } from '../../utils/taxonomy';
import { canAccessScreen, hasPermission } from '../../utils/rbac';
import type {
  HubApprovalAction,
  HubCollection,
  HubDocument,
  HubDocumentVersion,
  HubNotification,
  HubScreen,
  HubUser,
} from '../types';
import { DocumentFileIcon, StatusIndicator, formatDateTime, formatShortDate } from '../sourceMeta';
import { GleanStarfieldModal, VerificationBadge } from '../components/GleanBrand';
import { VerificationHub } from './VerificationHub';

interface GovernanceHubProps {
  screen: 'governance' | 'approvals' | 'verification' | 'calendar' | 'localization' | 'versions';
  user: HubUser;
  users: HubUser[];
  collections: HubCollection[];
  documents: HubDocument[];
  approvalActions: HubApprovalAction[];
  documentVersions: HubDocumentVersion[];
  notifications: HubNotification[];
  previewMode: boolean;
  onNavigate: (screen: HubScreen) => void;
  onOpenDocument: (docId: number, mode?: 'doc-preview' | 'doc-details') => void;
  onCollectionsChange: (next: HubCollection[]) => void;
  onShowToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onDocumentUpdated: (doc: HubDocument) => void;
  onDocumentsBulkUpdated?: (docs: HubDocument[]) => void;
  onDocumentCreated: (doc: HubDocument) => void;
  onApprovalLogged: (action: HubApprovalAction) => void;
  onNotificationsUpdated: (next: HubNotification[]) => void;
  onRequireSignIn: () => void;
}

const OWNERSHIP_MATRIX = [
  {
    type: 'Company, Solution, Industry & Country Pitch Decks',
    owner: 'Brand/Marketing',
    reviewer: 'Brand/Marketing',
    approver: 'Content Approver',
    cadence: 'Quarterly (90d)',
  },
  {
    type: 'Customer Case Studies',
    owner: 'Brand/Marketing',
    reviewer: 'Delivery (Fact-Check) & Brand/Marketing',
    approver: 'Content Approver',
    cadence: 'Quarterly (90d)',
  },
  {
    type: 'NDA Templates',
    owner: 'Legal',
    reviewer: 'Legal Clause Review',
    approver: 'Content Approver',
    cadence: 'Quarterly (90d)',
  },
  {
    type: 'Commercial & Quote Templates',
    owner: 'Finance',
    reviewer: 'Finance Commercial Review',
    approver: 'Content Approver',
    cadence: 'Quarterly (90d)',
  },
];

const WORKFLOW_STEPS = [
  '1. Draft',
  '2. Review',
  '3. Approve',
  '4. Publish',
  '5. Notify',
  '6. Quarterly Review',
];

export const GovernanceHub: React.FC<GovernanceHubProps> = ({
  screen,
  user,
  users,
  collections,
  documents,
  approvalActions,
  documentVersions,
  notifications,
  previewMode,
  onNavigate,
  onOpenDocument,
  onCollectionsChange,
  onShowToast,
  onDocumentUpdated,
  onDocumentsBulkUpdated,
  onDocumentCreated,
  onApprovalLogged,
  onNotificationsUpdated,
  onRequireSignIn,
}) => {
  const [busyDocId, setBusyDocId] = useState<number | null>(null);
  const [commentMap, setCommentMap] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reassignCol, setReassignCol] = useState<HubCollection | null>(null);
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [approvalQueueFilter, setApprovalQueueFilter] = useState<
    'in_review' | 'approved' | 'rejected' | 'all'
  >('in_review');

  const handleReassignCollectionOwner = async (col: HubCollection, nextOwner: HubUser) => {
    setOwnerBusy(true);
    try {
      if (previewMode) {
        onCollectionsChange(
          collections.map((c) =>
            c.id === col.id
              ? {
                  ...c,
                  creatorUid: nextOwner.uid,
                  creatorName: nextOwner.fullName,
                  ownerRole: nextOwner.jobTitle || nextOwner.role,
                  ownerDepartment: nextOwner.department,
                  updatedAt: new Date().toISOString(),
                }
              : c,
          ),
        );
      } else {
        const res = await hubApi.updateCollection(col.id, {
          creatorUid: nextOwner.uid,
          creatorName: nextOwner.fullName,
        });
        onCollectionsChange(collections.map((c) => (c.id === col.id ? res.collection : c)));
      }
      setReassignCol(null);
      onShowToast(
        `Reassigned "${col.name}" to ${nextOwner.fullName} (${nextOwner.department})`,
        'success',
      );
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        onShowToast(err instanceof Error ? err.message : 'Unable to reassign owner.', 'error');
      }
    } finally {
      setOwnerBusy(false);
    }
  };

  // Country Localization request state
  const masterDecks = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.status === 'published' &&
          !d.isLocalized &&
          (d.country === 'Global' || !d.masterAssetId),
      ),
    [documents],
  );
  const [locMasterId, setLocMasterId] = useState<number>(() => masterDecks[0]?.id ?? 0);
  const [locCountry, setLocCountry] = useState<string>(PRIORITY_COUNTRIES[0]);
  const [locTitle, setLocTitle] = useState('');
  const [locNotes, setLocNotes] = useState('');
  const [locBusy, setLocBusy] = useState(false);

  const activeDocs = useMemo(
    () => documents.filter((d) => d.status !== 'archived'),
    [documents],
  );
  const unownedDocs = useMemo(
    () => activeDocs.filter((d) => !d.ownerName || !d.ownerName.trim()),
    [activeDocs],
  );
  const awaitingReviewDocs = useMemo(
    () => activeDocs.filter((d) => d.status === 'in_review'),
    [activeDocs],
  );
  const awaitingApprovalDocs = useMemo(
    () => activeDocs.filter((d) => d.status === 'approved'),
    [activeDocs],
  );
  const rejectedDocs = useMemo(
    () => activeDocs.filter((d) => d.status === 'rejected'),
    [activeDocs],
  );
  const allQueueDocs = useMemo(
    () =>
      activeDocs.filter(
        (d) => d.status === 'in_review' || d.status === 'approved' || d.status === 'rejected',
      ),
    [activeDocs],
  );
  const visibleInboxDocs = useMemo(() => {
    if (approvalQueueFilter === 'in_review') return awaitingReviewDocs;
    if (approvalQueueFilter === 'approved') return awaitingApprovalDocs;
    if (approvalQueueFilter === 'rejected') return rejectedDocs;
    return allQueueDocs;
  }, [approvalQueueFilter, awaitingReviewDocs, awaitingApprovalDocs, rejectedDocs, allQueueDocs]);
  const liveDocs = useMemo(
    () => documents.filter((d) => !isPendingPublishWorkflowStatus(d.status)),
    [documents],
  );
  const overdueDocs = useMemo(
    () => liveDocs.filter((d) => d.isOutdated),
    [liveDocs],
  );
  const nearingReviewDocs = useMemo(
    () =>
      liveDocs.filter(
        (d) => !d.isOutdated && isReviewApproaching(d.nextReviewDate, 21),
      ),
    [liveDocs],
  );
  const liveVerifyCount = useMemo(
    () => getLiveVerificationTasksCount(documents),
    [documents],
  );

  const canApprove = hasPermission(user.role, 'approve_governance');
  const canPublish = hasPermission(user.role, 'approve_governance');
  const canLocalize = hasPermission(user.role, 'request_localization');
  const canEdit = hasPermission(user.role, 'edit_documents');

  const docTitleById = useMemo(() => {
    const map = new Map<number, string>();
    for (const d of documents) map.set(d.id, d.title);
    return map;
  }, [documents]);

  const runAction = async (docId: number, action: string) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusyDocId(docId);
    setNotice(null);
    setError(null);
    try {
      const res = await hubApi.governanceAction(docId, {
        action,
        comment: commentMap[docId]?.trim() || undefined,
      });
      onDocumentUpdated(res.document);
      onApprovalLogged(res.approvalAction);
      if (res.notification) {
        onNotificationsUpdated([res.notification, ...notifications]);
      }
      setNotice(`Updated "${res.document.title}" → ${res.document.status.replace('_', ' ')}.`);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : 'Governance action failed.');
      }
    } finally {
      setBusyDocId(null);
    }
  };

  const handleApproveAndPublish = async (docId: number) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusyDocId(docId);
    setNotice(null);
    setError(null);
    try {
      const comment = commentMap[docId]?.trim() || undefined;
      const approveRes = await hubApi.governanceAction(docId, {
        action: 'approved',
        comment,
      });
      onApprovalLogged(approveRes.approvalAction);

      const pubRes = await hubApi.governanceAction(docId, {
        action: 'published',
        comment,
      });
      onDocumentUpdated(pubRes.document);
      onApprovalLogged(pubRes.approvalAction);
      const nextNotifs = [
        ...(pubRes.notification ? [pubRes.notification] : []),
        ...(approveRes.notification ? [approveRes.notification] : []),
        ...notifications,
      ];
      onNotificationsUpdated(nextNotifs);
      setNotice(
        `Approved and published "${pubRes.document.title}" as official v${pubRes.document.currentVersion} (auto-verified for 90 days).`,
      );
    } catch (err) {
      if (isSessionExpiredError(err)) {
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to approve & publish document.');
      }
    } finally {
      setBusyDocId(null);
    }
  };

  const handleRequestLocalization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    const targetMasterId = locMasterId || masterDecks[0]?.id;
    if (!targetMasterId) {
      setError('Select an official master deck to localize.');
      return;
    }
    setLocBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await hubApi.requestLocalization(targetMasterId, {
        country: locCountry,
        title: locTitle.trim() || undefined,
        notes: locNotes.trim() || undefined,
      });
      onDocumentCreated(res.document);
      if (res.notification) {
        onNotificationsUpdated([res.notification, ...notifications]);
      }
      setLocTitle('');
      setLocNotes('');
      setNotice(
        `Localization draft "${res.document.title}" created and routed to Brand/Marketing for consistency review.`,
      );
    } catch (err) {
      if (isSessionExpiredError(err)) {
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to request localization.');
      }
    } finally {
      setLocBusy(false);
    }
  };

  const screenTitle =
    screen === 'approvals'
      ? 'Publish Approvals'
      : screen === 'verification' || screen === 'calendar'
        ? 'Freshness & Verification'
        : screen === 'localization'
          ? 'Country Localization & Brand Governance'
          : screen === 'versions'
            ? 'Immutable Version Ledger'
            : 'Ownership & Governance Overview';

  const isFreshnessTab = screen === 'verification' || screen === 'calendar';
  const isOverviewGroup = screen === 'governance' || screen === 'versions';

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <p className="font-mono-identia text-[11px] uppercase tracking-wider text-neutral-500">
            Reviews &amp; Governance · Publish Gatekeeper + Ongoing Content Freshness
          </p>
          <h1 className="text-2xl font-normal tracking-[-0.02em] text-black mt-0.5">
            {screenTitle}
          </h1>
        </div>

        <div className="inline-flex flex-wrap xl:flex-nowrap rounded-xl border border-black/10 bg-white p-1 self-start xl:self-auto gap-0.5 shrink-0">
          {(
            [
              {
                id: 'approvals' as const,
                label: `Publish Approvals (${awaitingReviewDocs.length})`,
                active: screen === 'approvals',
              },
              {
                id: 'verification' as const,
                label: `Freshness & Verify (${liveVerifyCount})`,
                active: isFreshnessTab,
              },
              {
                id: 'localization' as const,
                label: 'Localization',
                active: screen === 'localization',
              },
              {
                id: 'governance' as const,
                label: 'Overview & History',
                active: isOverviewGroup,
              },
            ]
          )
            .filter((tab) => canAccessScreen(user.role, tab.id))
            .map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onNavigate(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  tab.active ? 'bg-black text-white' : 'text-neutral-600 hover:text-black'
                }`}
              >
                {tab.label}
              </button>
            ))}
        </div>
      </div>

      {isOverviewGroup && canApprove && (
        <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-black/10 bg-white">
          <button
            type="button"
            onClick={() => onNavigate('governance')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              screen === 'governance' ? 'bg-[#EEF0FF] text-[#4C4CDE]' : 'text-neutral-600 hover:text-black'
            }`}
          >
            Ownership &amp; Accountability
          </button>
          <button
            type="button"
            onClick={() => onNavigate('versions')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              screen === 'versions' ? 'bg-[#EEF0FF] text-[#4C4CDE]' : 'text-neutral-600 hover:text-black'
            }`}
          >
            Immutable Version Ledger ({documentVersions.length})
          </button>
        </div>
      )}

      {notice && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start justify-between gap-3 leading-relaxed">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="break-words">{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="p-1 rounded-lg text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3 leading-relaxed">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-1 rounded-lg text-red-600 hover:text-red-800 hover:bg-red-100 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: GOVERNANCE DASHBOARD & MANDATORY OWNERSHIP */}
      {screen === 'governance' && (
        <div className="space-y-6">
          {/* 6-Stage Mandatory Lifecycle Strip */}
          <div className="bg-white rounded-2xl border border-black/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono-identia text-[10px] uppercase tracking-wider text-neutral-500">
                Mandatory 1CloudHub Content Workflow
              </span>
              <span className="text-[11px] text-neutral-500">
                Published assets are edit-locked · Strictly 1 official version per asset
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mt-3">
              {WORKFLOW_STEPS.map((step, idx) => (
                <div
                  key={step}
                  className="px-3 py-2 rounded-xl bg-[#f8f6f5] border border-black/10 text-xs font-medium text-black flex items-center justify-between"
                >
                  <span>{step}</span>
                  {idx < WORKFLOW_STEPS.length - 1 && (
                    <span className="text-neutral-400 text-[10px]">→</span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Ownership Accountability KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white rounded-2xl border border-black/10 p-4">
              <div className="flex items-center justify-between text-xs text-neutral-500">
                <span>Without Owner</span>
                <UserX className="w-3.5 h-3.5 text-[#ea7a3c]" />
              </div>
              <p className="text-2xl font-normal text-black mt-2 tabular-nums">
                {unownedDocs.length}
              </p>
              <p className="text-[11px] text-[#ea7a3c] mt-1">
                {unownedDocs.length === 0 ? '100% accountable' : 'Blocked from publish'}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-black/10 p-4">
              <p className="text-xs text-neutral-500">Awaiting Approval</p>
              <p className="text-2xl font-normal text-black mt-2 tabular-nums">
                {awaitingReviewDocs.length}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">In Review · Pending decision</p>
            </div>

            <div className="bg-white rounded-2xl border border-black/10 p-4">
              <p className="text-xs text-neutral-500">Ready to Publish</p>
              <p className="text-2xl font-normal text-black mt-2 tabular-nums">
                {awaitingApprovalDocs.length}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">Approved · Awaiting publish</p>
            </div>

            <div className="bg-white rounded-2xl border border-black/10 p-4">
              <p className="text-xs text-neutral-500">Overdue Reviews</p>
              <p className="text-2xl font-normal text-black mt-2 tabular-nums">
                {overdueDocs.length}
              </p>
              <p className="text-[11px] text-[#ea7a3c] mt-1">Past 90-day quarterly SLA</p>
            </div>

            <div className="bg-white rounded-2xl border border-black/10 p-4">
              <p className="text-xs text-neutral-500">Nearing Expiry</p>
              <p className="text-2xl font-normal text-black mt-2 tabular-nums">
                {nearingReviewDocs.length}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">Due within next 21 days</p>
            </div>
          </div>

          {/* Ownership Accountability Matrix */}
          <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-black shrink-0" />
                <h2 className="text-sm font-medium text-black">
                  1CloudHub Content Ownership & Accountability Model
                </h2>
              </div>
              <span className="text-[11px] text-neutral-500">
                Country Heads request & prepare localized decks; cannot independently overwrite global masters.
              </span>
            </div>
            <div className="atlas-table-wrap">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-black/10 text-[11px] font-mono-identia uppercase tracking-wider text-neutral-500">
                    <th className="py-3 px-4 sm:px-5 font-normal whitespace-nowrap atlas-sticky-col">Content Type</th>
                    <th className="py-3 px-5 font-normal whitespace-nowrap">Responsible Owner</th>
                    <th className="py-3 px-5 font-normal whitespace-nowrap">Mandatory Reviewer(s)</th>
                    <th className="py-3 px-5 font-normal whitespace-nowrap">Accountable Approver</th>
                    <th className="py-3 px-5 font-normal text-right whitespace-nowrap">Review Cycle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/10 text-xs">
                  {OWNERSHIP_MATRIX.map((row) => (
                    <tr key={row.type}>
                      <td className="py-3 px-4 sm:px-5 align-middle font-medium text-black leading-snug atlas-sticky-col">{row.type}</td>
                      <td className="py-3 px-5 align-middle text-neutral-800 leading-snug">{row.owner}</td>
                      <td className="py-3 px-5 align-middle text-neutral-600 leading-snug">{row.reviewer}</td>
                      <td className="py-3 px-5 align-middle text-neutral-800 leading-snug">{row.approver}</td>
                      <td className="py-3 px-5 align-middle text-right font-mono-identia text-[11px] text-neutral-500 whitespace-nowrap">
                        {row.cadence}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Collection Content Ownership Assignment */}
          <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCog className="w-4 h-4 text-[#0284C7] shrink-0" />
                <h2 className="text-sm font-medium text-black">
                  Collection &amp; Category Ownership Assignments ({collections.length})
                </h2>
              </div>
              <span className="text-[11px] text-neutral-500">
                Every collection has one named Accountable Owner who can be reassigned anytime.
              </span>
            </div>
            <div className="atlas-table-wrap">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-black/10 text-[11px] font-mono-identia uppercase tracking-wider text-neutral-500">
                  <th className="py-3 px-4 sm:px-5 font-normal whitespace-nowrap atlas-sticky-col">Collection / Category</th>
                  <th className="py-3 px-5 font-normal whitespace-nowrap">Accountable Owner</th>
                  <th className="py-3 px-5 font-normal whitespace-nowrap">Team / Role</th>
                  <th className="py-3 px-5 font-normal text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/10 text-xs">
                {collections.map((col) => {
                  const matchedUser = users.find(
                    (u) =>
                      u.uid === col.creatorUid ||
                      u.fullName.toLowerCase() === (col.creatorName || '').toLowerCase(),
                  );
                  const team = col.ownerDepartment || matchedUser?.department || 'Brand/Marketing';
                  const roleTitle = col.ownerRole || matchedUser?.jobTitle || 'Content Owner';
                  return (
                    <tr key={col.id} className="hover:bg-[#f8f6f5]">
                      <td className="py-3 px-4 sm:px-5 align-middle font-medium text-black atlas-sticky-col">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="shrink-0">{col.emoji}</span>
                          <span className="truncate">{col.name}</span>
                          <span className="text-[11px] text-neutral-400 whitespace-nowrap shrink-0 tabular-nums">
                            ({col.items.length} assets)
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-5 align-middle whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                          <span>{col.creatorName}</span>
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 text-[#0284C7] border border-sky-200 text-[9px] leading-none font-semibold uppercase whitespace-nowrap shrink-0">
                            Owner
                          </span>
                        </span>
                      </td>
                      <td className="py-3 px-5 align-middle text-neutral-600 leading-snug">
                        {team} · {roleTitle}
                      </td>
                      <td className="py-3 px-5 align-middle text-right whitespace-nowrap">
                        {canApprove && (
                          <button
                            type="button"
                            onClick={() => setReassignCol(col)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#0284C7] hover:text-[#0284C7] text-[11px] leading-none font-medium text-slate-700 whitespace-nowrap cursor-pointer"
                          >
                            <UserCog className="w-3 h-3 shrink-0" />
                            <span>Reassign owner</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>

          <GleanStarfieldModal
            open={Boolean(reassignCol)}
            onClose={() => setReassignCol(null)}
            maxWidthClass="max-w-[480px]"
          >
            {reassignCol && (
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="workspace-heading text-base font-semibold text-slate-900">
                      Reassign Accountable Owner
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Select a new accountable owner for <strong>{reassignCol.name}</strong>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReassignCol(null)}
                    aria-label="Close modal"
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {users.map((u) => {
                    const isCurr =
                      u.uid === reassignCol.creatorUid ||
                      u.fullName.toLowerCase() === reassignCol.creatorName.toLowerCase();
                    return (
                      <div
                        key={u.uid}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">{u.fullName}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {u.jobTitle || u.role} · {u.department}
                          </p>
                        </div>
                        {isCurr ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-medium shrink-0">
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Current</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={ownerBusy}
                            onClick={() => handleReassignCollectionOwner(reassignCol, u)}
                            className="px-3 py-1.5 rounded-lg bg-[#EEF0FF] hover:bg-[#5B5BF5] text-[#4C4CDE] hover:text-white font-medium shrink-0 cursor-pointer"
                          >
                            Assign
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </GleanStarfieldModal>

          {/* Bottom Grid: Ownership Exceptions & Audit Trail */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white rounded-2xl border border-black/10 overflow-hidden">
              <div className="px-6 py-4 border-b border-black/10 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#ea7a3c]" />
                  <h2 className="text-sm font-medium text-black">
                    Ownership & Quarterly Review Action Queue
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('verification')}
                  className="text-xs font-medium text-black hover:underline cursor-pointer"
                >
                  Open Freshness &amp; Verify →
                </button>
              </div>
              <div className="divide-y divide-black/10">
                {activeDocs.slice(0, 8).map((doc) => {
                  const missingOwner = !doc.ownerName || !doc.ownerName.trim();
                  return (
                    <div
                      key={doc.id}
                      className="px-6 py-3.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc.id, 'doc-details')}
                          className="font-medium text-black hover:underline text-left inline-flex items-center gap-2 max-w-full cursor-pointer"
                        >
                          <DocumentFileIcon doc={doc} className="w-4 h-4 shrink-0" />
                          <span className="truncate">{doc.title}</span>
                          <VerificationBadge status={doc.verificationStatus} />
                        </button>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          {missingOwner ? (
                            <span className="text-[#ea7a3c] font-medium">
                              Unassigned Owner · Required: {doc.ownerTeam || 'Brand/Marketing'}
                            </span>
                          ) : (
                            <span>
                              Owner: {doc.ownerName} ({doc.ownerTeam || doc.department})
                            </span>
                          )}{' '}
                          · {doc.country} · v{doc.currentVersion}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <StatusIndicator status={doc.status} />
                        <p
                          className={`text-[11px] mt-0.5 tabular-nums ${
                            doc.isOutdated ? 'text-[#ea7a3c] font-medium' : 'text-neutral-400'
                          }`}
                        >
                          Review: {formatShortDate(doc.nextReviewDate)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Recent Approval Audit Trail */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-black/10 overflow-hidden">
              <div className="px-6 py-4 border-b border-black/10 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-black" />
                <h2 className="text-sm font-medium text-black">Approval Audit Trail</h2>
              </div>
              <div className="divide-y divide-black/10">
                {approvalActions.slice(0, 8).map((act) => (
                  <div key={act.id} className="px-6 py-3.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-black capitalize">
                        {act.action.replace('_', ' ')}
                      </span>
                      <span className="text-[11px] text-neutral-400 tabular-nums">
                        {formatDateTime(act.createdAt)}
                      </span>
                    </div>
                    <p className="text-neutral-800 truncate">
                      {docTitleById.get(act.documentId) ?? `Document #${act.documentId}`}
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      {act.actorName} ({act.actorRole}) — {act.comment}
                    </p>
                  </div>
                ))}
                {approvalActions.length === 0 && (
                  <div className="px-6 py-8 text-xs text-neutral-500 text-center">
                    No governance approval events logged yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: APPROVAL INBOX */}
      {screen === 'approvals' && (
        <div className="space-y-4">
          {/* Queue Breakdown Filter Bar */}
          <div className="bg-white rounded-2xl border border-black/10 p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1">
              {(
                [
                  {
                    id: 'in_review',
                    label: `Awaiting Approval (${awaitingReviewDocs.length})`,
                  },
                  {
                    id: 'approved',
                    label: `Approved · Ready to Publish (${awaitingApprovalDocs.length})`,
                  },
                  {
                    id: 'rejected',
                    label: `Rejected / Needs Revision (${rejectedDocs.length})`,
                  },
                  {
                    id: 'all',
                    label: `All Queue (${allQueueDocs.length})`,
                  },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setApprovalQueueFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    approvalQueueFilter === pill.id
                      ? 'bg-[#5B5BF5] text-white'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-black'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-500">
              Top-bar <strong>Approvals ({awaitingReviewDocs.length})</strong> tracks documents currently in <strong>In Review</strong>.
            </p>
          </div>

          {visibleInboxDocs.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/10 p-10 text-center space-y-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="text-sm font-medium text-black">
                {approvalQueueFilter === 'in_review'
                  ? 'No documents currently awaiting approval'
                  : approvalQueueFilter === 'approved'
                    ? 'No approved documents waiting to publish'
                    : approvalQueueFilter === 'rejected'
                      ? 'No rejected documents needing revision'
                      : 'Approval Inbox is clear'}
              </p>
              <p className="text-xs text-neutral-500">
                {approvalQueueFilter === 'in_review'
                  ? 'All submitted drafts and country localizations in the In Review queue have been decided.'
                  : 'Switch queue tabs above to review other governance stages.'}
              </p>
            </div>
          ) : (
            visibleInboxDocs.map((doc) => {
              const missingOwner = !doc.ownerName || !doc.ownerName.trim();
              return (
                <div
                  key={doc.id}
                  className="bg-white rounded-2xl border border-black/10 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                        <StatusIndicator status={doc.status} />
                        <span>·</span>
                        <span>{doc.ownerTeam || doc.department}</span>
                        <span>·</span>
                        <span>{doc.country}</span>
                        {doc.isLocalized && (
                          <>
                            <span>·</span>
                            <span className="text-[#ea7a3c] font-medium">
                              Localized Country Deck
                            </span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                        className="text-base font-medium text-black hover:underline text-left inline-flex items-start gap-2 leading-snug cursor-pointer"
                      >
                        <DocumentFileIcon doc={doc} className="w-5 h-5 shrink-0 mt-0.5" showSourceBadge />
                        <span className="break-words">{doc.title}</span>
                      </button>
                      <p className="text-xs text-neutral-600 leading-relaxed">{doc.summary}</p>
                      <p className="text-[11px] text-neutral-500 pt-0.5 leading-relaxed">
                        Owner:{' '}
                        <strong className={missingOwner ? 'text-[#ea7a3c]' : 'text-black'}>
                          {missingOwner ? 'Unassigned (Required before publish)' : doc.ownerName}
                        </strong>{' '}
                        · Reviewer Team: {doc.reviewerTeam || 'Brand/Marketing'} · Next Review:{' '}
                        {formatShortDate(doc.nextReviewDate)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id, 'doc-details')}
                      className="px-3 py-1.5 rounded-lg border border-black/15 text-xs font-medium text-black hover:bg-[#f4f2f1] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Inspect Metadata &amp; Diff
                    </button>
                  </div>

                  {(canApprove || (doc.status === 'rejected' && canEdit)) && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-3 border-t border-black/10">
                      <input
                        type="text"
                        value={commentMap[doc.id] ?? ''}
                        onChange={(e) =>
                          setCommentMap((prev) => ({ ...prev, [doc.id]: e.target.value }))
                        }
                        placeholder="Add brand consistency, Delivery fact-check, or Legal/Finance rationale..."
                        className="flex-1 px-3 py-2 rounded-lg border border-black/15 text-xs text-black"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        {doc.status === 'in_review' && canApprove && (
                          <>
                            {!missingOwner && canPublish && (
                              <button
                                type="button"
                                disabled={busyDocId === doc.id}
                                onClick={() => void handleApproveAndPublish(doc.id)}
                                title="Approves and immediately publishes as the official verified version"
                                className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                              >
                                Approve &amp; Publish
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyDocId === doc.id}
                              onClick={() => runAction(doc.id, 'approved')}
                              className="px-3.5 py-2 rounded-lg bg-black text-white text-xs font-medium hover:bg-neutral-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                            >
                              Approve Only
                            </button>
                            <button
                              type="button"
                              disabled={busyDocId === doc.id}
                              onClick={() => runAction(doc.id, 'changes_requested')}
                              className="px-3.5 py-2 rounded-lg border border-black/15 text-xs font-medium text-black hover:bg-[#f4f2f1] cursor-pointer whitespace-nowrap"
                            >
                              Request Changes
                            </button>
                            <button
                              type="button"
                              disabled={busyDocId === doc.id}
                              onClick={() => runAction(doc.id, 'rejected')}
                              className="px-3.5 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {doc.status === 'approved' && canPublish && (
                          <button
                            type="button"
                            disabled={busyDocId === doc.id || missingOwner}
                            onClick={() => runAction(doc.id, 'published')}
                            title={
                              missingOwner
                                ? 'Assign an accountable owner before publishing'
                                : 'Archives prior official version and notifies subscribers'
                            }
                            className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                          >
                            Publish as Official &amp; Notify
                          </button>
                        )}
                        {doc.status === 'rejected' && canEdit && (
                          <button
                            type="button"
                            disabled={busyDocId === doc.id}
                            onClick={() => runAction(doc.id, 'submitted')}
                            className="px-3.5 py-2 rounded-lg bg-black text-white text-xs font-medium hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
                          >
                            Resubmit for Review
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: FRESHNESS, VERIFICATION & QUARTERLY REVIEW CYCLE */}
      {isFreshnessTab && (
        <VerificationHub
          embedded
          user={user}
          documents={documents}
          notifications={notifications}
          previewMode={previewMode}
          onOpenDocument={onOpenDocument}
          onDocumentUpdated={onDocumentUpdated}
          onDocumentsBulkUpdated={onDocumentsBulkUpdated}
          onNotificationsUpdated={onNotificationsUpdated}
          onRequireSignIn={onRequireSignIn}
          onShowToast={onShowToast}
        />
      )}

      {/* TAB 4: COUNTRY LOCALIZATION & BRAND GOVERNANCE */}
      {screen === 'localization' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Request Localization Form (Admin & Presales only) */}
          {canLocalize && (
            <form
              onSubmit={handleRequestLocalization}
              className="lg:col-span-4 bg-white rounded-2xl border border-black/10 p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#ea7a3c]" />
                <h2 className="text-sm font-medium text-black">Request Country Localization</h2>
              </div>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Presales and Admins can prepare localized adaptations linked directly to an official Global Master deck. All requests route through Admin review and sign-off.
              </p>

              <div className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-medium text-neutral-700 mb-1.5">
                    Official Global Master Asset
                  </label>
                  <select
                    value={locMasterId || masterDecks[0]?.id || ''}
                    onChange={(e) => setLocMasterId(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                  >
                    {masterDecks.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title} (v{m.currentVersion})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-neutral-700 mb-1.5">
                    Target Country Market
                  </label>
                  <select
                    value={locCountry}
                    onChange={(e) => setLocCountry(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                  >
                    {PRIORITY_COUNTRIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-neutral-700 mb-1.5">
                    Localized Title (Optional)
                  </label>
                  <input
                    type="text"
                    value={locTitle}
                    onChange={(e) => setLocTitle(e.target.value)}
                    placeholder={`e.g. 1CloudHub ${locCountry} Enterprise Pitch Deck`}
                    className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                  />
                </div>

                <div>
                  <label className="block font-medium text-neutral-700 mb-1.5">
                    Regional Context &amp; Localization Notes
                  </label>
                  <textarea
                    rows={3}
                    value={locNotes}
                    onChange={(e) => setLocNotes(e.target.value)}
                    placeholder="Local regulatory references, currency adjustments, or country-specific customer proof points..."
                    className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={locBusy || masterDecks.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-black text-white text-xs font-medium hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>{locBusy ? 'Submitting...' : 'Submit for Brand Review'}</span>
              </button>
            </form>
          )}

          {/* Country Availability & Linkage Matrix */}
          <div
            className={`${
              canLocalize ? 'lg:col-span-8' : 'lg:col-span-12'
            } bg-white rounded-2xl border border-black/10 overflow-hidden`}
          >
            <div className="px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-black">
                Country-Wise Localization Status (APAC Priority Markets)
              </h2>
              <span className="text-xs text-neutral-500">Zero unauthorized local forks</span>
            </div>
            <div className="divide-y divide-black/10">
              {PRIORITY_COUNTRIES.map((country) => {
                const countryDocs = activeDocs.filter((d) => d.country === country);
                const published = countryDocs.filter((d) => d.status === 'published');
                const pending = countryDocs.filter((d) => d.status !== 'published');
                return (
                  <div key={country} className="px-6 py-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-medium text-black">{country}</h3>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          {published.length} official published · {pending.length} in review / draft
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          published.length > 0 ? 'text-emerald-700' : 'text-[#ea7a3c]'
                        }`}
                      >
                        {published.length > 0 ? 'Official Deck Available' : 'Needs Localization'}
                      </span>
                    </div>

                    {countryDocs.length > 0 && (
                      <div className="space-y-2 pl-3 border-l-2 border-black/10">
                        {countryDocs.map((doc) => (
                          <div
                            key={doc.id}
                            className="flex items-start justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => onOpenDocument(doc.id, 'doc-details')}
                                className="font-medium text-black hover:underline truncate block w-full text-left cursor-pointer"
                              >
                                {doc.title}
                              </button>
                              <p className="text-[11px] text-neutral-500 mt-0.5 truncate">
                                {doc.masterAssetId
                                  ? `Linked to Master: ${docTitleById.get(doc.masterAssetId) ?? `#${doc.masterAssetId}`}`
                                  : 'Standalone country asset'}{' '}
                                · v{doc.currentVersion}
                              </p>
                            </div>
                            <div className="shrink-0">
                              <StatusIndicator status={doc.status} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: IMMUTABLE VERSION HISTORY LEDGER */}
      {screen === 'versions' && (
        <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-black shrink-0" />
              <h2 className="text-sm font-medium text-black">
                Immutable Document Version Ledger
              </h2>
            </div>
            <span className="text-xs text-neutral-500 tabular-nums">
              {documentVersions.length > 0
                ? `${documentVersions.length} immutable snapshots`
                : `${documents.length} active documents`}
            </span>
          </div>

          <div className="atlas-table-wrap">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-black/10 text-[11px] font-mono-identia uppercase tracking-wider text-neutral-500">
                <th className="py-3 px-4 font-normal whitespace-nowrap atlas-sticky-col">Document</th>
                <th className="py-3 px-4 font-normal whitespace-nowrap">Version</th>
                <th className="py-3 px-4 font-normal whitespace-nowrap">Release State</th>
                <th className="py-3 px-4 font-normal whitespace-nowrap">Author / Approver</th>
                <th className="py-3 px-4 font-normal whitespace-nowrap">Change Note</th>
                <th className="py-3 px-4 font-normal text-right whitespace-nowrap">Published / Logged</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10 text-xs">
              {documentVersions.length > 0
                ? documentVersions.map((v) => (
                    <tr key={v.id} className="hover:bg-[#f8f6f5]">
                      <td className="py-3.5 px-4 align-top font-medium text-black atlas-sticky-col">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(v.documentId, 'doc-details')}
                          className="hover:underline text-left leading-snug cursor-pointer"
                        >
                          {v.title}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 align-top font-mono-identia whitespace-nowrap">
                        v{v.versionNumber}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        {v.isOfficialLatest ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium leading-none whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
                            Official Latest
                          </span>
                        ) : (
                          <StatusIndicator status={v.status} />
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-neutral-700 leading-snug">
                        <div className="whitespace-nowrap">{v.changedByName}</div>
                        {v.approvedByName && (
                          <div className="text-[11px] text-neutral-500 mt-0.5 whitespace-nowrap">
                            Approved by {v.approvedByName}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-neutral-600 max-w-xs leading-relaxed">
                        {v.changeNote}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right text-neutral-500 tabular-nums whitespace-nowrap">
                        {formatDateTime(v.publishedAt || v.createdAt)}
                      </td>
                    </tr>
                  ))
                : documents.map((d) => (
                    <tr key={d.id} className="hover:bg-[#f8f6f5]">
                      <td className="py-3.5 px-4 align-top font-medium text-black">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(d.id, 'doc-details')}
                          className="hover:underline text-left leading-snug cursor-pointer"
                        >
                          {d.title}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 align-top font-mono-identia whitespace-nowrap">
                        v{d.currentVersion}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <StatusIndicator status={d.status} />
                      </td>
                      <td className="py-3.5 px-4 align-top text-neutral-700">
                        <div>{d.ownerName || 'Unassigned'}</div>
                        {d.approverName && (
                          <div className="text-[11px] text-neutral-500 mt-0.5">
                            Approved by {d.approverName}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-neutral-600 leading-relaxed">
                        Current active revision
                      </td>
                      <td className="py-3.5 px-4 align-top text-right text-neutral-500 tabular-nums whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 shrink-0" />
                          {formatDateTime(d.lastPublishedAt || d.updatedAt)}
                        </span>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
          </div>
        </div>
      )}
    </div>
  );
};
