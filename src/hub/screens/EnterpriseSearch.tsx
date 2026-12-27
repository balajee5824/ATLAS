import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeUserInitials } from '../../utils/userInitials';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  ExternalLink,
  Folder,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  MoreVertical,
  Paperclip,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import {
  type ReviewStalenessFilter,
  compareByReviewUrgency,
  computeVerifiedUntilDate,
  extractHighlightSnippet,
  matchesStalenessFilter,
  rankSearchResults,
  resolveDocumentFileType,
} from '../../utils/knowledgeEngine';
import {
  DEAL_STAGES,
  INDUSTRIES,
  ONE_CLOUD_HUB_TAXONOMY,
  ORG_TEAMS,
  PRIORITY_COUNTRIES,
  SERVICE_LINES,
} from '../../utils/taxonomy';
import type {
  HubCategory,
  HubCollection,
  HubDocument,
  HubScreen,
  HubUser,
  SourceFreshnessItem,
} from '../types';
import {
  DocumentFileIcon,
  StatusIndicator,
  formatRelativeAge,
  formatShortDate,
  getDocumentFileTypeDisplay,
  getSourceMeta,
  isLiveExternalSourceUrl,
} from '../sourceMeta';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { VerificationBadge } from '../components/GleanBrand';
import { StalenessBadge } from '../components/StalenessBadge';
import { type BulkActionPayload, BulkActionsBar } from '../components/BulkActionsBar';
import { AssembleDeckModal } from '../components/AssembleDeckModal';
import { canAssembleDeck, hasPermission } from '../../utils/rbac';
import type { CitationTargetContext } from '../../utils/citationMatch';

interface EnterpriseSearchProps {
  initialQuery?: string;
  initialSourceApp?: string;
  user: HubUser;
  categories: HubCategory[];
  collections: HubCollection[];
  allDocuments: HubDocument[];
  sourceFreshness?: SourceFreshnessItem[];
  syncVersion?: number;
  previewMode: boolean;
  bulkBusy?: boolean;
  onBulkAction?: (payload: BulkActionPayload) => Promise<void> | void;
  onOpenDocument: (
    docId: number,
    mode: 'doc-preview' | 'doc-details',
    subTab?: 'content' | 'versions' | 'activity' | 'comments',
    citationContext?: CitationTargetContext | null,
  ) => void;
  onSummarizeDocument: (doc: HubDocument) => void;
  onDocumentUpdated: (doc: HubDocument) => void;
  onNavigate: (screen: HubScreen) => void;
  onOpenDeckCompiler?: (initialRequest?: string) => void;
  onDraftGapInAssistant?: (draftPrompt: string) => void;
  onShowToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn: () => void;
}

type DateWindow = 'all' | '1d' | '7d' | '30d' | '180d' | '365d';

