import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileUp,
  FolderOpen,
  Layers,
  MessageSquarePlus,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  X,
} from 'lucide-react';
import { hubApi, type HubDeckDraftRecord } from '../api';
import type {
  HubCollection,
  HubConnector,
  HubDealKit,
  HubDocument,
  HubScreen,
  HubUser,
} from '../types';
import {
  ConfluenceLogo,
  DocumentFileIcon,
  FigmaLogo,
  GmailLogo,
  GoogleCalendarLogo,
  GoogleDriveLogo,
  JiraLogo,
  SharePointLogo,
  SlackLogo,
  formatRelativeAge,
  getDocumentFileTypeDisplay,
  getSourceMeta,
} from '../sourceMeta';
import { VerificationBadge } from '../components/GleanBrand';
import { StalenessBadge } from '../components/StalenessBadge';
import { DealKitsPanel } from '../components/DealKitsPanel';
import {
  compareByReviewUrgency,
  getLiveVerificationTasksCount,
  getReviewStalenessStatus,
} from '../../utils/knowledgeEngine';
import { hasPermission } from '../../utils/rbac';
import { useRevealOnScroll } from '../lib/useScrollDepth';

interface HomeDashboardProps {
  user: HubUser;
  documents: HubDocument[];
  collections: HubCollection[];
  dealKits?: HubDealKit[];
  connectors: HubConnector[];
  pendingApprovalsCount: number;
  previewMode: boolean;
  onDealKitsChange?: (next: HubDealKit[]) => void;
  onDownloadDocument?: (doc: HubDocument) => void;
  onShowToast?: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn?: () => void;
  onNavigate: (
    screen: HubScreen,
    assistantView?: 'chat' | 'prompts' | 'apps' | 'app-studio',
  ) => void;
  onOpenDocument: (docId: number, mode?: 'doc-preview' | 'doc-details') => void;
  onSummarizeDocument: (doc: HubDocument) => void;
  onQuickSearch: (query: string, sourceApp?: string) => void;
  onQuickChat: (query: string) => void;
  onViewOverdueReviews?: () => void;
  onOpenDeckCompiler?: (seedQuery?: string) => void;
}

const APP_SHORTCUT_ROW: Array<{
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'gmail', label: 'Gmail', icon: GmailLogo },
  { key: 'google_drive', label: 'Drive', icon: GoogleDriveLogo },
  { key: 'slack', label: 'Slack', icon: SlackLogo },
  { key: 'jira', label: 'Jira', icon: JiraLogo },
  { key: 'confluence', label: 'Confluence', icon: ConfluenceLogo },
  { key: 'sharepoint', label: 'SharePoint', icon: SharePointLogo },
  { key: 'figma', label: 'Figma', icon: FigmaLogo },
];

