import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  AtSign,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileDiff,
  Globe,
  HelpCircle,
  History,
  Layers,
  Loader2,
  Lock,
  MessageSquare,
  Minus,
  Plus,
  Quote,
  Reply,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import { authFetch, isSessionExpiredError } from '../../lib/firebase';
import { computeVerifiedUntilDate } from '../../utils/knowledgeEngine';
import { getDemoFileData } from '../lib/demoStorage';
import {
  extractFullTextFromBuffer,
  isPlaceholderExtractedContent,
} from '../../utils/extractDocumentText';
import { extractPdfFullTextBrowser } from '../../utils/docParser';
import type {
  HubApprovalAction,
  HubAuditLog,
  HubCategory,
  HubCollection,
  HubDocument,
  HubDocumentComment,
  HubDocumentVersion,
  HubNotification,
  HubUser,
} from '../types';
import {
  ALL_COUNTRIES,
  DEAL_STAGES,
  INDUSTRIES,
  isPlaceholderDocument,
  ORG_TEAMS,
  PRIORITY_COUNTRIES,
  SERVICE_LINES,
} from '../../utils/taxonomy';
import {
  DocumentFileIcon,
  StatusIndicator,
  formatBytes,
  formatDateTime,
  formatShortDate,
  getDocumentFileTypeDisplay,
  getSourceMeta,
  isLiveExternalSourceUrl,
} from '../sourceMeta';
import { GleanLogoMark, GleanStarfieldModal, VerificationBadge } from '../components/GleanBrand';
import { RealDocViewer } from '../components/RealDocViewer';
import { StalenessBadge } from '../components/StalenessBadge';
import { VersionCompareView } from '../components/VersionCompareView';
import { hasPermission } from '../../utils/rbac';
import {
  findBestCitationPassage,
  type CitationTargetContext,
} from '../../utils/citationMatch';

interface DocumentViewProps {
  documentId: number | null;
  mode: 'doc-preview' | 'doc-details';
  initialSubTab?: 'content' | 'versions' | 'activity' | 'comments';
  initialSubTabKey?: number;
  citationContext?: CitationTargetContext | null;
  onClearCitation?: () => void;
  user: HubUser;
  users?: HubUser[];
  categories: HubCategory[];
  collections: HubCollection[];
  allDocuments: HubDocument[];
  previewVersions: HubDocumentVersion[];
  previewApprovals: HubApprovalAction[];
  previewMode: boolean;
  sessionVersion?: number;
  onSwitchMode: (mode: 'doc-preview' | 'doc-details') => void;
  onOpenDocument: (
    id: number,
    mode: 'doc-preview' | 'doc-details',
    subTab?: 'content' | 'versions' | 'activity' | 'comments',
    citationContext?: CitationTargetContext | null,
  ) => void;
  onDownloadDocument: (doc: HubDocument) => void;
  onDocumentUpdated: (doc: HubDocument) => void;
  onApprovalLogged?: (action: HubApprovalAction) => void;
  onVersionAdded?: (version: HubDocumentVersion) => void;
  onDocumentCreated?: (doc: HubDocument, notif?: HubNotification) => void;
  onNotificationAdded?: (notif: HubNotification) => void;
  onShowToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn: () => void;
  onBack: () => void;
}