function cleanSnippetText(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getInitials(name: string): string {
  return computeUserInitials(name, '1C');
}

function getSlugForDoc(doc: HubDocument): string {
  const base = doc.title
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join('-');
  return `go/${base || `doc-${doc.id}`}`;
}

function highlightTerms(text: string, query: string): React.ReactNode {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return text;
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    tokens.some((t) => part.toLowerCase() === t) ? (
      <strong key={idx} className="font-semibold text-slate-900 bg-amber-100/70 rounded px-0.5">
        {part}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

function computeDateFromForWindow(win: DateWindow): string {
  if (win === 'all') return '';
  const now = new Date();
  const days =
    win === '1d' ? 1 : win === '7d' ? 7 : win === '30d' ? 30 : win === '180d' ? 180 : 365;
  now.setDate(now.getDate() - days);
  return now.toISOString().slice(0, 10);
}

function renderFormattedPreviewContent(content: string): React.ReactNode {
  const lines = content.split('\n');
  return lines.map((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={idx} className="h-2" />;
    if (trimmed.startsWith('### ')) {
      return (
        <h4 key={idx} className="text-sm font-semibold text-slate-900 pt-2">
          {trimmed.slice(4)}
        </h4>
      );
    }
    if (trimmed.startsWith('## ')) {
      return (
        <h3 key={idx} className="text-base font-semibold text-slate-900 pt-3">
          {trimmed.slice(3)}
        </h3>
      );
    }
    if (trimmed.startsWith('# ')) {
      return (
        <h2 key={idx} className="text-lg font-bold text-slate-900 pt-1">
          {trimmed.slice(2)}
        </h2>
      );
    }
    if (trimmed.startsWith('OBJECTIVE:') || trimmed.startsWith('KEY RESULT')) {
      const colonIdx = trimmed.indexOf(':');
      return (
        <p key={idx} className="text-[13px] leading-relaxed text-slate-800">
          <strong className="font-semibold text-[#4C4CDE]">
            {trimmed.slice(0, colonIdx + 1)}
          </strong>
          {trimmed.slice(colonIdx + 1)}
        </p>
      );
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      return (
        <li key={idx} className="ml-4 list-disc text-[13px] text-slate-700 leading-relaxed">
          {trimmed.slice(2)}
        </li>
      );
    }
    return (
      <p key={idx} className="text-[13px] text-slate-700 leading-relaxed">
        {trimmed}
      </p>
    );
  });
}

export const EnterpriseSearch: React.FC<EnterpriseSearchProps> = ({
  initialQuery = '',
  initialSourceApp = 'all',
  user,
  categories,
  collections,
  allDocuments,
  sourceFreshness = [],
  syncVersion = 0,
  previewMode,
  bulkBusy = false,
  onBulkAction,
  onOpenDocument,
  onSummarizeDocument,
  onDocumentUpdated,
  onNavigate,
  onOpenDeckCompiler,
  onDraftGapInAssistant,
  onShowToast,
  onRequireSignIn,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [categoryId, setCategoryId] = useState('all');
  const [serviceLine, setServiceLine] = useState('all');
  const [industry, setIndustry] = useState('all');
  const [country, setCountry] = useState('all');
  const [dealStage, setDealStage] = useState('all');
  const [sourceApp, setSourceApp] = useState(initialSourceApp);
  const [status, setStatus] = useState('all');
  const [fileFormat, setFileFormat] = useState<'all' | 'pptx' | 'docx' | 'xlsx' | 'pdf'>('all');
  const [department, setDepartment] = useState('all');
  const [stalenessFilter, setStalenessFilter] = useState<ReviewStalenessFilter>('all');
  const [sortBy, setSortBy] = useState<'relevance' | 'review_urgency' | 'recent'>('relevance');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [assembleDeckOpen, setAssembleDeckOpen] = useState(false);
  const showAssembleDeck = canAssembleDeck(user.role);
  const canBulk = hasPermission(user.role, 'bulk_actions');
  const canVerify = hasPermission(user.role, 'verify_content');
  const canEditOrApprove =
    hasPermission(user.role, 'edit_documents') || hasPermission(user.role, 'approve_governance');
  const [owner, setOwner] = useState('');
  const [ownerQuery, setOwnerQuery] = useState('');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('all');
  const [myHistoryOnly, setMyHistoryOnly] = useState(false);
  const [dateRangeType, setDateRangeType] = useState<'updated' | 'created'>('updated');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openPopover, setOpenPopover] = useState<
    'format' | 'department' | 'updated' | 'from' | 'type' | 'collection' | null
  >(null);
  const [openDocMenuId, setOpenDocMenuId] = useState<number | null>(null);
  const [verifyPopoverDocId, setVerifyPopoverDocId] = useState<number | null>(null);
  const [verifyBusyDocId, setVerifyBusyDocId] = useState<number | null>(null);
  const [verifyChoice, setVerifyChoice] = useState<'verify' | 'deprecate'>('verify');
  const [verifyReminder, setVerifyReminder] = useState('3 months');
  const [bookmarkedIds, setBookmarkedIds] = useState<number[]>([]);
  const [expandedAttachments, setExpandedAttachments] = useState<Record<number, boolean>>({});
  const [peekDoc, setPeekDoc] = useState<HubDocument | null>(null);
  const [peekPage, setPeekPage] = useState<1 | 2>(1);
  const [overviewCollapsed, setOverviewCollapsed] = useState(false);

  const [results, setResults] = useState<HubDocument[]>(allDocuments);
  const [latencyMs, setLatencyMs] = useState<number>(0);
  const [synthesis, setSynthesis] = useState<{
    answer: string;
    confidence: string;
    citedSourceIds: number[];
    citations?: Array<{
      documentId: number;
      title: string;
      sourceApp: string;
      sourceUrl: string;
      status: string;
    }>;
  } | null>(null);
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthesisError, setSynthesisError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const popoverRef = useRef<HTMLDivElement>(null);
  const overviewPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => allDocuments.some((d) => d.id === id)));
    const docMap = new Map(allDocuments.map((d) => [d.id, d]));
    setResults((prev) =>
      prev
        .filter((r) => docMap.has(r.id))
        .map((r) => {
          const fresh = docMap.get(r.id)!;
          return { ...fresh, snippet: r.snippet };
        }),
    );
  }, [allDocuments]);

  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  const filterOptions = useMemo(
    () => ({
      countries: Array.from(
        new Set(['Global', ...PRIORITY_COUNTRIES, ...allDocuments.map((d) => d.country)]),
      ),
      industries: Array.from(new Set([...INDUSTRIES, ...allDocuments.map((d) => d.industry)])),
      departments: Array.from(
        new Set([
          ...ORG_TEAMS,
          ...allDocuments.map((d) => d.department).filter(Boolean),
          ...allDocuments.flatMap((d) => d.allowedDepartments || []).filter(Boolean),
        ]),
      ).sort((a, b) => a.localeCompare(b)),
    }),
    [allDocuments],
  );

  const categoryNameById = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of categories) m.set(c.id, c.name);
    return m;
  }, [categories]);

  const activeFilterCount = useMemo(() => {
    let c = 0;
    if (fileFormat !== 'all') c++;
    if (department !== 'all') c++;
    if (categoryId !== 'all') c++;
    if (serviceLine !== 'all') c++;
    if (industry !== 'all') c++;
    if (country !== 'all') c++;
    if (dealStage !== 'all') c++;
    if (status !== 'all') c++;
    if (stalenessFilter !== 'all') c++;
    if (owner.trim()) c++;
    if (dateFrom || dateTo) c++;
    if (selectedCollectionId !== 'all') c++;
    if (myHistoryOnly) c++;
    return c;
  }, [
    fileFormat,
    department,
    categoryId,
    serviceLine,
    industry,
    country,
    dealStage,
    status,
    stalenessFilter,
    owner,
    dateFrom,
    dateTo,
    selectedCollectionId,
    myHistoryOnly,
  ]);

  const runSearch = async (
    overrideQuery?: string,
    overrideSource?: string,
    withAi?: boolean,
    overrideFilters?: {
      fileFormat?: 'all' | 'pptx' | 'docx' | 'xlsx' | 'pdf';
      department?: string;
      categoryId?: string;
      ownerName?: string;
      dateFrom?: string;
      dateTo?: string;
      dateRangeType?: 'updated' | 'created';
      staleness?: ReviewStalenessFilter;
    },
  ) => {
    const q = (overrideQuery !== undefined ? overrideQuery : query).trim();
    const activeSource = overrideSource !== undefined ? overrideSource : sourceApp;
    const activeFormat = overrideFilters?.fileFormat ?? fileFormat;
    const activeDept = overrideFilters?.department ?? department;
    const activeCat = overrideFilters?.categoryId ?? categoryId;
    const activeOwner = overrideFilters?.ownerName ?? owner;
    const activeDateFrom = overrideFilters?.dateFrom !== undefined ? overrideFilters.dateFrom : dateFrom;
    const activeDateTo = overrideFilters?.dateTo !== undefined ? overrideFilters.dateTo : dateTo;
    const activeDateType = overrideFilters?.dateRangeType ?? dateRangeType;
    const activeStaleness = overrideFilters?.staleness ?? stalenessFilter;
    const wantAi = Boolean(withAi);

    const filters = {
      fileFormat: activeFormat !== 'all' ? activeFormat : undefined,
      department: activeDept !== 'all' ? activeDept : undefined,
      categoryId: activeCat !== 'all' ? activeCat : undefined,
      serviceLine: serviceLine !== 'all' ? serviceLine : undefined,
      industry: industry !== 'all' ? industry : undefined,
      country: country !== 'all' ? country : undefined,
      dealStage: dealStage !== 'all' ? dealStage : undefined,
      sourceApp: activeSource !== 'all' ? activeSource : undefined,
      status: status !== 'all' ? status : undefined,
      staleness: activeStaleness !== 'all' ? activeStaleness : undefined,
      ownerName: activeOwner.trim() || undefined,
      dateFrom: activeDateFrom || undefined,
      dateTo: activeDateTo || undefined,
      dateRangeType: activeDateType,
    };

    if (previewMode) {
      if (withAi) {
        onRequireSignIn();
        return;
      }
      const start = performance.now();
      const ranked = rankSearchResults(allDocuments, user, q, filters, []);
      setResults(
        ranked.map((r) => ({
          ...r,
          snippet: r.snippet || extractHighlightSnippet(r.content, q),
        })),
      );
      setLatencyMs(Math.max(1, Math.round(performance.now() - start)));
      setSynthesis(null);
      setSynthesisError(null);
      return;
    }

    if (wantAi) {
      setSynthesizing(true);
      setSynthesisError(null);
      setOverviewCollapsed(false);
      requestAnimationFrame(() => {
        overviewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    } else {
      setSearching(true);
      setSynthesis(null);
      setSynthesisError(null);
    }
    setError(null);
    try {
      const res = await hubApi.search({
        query: q,
        filters,
        includeAiSynthesis: wantAi,
      });
      setResults(res.results);
      setLatencyMs(res.latencyMs);
      setSynthesis(res.synthesis);
      if (wantAi) {
        if (res.synthesisError) {
          setSynthesisError(res.synthesisError);
        } else if (!res.synthesis && res.results.length === 0) {
          setSynthesisError('No matching search results found to synthesize an AI Overview.');
        } else {
          setSynthesisError(null);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Search failed.';
      if (wantAi) {
        setSynthesisError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setSearching(false);
      setSynthesizing(false);
    }
  };

  const handleGenerateAiOverview = async () => {
    setSynthesizing(true);
    setSynthesisError(null);
    setOverviewCollapsed(false);
    overviewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    let accumulatedAnswer = '';
    const topDocIds = results.slice(0, 6).map((r) => r.id);

    try {
      await hubApi.searchOverviewStream(
        {
          query,
          filters: {
            sourceApp: sourceApp !== 'all' ? sourceApp : undefined,
            fileFormat: fileFormat !== 'all' ? fileFormat : undefined,
            department: department !== 'all' ? department : undefined,
            categoryId: categoryId !== 'all' ? categoryId : undefined,
            serviceLine: serviceLine !== 'all' ? serviceLine : undefined,
            country: country !== 'all' ? country : undefined,
            ownerName: owner.trim() || undefined,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined,
            dateRangeType,
          },
          documentIds: topDocIds,
        },
        {
          onDelta: (delta) => {
            accumulatedAnswer += delta;
            setSynthesis((prev) => ({
              answer: accumulatedAnswer,
              confidence: prev?.confidence || 'verified',
              citedSourceIds: prev?.citedSourceIds || topDocIds.slice(0, 2),
              citations: prev?.citations,
            }));
          },
          onDone: (doneData) => {
            setSynthesis({
              answer: doneData.answer,
              confidence: doneData.confidence,
              citedSourceIds: doneData.citedSourceIds,
              citations: doneData.citations,
            });
            setSynthesizing(false);
          },
          onError: (err) => {
            setSynthesisError(err.message || 'Failed to generate overview.');
            setSynthesizing(false);
          },
        },
      );
    } catch (err) {
      setSynthesisError(err instanceof Error ? err.message : 'Failed to generate overview.');
      setSynthesizing(false);
    }
  };

  const prevDocCountRef = useRef(allDocuments.length);
  useEffect(() => {
    setQuery(initialQuery);
    setSourceApp(initialSourceApp);
    runSearch(initialQuery, initialSourceApp, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery, initialSourceApp]);

  const prevSyncVersionRef = useRef(syncVersion);
  useEffect(() => {
    if (
      prevDocCountRef.current === allDocuments.length &&
      prevSyncVersionRef.current === syncVersion
    ) {
      return;
    }
    prevDocCountRef.current = allDocuments.length;
    prevSyncVersionRef.current = syncVersion;
    runSearch(query, sourceApp, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDocuments.length, syncVersion]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOpenPopover(null);
    runSearch();
  };

  const resetFilters = () => {
    setFileFormat('all');
    setDepartment('all');
    setCategoryId('all');
    setServiceLine('all');
    setIndustry('all');
    setCountry('all');
    setDealStage('all');
    setSourceApp('all');
    setStatus('all');
    setStalenessFilter('all');
    setSortBy('relevance');
    setOwner('');
    setOwnerQuery('');
    setSelectedCollectionId('all');
    setMyHistoryOnly(false);
    setDateRangeType('updated');
    setDateWindow('all');
    setDateFrom('');
    setDateTo('');
    runSearch(query, 'all', false, {
      fileFormat: 'all',
      department: 'all',
      categoryId: 'all',
      ownerName: '',
      dateFrom: '',
      dateTo: '',
      dateRangeType: 'updated',
      staleness: 'all',
    });
  };

  const visibleResults = useMemo(() => {
    let list = results;
    if (selectedCollectionId !== 'all') {
      const col = collections.find((c) => String(c.id) === selectedCollectionId);
      const docIds = new Set((col?.items || []).map((i) => i.documentId).filter(Boolean));
      list = list.filter((d) => docIds.has(d.id));
    }
    if (myHistoryOnly) {
      list = list.filter((d) => (d.viewCount ?? 0) > 20 || d.ownerUid === user.uid);
    }
    if (stalenessFilter !== 'all') {
      list = list.filter((d) => matchesStalenessFilter(d, stalenessFilter));
    }
    if (sortBy === 'review_urgency') {
      return [...list].sort((a, b) => compareByReviewUrgency(a, b));
    }
    if (sortBy === 'recent') {
      return [...list].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    }
    return list;
  }, [results, selectedCollectionId, collections, myHistoryOnly, stalenessFilter, sortBy, user.uid]);

  const selectedDocs = useMemo(
    () => visibleResults.filter((d) => selectedIds.includes(d.id)),
    [visibleResults, selectedIds],
  );
  const visibleIds = useMemo(() => visibleResults.map((d) => d.id), [visibleResults]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const toggleDocSelection = (docId: number) => {
    setSelectedIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleBulkAction = async (payload: BulkActionPayload) => {
    if (!onBulkAction) return;
    await onBulkAction(payload);
    if (payload.action === 'delete' || payload.action === 'archive') {
      setSelectedIds((prev) => prev.filter((id) => !payload.documentIds.includes(id)));
    }
  };

  const baseResultsWithoutSource = useMemo(() => {
    const q = query.trim();
    return rankSearchResults(
      allDocuments,
      user,
      q,
      {
        fileFormat: fileFormat !== 'all' ? fileFormat : undefined,
        department: department !== 'all' ? department : undefined,
        categoryId: categoryId !== 'all' ? categoryId : undefined,
        serviceLine: serviceLine !== 'all' ? serviceLine : undefined,
        industry: industry !== 'all' ? industry : undefined,
        country: country !== 'all' ? country : undefined,
        dealStage: dealStage !== 'all' ? dealStage : undefined,
        status: status !== 'all' ? status : undefined,
        staleness: stalenessFilter !== 'all' ? stalenessFilter : undefined,
        ownerName: owner.trim() || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        dateRangeType,
      },
      [],
    );
  }, [
    allDocuments,
    user,
    query,
    fileFormat,
    department,
    categoryId,
    serviceLine,
    industry,
    country,
    dealStage,
    status,
    stalenessFilter,
    owner,
    dateFrom,
    dateTo,
    dateRangeType,
  ]);

  const fileFormatFacets = useMemo(() => {
    const q = query.trim();
    const base = rankSearchResults(
      allDocuments,
      user,
      q,
      {
        department: department !== 'all' ? department : undefined,
        ownerName: owner.trim() || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        dateRangeType,
      },
      [],
    );
    const matchesFmt = (doc: HubDocument, fmt: 'pptx' | 'docx' | 'xlsx' | 'pdf') => {
      const resolved = resolveDocumentFileType({
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        sourceApp: doc.sourceApp,
        docType: doc.docType,
      });
      const fn = (doc.fileName || '').toLowerCase();
      if (fmt === 'pptx') return ['pptx', 'presentation'].includes(resolved) || fn.endsWith('.pptx') || fn.endsWith('.ppt');
      if (fmt === 'docx') return ['docx', 'word'].includes(resolved) || fn.endsWith('.docx') || fn.endsWith('.doc');
      if (fmt === 'xlsx') return ['xlsx', 'sheets', 'excel'].includes(resolved) || fn.endsWith('.xlsx') || fn.endsWith('.xls');
      return resolved === 'pdf' || fn.endsWith('.pdf');
    };
    return [
      { id: 'pptx' as const, label: 'PowerPoint (PPTX)', short: 'PPTX', count: base.filter((d) => matchesFmt(d, 'pptx')).length },
      { id: 'docx' as const, label: 'Word (DOCX)', short: 'DOCX', count: base.filter((d) => matchesFmt(d, 'docx')).length },
      { id: 'xlsx' as const, label: 'Excel (XLSX)', short: 'XLSX', count: base.filter((d) => matchesFmt(d, 'xlsx')).length },
      { id: 'pdf' as const, label: 'PDF Document (PDF)', short: 'PDF', count: base.filter((d) => matchesFmt(d, 'pdf')).length },
    ];
  }, [allDocuments, user, query, department, owner, dateFrom, dateTo, dateRangeType]);

  const departmentFacets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of allDocuments) {
      const dept = (doc.department || '').trim();
      if (dept) counts.set(dept, (counts.get(dept) ?? 0) + 1);
    }
    return filterOptions.departments
      .map((name) => ({ name, count: counts.get(name) ?? 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [allDocuments, filterOptions.departments]);

  const sourceBuckets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of baseResultsWithoutSource) {
      counts.set(r.sourceApp, (counts.get(r.sourceApp) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([app, count]) => ({ app, count, meta: getSourceMeta(app) }))
      .sort((a, b) => b.count - a.count);
  }, [baseResultsWithoutSource]);

  const updatedCounts = useMemo(() => {
    const now = Date.now();
    const within = (days: number) =>
      baseResultsWithoutSource.filter((d) => {
        const rawDate = dateRangeType === 'created' && d.createdAt ? d.createdAt : d.updatedAt;
        const ms = now - new Date(rawDate).getTime();
        return ms <= days * 24 * 60 * 60 * 1000;
      }).length;
    return [
      { id: 'all' as DateWindow, label: 'Anytime', count: baseResultsWithoutSource.length },
      { id: '1d' as DateWindow, label: 'Past day', count: within(1) },
      { id: '7d' as DateWindow, label: 'Past week', count: within(7) },
      { id: '30d' as DateWindow, label: 'Past month', count: within(30) },
      { id: '180d' as DateWindow, label: 'Past 6 months', count: within(180) },
      { id: '365d' as DateWindow, label: 'Past year', count: within(365) },
    ];
  }, [baseResultsWithoutSource, dateRangeType]);

  const ownerFacets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of allDocuments) {
      const name = doc.ownerName || 'Unassigned';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const q = ownerQuery.trim().toLowerCase();
    return Array.from(counts.entries())
      .filter(([name]) => !q || name.toLowerCase().includes(q))
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [allDocuments, ownerQuery]);

  const typeFacets = useMemo(() => {
    return ONE_CLOUD_HUB_TAXONOMY.map((t) => {
      const cat = categories.find((c) => c.slug === t.slug);
      const count = cat
        ? baseResultsWithoutSource.filter((d) => d.categoryId === cat.id).length
        : 0;
      return { code: t.code, name: t.name, id: cat ? String(cat.id) : '', count };
    }).filter((t) => t.id);
  }, [categories, baseResultsWithoutSource]);

  const handleSelectSourceBucket = (nextSource: string) => {
    setSourceApp(nextSource);
    runSearch(query, nextSource, false);
  };

  const handleQuickVerify = async (
    doc: HubDocument,
    actionOverride?: 'verify' | 'deprecate',
  ) => {
    const action = actionOverride || verifyChoice;
    const isServerDoc = Number.isInteger(doc.id) && doc.id > 0 && doc.id <= 2147483647;
    setVerifyBusyDocId(doc.id);
    try {
      if (previewMode || !isServerDoc) {
        const until = computeVerifiedUntilDate(verifyReminder);
        const updated: HubDocument = {
          ...doc,
          verificationStatus: action === 'verify' ? 'verified' : 'deprecated',
          verifiedByUid: user.uid,
          verifiedByName: user.fullName,
          verifiedAt: new Date().toISOString(),
          verifiedUntil: action === 'verify' ? until : null,
          verificationReminder: verifyReminder,
        };
        onDocumentUpdated(updated);
        setResults((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        if (peekDoc?.id === updated.id) setPeekDoc(updated);
        onShowToast(
          action === 'verify'
            ? `You verified "${doc.title}" until ${formatShortDate(until)}`
            : `You marked "${doc.title}" as deprecated`,
          action === 'verify' ? 'success' : 'info',
        );
      } else {
        const res = await hubApi.verifyDocument(doc.id, {
          action,
          reminderPeriod: verifyReminder,
        });
        onDocumentUpdated(res.document);
        setResults((prev) => prev.map((r) => (r.id === res.document.id ? res.document : r)));
        if (peekDoc?.id === res.document.id) setPeekDoc(res.document);
        onShowToast(
          action === 'verify'
            ? `You verified "${res.document.title}" until ${formatShortDate(res.document.verifiedUntil)}`
            : `You marked "${res.document.title}" as deprecated`,
          action === 'verify' ? 'success' : 'info',
        );
      }
      setVerifyPopoverDocId(null);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to update verification.', 'error');
    } finally {
      setVerifyBusyDocId(null);
    }
  };

  const peekPages = useMemo(() => {
    if (!peekDoc) return ['', ''];
    const raw = peekDoc.content || peekDoc.summary || '';
    const mid = Math.max(180, Math.floor(raw.length / 2));
    const splitIdx = raw.indexOf('\n', mid);
    if (splitIdx === -1 || raw.length < 240) return [raw, raw];
    return [raw.slice(0, splitIdx), raw.slice(splitIdx + 1)];
  }, [peekDoc]);

  return (
    <div className="min-h-full bg-white flex flex-col">
      {/* Sticky Top Search Bar + Pill Filter Bar (Video 1 & Spec) */}
      <div className="sticky top-0 z-20 atlas-topbar-glass border-b border-slate-200/70 px-5 md:px-7 pt-4 pb-3 space-y-3">
        <form onSubmit={handleSubmit} className="max-w-5xl flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0 flex items-center rounded-full bg-[#F3F4F6] focus-within:bg-white border border-transparent focus-within:border-[#5B5BF5] atlas-input-shell px-4 py-2 transition-all">
            <Search className="w-4 h-4 text-slate-400 shrink-0 mr-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search company pitch decks, case studies, NDAs, SharePoint, Slack, Confluence..."
              className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  runSearch('', sourceApp, false);
                }}
                aria-label="Clear search query"
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer mr-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              disabled={searching}
              className="px-3.5 py-1.5 rounded-full bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {searching ? 'Searching...' : 'Search'}
            </button>
          </div>

          {showAssembleDeck && (
            <button
              type="button"
              data-testid="search-assemble-deck-btn"
              onClick={() => {
                if (onOpenDeckCompiler) onOpenDeckCompiler(query);
                else setAssembleDeckOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[#2F55FA]/35 bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#2F55FA] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Presentation className="w-3.5 h-3.5" />
              <span>Assemble Deck</span>
            </button>
          )}
        </form>

        {/* Subtle Per-Source Freshness Indicator Strip */}
        {sourceFreshness.length > 0 && (
          <div className="max-w-5xl flex items-center gap-3 overflow-x-auto pb-0.5 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
              <span>Sources</span>
            </span>
            {sourceFreshness.map((src) => {
              const active = sourceApp === src.provider;
              const ageText = src.lastSyncAt
                ? `${formatRelativeAge(src.lastSyncAt)}`
                : src.isConfigured
                  ? 'ready'
                  : 'not linked';
              return (
                <button
                  key={src.provider}
                  type="button"
                  onClick={() => {
                    const next = active ? 'all' : src.provider;
                    setSourceApp(next);
                    runSearch(query, next, false);
                  }}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'text-[#4C4CDE] font-medium underline underline-offset-4'
                      : 'hover:text-slate-800'
                  }`}
                  title={`${src.name}: ${src.lastSyncAt ? `Last synced ${src.lastSyncAt}` : 'Awaiting credentials'} (${src.mode.replace(/_/g, ' ')})`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      src.hasError
                        ? 'bg-amber-500'
                        : src.lastSyncAt && src.isConfigured
                          ? 'bg-emerald-500'
                          : src.isConfigured
                            ? 'bg-sky-500'
                            : 'bg-slate-300'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{src.name}</span>
                  <span className="text-slate-400 tabular-nums">{ageText}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Rounded Pill Filter Chips with Checkmark Active States */}
        <div
          ref={popoverRef}
          className="max-w-5xl flex flex-wrap items-center gap-2 text-xs relative"
        >
          <button
            type="button"
            onClick={() => {
              setOpenPopover(null);
              setFiltersOpen((o) => !o);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium whitespace-nowrap cursor-pointer transition-colors ${
              filtersOpen || activeFilterCount > 0
                ? 'border-[#5B5BF5] bg-[#EEF0FF] text-[#4C4CDE]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F6F8]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              All Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </span>
          </button>

          {/* File Format (PPTX/DOCX/XLSX/PDF) ▾ Popover */}
          <div className="relative">
            <button
              type="button"
              data-testid="search-filter-file-format"
              onClick={() => setOpenPopover((p) => (p === 'format' ? null : 'format'))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                fileFormat !== 'all'
                  ? 'border-[#5B5BF5] bg-[#EEF0FF] text-[#4C4CDE]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F6F8]'
              }`}
            >
              <span>
                {fileFormat === 'all' ? 'File Type' : `File: ${fileFormat.toUpperCase()}`}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {openPopover === 'format' && (
              <div className="absolute left-0 mt-1.5 w-56 max-w-[calc(100vw-2rem)] atlas-glass-overlay rounded-xl border border-slate-200/80 py-1.5 z-30 glean-modal-enter">
                <button
                  type="button"
                  onClick={() => {
                    setFileFormat('all');
                    setOpenPopover(null);
                    runSearch(query, sourceApp, false, { fileFormat: 'all' });
                  }}
                  className={`w-full px-3.5 py-2 text-left flex items-center justify-between text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                    fileFormat === 'all'
                      ? 'text-[#4C4CDE] font-semibold bg-[#EEF0FF]/40'
                      : 'text-slate-700'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {fileFormat === 'all' && <Check className="w-3.5 h-3.5 text-[#5B5BF5]" />}
                    <span>All File Formats</span>
                  </span>
                </button>
                {fileFormatFacets.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    data-testid={`search-format-option-${fmt.id}`}
                    onClick={() => {
                      setFileFormat(fmt.id);
                      setOpenPopover(null);
                      runSearch(query, sourceApp, false, { fileFormat: fmt.id });
                    }}
                    className={`w-full px-3.5 py-2 text-left flex items-center justify-between text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                      fileFormat === fmt.id
                        ? 'text-[#4C4CDE] font-semibold bg-[#EEF0FF]/40'
                        : 'text-slate-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {fileFormat === fmt.id && <Check className="w-3.5 h-3.5 text-[#5B5BF5]" />}
                      <span>{fmt.label}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">{fmt.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Department / Team ▾ Popover */}
          <div className="relative">
            <button
              type="button"
              data-testid="search-filter-department"
              onClick={() => setOpenPopover((p) => (p === 'department' ? null : 'department'))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                department !== 'all'
                  ? 'border-[#5B5BF5] bg-[#EEF0FF] text-[#4C4CDE]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F6F8]'
              }`}
            >
              <span className="max-w-[150px] truncate">
                {department === 'all' ? 'Department' : department}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {openPopover === 'department' && (
              <div className="absolute left-0 mt-1.5 w-60 max-h-72 overflow-y-auto max-w-[calc(100vw-2rem)] atlas-glass-overlay rounded-xl border border-slate-200/80 py-1.5 z-30 glean-modal-enter">
                <button
                  type="button"
                  onClick={() => {
                    setDepartment('all');
                    setOpenPopover(null);
                    runSearch(query, sourceApp, false, { department: 'all' });
                  }}
                  className={`w-full px-3.5 py-2 text-left flex items-center justify-between text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                    department === 'all'
                      ? 'text-[#4C4CDE] font-semibold bg-[#EEF0FF]/40'
                      : 'text-slate-700'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {department === 'all' && <Check className="w-3.5 h-3.5 text-[#5B5BF5]" />}
                    <span>All Departments / Teams</span>
                  </span>
                </button>
                {departmentFacets.map((dept) => (
                  <button
                    key={dept.name}
                    type="button"
                    onClick={() => {
                      setDepartment(dept.name);
                      setOpenPopover(null);
                      runSearch(query, sourceApp, false, { department: dept.name });
                    }}
                    className={`w-full px-3.5 py-2 text-left flex items-center justify-between text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                      department === dept.name
                        ? 'text-[#4C4CDE] font-semibold bg-[#EEF0FF]/40'
                        : 'text-slate-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      {department === dept.name && <Check className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />}
                      <span className="truncate">{dept.name}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">{dept.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Date Range (Uploaded / Last Modified) ▾ Popover */}
          <div className="relative">
            <button
              type="button"
              data-testid="search-filter-date"
              onClick={() => setOpenPopover((p) => (p === 'updated' ? null : 'updated'))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                dateWindow !== 'all' || dateFrom || dateTo
                  ? 'border-[#5B5BF5] bg-[#EEF0FF] text-[#4C4CDE]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F6F8]'
              }`}
            >
              <span>
                {dateFrom || dateTo
                  ? dateWindow !== 'all'
                    ? `${dateRangeType === 'created' ? 'Uploaded' : 'Modified'}: ${
                        updatedCounts.find((u) => u.id === dateWindow)?.label ?? 'Range'
                      }`
                    : `${dateRangeType === 'created' ? 'Uploaded' : 'Modified'}: ${dateFrom || '…'} → ${dateTo || 'now'}`
                  : 'Date Range'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {openPopover === 'updated' && (
              <div className="absolute left-0 mt-1.5 w-72 max-w-[calc(100vw-2rem)] atlas-glass-overlay rounded-xl border border-slate-200/80 p-2.5 z-30 space-y-2.5 glean-modal-enter">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setDateRangeType('updated');
                      if (dateFrom || dateTo) {
                        runSearch(query, sourceApp, false, { dateRangeType: 'updated' });
                      }
                    }}
                    className={`py-1 rounded-md font-medium cursor-pointer transition-colors ${
                      dateRangeType === 'updated'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Last Modified
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDateRangeType('created');
                      if (dateFrom || dateTo) {
                        runSearch(query, sourceApp, false, { dateRangeType: 'created' });
                      }
                    }}
                    className={`py-1 rounded-md font-medium cursor-pointer transition-colors ${
                      dateRangeType === 'created'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Uploaded Date
                  </button>
                </div>

                <div className="space-y-0.5">
                  {updatedCounts.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        const nextDate = computeDateFromForWindow(item.id);
                        setDateWindow(item.id);
                        setDateFrom(nextDate);
                        setDateTo('');
                        setOpenPopover(null);
                        runSearch(query, sourceApp, false, {
                          dateFrom: nextDate,
                          dateTo: '',
                          dateRangeType,
                        });
                      }}
                      className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                        dateWindow === item.id && !dateTo
                          ? 'text-[#4C4CDE] font-semibold bg-[#EEF0FF]/40'
                          : 'text-slate-700'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {dateWindow === item.id && !dateTo && <Check className="w-3.5 h-3.5 text-[#5B5BF5]" />}
                        <span>{item.label}</span>
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">{item.count}</span>
                    </button>
                  ))}
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Custom Range
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="text-[10px] text-slate-500 space-y-0.5">
                      <span>From</span>
                      <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => {
                          setDateWindow('all');
                          setDateFrom(e.target.value);
                        }}
                        className="w-full px-2 py-1 rounded-md border border-slate-200 text-[11px] text-slate-800"
                      />
                    </label>
                    <label className="text-[10px] text-slate-500 space-y-0.5">
                      <span>To</span>
                      <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => {
                          setDateWindow('all');
                          setDateTo(e.target.value);
                        }}
                        className="w-full px-2 py-1 rounded-md border border-slate-200 text-[11px] text-slate-800"
                      />
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDateWindow('all');
                        setDateFrom('');
                        setDateTo('');
                        setOpenPopover(null);
                        runSearch(query, sourceApp, false, { dateFrom: '', dateTo: '' });
                      }}
                      className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Clear dates
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPopover(null);
                        runSearch(query, sourceApp, false, {
                          dateFrom,
                          dateTo,
                          dateRangeType,
                        });
                      }}
                      className="px-2.5 py-1 rounded-md bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-[11px] font-medium cursor-pointer"
                    >
                      Apply Range
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Owner ▾ Popover */}
          <div className="relative">
            <button
              type="button"
              data-testid="search-filter-owner"
              onClick={() => setOpenPopover((p) => (p === 'from' ? null : 'from'))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                owner.trim()
                  ? 'border-[#5B5BF5] bg-[#EEF0FF] text-[#4C4CDE]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F6F8]'
              }`}
            >
              <span className="max-w-[160px] truncate">{owner.trim() ? `Owner: ${owner}` : 'Owner'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {openPopover === 'from' && (
              <div className="absolute left-0 mt-1.5 w-64 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-slate-200 shadow-2xl py-1.5 z-30">
                <div className="px-3 py-1.5 border-b border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Filter by Owner</span>
                    {owner.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setOwner('');
                          setOwnerQuery('');
                          setOpenPopover(null);
                          runSearch(query, sourceApp, false, { ownerName: '' });
                        }}
                        className="text-[#4C4CDE] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={ownerQuery}
                    onChange={(e) => setOwnerQuery(e.target.value)}
                    placeholder="Type owner name..."
                    className="w-full px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto">
                  {ownerFacets.map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => {
                        setOwner(item.name);
                        setOpenPopover(null);
                        runSearch(query, sourceApp, false, { ownerName: item.name });
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                        owner === item.name
                          ? 'bg-[#EEF0FF]/50 text-[#4C4CDE] font-semibold'
                          : 'text-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {owner === item.name && <Check className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />}
                        <span className="w-5 h-5 rounded-full bg-[#EEF0FF] text-[#4C4CDE] text-[9px] font-semibold flex items-center justify-center shrink-0">
                          {getInitials(item.name)}
                        </span>
                        <span className="truncate">{item.name}</span>
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {item.count}
                      </span>
                    </button>
                  ))}
                  {ownerFacets.length === 0 && (
                    <p className="px-3 py-3 text-xs text-slate-400 text-center">No matching owners</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Type ▾ Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenPopover((p) => (p === 'type' ? null : 'type'))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                categoryId !== 'all'
                  ? 'border-[#5B5BF5] bg-[#EEF0FF] text-[#4C4CDE]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F6F8]'
              }`}
            >
              <span className="max-w-[160px] truncate">
                {categoryId === 'all'
                  ? 'Type'
                  : categoryNameById.get(Number(categoryId)) ?? 'Type'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {openPopover === 'type' && (
              <div className="absolute left-0 mt-1.5 w-64 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-slate-200 shadow-2xl py-1.5 z-30">
                <button
                  type="button"
                  onClick={() => {
                    setCategoryId('all');
                    setOpenPopover(null);
                    runSearch(query, sourceApp, false, { categoryId: 'all' });
                  }}
                  className={`w-full px-3.5 py-2 text-left flex items-center justify-between text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                    categoryId === 'all' ? 'text-[#4C4CDE] font-semibold bg-[#EEF0FF]/40' : 'text-slate-700'
                  }`}
                >
                  <span>All Taxonomy Types</span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {baseResultsWithoutSource.length}
                  </span>
                </button>
                {typeFacets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setCategoryId(t.id);
                      setOpenPopover(null);
                      runSearch(query, sourceApp, false, { categoryId: t.id });
                    }}
                    className={`w-full px-3.5 py-2 text-left flex items-center justify-between text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                      categoryId === t.id
                        ? 'text-[#4C4CDE] font-semibold bg-[#EEF0FF]/40'
                        : 'text-slate-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      {categoryId === t.id && <Check className="w-3 h-3 text-[#5B5BF5]" />}
                      <span>
                        {t.code}. {t.name}
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">{t.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Collection ▾ Pill */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenPopover((p) => (p === 'collection' ? null : 'collection'))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                selectedCollectionId !== 'all'
                  ? 'border-[#5B5BF5] bg-[#EEF0FF] text-[#4C4CDE]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F6F8]'
              }`}
            >
              <span className="max-w-[160px] truncate">
                {selectedCollectionId === 'all'
                  ? 'Collection'
                  : collections.find((c) => String(c.id) === selectedCollectionId)?.name ??
                    'Collection'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {openPopover === 'collection' && (
              <div className="absolute left-0 mt-1.5 w-60 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-slate-200 shadow-2xl py-1.5 z-30">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCollectionId('all');
                    setOpenPopover(null);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-[#F5F6F8] cursor-pointer"
                >
                  All Collections
                </button>
                {collections.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedCollectionId(String(c.id));
                      setOpenPopover(null);
                    }}
                    className={`w-full px-3.5 py-2 text-left flex items-center justify-between text-xs hover:bg-[#F5F6F8] cursor-pointer ${
                      selectedCollectionId === String(c.id)
                        ? 'text-[#4C4CDE] font-semibold bg-[#EEF0FF]/40'
                        : 'text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span>{c.emoji}</span>
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">{c.items.length}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* My history eye button */}
          <button
            type="button"
            onClick={() => setMyHistoryOnly((h) => !h)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium whitespace-nowrap cursor-pointer transition-colors ${
              myHistoryOnly
                ? 'border-[#5B5BF5] bg-[#EEF0FF] text-[#4C4CDE]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F6F8]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>My history</span>
          </button>

          <button
            type="button"
            disabled={synthesizing}
            onClick={handleGenerateAiOverview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#5B5BF5]/30 bg-[#EEF0FF]/70 hover:bg-[#EEF0FF] disabled:opacity-60 text-xs font-medium text-[#4C4CDE] whitespace-nowrap cursor-pointer"
          >
            {synthesizing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{synthesizing ? 'Generating...' : 'AI Overview'}</span>
          </button>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Expandable Governance Filters Drawer */}
        {filtersOpen && (
          <div className="max-w-5xl pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <select
              value={fileFormat}
              onChange={(e) => {
                const next = e.target.value as 'all' | 'pptx' | 'docx' | 'xlsx' | 'pdf';
                setFileFormat(next);
                void runSearch(query, sourceApp, false, { fileFormat: next });
              }}
              aria-label="Document file type filter"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="all">All File Types</option>
              <option value="pptx">PPTX (PowerPoint)</option>
              <option value="docx">DOCX (Word)</option>
              <option value="xlsx">XLSX (Excel)</option>
              <option value="pdf">PDF</option>
            </select>

            <select
              value={department}
              onChange={(e) => {
                const next = e.target.value;
                setDepartment(next);
                void runSearch(query, sourceApp, false, { department: next });
              }}
              aria-label="Department or team filter"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="all">All Departments</option>
              {filterOptions.departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <select
              value={serviceLine}
              onChange={(e) => setServiceLine(e.target.value)}
              aria-label="Service line filter"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="all">All Service Lines</option>
              {SERVICE_LINES.map((sl) => (
                <option key={sl} value={sl}>
                  {sl}
                </option>
              ))}
            </select>

            <select
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              aria-label="Industry filter"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="all">All Industries</option>
              {filterOptions.industries.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>

            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              aria-label="Country filter"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="all">All Countries</option>
              {filterOptions.countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={dealStage}
              onChange={(e) => setDealStage(e.target.value)}
              aria-label="Deal stage filter"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="all">All Deal Stages</option>
              {DEAL_STAGES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Status filter"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="published">Official Published</option>
              <option value="approved">Approved</option>
              {hasPermission(user.role, 'approve_governance') && (
                <>
                  <option value="in_review">In Review</option>
                  <option value="draft">Draft</option>
                </>
              )}
            </select>

            <select
              value={stalenessFilter}
              onChange={(e) => {
                const next = e.target.value as ReviewStalenessFilter;
                setStalenessFilter(next);
                if (next !== 'all') setSortBy('review_urgency');
                void runSearch(query, sourceApp, false, { staleness: next });
              }}
              aria-label="Review staleness filter"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="all">All Review States</option>
              <option value="overdue">Review Overdue</option>
              <option value="due_soon">Due Soon (≤21d)</option>
              <option value="needs_review">Needs Review</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'relevance' | 'review_urgency' | 'recent')
              }
              aria-label="Sort search results"
              className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800"
            >
              <option value="relevance">Sort: Relevance</option>
              <option value="review_urgency">Sort: Review Due</option>
              <option value="recent">Sort: Recently Updated</option>
            </select>

            <button
              type="button"
              onClick={() => runSearch()}
              className="px-3 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white font-medium whitespace-nowrap cursor-pointer"
            >
              Apply Filters
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="mx-5 md:mx-7 mt-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start justify-between gap-3 leading-relaxed">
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

      {/* Main Layout: Results Stream + Optional Floating Peek Preview + Right Source Facets */}
      <div className="flex-1 max-w-[1380px] w-full mx-auto px-5 md:px-7 py-5 grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left Results Column (shrinks gracefully when Peek Preview is open) */}
        <div className={`${peekDoc ? 'lg:col-span-5' : 'lg:col-span-9'} space-y-5`}>
          {(synthesizing || synthesis || synthesisError) && (
            <div
              ref={overviewPanelRef}
              data-testid="search-ai-overview"
              className="bg-white rounded-[14px] border border-[#5B5BF5]/25 shadow-xs overflow-hidden"
            >
              <div className="px-5 py-3 border-b border-slate-100 bg-[#FAFBFD] flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 min-w-0">
                  <span className="w-5 h-5 rounded-md bg-[#EEF0FF] text-[#5B5BF5] flex items-center justify-center shrink-0">
                    {synthesizing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <span>AI Overview</span>
                  {synthesis && !synthesizing && (
                    <span className="text-[11px] font-normal text-slate-500">
                      · {synthesis.confidence.replace('_', ' ')}
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {!synthesizing && (
                    <button
                      type="button"
                      onClick={handleGenerateAiOverview}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4C4CDE] hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Regenerate</span>
                    </button>
                  )}
                  {synthesis && !synthesizing && (
                    <button
                      type="button"
                      onClick={() => setOverviewCollapsed((c) => !c)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      <span>{overviewCollapsed ? 'More' : 'Less'}</span>
                      {overviewCollapsed ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {synthesizing && !synthesis?.answer ? (
                <div className="px-5 py-4 flex items-center gap-2.5 text-xs text-slate-600">
                  <Loader2 className="w-4 h-4 animate-spin text-[#5B5BF5] shrink-0" />
                  <span>
                    Synthesizing grounded answer from top search results
                    {query.trim() ? ` for "${query.trim()}"` : ''}...
                  </span>
                </div>
              ) : synthesisError ? (
                <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 bg-red-50/60 text-xs text-red-700">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed break-words">{synthesisError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateAiOverview}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : (
                synthesis &&
                !overviewCollapsed && (
                  <div className="px-5 py-4 space-y-3.5">
                    <div>
                      <MarkdownRenderer
                        content={synthesis.answer}
                        onClickSourceId={(id) => {
                          const matchedCit = synthesis.citations?.find((c) => c.documentId === id) as
                            | { documentId: number; excerpt?: string }
                            | undefined;
                          const matchedResult = results.find((r) => r.id === id);
                          const citIdx = synthesis.citations?.findIndex((c) => c.documentId === id);
                          onOpenDocument(id, 'doc-preview', 'content', {
                            query: query.trim() || undefined,
                            excerpt:
                              matchedCit?.excerpt ||
                              matchedResult?.summary ||
                              matchedResult?.content?.slice(0, 180) ||
                              undefined,
                            citationIndex: citIdx !== undefined && citIdx >= 0 ? citIdx + 1 : undefined,
                          });
                        }}
                      />
                      {synthesizing && (
                        <span className="inline-block w-1.5 h-3.5 ml-1 bg-[#5B5BF5] animate-pulse align-middle" />
                      )}
                    </div>
                    {(() => {
                      const resolvedCitations =
                        synthesis.citations && synthesis.citations.length > 0
                          ? synthesis.citations
                          : results
                              .filter((r) => synthesis.citedSourceIds.includes(r.id))
                              .map((r) => ({
                                documentId: r.id,
                                title: r.title,
                                sourceApp: r.sourceApp,
                                sourceUrl: r.sourceUrl,
                                excerpt: r.summary || r.content?.slice(0, 180) || '',
                                status: r.status,
                              }));
                      if (resolvedCitations.length === 0) return null;
                      return (
                        <div className="pt-3 border-t border-slate-100 space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Sources ({resolvedCitations.length}) · Click any source to jump to cited passage
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {resolvedCitations.map((cit, idx) => {
                              const src = getSourceMeta(cit.sourceApp);
                              const SrcIcon = src.icon;
                              return (
                                <button
                                  key={cit.documentId}
                                  type="button"
                                  onClick={() =>
                                    onOpenDocument(cit.documentId, 'doc-preview', 'content', {
                                      query: query.trim() || undefined,
                                      excerpt: (cit as { excerpt?: string }).excerpt || undefined,
                                      citationIndex: idx + 1,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-[#F5F6F8] hover:bg-[#EEF0FF] hover:border-[#5B5BF5]/40 text-xs transition-colors cursor-pointer max-w-[260px]"
                                >
                                  <span className="font-mono text-[10px] font-semibold text-slate-500 shrink-0">
                                    {idx + 1}
                                  </span>
                                  <span
                                    className={`w-4 h-4 rounded ${src.badgeBg} flex items-center justify-center shrink-0`}
                                  >
                                    <SrcIcon className="w-3 h-3" />
                                  </span>
                                  <span className="font-medium text-slate-800 truncate">
                                    {cit.title}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )
              )}
            </div>
          )}

          {/* Search Results Selection Controls & Bulk Actions Bar */}
          {visibleResults.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                {canBulk && onBulkAction ? (
                  <label className="inline-flex items-center gap-2 cursor-pointer hover:text-slate-800">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible search results"
                      className="rounded border-slate-300 text-[#5B5BF5] cursor-pointer"
                    />
                    <span>
                      Select all {visibleResults.length} results for bulk actions
                    </span>
                  </label>
                ) : (
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Showing {visibleResults.length}{' '}
                    {visibleResults.length === 1 ? 'result' : 'results'}
                    {!hasPermission(user.role, 'approve_governance')
                      ? ' · Verified assets only'
                      : ''}
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <select
                    value={stalenessFilter}
                    onChange={(e) => {
                      const next = e.target.value as ReviewStalenessFilter;
                      setStalenessFilter(next);
                      if (next !== 'all') setSortBy('review_urgency');
                      void runSearch(query, sourceApp, false, { staleness: next });
                    }}
                    aria-label="Filter results by review due state"
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700"
                  >
                    <option value="all">Review: All</option>
                    <option value="overdue">Overdue Only</option>
                    <option value="due_soon">Due Soon (≤21d)</option>
                    <option value="needs_review">Needs Review</option>
                  </select>
                  <select
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(e.target.value as 'relevance' | 'review_urgency' | 'recent')
                    }
                    aria-label="Sort results order"
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700"
                  >
                    <option value="relevance">Sort: Relevance</option>
                    <option value="review_urgency">Sort: Review Urgency</option>
                    <option value="recent">Sort: Most Recent</option>
                  </select>
                </div>
              </div>

              {canBulk && onBulkAction && (
                <BulkActionsBar
                  selectedDocs={selectedDocs}
                  totalVisibleCount={visibleResults.length}
                  allVisibleSelected={allVisibleSelected}
                  collections={collections}
                  userRole={user.role}
                  busy={bulkBusy}
                  onToggleSelectAll={toggleSelectAllVisible}
                  onClearSelection={() => setSelectedIds([])}
                  onExecuteBulkAction={handleBulkAction}
                />
              )}
            </div>
          )}

          {/* Search Results Stream */}
          <div className="divide-y divide-slate-100">
            {visibleResults.map((doc) => {
              const source = getSourceMeta(doc.sourceApp);
              const fileMeta = getDocumentFileTypeDisplay(doc);
              const snippet = cleanSnippetText(doc.snippet || doc.summary);
              const catLabel = categoryNameById.get(doc.categoryId ?? -1) ?? source.label;
              const shortSlug = getSlugForDoc(doc);
              const menuOpen = openDocMenuId === doc.id;
              const isBookmarked = bookmarkedIds.includes(doc.id);
              const isPeeked = peekDoc?.id === doc.id;
              const showAtt = Boolean(expandedAttachments[doc.id]);
              const isSelected = selectedIds.includes(doc.id);

              return (
                <article
                  key={doc.id}
                  className={`py-4 first:pt-1 px-3 -mx-3 rounded-xl border border-transparent space-y-1.5 relative atlas-card-lift-subtle ${
                    isSelected
                      ? 'bg-[#EEF0FF]/55 border-[#5B5BF5]/20'
                      : isPeeked
                        ? 'bg-[#EEF0FF]/45 border-[#5B5BF5]/20'
                        : 'hover:bg-white hover:border-slate-200/80'
                  }`}
                >
                  {/* Row 1: Checkbox + File-Type Icon + Indigo Title + Badges + Actions */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      {canBulk && onBulkAction && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleDocSelection(doc.id)}
                          aria-label={`Select ${doc.title}`}
                          className="mt-2.5 rounded border-slate-300 text-[#5B5BF5] cursor-pointer shrink-0"
                        />
                      )}
                      <span className="w-9 h-9 rounded-lg atlas-icon-well flex items-center justify-center shrink-0 mt-0.5">
                        <DocumentFileIcon doc={doc} className="w-5 h-5" showSourceBadge />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPeekDoc(doc);
                              setPeekPage(1);
                            }}
                            className="text-left text-[15px] font-semibold text-[#4C4CDE] hover:underline cursor-pointer"
                          >
                            {doc.title}
                          </button>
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
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] shrink-0">
                            {shortSlug}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-medium shrink-0">
                            {fileMeta.extLabel}
                          </span>
                        </div>

                        {/* Row 2: Updated date · Owner Avatar · Folder/Breadcrumb · Status */}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          <span className="tabular-nums">
                            Updated {formatRelativeAge(doc.updatedAt)}
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                            <span className="w-4 h-4 rounded-full bg-[#EEF0FF] text-[#4C4CDE] text-[9px] font-semibold flex items-center justify-center atlas-avatar-3d">
                              {getInitials(doc.ownerName || '1CH')}
                            </span>
                            <span>{doc.ownerName || 'Unassigned'}</span>
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Folder className="w-3 h-3 text-slate-400" />
                            <span>{doc.folder || catLabel}</span>
                          </span>
                          <span>·</span>
                          <StatusIndicator status={doc.status} />
                        </div>
                      </div>
                    </div>

                    {/* Right Quick Controls */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onSummarizeDocument(doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-[#EEF0FF] text-xs font-medium text-[#4C4CDE] whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>+ Summarize</span>
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenDocMenuId(menuOpen ? null : doc.id)}
                          aria-label="More actions"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                        {menuOpen && (
                          <div className="absolute right-0 mt-1 w-44 bg-white rounded-xl border border-slate-200 shadow-xl py-1 text-xs z-20">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenDocMenuId(null);
                                onOpenDocument(doc.id, 'doc-preview');
                              }}
                              className="w-full px-3 py-1.5 text-left text-slate-700 hover:bg-[#F5F6F8] cursor-pointer"
                            >
                              Open Full View
                            </button>
                            {canEditOrApprove && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenDocMenuId(null);
                                  onOpenDocument(doc.id, 'doc-details');
                                }}
                                className="w-full px-3 py-1.5 text-left text-slate-700 hover:bg-[#F5F6F8] cursor-pointer"
                              >
                                Governance &amp; Versions
                              </button>
                            )}
                            {isLiveExternalSourceUrl(doc.sourceUrl) && (
                              <a
                                href={doc.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full px-3 py-1.5 text-left text-[#4C4CDE] hover:bg-[#F5F6F8] flex items-center justify-between"
                              >
                                <span>Open {source.shortLabel}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Row 3: Highlighted Snippet */}
                  <p className="sm:pl-12 text-[13px] text-slate-600 leading-relaxed break-words">
                    {highlightTerms(snippet, query)}
                  </p>

                  {/* Row 4: Glean Micro-Interaction Bar (Preview, Attachments, Star, Create link, Verify) */}
                  <div className="sm:pl-12 pt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 relative">
                    <button
                      type="button"
                      onClick={() => {
                        setPeekDoc(doc);
                        setPeekPage(1);
                      }}
                      className="inline-flex items-center gap-1 font-medium text-[#4C4CDE] hover:underline cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>Preview</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAttachments((prev) => ({ ...prev, [doc.id]: !prev[doc.id] }))
                      }
                      className="inline-flex items-center gap-1 hover:text-slate-800 cursor-pointer"
                    >
                      <Paperclip className="w-3 h-3" />
                      <span>{showAtt ? 'Hide details' : 'See attachments'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setBookmarkedIds((prev) =>
                          prev.includes(doc.id)
                            ? prev.filter((id) => id !== doc.id)
                            : [...prev, doc.id],
                        );
                        onShowToast(
                          isBookmarked ? 'Removed bookmark' : `Starred "${doc.title}"`,
                          'info',
                        );
                      }}
                      aria-label="Star document"
                      className={`inline-flex items-center gap-1 cursor-pointer ${
                        isBookmarked ? 'text-amber-500 font-medium' : 'hover:text-slate-800'
                      }`}
                    >
                      <Star className={`w-3 h-3 ${isBookmarked ? 'fill-amber-400' : ''}`} />
                      <span>{isBookmarked ? 'Starred' : 'Star'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(shortSlug).catch(() => null);
                        onShowToast(`Copied link "${shortSlug}"`, 'info');
                      }}
                      className="inline-flex items-center gap-1 hover:text-slate-800 cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Create link</span>
                    </button>

                    {canVerify && (
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyPopoverDocId(verifyPopoverDocId === doc.id ? null : doc.id);
                          setVerifyChoice(
                            doc.verificationStatus === 'deprecated' ? 'deprecate' : 'verify',
                          );
                        }}
                        className="inline-flex items-center gap-1 text-[#1E9E5A] font-medium hover:underline cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>Verify or deprecate</span>
                      </button>
                    )}

                    {canEditOrApprove && (
                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc.id, 'doc-details')}
                        className="inline-flex items-center gap-1 hover:text-[#4C4CDE] cursor-pointer"
                      >
                        <UserCheck className="w-3 h-3 text-slate-400" />
                        <span>Review {formatShortDate(doc.nextReviewDate)}</span>
                      </button>
                    )}
                  </div>

                  {/* Expandable Attachments / Governance Metadata Drawer */}
                  {showAtt && (
                    <div className="sm:ml-12 mt-2 p-3 rounded-xl bg-[#F8F9FA] border border-slate-200/80 text-xs flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <DocumentFileIcon doc={doc} className="w-4 h-4 shrink-0" />
                        <span className="font-medium text-slate-800 truncate">
                          {doc.fileName || `${doc.title}.pdf`}
                        </span>
                        <span className="text-slate-400 shrink-0 hidden sm:inline">
                          · v{doc.currentVersion} · {doc.dealStage || 'Discovery'} · {doc.country}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                        className="text-[#4C4CDE] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Open full file →
                      </button>
                    </div>
                  )}

                  {/* Inline Verify or Deprecate Popover (Video 2 00:46) */}
                  {canVerify && verifyPopoverDocId === doc.id && (
                    <div className="sm:ml-12 mt-2 p-4 rounded-[14px] bg-white border border-slate-200 shadow-[0_10px_28px_rgba(15,23,42,0.12)] max-w-md space-y-3 glean-modal-enter z-20">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900">
                          Verify this document as trusted?
                        </p>
                        <button
                          type="button"
                          onClick={() => setVerifyPopoverDocId(null)}
                          aria-label="Close verify popover"
                          className="p-0.5 rounded text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          disabled={verifyBusyDocId === doc.id}
                          onClick={() => {
                            setVerifyChoice('verify');
                            void handleQuickVerify(doc, 'verify');
                          }}
                          className={`flex-1 py-1.5 px-3 rounded-lg font-medium border cursor-pointer disabled:opacity-60 transition-colors ${
                            verifyChoice === 'verify'
                              ? 'bg-[#1E9E5A] hover:bg-[#18854B] border-[#1E9E5A] text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-emerald-50'
                          }`}
                        >
                          {verifyBusyDocId === doc.id && verifyChoice === 'verify'
                            ? 'Verifying...'
                            : 'Yes, verify'}
                        </button>
                        <button
                          type="button"
                          disabled={verifyBusyDocId === doc.id}
                          onClick={() => {
                            setVerifyChoice('deprecate');
                            void handleQuickVerify(doc, 'deprecate');
                          }}
                          className={`flex-1 py-1.5 px-3 rounded-lg font-medium border cursor-pointer disabled:opacity-60 transition-colors ${
                            verifyChoice === 'deprecate'
                              ? 'bg-[#E0483E] hover:bg-[#C93B32] border-[#E0483E] text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-red-50'
                          }`}
                        >
                          {verifyBusyDocId === doc.id && verifyChoice === 'deprecate'
                            ? 'Deprecating...'
                            : 'No, deprecate'}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <label className="text-slate-500 whitespace-nowrap">
                          Reminder:
                        </label>
                        <select
                          value={verifyReminder}
                          onChange={(e) => setVerifyReminder(e.target.value)}
                          className="flex-1 min-w-[120px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800"
                        >
                          <option value="1 week">In 1 week</option>
                          <option value="2 weeks">In 2 weeks</option>
                          <option value="1 month">In 1 month</option>
                          <option value="3 months">In 3 months</option>
                          <option value="6 months">In 6 months</option>
                          <option value="1 year">In 1 year</option>
                        </select>
                        <button
                          type="button"
                          disabled={verifyBusyDocId === doc.id}
                          onClick={() => void handleQuickVerify(doc)}
                          className="px-3 py-1.5 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-60 text-white font-medium whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {verifyBusyDocId === doc.id ? 'Saving...' : 'Save and verify'}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}

            {visibleResults.length === 0 && (
              <div className="py-12 text-center text-sm text-slate-500">
                No accessible documents matched your search criteria.
              </div>
            )}
          </div>
        </div>

        {/* FLOATING PEEK DOCUMENT PREVIEW PANEL (Matches Video 1 00:18 - 00:36) */}
        {peekDoc && (
          <div className="lg:col-span-5 lg:sticky lg:top-28 bg-white rounded-[14px] border border-slate-200 shadow-[0_14px_38px_rgba(15,23,42,0.12)] overflow-hidden glean-modal-enter">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-[#FAFBFD]">
              <div className="flex items-center gap-2.5 min-w-0">
                <DocumentFileIcon doc={peekDoc} className="w-5 h-5 shrink-0" showSourceBadge />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-semibold text-slate-900 truncate">
                      {peekDoc.title}
                    </h3>
                    <VerificationBadge
                      status={peekDoc.verificationStatus}
                      verifiedByName={peekDoc.verifiedByName}
                      verifiedUntil={peekDoc.verifiedUntil}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    Updated {formatRelativeAge(peekDoc.updatedAt)} ·{' '}
                    <span className="text-[#4C4CDE] font-medium">
                      New changes you haven&apos;t seen
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenDocument(peekDoc.id, 'doc-preview')}
                  title="Expand to full document view"
                  aria-label="Expand to full view"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-[#4C4CDE] hover:bg-white cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPeekDoc(null)}
                  title="Close preview"
                  aria-label="Close preview"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 max-h-[460px] overflow-y-auto space-y-2">
              {renderFormattedPreviewContent(peekPages[peekPage - 1] || peekDoc.summary)}
            </div>

            <div className="px-5 py-2.5 border-t border-slate-100 bg-[#FAFBFD] flex items-center justify-between text-xs">
              <div className="inline-flex items-center gap-1.5 text-slate-600">
                <button
                  type="button"
                  disabled={peekPage === 1}
                  onClick={() => setPeekPage(1)}
                  className="p-1 rounded hover:bg-slate-200/70 disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="tabular-nums font-medium">{peekPage} / 2</span>
                <button
                  type="button"
                  disabled={peekPage === 2}
                  onClick={() => setPeekPage(2)}
                  className="p-1 rounded hover:bg-slate-200/70 disabled:opacity-35 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                {canVerify && (
                  <button
                    type="button"
                    onClick={() => {
                      setVerifyPopoverDocId(peekDoc.id);
                      setVerifyChoice('verify');
                      handleQuickVerify(peekDoc);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#1E9E5A] hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer"
                  >
                    Verify doc
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenDocument(peekDoc.id, 'doc-preview')}
                  className="px-2.5 py-1 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-[11px] font-medium cursor-pointer"
                >
                  Open full
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Right Sticky Source Rail ("+ New answer" & "Found N results") */}
        <aside
          className={`${
            peekDoc ? 'lg:col-span-2' : 'lg:col-span-3'
          } space-y-4 lg:sticky lg:top-28 border-t lg:border-t-0 lg:border-l border-slate-100 pt-4 lg:pt-0 lg:pl-5`}
        >
          <button
            type="button"
            disabled={synthesizing}
            onClick={handleGenerateAiOverview}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-[#EEF0FF] hover:border-[#5B5BF5]/40 disabled:opacity-60 text-xs font-medium text-[#4C4CDE] transition-colors cursor-pointer"
          >
            {synthesizing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            <span>{synthesizing ? 'Generating answer...' : 'New answer'}</span>
          </button>

          <div>
            <p className="text-sm font-semibold text-slate-900 tabular-nums">
              Found {visibleResults.length} results
            </p>
            {latencyMs > 0 && (
              <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                {latencyMs} ms · permissions verified
              </p>
            )}
          </div>

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => handleSelectSourceBucket('all')}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                sourceApp === 'all'
                  ? 'bg-[#EEF0FF] text-[#4C4CDE] font-semibold'
                  : 'text-slate-700 hover:bg-[#F5F6F8]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Layers className="w-3.5 h-3.5" />
                <span>All</span>
              </span>
              <span className="tabular-nums text-[11px]">{baseResultsWithoutSource.length}</span>
            </button>

            {sourceBuckets.map(({ app, count, meta }) => {
              const Icon = meta.icon;
              const active = sourceApp === app;
              return (
                <button
                  key={app}
                  type="button"
                  onClick={() => handleSelectSourceBucket(app)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EEF0FF] text-[#4C4CDE] font-semibold'
                      : 'text-slate-700 hover:bg-[#F5F6F8]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <span
                      className={`w-5 h-5 rounded-md ${meta.badgeBg} flex items-center justify-center shrink-0`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">{meta.shortLabel}</span>
                  </span>
                  <span className="tabular-nums text-[11px]">{count}</span>
                </button>
              );
            })}
          </div>
        </aside>
      </div>

      {showAssembleDeck && (
        <AssembleDeckModal
          open={assembleDeckOpen}
          initialRequest={query}
          previewMode={previewMode}
          onClose={() => setAssembleDeckOpen(false)}
          onOpenDocument={(docId, docMode) => onOpenDocument(docId, docMode)}
          onDraftGapSeparately={(gapTopic, originalRequest) => {
            const draftPrompt = `[Separate AI Draft — Not Verbatim Assembled Content] Draft new slide content for "${gapTopic}" to complement the deck request: "${originalRequest}". Clearly mark any assumptions requiring SME verification.`;
            if (onDraftGapInAssistant) {
              onDraftGapInAssistant(draftPrompt);
            } else {
              onNavigate('assistant');
            }
          }}
          onRequireSignIn={onRequireSignIn}
        />
      )}
    </div>
  );
};