const INITIAL_RECENT_SEARCHES = [
  'Company quarterly goals',
  '1CloudHub AI/ML pitch deck',
  'Singapore localization guidelines',
];

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  user,
  documents,
  collections,
  dealKits = [],
  connectors,
  pendingApprovalsCount,
  previewMode,
  onDealKitsChange,
  onDownloadDocument,
  onShowToast,
  onRequireSignIn,
  onNavigate,
  onOpenDocument,
  onSummarizeDocument,
  onQuickSearch,
  onQuickChat,
  onViewOverdueReviews,
  onOpenDeckCompiler,
}) => {
  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [feedTab, setFeedTab] = useState<'suggested' | 'recent'>('suggested');
  const [appFilter, setAppFilter] = useState<string>('all');
  const [recentSearches, setRecentSearches] = useState<string[]>(INITIAL_RECENT_SEARCHES);
  const [joinedMeeting, setJoinedMeeting] = useState(false);
  const [recentDrafts, setRecentDrafts] = useState<HubDeckDraftRecord[]>([]);
  const pulseReveal = useRevealOnScroll<HTMLElement>(0);
  const feedReveal = useRevealOnScroll<HTMLDivElement>(60);
  const [bookmarkCount, setBookmarkCount] = useState<number>(0);
  const inputWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (previewMode) return;
    let active = true;
    Promise.all([
      hubApi.getDeckDrafts().catch(() => ({ drafts: [] })),
      hubApi.getSlideBookmarks().catch(() => ({ bookmarkedIds: [] })),
    ]).then(([draftRes, bmRes]) => {
      if (!active) return;
      setRecentDrafts(draftRes.drafts.slice(0, 3));
      setBookmarkCount(bmRes.bookmarkedIds.length);
    });
    return () => {
      active = false;
    };
  }, [previewMode, user.uid]);

  const canUpload = hasPermission(user.role, 'upload_documents');
  const canManageSettings = hasPermission(user.role, 'manage_settings');
  const canVerify = hasPermission(user.role, 'verify_content');
  const canApproveGov = hasPermission(user.role, 'approve_governance');
  const canEditOrApprove = hasPermission(user.role, 'edit_documents') || canApproveGov;

  const greeting = (() => {
    const hr = new Date().getHours();
    if (hr < 12) return 'Good morning';
    if (hr < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  const liveMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const scoped =
      appFilter === 'all' ? documents : documents.filter((d) => d.sourceApp === appFilter);
    if (!q) {
      return [...scoped]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 5);
    }
    return scoped
      .filter((d) =>
        `${d.title} ${d.fileName} ${d.summary} ${d.subcategory} ${d.country} ${d.serviceLine}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 6);
  }, [query, appFilter, documents]);

  const feedDocs = useMemo(() => {
    const scoped =
      appFilter === 'all'
        ? documents
        : documents.filter(
            (d) =>
              d.sourceApp === appFilter ||
              (appFilter === 'knowledge_library' && (d.sourceApp === 'Upload' || !d.sourceApp)),
          );
    if (feedTab === 'suggested') {
      return [...scoped]
        .sort((a, b) => {
          const aBoost = a.tags?.includes('demo-upload') ? 500 : 0;
          const bBoost = b.tags?.includes('demo-upload') ? 500 : 0;
          return ((b.viewCount ?? 0) + bBoost) - ((a.viewCount ?? 0) + aBoost);
        })
        .slice(0, 10);
    }
    return [...scoped]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 10);
  }, [documents, feedTab, appFilter]);

  const unverifiedTasksCount = useMemo(
    () => getLiveVerificationTasksCount(documents),
    [documents],
  );

  const stalenessSummary = useMemo(() => {
    const now = new Date();
    const overdue: HubDocument[] = [];
    const dueSoon: HubDocument[] = [];
    for (const d of documents) {
      const st = getReviewStalenessStatus(d.nextReviewDate, now, 21, d.status);
      if (st.state === 'overdue') overdue.push(d);
      else if (st.state === 'due_soon') dueSoon.push(d);
    }
    overdue.sort((a, b) => compareByReviewUrgency(a, b, now));
    dueSoon.sort((a, b) => compareByReviewUrgency(a, b, now));
    return {
      overdue,
      dueSoon,
      urgentTop: [...overdue, ...dueSoon].slice(0, 3),
    };
  }, [documents]);

  const goalsDoc = useMemo(
    () => documents.find((d) => d.title.toLowerCase().includes('quarterly goals')) ?? documents[0],
    [documents],
  );

  const masterDeckDoc = useMemo(
    () => documents.find((d) => d.title.toLowerCase().includes('master company')) ?? documents[1],
    [documents],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    setDropdownOpen(false);
    if (trimmed) {
      setRecentSearches((prev) => [trimmed, ...prev.filter((r) => r !== trimmed)].slice(0, 4));
    }
    onQuickSearch(trimmed, appFilter);
  };

  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="min-h-full bg-white">
      <div className="max-w-[1260px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-8">
        {/* CENTERED HERO SEARCH SECTION (Replicates Video 1 & Attached Search Bar Aesthetic) */}
        <section className="max-w-[780px] mx-auto pt-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="workspace-heading text-2xl sm:text-[26px] font-semibold text-slate-900 tracking-tight">
                {greeting}, {user.fullName.split(' ')[0]}
              </h1>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                One source of truth across {connectors.length} connected apps and{' '}
                {documents.length} workspace documents
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('assistant', 'chat')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200/90 atlas-btn-secondary hover:bg-[#EEF0FF] hover:border-[#5B5BF5]/40 text-xs font-medium text-slate-700 hover:text-[#4C4CDE] whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />
                <span>Ask Assistant</span>
              </button>
              {canUpload && (
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium shadow-xs whitespace-nowrap transition-colors cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5 shrink-0" />
                  <span>Upload</span>
                </button>
              )}
            </div>
          </div>

          {/* Floating Aurora Rim + Pill Search Bar */}
          <div ref={inputWrapperRef} className="relative">
            <div
              className="rounded-[24px] p-[6px] shadow-[0_14px_40px_-10px_rgba(91,91,245,0.28)]"
              style={{
                background:
                  'linear-gradient(125deg, #4B55F5 0%, #7C73F7 38%, #C074C8 72%, #F2A679 100%)',
              }}
            >
              <form
                onSubmit={handleSubmit}
                className="w-full min-w-0 bg-white rounded-[18px] px-3 sm:px-4 py-2.5 sm:py-3 flex items-center gap-2.5"
              >
                <div className="relative flex-1 min-w-0 flex items-center gap-2 rounded-full bg-[#F3F4F6] focus-within:bg-white border border-transparent focus-within:border-[#5B5BF5] atlas-input-shell px-3 sm:px-4 py-2 transition-all">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={query}
                    onFocus={() => setDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setDropdownOpen(false), 160)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && e.shiftKey && query.trim()) {
                        e.preventDefault();
                        setDropdownOpen(false);
                        onQuickChat(query.trim());
                      }
                    }}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setDropdownOpen(true);
                    }}
                    placeholder="Search for anything at 1CloudHub"
                    aria-label="Home search input"
                    className="flex-1 min-w-0 bg-transparent text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear query"
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-full bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Search
                  </button>
                </div>
              </form>
            </div>

            {/* Instant Search Autocomplete Dropdown (Video 1 & Spec) */}
            {dropdownOpen && (
              <div className="absolute left-1 right-1 mt-2 atlas-glass-overlay rounded-2xl border border-slate-200/80 overflow-hidden z-30 glean-modal-enter">
                {recentSearches.length > 0 && !query.trim() && (
                  <div className="py-1.5 border-b border-slate-100">
                    {recentSearches.map((item) => (
                      <div
                        key={item}
                        className="px-4 py-1.5 hover:bg-[#F5F6FA] flex items-center justify-between gap-2 text-xs text-slate-700"
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setDropdownOpen(false);
                            onQuickSearch(item, appFilter);
                          }}
                          className="flex items-center gap-2.5 flex-1 text-left cursor-pointer truncate"
                        >
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{item}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="divide-y divide-slate-100">
                  {liveMatches.map((doc) => {
                    const src = getSourceMeta(doc.sourceApp);
                    const fileDisplay = getDocumentFileTypeDisplay(doc);
                    return (
                      <div
                        key={doc.id}
                        className="px-4 py-2.5 hover:bg-[#F5F6FA] flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setDropdownOpen(false);
                            onOpenDocument(doc.id, 'doc-preview');
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <DocumentFileIcon doc={doc} className="w-5 h-5" showSourceBadge />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-[#4C4CDE] truncate">
                                {doc.title}
                              </span>
                              <VerificationBadge
                                status={doc.verificationStatus}
                                verifiedByName={doc.verifiedByName}
                                verifiedUntil={doc.verifiedUntil}
                              />
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">
                              {fileDisplay.label} · {src.shortLabel} · {doc.ownerName} ·{' '}
                              {formatRelativeAge(doc.updatedAt)}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setDropdownOpen(false);
                            onSummarizeDocument(doc);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-[#5B5BF5] hover:bg-[#EEF0FF] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          + Summarize
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="px-4 py-2 bg-[#F8F9FA] border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span>Press Enter to search · Shift + Enter for Assistant</span>
                  <span className="inline-flex items-center gap-1.5">
                    <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">
                      ⌘J
                    </kbd>
                    <span>Search from any page</span>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Horizontal Row of Connected App Square Rounded Icons (Matches Video 1 00:08) */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {APP_SHORTCUT_ROW.map((app) => {
              const Icon = app.icon;
              const active = appFilter === app.key;
              return (
                <button
                  key={app.key}
                  type="button"
                  onClick={() => setAppFilter((prev) => (prev === app.key ? 'all' : app.key))}
                  title={`Filter by ${app.label}`}
                  className={`flex flex-col items-center gap-1.5 px-3 py-2 rounded-xl border atlas-card-lift cursor-pointer ${
                    active
                      ? 'bg-[#EEF0FF] border-[#5B5BF5]/50'
                      : 'bg-white border-slate-200/80 hover:border-slate-300'
                  }`}
                >
                  <span className="w-7 h-7 rounded-lg atlas-icon-well flex items-center justify-center">
                    <Icon className="w-4.5 h-4.5" />
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      active ? 'text-[#4C4CDE]' : 'text-slate-600'
                    }`}
                  >
                    {app.label}
                  </span>
                </button>
              );
            })}

            {canManageSettings && (
              <button
                type="button"
                onClick={() => onNavigate('connectors')}
                title="Connect more enterprise sources"
                className="flex flex-col items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-300 bg-white hover:border-[#5B5BF5] hover:bg-[#EEF0FF]/40 transition-all cursor-pointer"
              >
                <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
                  <Plus className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-medium text-slate-600">Connect</span>
              </button>
            )}
          </div>
        </section>

        {/* ROLE-AWARE WORKSPACE PULSE STRIP */}
        <section
          ref={pulseReveal.ref}
          {...pulseReveal.revealProps}
          data-testid="home-role-pulse"
          className="grid grid-cols-1 md:grid-cols-3 gap-3.5 atlas-reveal"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col justify-between gap-2.5 atlas-card-lift">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <FolderOpen className="w-4 h-4 text-[#4C4CDE]" />
                {user.role === 'admin' ? 'Governance Attention' : 'Saved Deck Drafts'}
              </span>
              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                {user.role === 'admin'
                  ? `${pendingApprovalsCount} pending`
                  : `${recentDrafts.length} recent`}
              </span>
            </div>
            {user.role === 'admin' ? (
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-600 tabular-nums">
                  {pendingApprovalsCount} waiting approval · {stalenessSummary.overdue.length} overdue review
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('approvals')}
                  className="text-[#4C4CDE] font-semibold hover:underline whitespace-nowrap cursor-pointer"
                >
                  Open Queue
                </button>
              </div>
            ) : recentDrafts.length > 0 ? (
              <div className="space-y-1">
                {recentDrafts.slice(0, 2).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onOpenDeckCompiler?.(d.requestText || d.name)}
                    className="w-full text-left flex items-center justify-between gap-2 text-xs text-slate-700 hover:text-[#4C4CDE] cursor-pointer"
                  >
                    <span className="truncate font-medium">{d.name}</span>
                    <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                      {d.slides.length} slides
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Save drafts or team templates from Assemble Deck to reopen them in one click.
              </p>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col justify-between gap-2.5 atlas-card-lift">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Bookmark className="w-4 h-4 text-amber-600" />
                {user.role === 'delivery' ? 'Verified Playbooks' : 'Slide Bookmarks'}
              </span>
              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                {user.role === 'delivery'
                  ? `${documents.filter((d) => d.verificationStatus === 'verified').length} ready`
                  : `${bookmarkCount} saved`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-600">
                {user.role === 'delivery'
                  ? 'Access approved architecture & handover assets.'
                  : 'Reuse top customer stories and pitch slides.'}
              </span>
              <button
                type="button"
                onClick={() =>
                  user.role === 'delivery'
                    ? onNavigate('library')
                    : onOpenDeckCompiler?.()
                }
                className="text-[#4C4CDE] font-semibold hover:underline whitespace-nowrap cursor-pointer"
              >
                {user.role === 'delivery' ? 'Browse' : 'Assemble'}
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col justify-between gap-2.5 atlas-card-lift">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Layers className="w-4 h-4 text-emerald-600" />
                {user.role === 'admin' ? 'Content Gap Insights' : 'Quick Deck Builder'}
              </span>
              <span className="text-[11px] font-medium text-emerald-700">
                {user.role === 'admin' ? 'CSV Ready' : 'Verbatim PPTX'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-600">
                {user.role === 'admin'
                  ? 'Review top reused slides and unmet deck requests.'
                  : 'Combine verified slides from multiple decks.'}
              </span>
              <button
                type="button"
                onClick={() =>
                  user.role === 'admin'
                    ? onNavigate('analytics')
                    : onOpenDeckCompiler?.()
                }
                className="inline-flex items-center gap-1 text-[#4C4CDE] font-semibold hover:underline whitespace-nowrap cursor-pointer"
              >
                <span>{user.role === 'admin' ? 'Insights' : 'Start'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </section>

        {/* SAVED DEAL KITS SHORTCUTS FOR SALES, PRESALES & DELIVERY */}
        <DealKitsPanel
          user={user}
          documents={documents}
          dealKits={dealKits}
          previewMode={previewMode}
          onDealKitsChange={(next) => onDealKitsChange?.(next)}
          onOpenDocument={onOpenDocument}
          onDownloadDocument={onDownloadDocument}
          onShowToast={onShowToast}
          onRequireSignIn={onRequireSignIn}
          onAssembleDeckFromKit={onOpenDeckCompiler}
          compact
        />

        {/* TWO-COLUMN WORKSPACE CONTENT: LEFT SUGGESTED/RECENT FEED + RIGHT "TODAY" SIDEBAR */}
        <div
          ref={feedReveal.ref}
          {...feedReveal.revealProps}
          className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start atlas-reveal"
        >
          {/* Left Main Column: Suggested / Recent Tabs + All apps Filter + File-Type Icon List */}
          <div className="lg:col-span-8 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-6 text-sm">
                <button
                  type="button"
                  onClick={() => setFeedTab('suggested')}
                  className={`pb-2 -mb-[9px] font-medium border-b-2 transition-colors cursor-pointer ${
                    feedTab === 'suggested'
                      ? 'border-[#5B5BF5] text-[#4C4CDE]'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Suggested
                </button>
                <button
                  type="button"
                  onClick={() => setFeedTab('recent')}
                  className={`pb-2 -mb-[9px] font-medium border-b-2 transition-colors cursor-pointer ${
                    feedTab === 'recent'
                      ? 'border-[#5B5BF5] text-[#4C4CDE]'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Recent
                </button>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={appFilter}
                  onChange={(e) => setAppFilter(e.target.value)}
                  aria-label="Filter home feed by app"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer"
                >
                  <option value="all">All apps</option>
                  <option value="knowledge_library">Knowledge Library</option>
                  <option value="google_drive">Google Drive</option>
                  <option value="sharepoint">SharePoint</option>
                  <option value="confluence">Confluence</option>
                  <option value="jira">Jira</option>
                  <option value="slack">Slack</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {feedDocs.map((doc) => {
                const src = getSourceMeta(doc.sourceApp);
                const fileMeta = getDocumentFileTypeDisplay(doc);
                return (
                  <div
                    key={doc.id}
                    className="py-3.5 px-2.5 -mx-2.5 rounded-xl border border-transparent hover:border-slate-200/80 hover:bg-white atlas-card-lift-subtle flex items-start justify-between gap-3 group"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                      className="min-w-0 flex-1 text-left flex items-start gap-3 cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg atlas-icon-well flex items-center justify-center shrink-0 mt-0.5">
                        <DocumentFileIcon doc={doc} className="w-5 h-5" showSourceBadge />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="text-[14px] font-semibold text-[#4C4CDE] group-hover:underline truncate min-w-0">
                            {doc.title}
                          </span>
                          <VerificationBadge
                            status={doc.verificationStatus}
                            verifiedByName={doc.verifiedByName}
                            verifiedUntil={doc.verifiedUntil}
                          />
                          <StalenessBadge
                            compact
                            nextReviewDate={doc.nextReviewDate}
                            status={doc.status}
                          />
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium shrink-0">
                            {fileMeta.extLabel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 line-clamp-1 leading-relaxed">{doc.summary}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span className="text-slate-600 font-medium">{doc.ownerName || '1CH'}</span>
                          <span>·</span>
                          <span>{src.shortLabel}</span>
                          <span>·</span>
                          <span>{formatRelativeAge(doc.updatedAt)}</span>
                          {doc.folder && (
                            <>
                              <span>·</span>
                              <span className="truncate max-w-[180px]">{doc.folder}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0 opacity-85 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => onSummarizeDocument(doc)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-[#5B5BF5] hover:bg-[#EEF0FF] whitespace-nowrap cursor-pointer"
                      >
                        + Summarize
                      </button>
                    </div>
                  </div>
                );
              })}

              {feedDocs.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-500">
                  No documents found for the selected app filter.
                </div>
              )}
            </div>
          </div>

          {/* Right Sidebar: "Today" Agenda Card + Quick Collections & Verification Status */}
          <aside className="lg:col-span-4 space-y-5">
            {/* TODAY AGENDA CARD (Video 1 00:08) */}
            <div className="bg-white rounded-[14px] border border-slate-200/80 atlas-surface-raised p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <GoogleCalendarLogo className="w-4.5 h-4.5" />
                  <h2 className="workspace-heading text-sm font-semibold text-slate-900">Today</h2>
                </div>
                <span className="text-[11px] text-slate-400">{todayLabel}</span>
              </div>

              {/* Event 1 with Solid Indigo "Join" Pill Button & Overlapping Attendee Avatars */}
              <div className="rounded-xl border border-slate-200/90 bg-[#FAFBFD] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-[#5B5BF5] tabular-nums">
                      10:30 – 11:30 AM
                    </p>
                    <p className="text-xs font-semibold text-slate-900 mt-0.5 leading-snug">
                      Q4 Enterprise Search &amp; OKR Sync
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setJoinedMeeting((v) => !v)}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium text-white transition-colors shrink-0 cursor-pointer ${
                      joinedMeeting
                        ? 'bg-[#1E9E5A] hover:bg-emerald-700'
                        : 'bg-[#5B5BF5] hover:bg-[#4C4CDE]'
                    }`}
                  >
                    <Video className="w-3 h-3" />
                    <span>{joinedMeeting ? 'Joined' : 'Join'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex -space-x-2">
                    {['ML', 'EV', 'MC', 'PN'].map((init, i) => (
                      <span
                        key={init}
                        className={`w-6 h-6 rounded-full border-2 border-white text-[9px] font-semibold flex items-center justify-center ${
                          i % 2 === 0
                            ? 'bg-[#EEF0FF] text-[#4C4CDE]'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {init}
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-slate-500">+14 others</span>
                </div>

                {goalsDoc && (
                  <button
                    type="button"
                    onClick={() => onOpenDocument(goalsDoc.id, 'doc-preview')}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-[#5B5BF5]/50 text-left text-[11px] cursor-pointer"
                  >
                    <DocumentFileIcon doc={goalsDoc} className="w-4 h-4 shrink-0" />
                    <span className="font-medium text-[#4C4CDE] truncate flex-1">
                      {goalsDoc.title}
                    </span>
                    <VerificationBadge status={goalsDoc.verificationStatus} />
                  </button>
                )}
              </div>

              {/* Event 2 */}
              <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-slate-500 tabular-nums">
                      2:00 – 2:45 PM
                    </p>
                    <p className="text-xs font-semibold text-slate-900 mt-0.5 leading-snug">
                      ASEAN Banking Pitch Review
                    </p>
                  </div>
                </div>
                {masterDeckDoc && (
                  <button
                    type="button"
                    onClick={() => onOpenDocument(masterDeckDoc.id, 'doc-preview')}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#F8F9FA] hover:bg-[#EEF0FF]/60 text-left text-[11px] cursor-pointer"
                  >
                    <DocumentFileIcon doc={masterDeckDoc} className="w-4 h-4 shrink-0" />
                    <span className="font-medium text-slate-700 truncate flex-1">
                      {masterDeckDoc.title}
                    </span>
                    <VerificationBadge status={masterDeckDoc.verificationStatus} />
                  </button>
                )}
              </div>
            </div>

            {/* QUICK COLLECTIONS & VERIFICATION WIDGET */}
            <div className="bg-white rounded-[14px] border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#5B5BF5]" />
                  <h3 className="workspace-heading text-sm font-semibold text-slate-900">
                    Collections
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('collections')}
                  className="text-xs font-medium text-[#4C4CDE] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Browse all</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <div className="space-y-1.5">
                {collections.slice(0, 4).map((col) => (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => onNavigate('collections')}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg hover:bg-[#F5F6FA] text-left text-xs cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-base leading-none shrink-0">{col.emoji}</span>
                      <span className="font-medium text-slate-800 truncate">{col.name}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {col.items.length} links
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* VERIFICATION & GOVERNANCE TASKS CUE */}
            <div className="bg-white rounded-[14px] border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1E9E5A]" />
                  <h3 className="workspace-heading text-sm font-semibold text-slate-900">
                    {canVerify || canApproveGov ? 'Verification & Reviews' : 'Review Freshness'}
                  </h3>
                </div>
                {canVerify && (
                  <button
                    type="button"
                    onClick={() => onNavigate('verification')}
                    className="text-xs font-medium text-[#4C4CDE] hover:underline cursor-pointer"
                  >
                    Open freshness
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                {canVerify && (
                  <button
                    type="button"
                    onClick={() => onNavigate('verification')}
                    className="p-3 rounded-xl bg-[#FAFBFD] border border-slate-200/80 hover:border-[#5B5BF5]/40 text-left cursor-pointer"
                  >
                    <p className="text-lg font-semibold text-slate-900 tabular-nums">
                      {unverifiedTasksCount}
                    </p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                      <AlertTriangle className="w-3 h-3 text-amber-500" />
                      <span>Freshness &amp; Verify</span>
                    </p>
                  </button>
                )}
                {canApproveGov && (
                  <button
                    type="button"
                    onClick={() => onNavigate('approvals')}
                    className="p-3 rounded-xl bg-[#FAFBFD] border border-slate-200/80 hover:border-[#5B5BF5]/40 text-left cursor-pointer"
                  >
                    <p className="text-lg font-semibold text-slate-900 tabular-nums">
                      {pendingApprovalsCount}
                    </p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                      <CheckCircle2 className="w-3 h-3 text-[#5B5BF5]" />
                      <span>Publish Approvals</span>
                    </p>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="dashboard-overdue-reviews-card"
                  onClick={() =>
                    onViewOverdueReviews
                      ? onViewOverdueReviews()
                      : onNavigate(canApproveGov ? 'verification' : 'library')
                  }
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    stalenessSummary.overdue.length > 0
                      ? 'bg-red-50/70 border-red-200 hover:border-red-300'
                      : 'bg-[#FAFBFD] border-slate-200/80 hover:border-[#5B5BF5]/40'
                  }`}
                >
                  <p
                    className={`text-lg font-semibold tabular-nums ${
                      stalenessSummary.overdue.length > 0 ? 'text-red-700' : 'text-slate-900'
                    }`}
                  >
                    {stalenessSummary.overdue.length}
                  </p>
                  <p className="text-[11px] text-slate-600 flex items-center gap-1 mt-0.5">
                    <AlertTriangle className="w-3 h-3 text-red-600" />
                    <span>Overdue reviews</span>
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onViewOverdueReviews
                      ? onViewOverdueReviews()
                      : onNavigate(canApproveGov ? 'verification' : 'library')
                  }
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                    stalenessSummary.dueSoon.length > 0
                      ? 'bg-amber-50/70 border-amber-200 hover:border-amber-300'
                      : 'bg-[#FAFBFD] border-slate-200/80 hover:border-[#5B5BF5]/40'
                  }`}
                >
                  <p
                    className={`text-lg font-semibold tabular-nums ${
                      stalenessSummary.dueSoon.length > 0 ? 'text-amber-800' : 'text-slate-900'
                    }`}
                  >
                    {stalenessSummary.dueSoon.length}
                  </p>
                  <p className="text-[11px] text-slate-600 flex items-center gap-1 mt-0.5">
                    <Clock className="w-3 h-3 text-amber-600" />
                    <span>Due ≤21 days</span>
                  </p>
                </button>
              </div>

              {stalenessSummary.urgentTop.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-700">Review Attention</span>
                    <button
                      type="button"
                      onClick={() =>
                        onViewOverdueReviews ? onViewOverdueReviews() : onNavigate('library')
                      }
                      className="text-[#4C4CDE] hover:underline font-medium cursor-pointer"
                    >
                      Filter in Library →
                    </button>
                  </div>
                  {stalenessSummary.urgentTop.map((urgentDoc) => (
                    <button
                      key={urgentDoc.id}
                      type="button"
                      onClick={() =>
                        onOpenDocument(urgentDoc.id, canEditOrApprove ? 'doc-details' : 'doc-preview')
                      }
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#FAFBFD] hover:bg-[#F1F3F9] border border-slate-200/70 text-left text-[11px] cursor-pointer"
                    >
                      <span className="font-medium text-slate-800 truncate min-w-0 flex-1">
                        {urgentDoc.title}
                      </span>
                      <StalenessBadge
                        compact
                        nextReviewDate={urgentDoc.nextReviewDate}
                        status={urgentDoc.status}
                      />
                    </button>
                  ))}
                </div>
              )}

              <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500">
                <button
                  type="button"
                  onClick={() => onNavigate('directory')}
                  className="inline-flex items-center gap-1 hover:text-[#4C4CDE] cursor-pointer"
                >
                  <Users className="w-3 h-3" />
                  <span>Directory</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('assistant', 'chat')}
                  className="inline-flex items-center gap-1 hover:text-[#4C4CDE] cursor-pointer"
                >
                  <MessageSquarePlus className="w-3 h-3" />
                  <span>AI Chat</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