export const DocumentView: React.FC<DocumentViewProps> = ({
  documentId,
  mode,
  initialSubTab = 'content',
  initialSubTabKey = 0,
  citationContext = null,
  onClearCitation,
  user,
  users = [],
  categories,
  collections,
  allDocuments,
  previewVersions,
  previewApprovals,
  previewMode,
  sessionVersion = 0,
  onSwitchMode,
  onOpenDocument,
  onDownloadDocument,
  onDocumentUpdated,
  onApprovalLogged,
  onVersionAdded,
  onDocumentCreated,
  onNotificationAdded,
  onShowToast,
  onRequireSignIn,
  onBack,
}) => {
  const [doc, setDoc] = useState<HubDocument | null>(null);
  const [versions, setVersions] = useState<HubDocumentVersion[]>([]);
  const [approvals, setApprovals] = useState<HubApprovalAction[]>([]);
  const [related, setRelated] = useState<HubDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Version History, Side-by-Side Compare, Activity Tab, Comments Tab & Snapshot Preview / Restore State
  const [activeSubTab, setActiveSubTab] = useState<'content' | 'versions' | 'activity' | 'comments'>(
    initialSubTab,
  );
  const [viewingVersion, setViewingVersion] = useState<HubDocumentVersion | null>(null);
  const [restoreConfirmVer, setRestoreConfirmVer] = useState<HubDocumentVersion | null>(null);
  const [realViewerOpen, setRealViewerOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLeftId, setCompareLeftId] = useState<number | undefined>(undefined);
  const [compareRightId, setCompareRightId] = useState<number | undefined>(undefined);
  const [activeCitation, setActiveCitation] = useState<CitationTargetContext | null>(citationContext);
  const [showFullCitationExcerpt, setShowFullCitationExcerpt] = useState(false);

  // Threaded Comments & @Mentions state
  const [comments, setComments] = useState<HubDocumentComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyingToId, setReplyingToId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<number | null>(null);
  const [mentionTarget, setMentionTarget] = useState<'root' | 'reply' | null>(null);
  const [mentionQuery, setMentionQuery] = useState('');

  // Activity Audit Trail state
  const [activityLogs, setActivityLogs] = useState<HubAuditLog[]>([]);
  const [canViewActivity, setCanViewActivity] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityFilter, setActivityFilter] = useState<'all' | 'view' | 'download' | 'edit' | 'governance'>('all');

  // Upload Replacement Version state
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionUploadNote, setVersionUploadNote] = useState('');
  const [versionSubmitForReview, setVersionSubmitForReview] = useState(false);
  const [uploadingVersion, setUploadingVersion] = useState(false);
  const [versionUploadProgress, setVersionUploadProgress] = useState(0);
  const [versionUploadError, setVersionUploadError] = useState<string | null>(null);

  const allDocumentsRef = useRef(allDocuments);
  allDocumentsRef.current = allDocuments;
  const previewVersionsRef = useRef(previewVersions);
  previewVersionsRef.current = previewVersions;
  const previewApprovalsRef = useRef(previewApprovals);
  previewApprovalsRef.current = previewApprovals;
  const prevDocIdRef = useRef<number | null>(null);

  useEffect(() => {
    setRealViewerOpen(false);
  }, [documentId]);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab, initialSubTabKey]);

  // Glean Verification Right Sidebar State (Video 2)
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [verifyChoice, setVerifyChoice] = useState<'verify' | 'deprecate'>('verify');
  const [reminderPeriod, setReminderPeriod] = useState('3 months');
  const [requestReason, setRequestReason] = useState('Popular document');
  const [collectionsOpen, setCollectionsOpen] = useState(true);
  const [metadataOpen, setMetadataOpen] = useState(false);

  // Editable detail fields
  const [editTitle, setEditTitle] = useState('');
  const [editSubcategory, setEditSubcategory] = useState('');
  const [editServiceLine, setEditServiceLine] = useState('');
  const [editDealStage, setEditDealStage] = useState('');
  const [editIndustry, setEditIndustry] = useState('');
  const [editCountry, setEditCountry] = useState('');
  const [editOwnerName, setEditOwnerName] = useState('');
  const [editReviewerName, setEditReviewerName] = useState('');
  const [editApproverName, setEditApproverName] = useState('');
  const [editAccess, setEditAccess] = useState('public');
  const [editAllowedDepartments, setEditAllowedDepartments] = useState<string[]>([]);
  const [editReviewDate, setEditReviewDate] = useState('');
  const [editContent, setEditContent] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [govComment, setGovComment] = useState('');

  // Controlled Localization Form state
  const [showLocalizeForm, setShowLocalizeForm] = useState(false);
  const [localCountry, setLocalCountry] = useState<string>('Singapore');
  const [localNotes, setLocalNotes] = useState('');

  const hydrateForm = (d: HubDocument) => {
    setEditTitle(d.title);
    setEditSubcategory(d.subcategory ?? '');
    setEditServiceLine(d.serviceLine ?? '');
    setEditDealStage(d.dealStage ?? 'Discovery');
    setEditIndustry(d.industry ?? 'Cross-Industry');
    setEditCountry(d.country ?? 'Global');
    setEditOwnerName(d.ownerName ?? '');
    setEditReviewerName(d.reviewerName ?? '');
    setEditApproverName(d.approverName ?? '');
    setEditAccess(d.accessLevel ?? 'public');
    setEditAllowedDepartments(
      Array.isArray(d.allowedDepartments) && d.allowedDepartments.length > 0
        ? d.allowedDepartments
        : d.department
          ? [d.department]
          : [],
    );
    setEditReviewDate(d.nextReviewDate ?? '');
    setEditContent(d.content);
    setVerifyChoice(d.verificationStatus === 'deprecated' ? 'deprecate' : 'verify');
    setReminderPeriod(d.verificationReminder || '3 months');
  };

  useEffect(() => {
    if (!documentId) return;
    let active = true;
    setAiSummary(null);
    setStatusMessage(null);
    setError(null);
    setShowLocalizeForm(false);
    if (prevDocIdRef.current !== documentId) {
      setActiveSubTab(initialSubTab || 'content');
      prevDocIdRef.current = documentId;
    }
    setViewingVersion(null);
    setRestoreConfirmVer(null);
    setCompareOpen(false);
    setVersionFile(null);
    setVersionUploadNote('');
    setVersionUploadError(null);
    setActivityFilter('all');
    setReplyingToId(null);
    setReplyText('');
    setCommentText('');
    setMentionTarget(null);

    if (citationContext) {
      setActiveCitation(citationContext);
      setRealViewerOpen(false);
      setActiveSubTab('content');
    } else {
      setActiveCitation(null);
    }

    const currentAllDocs = allDocumentsRef.current;
    const currentVersions = previewVersionsRef.current;
    const currentApprovals = previewApprovalsRef.current;

    const localFound = currentAllDocs.find((d) => d.id === documentId);
    const isLocalOrDemo = Boolean(
      previewMode || (localFound && localFound.id > 2147483647),
    );

    if (isLocalOrDemo && localFound) {
      setDoc(localFound);
      setVersions(
        [...currentVersions.filter((v) => v.documentId === localFound.id)].sort(
          (a, b) => b.versionNumber - a.versionNumber,
        ),
      );
      setApprovals(currentApprovals.filter((a) => a.documentId === localFound.id));
      setRelated(
        currentAllDocs
          .filter(
            (d) =>
              d.id !== localFound.id &&
              (d.serviceLine === localFound.serviceLine || d.industry === localFound.industry),
          )
          .slice(0, 3),
      );
      setCanViewActivity(user.role === 'admin' || localFound.ownerUid === user.uid);
      setActivityLogs([]);
      setComments([]);
      hydrateForm(localFound);
      setLoading(false);
      return;
    }

    setLoading(true);
    hubApi
      .getDocument(documentId)
      .then((data) => {
        if (!active) return;
        setDoc(data.document);
        setVersions([...data.versions].sort((a, b) => b.versionNumber - a.versionNumber));
        setApprovals(data.approvals);
        setRelated(data.related);
        setActivityLogs(data.activity ?? []);
        setCanViewActivity(Boolean(data.canViewActivity));
        setComments(data.comments ?? []);
        hydrateForm(data.document);
      })
      .catch((err) => {
        if (!active) return;
        const fallback = currentAllDocs.find((d) => d.id === documentId);
        if (fallback) {
          setDoc(fallback);
          hydrateForm(fallback);
          setVersions([]);
          setApprovals([]);
          setRelated([]);
          setCanViewActivity(user.role === 'admin' || fallback.ownerUid === user.uid);
          setActivityLogs([]);
          setComments([]);
        } else if (isSessionExpiredError(err)) {
          setError(null);
        } else {
          setError(err instanceof Error ? err.message : 'Unable to load document.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [documentId, previewMode, sessionVersion, user.role, user.uid]);

  useEffect(() => {
    if (citationContext) {
      setActiveCitation(citationContext);
      setShowFullCitationExcerpt(false);
      setRealViewerOpen(false);
      setActiveSubTab('content');
    } else {
      setActiveCitation(null);
      setShowFullCitationExcerpt(false);
    }
  }, [citationContext]);

  const sortedVersions = useMemo(
    () => [...versions].sort((a, b) => b.versionNumber - a.versionNumber),
    [versions],
  );

  const containingCollections = useMemo(() => {
    if (!doc) return [];
    return collections.filter((c) => c.items.some((i) => i.documentId === doc.id));
  }, [collections, doc]);

  const mentionableUsers = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase();
    return users
      .filter((u) => {
        if (!q) return true;
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.department.toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [users, mentionQuery]);

  const threadedComments = useMemo(() => {
    const roots = comments.filter((c) => !c.parentCommentId);
    const repliesByParent = new Map<number, HubDocumentComment[]>();
    for (const c of comments) {
      if (c.parentCommentId) {
        const list = repliesByParent.get(c.parentCommentId) ?? [];
        list.push(c);
        repliesByParent.set(c.parentCommentId, list);
      }
    }
    return roots.map((root) => ({
      root,
      replies: repliesByParent.get(root.id) ?? [],
    }));
  }, [comments]);

  const detectMentionQuery = (value: string, target: 'root' | 'reply') => {
    const match = value.match(/(?:^|\s)@([a-zA-Z0-9._\-\s]{0,24})$/);
    if (match) {
      setMentionTarget(target);
      setMentionQuery(match[1]);
    } else if (mentionTarget === target) {
      setMentionTarget(null);
      setMentionQuery('');
    }
  };

  const insertUserMention = (selectedUser: HubUser, target: 'root' | 'reply') => {
    const current = target === 'root' ? commentText : replyText;
    const replaced = current.replace(/(^|\s)@[a-zA-Z0-9._\-\s]{0,24}$/, `$1@${selectedUser.fullName} `);
    const nextVal = replaced === current ? `${current}${current.endsWith(' ') || !current ? '' : ' '}@${selectedUser.fullName} ` : replaced;
    if (target === 'root') {
      setCommentText(nextVal);
    } else {
      setReplyText(nextVal);
    }
    setMentionTarget(null);
    setMentionQuery('');
  };

  const renderCommentBody = (comment: HubDocumentComment): React.ReactNode => {
    const mentionedNames = (comment.mentions ?? [])
      .map((m) => m.fullName)
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    if (mentionedNames.length === 0) {
      return <span className="whitespace-pre-wrap">{comment.content}</span>;
    }
    const escaped = mentionedNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(@(?:${escaped.join('|')}))`, 'gi');
    const parts = comment.content.split(regex);
    return (
      <span className="whitespace-pre-wrap">
        {parts.map((part, idx) =>
          part.startsWith('@') &&
          mentionedNames.some((n) => `@${n}`.toLowerCase() === part.toLowerCase()) ? (
            <span
              key={idx}
              className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] font-medium text-[11px]"
            >
              {part}
            </span>
          ) : (
            <React.Fragment key={idx}>{part}</React.Fragment>
          ),
        )}
      </span>
    );
  };

  const handlePostComment = async (parentCommentId: number | null = null) => {
    if (!doc) return;
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    const text = (parentCommentId ? replyText : commentText).trim();
    if (!text) return;
    setPostingComment(true);
    try {
      const res = await hubApi.createDocumentComment(doc.id, {
        content: text,
        parentCommentId,
      });
      setComments(res.comments);
      if (parentCommentId) {
        setReplyText('');
        setReplyingToId(null);
      } else {
        setCommentText('');
      }
      setMentionTarget(null);
      setMentionQuery('');
      onShowToast(parentCommentId ? 'Reply posted.' : 'Comment posted.', 'success');
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        onShowToast(err instanceof Error ? err.message : 'Unable to post comment.', 'error');
      }
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    if (!doc || previewMode) return;
    setDeletingCommentId(commentId);
    try {
      await hubApi.deleteDocumentComment(doc.id, commentId);
      setComments((prev) =>
        prev.filter((c) => c.id !== commentId && c.parentCommentId !== commentId),
      );
      onShowToast('Comment deleted.', 'info');
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        onShowToast(err instanceof Error ? err.message : 'Unable to delete comment.', 'error');
      }
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleToggleResolveComment = async (comment: HubDocumentComment) => {
    if (!doc || previewMode) return;
    setDeletingCommentId(comment.id);
    try {
      const res = await hubApi.updateDocumentComment(doc.id, comment.id, {
        resolved: !comment.resolved,
      });
      setComments(res.comments);
      onShowToast(comment.resolved ? 'Thread reopened.' : 'Thread marked resolved.', 'success');
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        onShowToast(err instanceof Error ? err.message : 'Unable to update thread status.', 'error');
      }
    } finally {
      setDeletingCommentId(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
        Loading document...
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
        <p className="text-sm text-slate-600">
          {error || 'Select a document from the Knowledge Library.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-lg bg-[#5B5BF5] text-white text-xs font-medium cursor-pointer"
        >
          Back to Library
        </button>
      </div>
    );
  }

  const source = getSourceMeta(doc.sourceApp);
  const fileMeta = getDocumentFileTypeDisplay(doc);
  const categoryName = categories.find((c) => c.id === doc.categoryId)?.name ?? doc.docType;
  const masterDoc = doc.masterAssetId
    ? allDocuments.find((d) => d.id === doc.masterAssetId) ?? null
    : null;
  const localizedChildren = allDocuments.filter((d) => d.masterAssetId === doc.id);
  const isPublished = doc.status === 'published';
  const vStatus = doc.verificationStatus || (doc.status === 'published' ? 'verified' : 'unverified');

  const handleSaveVerification = async (
    actionOverride?: 'verify' | 'deprecate' | 'request' | 'toggle_sticky',
  ) => {
    const action = actionOverride || verifyChoice;
    const isServerDoc = Number.isInteger(doc.id) && doc.id > 0 && doc.id <= 2147483647;
    setActionBusy(true);
    try {
      if (previewMode || !isServerDoc) {
        const until =
          action === 'verify' ? computeVerifiedUntilDate(reminderPeriod) : doc.verifiedUntil || null;
        const patched: HubDocument = {
          ...doc,
          verificationStatus:
            action === 'verify'
              ? 'verified'
              : action === 'deprecate'
                ? 'deprecated'
                : action === 'request'
                  ? 'unverified'
                  : doc.verificationStatus,
          verifiedByUid: action === 'verify' || action === 'deprecate' ? user.uid : doc.verifiedByUid,
          verifiedByName:
            action === 'verify' || action === 'deprecate' ? user.fullName : doc.verifiedByName,
          verifiedAt: action === 'verify' ? new Date().toISOString() : doc.verifiedAt,
          verifiedUntil: until,
          verificationReminder: reminderPeriod,
          verificationReason: action === 'request' ? requestReason : doc.verificationReason,
          verificationRequestedBy:
            action === 'request' ? user.fullName : doc.verificationRequestedBy,
          hideStickyTab: action === 'toggle_sticky' ? !doc.hideStickyTab : doc.hideStickyTab,
        };
        setDoc(patched);
        onDocumentUpdated(patched);
        if (action === 'verify') {
          onShowToast(`You verified "${doc.title}" until ${formatShortDate(until)}`, 'success');
        } else if (action === 'deprecate') {
          onShowToast(`You marked "${doc.title}" as deprecated`, 'info');
        } else if (action === 'request') {
          onShowToast(`Verification requested (${requestReason})`, 'info');
        }
      } else {
        const res = await hubApi.verifyDocument(doc.id, {
          action,
          reminderPeriod,
          reason: action === 'request' ? requestReason : undefined,
          hideStickyTab: action === 'toggle_sticky' ? !doc.hideStickyTab : undefined,
        });
        setDoc(res.document);
        onDocumentUpdated(res.document);
        if (action === 'verify') {
          onShowToast(
            `You verified "${res.document.title}" until ${formatShortDate(res.document.verifiedUntil)}`,
            'success',
          );
        } else if (action === 'deprecate') {
          onShowToast(`You marked "${res.document.title}" as deprecated`, 'info');
        } else if (action === 'request') {
          onShowToast(`Verification requested (${requestReason})`, 'info');
        }
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to save verification.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAiSummarize = async () => {
    if (!doc) return;
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setSummarizing(true);
    setError(null);
    try {
      const isServerDoc = Number.isInteger(doc.id) && doc.id > 0 && doc.id <= 2147483647;
      const fileName = doc.fileName || doc.title || '';
      const ext = fileName.split('.').pop()?.toLowerCase() || '';
      let documentContext = !isPlaceholderExtractedContent(doc.content) ? doc.content : '';

      // If client-only demo doc or stored content is missing/placeholder, extract full text directly from the file bytes
      if (!isServerDoc || !documentContext) {
        let buffer: ArrayBuffer | null = null;
        if (isServerDoc) {
          const rawRes = await authFetch(`/api/documents/${doc.id}/raw-file`, {
            cache: 'no-store',
          }).catch(() => null);
          if (rawRes && rawRes.ok && rawRes.headers.get('X-Atlas-Text-Fallback') !== '1') {
            buffer = await rawRes.arrayBuffer();
          }
        }
        if (!buffer || buffer.byteLength === 0) {
          const demoItem = await getDemoFileData(doc.id).catch(() => null);
          if (demoItem?.fileBuffer && demoItem.fileBuffer.byteLength > 0) {
            buffer = demoItem.fileBuffer;
          }
        }

        if (buffer && buffer.byteLength > 0) {
          if (ext === 'pdf' || doc.mimeType?.includes('pdf')) {
            const pdfExtracted = await extractPdfFullTextBrowser(buffer).catch(() => null);
            if (pdfExtracted?.text) documentContext = pdfExtracted.text;
          } else {
            const parsed = await extractFullTextFromBuffer(buffer, fileName, doc.mimeType || '').catch(() => null);
            if (parsed?.text) documentContext = parsed.text;
          }
        }
      }

      let accumulatedSummary = '';
      const res = await hubApi.summarizeDocumentStream(
        doc.id,
        {
          documentContext: documentContext || undefined,
          documentTitle: doc.title,
          fileName: doc.fileName,
        },
        {
          onDelta: (delta) => {
            accumulatedSummary += delta;
            setAiSummary(accumulatedSummary);
          },
          onDone: (doneData) => {
            setAiSummary(doneData.summary);
            const updatedDoc = { ...doc, summary: doneData.summary };
            setDoc(updatedDoc);
            onDocumentUpdated(updatedDoc);
          },
          onError: (err) => {
            if (!isSessionExpiredError(err)) {
              setError(err.message || 'Summarization failed.');
            }
          },
        },
      );
      if (res?.summary) {
        setAiSummary(res.summary);
        const updatedDoc = { ...doc, summary: res.summary };
        setDoc(updatedDoc);
        onDocumentUpdated(updatedDoc);
      }
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Summarization failed.');
      }
    } finally {
      setSummarizing(false);
    }
  };

  const refreshActivity = async (targetDocId: number) => {
    if (previewMode || !canViewActivity) return;
    setActivityLoading(true);
    try {
      const res = await hubApi.getDocumentActivity(targetDocId);
      setActivityLogs(res.activity ?? []);
      setCanViewActivity(Boolean(res.canViewActivity));
    } catch {
      // non-fatal
    } finally {
      setActivityLoading(false);
    }
  };

  const handleUploadNewVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doc) return;
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    if (!versionFile) {
      setVersionUploadError('Select a replacement file to upload.');
      return;
    }
    setUploadingVersion(true);
    setVersionUploadProgress(0);
    setVersionUploadError(null);
    try {
      let safeFile = versionFile;
      try {
        const buf = await versionFile.arrayBuffer();
        safeFile = new File([buf], versionFile.name, {
          type: versionFile.type || 'application/octet-stream',
          lastModified: versionFile.lastModified || Date.now(),
        });
      } catch {
        // fall back to original handle if browser blocks upfront read
      }
      const fd = new FormData();
      fd.append('file', safeFile);
      if (versionUploadNote.trim()) {
        fd.append('changeNote', versionUploadNote.trim());
      }
      fd.append('submitForReview', String(versionSubmitForReview));

      const res = await hubApi.replaceDocumentVersion(doc.id, fd, {
        onProgress: (p) => setVersionUploadProgress(p.percent),
      });
      setDoc(res.document);
      onDocumentUpdated(res.document);
      onVersionAdded?.(res.version);
      const refreshed = await hubApi.getDocument(doc.id);
      setVersions([...refreshed.versions].sort((a, b) => b.versionNumber - a.versionNumber));
      setActivityLogs(refreshed.activity ?? []);
      setCanViewActivity(Boolean(refreshed.canViewActivity));
      setVersionFile(null);
      setVersionUploadNote('');
      setVersionSubmitForReview(false);
      onShowToast(
        `Uploaded v${res.document.currentVersion} (${versionFile.name}). Previous revision preserved.`,
        'success',
      );
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setVersionUploadError(
          err instanceof Error ? err.message : 'Unable to upload replacement version.',
        );
      }
    } finally {
      setUploadingVersion(false);
      setVersionUploadProgress(0);
    }
  };

  const handleSaveDetails = async (createNewVersion: boolean) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setActionBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await hubApi.updateDocument(doc.id, {
        title: editTitle,
        subcategory: editSubcategory,
        serviceLine: editServiceLine,
        dealStage: editDealStage,
        industry: editIndustry,
        country: editCountry,
        ownerName: editOwnerName,
        reviewerName: editReviewerName,
        approverName: editApproverName,
        accessLevel: editAccess,
        allowedDepartments: editAccess === 'department' ? editAllowedDepartments : [],
        nextReviewDate: editReviewDate || null,
        content: editContent,
        createNewVersion,
        changeNote: changeNote.trim() || 'Metadata and content updated',
      });
      setDoc(res.document);
      onDocumentUpdated(res.document);
      setChangeNote('');
      setStatusMessage(
        createNewVersion
          ? `Created Draft v${res.document.currentVersion}. Submit for formal Review → Approve → Publish when ready.`
          : 'Document metadata & access permissions updated.',
      );
      const refreshed = await hubApi.getDocument(doc.id);
      setVersions([...refreshed.versions].sort((a, b) => b.versionNumber - a.versionNumber));
      if (refreshed.activity) setActivityLogs(refreshed.activity);
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Update failed.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestLocalization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setActionBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await hubApi.requestLocalization(doc.id, {
        country: localCountry,
        notes: localNotes.trim(),
      });
      onDocumentCreated?.(res.document, res.notification);
      setShowLocalizeForm(false);
      setLocalNotes('');
      setStatusMessage(
        `Controlled ${localCountry} localization "${res.document.title}" submitted to Brand/Marketing and Content Approver.`,
      );
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Localization request failed.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleGovernance = async (action: string) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setActionBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await hubApi.governanceAction(doc.id, {
        action,
        comment: govComment.trim() || undefined,
      });
      setDoc(res.document);
      setApprovals((prev) => [res.approvalAction, ...prev]);
      onDocumentUpdated(res.document);
      onApprovalLogged?.(res.approvalAction);
      if (res.notification) onNotificationAdded?.(res.notification);
      setGovComment('');
      setStatusMessage(
        action === 'published'
          ? `Published v${res.document.currentVersion} as the single official version. Previous version archived & subscribers notified.`
          : action === 'approved'
            ? `Document approved and moved out of the In Review queue (ready for official publish).`
            : action === 'changes_requested'
              ? `Changes requested — returned to Draft and removed from the In Review queue.`
              : action === 'rejected'
                ? `Document rejected — removed from the In Review queue and flagged as Needs Revision.`
                : `Governance action "${action.replace('_', ' ')}" recorded.`,
      );
      const refreshed = await hubApi.getDocument(doc.id);
      setVersions(refreshed.versions);
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setError(err instanceof Error ? err.message : 'Governance transition rejected.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleRestoreVersion = async (targetVer: HubDocumentVersion) => {
    if (!doc) return;
    setActionBusy(true);
    setError(null);
    try {
      if (previewMode) {
        const nextNum = doc.currentVersion + 1;
        const restoredVer: HubDocumentVersion = {
          id: Date.now(),
          documentId: doc.id,
          versionNumber: nextNum,
          title: targetVer.title || doc.title,
          content: targetVer.content,
          summary: targetVer.summary || doc.summary,
          changeNote: `Restored from v${targetVer.versionNumber} by ${user.fullName}`,
          changedByUid: user.uid,
          changedByName: user.fullName,
          approvedByName: doc.status === 'published' ? user.fullName : '',
          publishedAt: doc.status === 'published' ? new Date().toISOString() : null,
          isOfficialLatest: true,
          status: doc.status,
          createdAt: new Date().toISOString(),
        };
        const updatedDoc: HubDocument = {
          ...doc,
          content: targetVer.content,
          summary: targetVer.summary || doc.summary,
          currentVersion: nextNum,
          updatedAt: new Date().toISOString(),
        };
        setDoc(updatedDoc);
        setVersions((prev) => [
          restoredVer,
          ...prev.map((v) => ({ ...v, isOfficialLatest: false })),
        ]);
        onDocumentUpdated(updatedDoc);
        onVersionAdded?.(restoredVer);
        setViewingVersion(null);
        setRestoreConfirmVer(null);
        setActiveSubTab('content');
        onSwitchMode('doc-preview');
        onShowToast(
          `Restored v${targetVer.versionNumber} as latest version v${nextNum}`,
          'success',
        );
      } else {
        const res = await hubApi.restoreDocumentVersion(doc.id, targetVer.id);
        setDoc(res.document);
        onDocumentUpdated(res.document);
        onVersionAdded?.(res.version);
        const refreshed = await hubApi.getDocument(doc.id);
        setVersions([...refreshed.versions].sort((a, b) => b.versionNumber - a.versionNumber));
        if (refreshed.activity) setActivityLogs(refreshed.activity);
        setViewingVersion(null);
        setRestoreConfirmVer(null);
        setActiveSubTab('content');
        onSwitchMode('doc-preview');
        onShowToast(
          `Restored v${targetVer.versionNumber} as latest version v${res.document.currentVersion}`,
          'success',
        );
      }
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        onShowToast(err instanceof Error ? err.message : 'Unable to restore version.', 'error');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const canEdit = hasPermission(user.role, 'edit_documents');
  const canLocalize = hasPermission(user.role, 'request_localization');
  const canApproveGov = hasPermission(user.role, 'approve_governance');
  const canVerify = hasPermission(user.role, 'verify_content');
  const canAccessGovernanceTab = canEdit || canApproveGov;

  const filteredActivityLogs = activityLogs.filter((log) => {
    if (activityFilter === 'all') return true;
    const act = log.action.toLowerCase();
    if (activityFilter === 'view') return act.includes('viewed');
    if (activityFilter === 'download') return act.includes('downloaded');
    if (activityFilter === 'edit') {
      return act.includes('updated') || act.includes('version') || act.includes('uploaded');
    }
    return act.includes('permission') || act.includes('governance') || act.includes('verify');
  });

  const accessBadgeLabel =
    doc.accessLevel === 'private'
      ? 'Private to owner'
      : doc.accessLevel === 'department' || doc.accessLevel === 'restricted'
        ? `Restricted: ${
            Array.isArray(doc.allowedDepartments) && doc.allowedDepartments.length > 0
              ? doc.allowedDepartments.join(', ')
              : doc.department
          }`
        : 'Public to org';

  return (
    <div className="space-y-6 relative pr-0 xl:pr-10">
      {/* Top Bar — Full-width identity row stacked cleanly above navigation tabs & actions */}
      <header className="space-y-4">
        <div className="w-full min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Back to Knowledge Library</span>
          </button>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
              <DocumentFileIcon doc={doc} className="w-4.5 h-4.5" showSourceBadge />
            </span>
            <span className="font-medium text-slate-700">{fileMeta.label}</span>
            <span>·</span>
            <span>{categoryName}</span>
            {doc.subcategory && (
              <>
                <span>·</span>
                <span>{doc.subcategory}</span>
              </>
            )}
            <span>·</span>
            <span className="font-mono-identia">v{doc.currentVersion}</span>
            <span>·</span>
            <StatusIndicator status={doc.status} />
            <StalenessBadge nextReviewDate={doc.nextReviewDate} status={doc.status} />
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                doc.accessLevel === 'private'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : doc.accessLevel === 'department' || doc.accessLevel === 'restricted'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              {doc.accessLevel === 'private' ? (
                <Lock className="w-3 h-3" />
              ) : doc.accessLevel === 'department' || doc.accessLevel === 'restricted' ? (
                <Users className="w-3 h-3" />
              ) : (
                <Globe className="w-3 h-3" />
              )}
              <span>{accessBadgeLabel}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 mt-2 w-full">
            <h1
              data-testid="document-detail-title"
              className="workspace-heading text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 leading-snug break-words"
            >
              {doc.title}
            </h1>
            <VerificationBadge
              status={vStatus}
              verifiedByName={doc.verifiedByName}
              verifiedUntil={doc.verifiedUntil}
            />
          </div>
          {isPlaceholderDocument(doc) && (
            <div
              data-testid="document-placeholder-banner"
              className="mt-3 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2"
            >
              <span>
                <strong>Placeholder structure record — awaiting real upload.</strong> No email bodies, client financials, or proprietary commercial terms have been fabricated. Upload the official file via Governed Upload to replace this placeholder.
              </span>
            </div>
          )}
        </div>

        {/* Sub-tabs & Document Actions Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-200/80">
          <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('content');
                onSwitchMode('doc-preview');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                mode === 'doc-preview' && activeSubTab === 'content'
                  ? 'bg-[#5B5BF5] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('versions');
                onSwitchMode('doc-preview');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                activeSubTab === 'versions'
                  ? 'bg-[#5B5BF5] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5 shrink-0" />
              <span>Version History ({sortedVersions.length})</span>
            </button>
            {canViewActivity && (
              <button
                type="button"
                onClick={() => {
                  setActiveSubTab('activity');
                  onSwitchMode('doc-preview');
                  void refreshActivity(doc.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                  activeSubTab === 'activity'
                    ? 'bg-[#5B5BF5] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>Activity ({activityLogs.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('comments');
                onSwitchMode('doc-preview');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                activeSubTab === 'comments'
                  ? 'bg-[#5B5BF5] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Comments ({comments.length})</span>
            </button>
            {canAccessGovernanceTab && (
              <button
                type="button"
                onClick={() => {
                  setActiveSubTab('content');
                  onSwitchMode('doc-details');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                  mode === 'doc-details' && activeSubTab === 'content'
                    ? 'bg-[#5B5BF5] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {canApproveGov ? 'Governance & Edit' : 'Edit Metadata'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!doc.isLocalized && canLocalize && (
              <button
                type="button"
                onClick={() => setShowLocalizeForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>Request Localization</span>
              </button>
            )}

            <button
              type="button"
              onClick={async () => {
                await Promise.resolve(onDownloadDocument(doc));
                window.setTimeout(() => void refreshActivity(doc.id), 450);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Download</span>
            </button>

            {isLiveExternalSourceUrl(doc.sourceUrl) && (
              <a
                href={doc.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <span>Open {source.shortLabel}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Controlled Country Localization Request Form */}
      {showLocalizeForm && canLocalize && (
        <form
          onSubmit={handleRequestLocalization}
          className="bg-white rounded-2xl border border-[#ea7a3c]/40 p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-black">
              Request Controlled Country Localization
            </h2>
            <span className="font-mono-identia text-[10px] uppercase tracking-wider text-neutral-500">
              Brand/Marketing Review + Content Approver Sign-Off
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <select
              value={localCountry}
              onChange={(e) => setLocalCountry(e.target.value)}
              className="px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
            >
              {PRIORITY_COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={localNotes}
              onChange={(e) => setLocalNotes(e.target.value)}
              placeholder="Describe local regulatory slides or regional adjustments..."
              className="sm:col-span-2 px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowLocalizeForm(false)}
              className="px-3 py-1.5 rounded-lg text-xs text-neutral-600 hover:text-black cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={actionBusy}
              className="px-4 py-1.5 rounded-lg bg-[#5B5BF5] text-white text-xs font-medium cursor-pointer"
            >
              Submit Localization
            </button>
          </div>
        </form>
      )}

      {statusMessage && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start justify-between gap-3 leading-relaxed">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="break-words">{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Dismiss status message"
            className="p-1 rounded-lg text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3 leading-relaxed">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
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

      {activeSubTab === 'versions' ? (
        /* DEDICATED VERSION HISTORY PANEL + UPLOAD REPLACEMENT */
        <div className="space-y-4">
          {/* Upload New Version Card (Admin & Presales only) */}
          {canEdit && (
            <form
              onSubmit={handleUploadNewVersion}
              className="bg-white rounded-[14px] border border-slate-200 p-5 space-y-3"
              data-testid="upload-new-version-form"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-xl bg-[#EEF0FF] text-[#5B5BF5] flex items-center justify-center shrink-0">
                    <Upload className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Upload Replacement File (Creates v{doc.currentVersion + 1})
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Keeps v{doc.currentVersion} and all prior revisions archived &amp; downloadable instead of overwriting.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-center">
                <div className="md:col-span-5">
                  <input
                    type="file"
                    aria-label="Replacement file"
                    onChange={(e) => {
                      setVersionFile(e.target.files?.[0] ?? null);
                      setVersionUploadError(null);
                    }}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-[#EEF0FF] file:text-[#4C4CDE] hover:file:bg-[#5B5BF5] hover:file:text-white cursor-pointer border border-slate-200 rounded-lg p-1 bg-white"
                  />
                </div>
                <div className="md:col-span-5">
                  <input
                    type="text"
                    value={versionUploadNote}
                    onChange={(e) => setVersionUploadNote(e.target.value)}
                    placeholder="Optional change note (e.g. Updated Q4 pricing & AWS slide)..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900"
                  />
                </div>
                <div className="md:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={uploadingVersion || !versionFile}
                    className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white font-medium disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingVersion ? `${versionUploadProgress}%` : 'Upload Version'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={versionSubmitForReview}
                    onChange={(e) => setVersionSubmitForReview(e.target.checked)}
                    className="rounded border-slate-300 text-[#5B5BF5]"
                  />
                  <span>Submit updated version immediately for Reviewer sign-off</span>
                </label>
                {versionFile && (
                  <span className="text-slate-500">
                    Selected: <strong className="text-slate-800">{versionFile.name}</strong> ({formatBytes(versionFile.size)})
                  </span>
                )}
              </div>

              {versionUploadError && (
                <p className="text-xs text-red-600 font-medium">{versionUploadError}</p>
              )}
            </form>
          )}

          <div className="bg-white rounded-[14px] border border-slate-200 shadow-[0_6px_24px_rgba(15,23,42,0.05)] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#EEF0FF] text-[#5B5BF5] flex items-center justify-center">
                  <History className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="workspace-heading text-base font-semibold text-slate-900">
                    Version History ({sortedVersions.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Immutable revision snapshots for {doc.title}. Preview, compare, download, or restore any prior version.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {sortedVersions.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!compareOpen) {
                        setCompareRightId(sortedVersions[0]?.id);
                        setCompareLeftId(sortedVersions[1]?.id);
                      }
                      setCompareOpen((prev) => !prev);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      compareOpen
                        ? 'bg-[#2F55FA] text-white'
                        : 'border border-[#D8E0FF] bg-[#EEF2FF] text-[#2F55FA] hover:bg-[#E0E7FF]'
                    }`}
                  >
                    <FileDiff className="w-3.5 h-3.5" />
                    <span>{compareOpen ? 'Hide Comparison' : 'Compare Versions'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setViewingVersion(null);
                    setActiveSubTab('content');
                    onSwitchMode('doc-preview');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Back to Latest Preview
                </button>
              </div>
            </div>

            {compareOpen && sortedVersions.length >= 2 && (
              <div className="p-5 bg-[#F8FAFC] border-b border-slate-200">
                <VersionCompareView
                  versions={sortedVersions}
                  initialLeftId={compareLeftId}
                  initialRightId={compareRightId}
                  onClose={() => setCompareOpen(false)}
                />
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {sortedVersions.map((ver, idx) => {
                const isLatest = ver.versionNumber === doc.currentVersion || idx === 0;
                const editorInitials = (ver.changedByName || '1C')
                  .split(/\s+/)
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase();
                const displayBytes =
                  ver.fileSize && ver.fileSize > 0
                    ? ver.fileSize
                    : isLatest && doc.fileSize > 0
                      ? doc.fileSize
                      : (ver.content || '').length;
                return (
                  <div
                    key={ver.id}
                    data-version-row={ver.versionNumber}
                    className={`px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors ${
                      isLatest ? 'bg-[#F8FAFF]' : 'hover:bg-[#F8F9FC]'
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <span
                        className={`w-9 h-9 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 border ${
                          isLatest
                            ? 'bg-[#EEF0FF] text-[#4C4CDE] border-[#5B5BF5]/25'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {editorInitials}
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-identia text-xs font-bold text-slate-900">
                            v{ver.versionNumber}
                          </span>
                          {isLatest && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#1E9E5A] border border-emerald-200 text-[10px] font-semibold">
                              Latest
                            </span>
                          )}
                          <StatusIndicator status={ver.status} />
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {formatDateTime(ver.publishedAt || ver.createdAt)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium tabular-nums">
                            {formatBytes(displayBytes)}
                          </span>
                          {ver.fileName && (
                            <span className="text-[11px] text-slate-500 truncate max-w-[220px]">
                              {ver.fileName}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-slate-800">
                          {ver.changeNote || 'Revision snapshot saved'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Uploaded by <strong className="text-slate-700">{ver.changedByName}</strong>
                          {ver.approvedByName ? ` · Approved by ${ver.approvedByName}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setViewingVersion(isLatest ? null : ver);
                          setActiveSubTab('content');
                          setRealViewerOpen(false);
                          onSwitchMode('doc-preview');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#5B5BF5] hover:text-[#4C4CDE] text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isLatest ? 'View Latest' : 'View'}</span>
                      </button>
                      {!isLatest && sortedVersions.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            setCompareLeftId(ver.id);
                            setCompareRightId(sortedVersions[0]?.id);
                            setCompareOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D8E0FF] bg-[#F5F7FF] hover:bg-[#E0E7FF] text-xs font-medium text-[#2F55FA] cursor-pointer"
                        >
                          <FileDiff className="w-3.5 h-3.5" />
                          <span>Compare</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          if (previewMode) {
                            onRequireSignIn();
                            return;
                          }
                          try {
                            if (isLatest) {
                              await Promise.resolve(onDownloadDocument(doc));
                            } else {
                              await hubApi.downloadDocumentVersion(
                                doc.id,
                                ver.id,
                                ver.fileName || doc.fileName || `${doc.title}-v${ver.versionNumber}.txt`,
                              );
                            }
                            window.setTimeout(() => void refreshActivity(doc.id), 450);
                          } catch (err) {
                            onShowToast(
                              err instanceof Error ? err.message : 'Unable to download version.',
                              'error',
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#5B5BF5] hover:text-[#4C4CDE] text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                      {!isLatest && canEdit && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => setRestoreConfirmVer(ver)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF0FF] hover:bg-[#5B5BF5] text-[#4C4CDE] hover:text-white text-xs font-medium transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {sortedVersions.length === 0 && (
                <div className="px-6 py-10 text-center text-xs text-slate-500">
                  No historical snapshots recorded yet for this document.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : activeSubTab === 'activity' && canViewActivity ? (
        /* DEDICATED DOCUMENT ACTIVITY AUDIT TRAIL PANEL */
        <div
          data-testid="document-activity-panel"
          className="bg-white rounded-[14px] border border-slate-200 shadow-[0_6px_24px_rgba(15,23,42,0.05)] overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#EEF0FF] text-[#5B5BF5] flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h2 className="workspace-heading text-base font-semibold text-slate-900">
                  Document Activity &amp; Audit Trail ({filteredActivityLogs.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Every view, download, version change, and access update is logged. Visible only to the document owner and administrators.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'view', label: 'Views' },
                  { id: 'download', label: 'Downloads' },
                  { id: 'edit', label: 'Versions & Edits' },
                  { id: 'governance', label: 'Access & Governance' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setActivityFilter(chip.id)}
                  className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                    activityFilter === chip.id
                      ? 'bg-[#5B5BF5] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
              <button
                type="button"
                disabled={activityLoading}
                onClick={() => void refreshActivity(doc.id)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer"
              >
                {activityLoading ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredActivityLogs.map((log) => {
              const detailsObj =
                log.details && typeof log.details === 'object'
                  ? (log.details as Record<string, unknown>)
                  : null;
              const actionPretty = log.action
                .replace(/^document\./, '')
                .replace(/[._]/g, ' ');
              const isDownload = log.action.includes('download');
              const isView = log.action.includes('view');
              const isPermission = log.action.includes('permission');

              return (
                <div
                  key={log.id}
                  className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-[#FAFBFD]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize border ${
                          isDownload
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : isView
                              ? 'bg-slate-100 text-slate-700 border-slate-200'
                              : isPermission
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {actionPretty}
                      </span>
                      <span className="font-semibold text-slate-900">
                        {log.actorName || log.actorEmail || 'Workspace User'}
                      </span>
                      {log.actorEmail && (
                        <span className="text-[11px] text-slate-400">{log.actorEmail}</span>
                      )}
                    </div>
                    {detailsObj && Object.keys(detailsObj).length > 0 && (
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {detailsObj.versionNumber ? `v${String(detailsObj.versionNumber)}` : ''}
                        {detailsObj.fileName ? ` · ${String(detailsObj.fileName)}` : ''}
                        {detailsObj.changeNote ? ` · ${String(detailsObj.changeNote)}` : ''}
                        {detailsObj.accessLevel ? ` · Visibility: ${String(detailsObj.accessLevel)}` : ''}
                        {detailsObj.from && detailsObj.to
                          ? ` · ${String(detailsObj.from)} → ${String(detailsObj.to)}`
                          : ''}
                        {detailsObj.comment ? ` · "${String(detailsObj.comment)}"` : ''}
                        {detailsObj.restoredFromVersion
                          ? ` · Restored from v${String(detailsObj.restoredFromVersion)}`
                          : ''}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                    {formatDateTime(log.createdAt)}
                  </span>
                </div>
              );
            })}
            {filteredActivityLogs.length === 0 && (
              <div className="px-6 py-10 text-center text-xs text-slate-500">
                No matching activity events logged yet for this document.
              </div>
            )}
          </div>
        </div>
      ) : activeSubTab === 'comments' ? (
        /* DEDICATED DOCUMENT DISCUSSION & COMMENTS PANEL */
        <div
          data-testid="document-comments-panel"
          className="bg-white rounded-[14px] border border-slate-200 shadow-[0_6px_24px_rgba(15,23,42,0.05)] overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#EEF0FF] text-[#5B5BF5] flex items-center justify-center">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h2 className="workspace-heading text-base font-semibold text-slate-900">
                  Document Comments &amp; Discussion ({comments.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Collaborate on this document. Type <span className="font-mono text-slate-700">@</span> to mention a teammate from the directory.
                </p>
              </div>
            </div>
          </div>

          {/* New Top-Level Comment Composer */}
          <div className="px-6 py-4 border-b border-slate-100 bg-[#FAFBFD] space-y-2.5 relative">
            <div className="relative">
              <textarea
                rows={3}
                value={commentText}
                onChange={(e) => {
                  setCommentText(e.target.value);
                  detectMentionQuery(e.target.value, 'root');
                }}
                placeholder="Add a comment or ask a question about this document... Use @ to mention teammates."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#5B5BF5] resize-none"
              />
              {mentionTarget === 'root' && mentionableUsers.length > 0 && (
                <div className="absolute left-0 right-0 sm:right-auto sm:w-80 top-full mt-1 bg-white rounded-xl border border-slate-200 shadow-xl z-30 overflow-hidden">
                  <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Mention teammate
                  </div>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {mentionableUsers.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => insertUserMention(u, 'root')}
                        className="w-full px-3 py-2 text-left hover:bg-[#EEF0FF]/60 flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{u.fullName}</p>
                          <p className="text-[11px] text-slate-500 truncate">{u.department} · {u.email}</p>
                        </div>
                        <span className="text-[10px] text-[#5B5BF5] font-medium shrink-0">@mention</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = commentText.endsWith('@') ? commentText : `${commentText}${commentText && !commentText.endsWith(' ') ? ' ' : ''}@`;
                  setCommentText(next);
                  setMentionTarget('root');
                  setMentionQuery('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <AtSign className="w-3.5 h-3.5 text-[#5B5BF5]" />
                <span>Mention teammate</span>
              </button>
              <button
                type="button"
                disabled={postingComment || !commentText.trim()}
                onClick={() => void handlePostComment(null)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{postingComment ? 'Posting...' : 'Post Comment'}</span>
              </button>
            </div>
          </div>

          {/* Threaded Comments List */}
          <div className="divide-y divide-slate-100">
            {threadedComments.map(({ root, replies }) => {
              const initials = root.authorName
                .trim()
                .split(/\s+/)
                .map((p) => p[0])
                .slice(0, 2)
                .join('')
                .toUpperCase();
              const canDeleteRoot = root.authorUid === user.uid || user.role === 'admin';
              const isReplying = replyingToId === root.id;

              return (
                <div key={root.id} className="px-6 py-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#EEF0FF] text-[#4C4CDE] text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      {initials || '1C'}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-900">{root.authorName}</span>
                          <span className="text-[11px] text-slate-400 capitalize">{root.authorRole}</span>
                          <span className="text-[11px] text-slate-400">·</span>
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {formatDateTime(root.createdAt)}
                          </span>
                          {root.pageLabel && (
                            <span className="px-1.5 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] text-[10px] font-semibold tabular-nums">
                              {root.pageLabel}
                            </span>
                          )}
                          {root.resolved && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
                              Resolved{root.resolvedByName ? ` by ${root.resolvedByName}` : ''}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {!previewMode && (
                            <button
                              type="button"
                              disabled={deletingCommentId === root.id}
                              onClick={() => void handleToggleResolveComment(root)}
                              className={`inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer disabled:opacity-40 ${
                                root.resolved
                                  ? 'text-slate-500 hover:text-[#5B5BF5]'
                                  : 'text-emerald-700 hover:text-emerald-800'
                              }`}
                            >
                              {root.resolved ? (
                                <>
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reopen</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Resolve</span>
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingToId(isReplying ? null : root.id);
                              setReplyText('');
                              setMentionTarget(null);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#5B5BF5] cursor-pointer"
                          >
                            <Reply className="w-3 h-3" />
                            <span>Reply</span>
                          </button>
                          {canDeleteRoot && (
                            <button
                              type="button"
                              disabled={deletingCommentId === root.id}
                              onClick={() => void handleDeleteComment(root.id)}
                              aria-label="Delete comment"
                              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      {root.quoteText && (
                        <blockquote className="border-l-2 border-[#4C4CDE]/45 pl-2.5 py-0.5 text-[11px] italic text-slate-600 bg-slate-50 rounded-r">
                          &ldquo;{root.quoteText}&rdquo;
                        </blockquote>
                      )}
                      <div className="text-xs text-slate-700 leading-relaxed">
                        {renderCommentBody(root)}
                      </div>
                    </div>
                  </div>

                  {/* Nested Replies */}
                  {replies.length > 0 && (
                    <div className="ml-8 pl-4 border-l-2 border-slate-100 space-y-3">
                      {replies.map((rep) => {
                        const repInitials = rep.authorName
                          .trim()
                          .split(/\s+/)
                          .map((p) => p[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase();
                        const canDeleteRep = rep.authorUid === user.uid || user.role === 'admin';
                        return (
                          <div key={rep.id} className="flex items-start gap-2.5">
                            <div className="w-6 h-6 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                              {repInitials || '1C'}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-900">{rep.authorName}</span>
                                  <span className="text-[11px] text-slate-400 tabular-nums">
                                    {formatDateTime(rep.createdAt)}
                                  </span>
                                </div>
                                {canDeleteRep && (
                                  <button
                                    type="button"
                                    disabled={deletingCommentId === rep.id}
                                    onClick={() => void handleDeleteComment(rep.id)}
                                    aria-label="Delete reply"
                                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                              <div className="text-xs text-slate-700 leading-relaxed">
                                {renderCommentBody(rep)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Inline Reply Composer */}
                  {isReplying && (
                    <div className="ml-8 pl-4 border-l-2 border-[#5B5BF5]/30 space-y-2 relative">
                      <div className="relative">
                        <textarea
                          rows={2}
                          value={replyText}
                          onChange={(e) => {
                            setReplyText(e.target.value);
                            detectMentionQuery(e.target.value, 'reply');
                          }}
                          placeholder={`Reply to ${root.authorName}... Use @ to mention teammates.`}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#5B5BF5] resize-none"
                        />
                        {mentionTarget === 'reply' && mentionableUsers.length > 0 && (
                          <div className="absolute left-0 sm:w-80 top-full mt-1 bg-white rounded-xl border border-slate-200 shadow-xl z-30 overflow-hidden">
                            <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto">
                              {mentionableUsers.map((u) => (
                                <button
                                  key={u.uid}
                                  type="button"
                                  onClick={() => insertUserMention(u, 'reply')}
                                  className="w-full px-3 py-2 text-left hover:bg-[#EEF0FF]/60 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                >
                                  <span className="font-medium text-slate-900 truncate">{u.fullName}</span>
                                  <span className="text-[10px] text-slate-500 truncate">{u.department}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingToId(null);
                            setReplyText('');
                            setMentionTarget(null);
                          }}
                          className="px-3 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={postingComment || !replyText.trim()}
                          onClick={() => void handlePostComment(root.id)}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>Reply</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {threadedComments.length === 0 && (
              <div className="px-6 py-10 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-700">No comments on this document yet.</p>
                <p className="text-[11px] text-slate-500">
                  Start a discussion above or <span className="font-medium">@mention</span> a colleague to notify them directly.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : mode === 'doc-preview' ? (
        /* GLEAN DOCUMENT VIEW + SLIDE-IN VERIFICATION SIDEBAR (Video 2) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {realViewerOpen && doc && (
            <RealDocViewer
              document={doc}
              versionOverride={
                viewingVersion
                  ? {
                      versionId: viewingVersion.id,
                      versionNumber: viewingVersion.versionNumber,
                      fileName: viewingVersion.fileName,
                      mimeType: viewingVersion.mimeType,
                      fileSize: viewingVersion.fileSize,
                      content: viewingVersion.content,
                      title: viewingVersion.title,
                    }
                  : null
              }
              previewMode={previewMode}
              sessionVersion={sessionVersion}
              onRequireSignIn={onRequireSignIn}
              onClose={() => setRealViewerOpen(false)}
              onDownload={async () => {
                if (viewingVersion && !previewMode) {
                  await hubApi.downloadDocumentVersion(
                    doc.id,
                    viewingVersion.id,
                    viewingVersion.fileName || doc.fileName || `${doc.title}-v${viewingVersion.versionNumber}.txt`,
                  );
                } else {
                  await Promise.resolve(onDownloadDocument(doc));
                }
                window.setTimeout(() => void refreshActivity(doc.id), 450);
              }}
            />
          )}

          <div className={`${sidebarOpen ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-4`}>
            <div className="bg-[#EEF0FF] border border-[#5B5BF5]/30 rounded-[14px] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2 text-xs text-[#4C4CDE] font-medium min-w-0 flex-1 leading-snug">
                <Sparkles className="w-4 h-4 text-[#5B5BF5] shrink-0 mt-0.5 sm:mt-0" />
                <span>Interactive <strong>{fileMeta.extLabel}</strong> Document Viewer (Rich Reader, Pages, Slides &amp; Tables).</span>
              </div>
              <button
                type="button"
                onClick={() => setRealViewerOpen(true)}
                className="px-3.5 py-1.5 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                Launch Real-Time Viewer
              </button>
            </div>

            {viewingVersion && (
              <div className="rounded-[14px] bg-amber-50 border border-amber-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
                <div className="flex items-start gap-2 min-w-0 flex-1 leading-relaxed">
                  <History className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Viewing historical snapshot <strong>v{viewingVersion.versionNumber}</strong>{' '}
                    (saved {formatDateTime(viewingVersion.publishedAt || viewingVersion.createdAt)} by{' '}
                    <strong>{viewingVersion.changedByName}</strong>).
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setRestoreConfirmVer(viewingVersion)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white font-medium whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3 shrink-0" />
                      <span>Restore this version</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewingVersion(null)}
                    className="px-2.5 py-1 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/50 text-amber-900 font-medium whitespace-nowrap cursor-pointer"
                  >
                    Return to Latest (v{doc.currentVersion})
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white rounded-[14px] border border-slate-200 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#5B5BF5] shrink-0" />
                  <h2 className="text-sm font-semibold text-slate-900">Executive Summary</h2>
                </div>
                <button
                  type="button"
                  onClick={handleAiSummarize}
                  disabled={summarizing}
                  className="px-3 py-1.5 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {summarizing ? 'Generating...' : 'Generate AI Summary'}
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed mt-2.5 whitespace-pre-line">
                {viewingVersion ? viewingVersion.summary || doc.summary : aiSummary || doc.summary}
              </p>
            </div>

            {activeCitation && (() => {
              const activeText = viewingVersion ? viewingVersion.content : doc.content;
              const matchedPassage = findBestCitationPassage(activeText, activeCitation);
              const excerptText = activeCitation.excerpt || matchedPassage?.paragraphText || '';
              return (
                <div
                  className="rounded-[14px] border border-[#2F55FA]/30 bg-[#EEF2FF] px-4 py-3.5 space-y-2 text-xs text-[#1E3A8A]"
                  data-testid="citation-jump-banner"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#2F55FA] text-white">
                        <Quote className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="font-semibold text-[#1E3A8A]">
                          Jumped from AI Citation
                          {activeCitation.citationIndex ? ` [${activeCitation.citationIndex}]` : ''}
                          {activeCitation.query ? ` · “${activeCitation.query}”` : ''}
                        </div>
                        {excerptText && (
                          <p className={`text-[11px] text-[#3730A3] italic ${showFullCitationExcerpt ? 'whitespace-pre-line' : 'line-clamp-2'}`}>
                            “{excerptText}”
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {excerptText.length > 140 && (
                        <button
                          type="button"
                          onClick={() => setShowFullCitationExcerpt((v) => !v)}
                          className="rounded-lg bg-[#2F55FA] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                        >
                          {showFullCitationExcerpt ? 'Collapse Excerpt' : 'Read Full Excerpt'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCitation(null);
                          setShowFullCitationExcerpt(false);
                          onClearCitation?.();
                        }}
                        className="rounded-lg border border-[#2F55FA]/30 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1E3A8A] hover:bg-indigo-50 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            <article className="bg-white rounded-[14px] border border-slate-200 shadow-[0_6px_24px_rgba(15,23,42,0.05)] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-100 text-xs text-slate-500">
                <span className="inline-flex flex-wrap items-center gap-2 font-medium text-slate-700 min-w-0">
                  <DocumentFileIcon doc={doc} className="w-5 h-5 shrink-0" showSourceBadge />
                  <span className="break-words">{viewingVersion?.fileName || doc.fileName || doc.title}</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] shrink-0">
                    {fileMeta.extLabel}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-[#1E9E5A] text-[10px] font-semibold shrink-0">
                    {viewingVersion ? `v${viewingVersion.versionNumber} (Archived)` : `v${doc.currentVersion} Latest`}
                  </span>
                </span>
                <span className="tabular-nums shrink-0">
                  {formatBytes(viewingVersion?.fileSize || doc.fileSize)} · {doc.viewCount} views · {doc.downloadCount} downloads
                </span>
              </div>

              {!realViewerOpen ? (
                <RealDocViewer
                  embedded
                  document={doc}
                  versionOverride={
                    viewingVersion
                      ? {
                          versionId: viewingVersion.id,
                          versionNumber: viewingVersion.versionNumber,
                          fileName: viewingVersion.fileName,
                          mimeType: viewingVersion.mimeType,
                          fileSize: viewingVersion.fileSize,
                          content: viewingVersion.content,
                          title: viewingVersion.title,
                        }
                      : null
                  }
                  previewMode={previewMode}
                  sessionVersion={sessionVersion}
                  onRequireSignIn={onRequireSignIn}
                  onExpandFullscreen={() => setRealViewerOpen(true)}
                  onDownload={async () => {
                    if (viewingVersion && !previewMode) {
                      await hubApi.downloadDocumentVersion(
                        doc.id,
                        viewingVersion.id,
                        viewingVersion.fileName || doc.fileName || `${doc.title}-v${viewingVersion.versionNumber}.txt`,
                      );
                    } else {
                      await Promise.resolve(onDownloadDocument(doc));
                    }
                    window.setTimeout(() => void refreshActivity(doc.id), 450);
                  }}
                />
              ) : (
                <div className="py-16 px-6 text-center space-y-3 bg-slate-50">
                  <p className="text-xs font-medium text-slate-600">
                    Viewing document in Full-Screen Real-Time Viewer.
                  </p>
                  <button
                    type="button"
                    onClick={() => setRealViewerOpen(false)}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Return to Inline Document View
                  </button>
                </div>
              )}
            </article>
          </div>

          {/* RIGHT VERIFICATION SLIDE-IN SIDEBAR PANEL (Video 2 00:18 - 01:05) */}
          {sidebarOpen && (
            <aside className="lg:col-span-4 space-y-4 glean-modal-enter">
              <div className="bg-white rounded-[14px] border border-slate-200 shadow-[0_8px_24px_rgba(15,23,42,0.08)] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <GleanLogoMark className="w-5 h-5" color="#5B5BF5" />
                    <h3 className="workspace-heading text-sm font-semibold text-slate-900">
                      Verification
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(false)}
                    aria-label="Close Verification sidebar"
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Status Indicator Banner */}
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 border ${
                    vStatus === 'verified'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : vStatus === 'deprecated'
                        ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {vStatus === 'verified' ? (
                    <Check className="w-4 h-4 text-[#1E9E5A] shrink-0" />
                  ) : vStatus === 'deprecated' ? (
                    <Minus className="w-4 h-4 text-[#E0483E] shrink-0" />
                  ) : (
                    <HelpCircle className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {vStatus === 'verified'
                        ? `Verified until ${formatShortDate(doc.verifiedUntil)}`
                        : vStatus === 'deprecated'
                          ? 'Deprecated document'
                          : 'Never verified before'}
                    </p>
                    {vStatus === 'verified' && doc.verifiedByName && (
                      <p className="text-[11px] opacity-80">Verified by {doc.verifiedByName}</p>
                    )}
                  </div>
                </div>

                {/* Verify / Deprecate Controls (Admin only) */}
                {canVerify && (
                  <>
                    <div className="space-y-3 pt-1">
                      <p className="text-xs font-medium text-slate-700">
                        Can others trust this content?
                      </p>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => {
                            setVerifyChoice('verify');
                            void handleSaveVerification('verify');
                          }}
                          className={`py-2 px-3 rounded-lg font-medium border flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors ${
                            verifyChoice === 'verify'
                              ? 'bg-[#1E9E5A] hover:bg-[#18854B] border-[#1E9E5A] text-white shadow-2xs'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800'
                          }`}
                        >
                          {actionBusy && verifyChoice === 'verify' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {actionBusy && verifyChoice === 'verify' ? 'Verifying...' : 'Yes, verify'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => {
                            setVerifyChoice('deprecate');
                            void handleSaveVerification('deprecate');
                          }}
                          className={`py-2 px-3 rounded-lg font-medium border flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors ${
                            verifyChoice === 'deprecate'
                              ? 'bg-[#E0483E] hover:bg-[#C93B32] border-[#E0483E] text-white shadow-2xs'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-red-50 hover:border-red-300 hover:text-red-800'
                          }`}
                        >
                          {actionBusy && verifyChoice === 'deprecate' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Minus className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {actionBusy && verifyChoice === 'deprecate'
                              ? 'Deprecating...'
                              : 'No, deprecate'}
                          </span>
                        </button>
                      </div>

                      <div className="space-y-1 text-xs">
                        <label
                          htmlFor="verify-reminder-select"
                          className="block text-[11px] font-medium text-slate-500"
                        >
                          Send verification reminder
                        </label>
                        <select
                          id="verify-reminder-select"
                          value={reminderPeriod}
                          onChange={(e) => setReminderPeriod(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
                        >
                          <option value="1 week">In 1 week</option>
                          <option value="2 weeks">In 2 weeks</option>
                          <option value="1 month">In 1 month</option>
                          <option value="3 months">In 3 months</option>
                          <option value="6 months">In 6 months</option>
                          <option value="1 year">In 1 year</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleSaveVerification()}
                        className="w-full py-2 px-4 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        {actionBusy
                          ? 'Saving...'
                          : verifyChoice === 'verify'
                            ? 'Save and verify'
                            : 'Save as deprecated'}
                      </button>
                    </div>

                    {/* Request Verification Dropdown */}
                    <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                      <p className="font-semibold text-slate-700">Request verification</p>
                      <div className="flex items-center gap-2">
                        <select
                          value={requestReason}
                          onChange={(e) => setRequestReason(e.target.value)}
                          aria-label="Verification request reason"
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700"
                        >
                          <option value="Popular document">Popular document</option>
                          <option value="Incomplete">Incomplete</option>
                          <option value="Incorrect or Outdated">Incorrect or Outdated</option>
                          <option value="Duplicate">Duplicate</option>
                        </select>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleSaveVerification('request')}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-medium text-slate-700 cursor-pointer"
                        >
                          Request
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {/* Collections Collapsible List */}
                <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setCollectionsOpen((c) => !c)}
                    className="w-full flex items-center justify-between font-semibold text-slate-700 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[#5B5BF5]" />
                      <span>Collections ({containingCollections.length})</span>
                    </span>
                    {collectionsOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                  {collectionsOpen && (
                    <div className="space-y-1.5">
                      {containingCollections.map((col) => (
                        <div
                          key={col.id}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#FAFBFD] border border-slate-100"
                        >
                          <span>{col.emoji}</span>
                          <span className="font-medium text-slate-800 truncate">{col.name}</span>
                        </div>
                      ))}
                      {containingCollections.length === 0 && (
                        <p className="text-[11px] text-slate-400">
                          Not yet added to any Collection.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Views Metrics */}
                <div className="pt-3 border-t border-slate-100 space-y-1.5 text-xs">
                  <p className="font-semibold text-slate-700 flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-[#5B5BF5]" />
                    <span>Views</span>
                  </p>
                  <p className="text-slate-600 tabular-nums">
                    {Math.max(4, Math.round((doc.viewCount || 12) * 0.35))} viewers in the past week
                  </p>
                  <p className="text-slate-500 tabular-nums">
                    {doc.viewCount || 12} viewers in the past month
                  </p>
                </div>

                {/* Hide sticky tab toggle (Admin only) */}
                {canVerify && (
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600">Hide sticky tab everywhere it appears</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(doc.hideStickyTab)}
                      onClick={() => handleSaveVerification('toggle_sticky')}
                      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                        doc.hideStickyTab ? 'bg-[#5B5BF5]' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transform transition-transform ${
                          doc.hideStickyTab ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>

              {/* Collapsible Structured Governance Metadata Card */}
              <div className="bg-white rounded-[14px] border border-slate-200 p-4 text-xs space-y-3">
                <button
                  type="button"
                  onClick={() => setMetadataOpen((m) => !m)}
                  className="w-full flex items-center justify-between font-semibold text-slate-800 cursor-pointer"
                >
                  <span>Structured Governance Metadata</span>
                  {metadataOpen ? (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  )}
                </button>
                {metadataOpen && (
                  <dl className="divide-y divide-slate-100">
                    <div className="py-1.5 flex justify-between gap-3">
                      <dt className="text-slate-500 shrink-0">Category</dt>
                      <dd className="text-slate-900 font-medium text-right min-w-0 break-words">{categoryName}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-3">
                      <dt className="text-slate-500 shrink-0">Service Line</dt>
                      <dd className="text-slate-900 text-right min-w-0 break-words">{doc.serviceLine || '—'}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-3">
                      <dt className="text-slate-500 shrink-0">Country</dt>
                      <dd className="text-slate-900 text-right min-w-0 break-words">{doc.country}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-3">
                      <dt className="text-slate-500 shrink-0">Owner</dt>
                      <dd className="text-slate-900 text-right min-w-0 break-words">{doc.ownerName || 'Unassigned'}</dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-3">
                      <dt className="text-slate-500 shrink-0">Approver</dt>
                      <dd className="text-slate-900 text-right min-w-0 break-words">
                        {doc.approverName || 'Content Approver'}
                      </dd>
                    </div>
                    <div className="py-1.5 flex justify-between gap-3">
                      <dt className="text-slate-500 shrink-0">Next Review</dt>
                      <dd className="text-slate-900 text-right tabular-nums shrink-0">
                        {formatShortDate(doc.nextReviewDate)}
                      </dd>
                    </div>
                    {masterDoc && (
                      <div className="py-1.5 flex justify-between gap-3">
                        <dt className="text-slate-500 shrink-0">Global Master</dt>
                        <dd className="text-right min-w-0 break-words">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(masterDoc.id, 'doc-preview')}
                            className="text-[#4C4CDE] underline text-right cursor-pointer"
                          >
                            {masterDoc.title}
                          </button>
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </div>

              {localizedChildren.length > 0 && (
                <div className="bg-white rounded-[14px] border border-slate-200 p-4 space-y-2 text-xs">
                  <h3 className="font-semibold text-slate-900">
                    Linked Country Localizations ({localizedChildren.length})
                  </h3>
                  {localizedChildren.map((child) => (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => onOpenDocument(child.id, 'doc-preview')}
                      className="w-full py-1.5 flex items-center justify-between text-left hover:opacity-75 cursor-pointer"
                    >
                      <span className="font-medium text-[#4C4CDE] truncate">
                        {child.country} · v{child.currentVersion}
                      </span>
                      <StatusIndicator status={child.status} />
                    </button>
                  ))}
                </div>
              )}

              {related.length > 0 && (
                <div className="bg-white rounded-[14px] border border-slate-200 p-4 space-y-2.5 text-xs">
                  <h3 className="font-semibold text-slate-900">Related Knowledge</h3>
                  {related.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onOpenDocument(r.id, 'doc-preview')}
                      className="w-full text-left py-1.5 flex items-center gap-2 hover:text-[#4C4CDE] cursor-pointer"
                    >
                      <DocumentFileIcon doc={r} className="w-4 h-4 shrink-0" />
                      <span className="truncate font-medium">{r.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>
      ) : (
        /* DOCUMENT DETAILS, VERSION CONTROL & GOVERNANCE */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white rounded-2xl border border-black/10 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-medium text-black">Metadata &amp; Controlled Versioning</h2>
              {isPublished && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <Lock className="w-3.5 h-3.5" />
                  Official Version Locked
                </span>
              )}
            </div>

            {isPublished && (
              <div className="p-3.5 rounded-xl bg-[#f8f6f5] border border-black/10 text-xs text-neutral-700 leading-relaxed">
                <strong className="text-black">Published Content Protection:</strong> Official
                published assets cannot be overwritten silently. Any content edit must be saved as{' '}
                <strong>Draft v{doc.currentVersion + 1}</strong> and pass Review → Approve →
                Publish.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-neutral-700 mb-1.5">Asset Name</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                />
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">Subcategory</label>
                <input
                  type="text"
                  value={editSubcategory}
                  onChange={(e) => setEditSubcategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                />
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">Service Line</label>
                <select
                  value={editServiceLine}
                  onChange={(e) => setEditServiceLine(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                >
                  <option value="">None</option>
                  {SERVICE_LINES.map((sl) => (
                    <option key={sl} value={sl}>
                      {sl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">Industry</label>
                <select
                  value={editIndustry}
                  onChange={(e) => setEditIndustry(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                >
                  {INDUSTRIES.map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">Country / Region</label>
                <select
                  value={editCountry}
                  onChange={(e) => setEditCountry(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                >
                  {ALL_COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">Deal Stage</label>
                <select
                  value={editDealStage}
                  onChange={(e) => setEditDealStage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                >
                  {DEAL_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">Accountable Owner</label>
                <input
                  type="text"
                  value={editOwnerName}
                  onChange={(e) => setEditOwnerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                />
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">Assigned Reviewer</label>
                <input
                  type="text"
                  value={editReviewerName}
                  onChange={(e) => setEditReviewerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                />
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">Accountable Approver</label>
                <input
                  type="text"
                  value={editApproverName}
                  onChange={(e) => setEditApproverName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                />
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">
                  Next Quarterly Review
                </label>
                <input
                  type="date"
                  value={editReviewDate}
                  onChange={(e) => setEditReviewDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                />
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1.5">
                  Visibility &amp; Access Level
                </label>
                <select
                  value={editAccess}
                  onChange={(e) => setEditAccess(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                >
                  <option value="public">Public to organization</option>
                  <option value="department">Restricted to specific teams</option>
                  <option value="private">Private to owner &amp; admins</option>
                  {editAccess === 'restricted' && (
                    <option value="restricted">Confidential (Legacy)</option>
                  )}
                </select>
              </div>
              {editAccess === 'department' && (
                <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <p className="font-medium text-slate-800">
                    Allowed Teams (only members of selected teams and admins can view):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {ORG_TEAMS.map((team) => {
                      const checked = editAllowedDepartments.includes(team);
                      return (
                        <label
                          key={team}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                            checked
                              ? 'bg-[#EEF0FF] border-[#5B5BF5] text-[#4C4CDE] font-medium'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setEditAllowedDepartments((prev) =>
                                e.target.checked
                                  ? Array.from(new Set([...prev, team]))
                                  : prev.filter((t) => t !== team),
                              );
                            }}
                            className="rounded border-slate-300 text-[#5B5BF5]"
                          />
                          <span>{team}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block font-medium text-neutral-700 mb-1.5">
                  Version Change Note
                </label>
                <input
                  type="text"
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder="Describe updates for reviewers & approvers..."
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-neutral-700 mb-1.5">Document Body</label>
                <textarea
                  rows={7}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-black font-sans"
                />
              </div>
            </div>

            {canEdit && (
              <div className="pt-2 flex flex-wrap items-center gap-2">
                {!isPublished && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleSaveDetails(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-black/15 bg-white text-xs font-medium text-black hover:bg-[#f4f2f1] cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Draft Metadata</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleSaveDetails(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5B5BF5] text-white text-xs font-medium hover:bg-[#4C4CDE] cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>
                    {isPublished
                      ? `Create Draft v${doc.currentVersion + 1} for Re-Approval`
                      : `Save as Version v${doc.currentVersion + 1}`}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white rounded-2xl border border-black/10 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-black" />
                  <h3 className="text-sm font-medium text-black">Formal Approval Workflow</h3>
                </div>
                <StatusIndicator status={doc.status} />
              </div>

              {(canApproveGov || (canEdit && (doc.status === 'draft' || doc.status === 'rejected'))) && (
                <>
                  <textarea
                    rows={2}
                    value={govComment}
                    onChange={(e) => setGovComment(e.target.value)}
                    placeholder="Add submission note or approver rationale..."
                    className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black"
                  />

                  <div className="flex flex-wrap gap-2">
                    {(doc.status === 'draft' || doc.status === 'rejected') && canEdit && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleGovernance('submitted')}
                        className="px-3.5 py-2 rounded-lg bg-black text-white text-xs font-medium cursor-pointer"
                      >
                        Submit for Review
                      </button>
                    )}
                    {doc.status === 'in_review' && canApproveGov && (
                      <>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleGovernance('approved')}
                          className="px-3.5 py-2 rounded-lg bg-black text-white text-xs font-medium cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleGovernance('changes_requested')}
                          className="px-3.5 py-2 rounded-lg border border-black/15 text-xs font-medium text-black cursor-pointer"
                        >
                          Request Changes
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleGovernance('rejected')}
                          className="px-3.5 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 cursor-pointer"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {doc.status === 'approved' && canApproveGov && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleGovernance('published')}
                        className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                      >
                        Publish as Single Official Version &amp; Notify
                      </button>
                    )}
                    {doc.status === 'published' && canApproveGov && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleGovernance('archived')}
                        className="px-3.5 py-2 rounded-lg border border-black/15 text-xs font-medium text-neutral-700 cursor-pointer"
                      >
                        Retire &amp; Archive
                      </button>
                    )}
                  </div>
                </>
              )}

              <p className="text-[11px] text-neutral-500 leading-relaxed">
                {!canApproveGov
                  ? 'Approval, rejection, and publication decisions are restricted to Admins. You can edit metadata and submit drafts for review.'
                  : doc.status === 'in_review'
                    ? 'Currently counted in the top-bar Approvals queue. Approving, requesting changes, or rejecting updates the queue count immediately.'
                    : doc.status === 'approved'
                      ? 'Approved and removed from the In Review queue. Ready for final official publication.'
                      : doc.status === 'rejected'
                        ? 'Rejected — needs revision before resubmitting to the In Review queue.'
                        : doc.status === 'draft'
                          ? 'Draft — submit for review when ready to enter the Approvals queue.'
                          : 'Official published asset.'}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-black/10 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-black" />
                  <h3 className="text-sm font-medium text-black">
                    Version History ({sortedVersions.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSubTab('versions');
                    onSwitchMode('doc-preview');
                  }}
                  className="text-[11px] font-medium text-[#4C4CDE] hover:underline cursor-pointer"
                >
                  Open full history →
                </button>
              </div>
              <div className="divide-y divide-black/5">
                {sortedVersions.map((v, idx) => {
                  const isLatest = v.versionNumber === doc.currentVersion || idx === 0;
                  return (
                    <div key={v.id} className="py-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-identia font-medium text-black">
                            v{v.versionNumber}
                          </span>
                          {isLatest && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 text-[#1E9E5A] border border-emerald-200 text-[9px] font-semibold">
                              Latest
                            </span>
                          )}
                        </div>
                        <StatusIndicator status={v.status} />
                      </div>
                      <p className="text-neutral-700">{v.changeNote}</p>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <p className="text-[11px] text-neutral-500">
                          {v.changedByName} · {formatShortDate(v.publishedAt || v.createdAt)}
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setViewingVersion(isLatest ? null : v);
                              setActiveSubTab('content');
                              setRealViewerOpen(true);
                              onSwitchMode('doc-preview');
                            }}
                            className="text-[11px] font-medium text-[#4C4CDE] hover:underline cursor-pointer"
                          >
                            View
                          </button>
                          {!isLatest && canEdit && (
                            <button
                              type="button"
                              onClick={() => setRestoreConfirmVer(v)}
                              className="text-[11px] font-medium text-slate-600 hover:text-black hover:underline cursor-pointer"
                            >
                              Restore
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {sortedVersions.length === 0 && (
                  <p className="text-xs text-neutral-500">No recorded version snapshots yet.</p>
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-black/10 p-5 space-y-3">
              <h3 className="text-sm font-medium text-black">
                Approval Audit Log ({approvals.length})
              </h3>
              <div className="divide-y divide-black/5">
                {approvals.map((a) => (
                  <div key={a.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-black capitalize">
                        {a.action.replace('_', ' ')}
                      </span>
                      <span className="text-[11px] text-neutral-400 tabular-nums shrink-0">
                        {formatDateTime(a.createdAt)}
                      </span>
                    </div>
                    <p className="text-neutral-600 mt-1 leading-relaxed">{a.comment}</p>
                  </div>
                ))}
                {approvals.length === 0 && (
                  <p className="text-xs text-neutral-500">No approval events logged yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating 3-Button Vertical Glean Mini-Toolbar (Video 2 00:15) */}
      {mode === 'doc-preview' && !doc.hideStickyTab && (
        <div
          aria-label="Quick verification floating toolbar"
          className="hidden xl:flex fixed right-4 top-1/2 -translate-y-1/2 z-30 flex-col items-center gap-2 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-full p-1.5 shadow-[0_8px_24px_rgba(15,23,42,0.14)]"
        >
          <button
            type="button"
            onClick={() => setSidebarOpen((s) => !s)}
            title="Toggle Verification panel"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              sidebarOpen ? 'bg-[#EEF0FF]' : 'hover:bg-slate-100'
            }`}
          >
            <GleanLogoMark className="w-5 h-5" color="#5B5BF5" />
          </button>
          <button
            type="button"
            onClick={() => handleSaveVerification('verify')}
            title="Quick verify"
            className="w-8 h-8 rounded-full bg-[#1E9E5A] hover:bg-emerald-700 text-white flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
          </button>
          <button
            type="button"
            onClick={() => handleSaveVerification('deprecate')}
            title="Quick deprecate"
            className="w-8 h-8 rounded-full bg-white border border-red-200 text-[#E0483E] hover:bg-red-50 flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      )}

      {/* RESTORE VERSION CONFIRMATION MODAL */}
      <GleanStarfieldModal
        open={Boolean(restoreConfirmVer)}
        onClose={() => setRestoreConfirmVer(null)}
        maxWidthClass="max-w-[440px]"
      >
        {restoreConfirmVer && (
          <div className="p-6 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EEF0FF] text-[#5B5BF5] flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="workspace-heading text-base font-semibold text-slate-900">
                    Restore Version v{restoreConfirmVer.versionNumber}?
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Saved {formatDateTime(restoreConfirmVer.publishedAt || restoreConfirmVer.createdAt)} by{' '}
                    {restoreConfirmVer.changedByName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRestoreConfirmVer(null)}
                aria-label="Close restore confirmation"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-slate-600 leading-relaxed">
              This will create a new version <strong>v{doc.currentVersion + 1}</strong> containing the content
              from <strong>v{restoreConfirmVer.versionNumber}</strong> without deleting any existing history.
            </p>

            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
              <strong className="text-slate-800">Change note:</strong>{' '}
              {restoreConfirmVer.changeNote || 'Historical revision snapshot'}
            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreConfirmVer(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => handleRestoreVersion(restoreConfirmVer)}
                className="px-4 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white font-semibold disabled:opacity-50 cursor-pointer"
              >
                {actionBusy ? 'Restoring...' : `Restore as v${doc.currentVersion + 1}`}
              </button>
            </div>
          </div>
        )}
      </GleanStarfieldModal>
    </div>
  );
};
