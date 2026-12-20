import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns2,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  GitCompare,
  GripVertical,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Maximize2,
  Plus,
  Presentation,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { hubApi } from '../api';
import type { HubUser } from '../types';
import { formatDateTime, formatShortDate } from '../sourceMeta';
import {
  DECK_TOPIC_CHIPS,
  matchesDeckTopicChip,
  orderCandidatesForAssembly,
  reorderSlideList,
  SLIDE_TYPE_LABELS,
  type DeckCandidateSlide,
  type SlideSectionType,
} from '../../utils/deckAssembly';
import { canAssembleDeck, hasPermission } from '../../utils/rbac';
import { analyzeDraftVersionDrift } from '../../utils/deckDraftVersioning';
import { PptxSlideThumbnail } from '../components/PptxSlideThumbnail';
import { SlideThumbnailReviewModal } from '../components/SlideThumbnailReviewModal';
import { SlideDiffModal } from '../components/SlideDiffModal';

interface DeckCompilerProps {
  user: HubUser;
  initialRequest?: string;
  previewMode: boolean;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onDraftGapInAssistant: (draftPrompt: string) => void;
  onShowToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn: () => void;
}

type CatalogResponse = Awaited<ReturnType<typeof hubApi.getDeckAssemblyCatalog>>;
type SearchResponse = Awaited<ReturnType<typeof hubApi.searchDeckAssemblyCandidates>>;
type AssembleResponse = Awaited<ReturnType<typeof hubApi.assembleDeck>>;
type HistoryEntry = Awaited<ReturnType<typeof hubApi.getDeckAssemblyHistory>>['history'][number];
type SavedDeckDraft = Awaited<ReturnType<typeof hubApi.getDeckDrafts>>['drafts'][number];
type CandidateItem = SearchResponse['candidates'][number];

const QUICK_REQUEST_EXAMPLES = [
  'Create a pitch deck focused on the Healthcare industry and its case studies',
  'BFSI cloud migration and GenAI pitch deck with customer stories, 10-12 slides',
  'Manufacturing ERP and data analytics pitch deck with case studies',
];

const SLIDE_TYPE_FILTER_OPTIONS: Array<{ value: 'all' | SlideSectionType; label: string }> = [
  { value: 'all', label: 'All slide types' },
  { value: 'title', label: 'Title' },
  { value: 'agenda', label: 'Agenda' },
  { value: 'context', label: 'Context' },
  { value: 'solution', label: 'Solution' },
  { value: 'case_study', label: 'Case Study' },
  { value: 'commercials', label: 'Commercials' },
  { value: 'next_steps', label: 'Next Steps' },
  { value: 'untagged', label: 'General' },
];

export const DeckCompiler: React.FC<DeckCompilerProps> = ({
  user,
  initialRequest = '',
  previewMode,
  onOpenDocument,
  onDraftGapInAssistant,
  onShowToast,
  onRequireSignIn,
}) => {
  const allowed = canAssembleDeck(user.role);

  const [requestInput, setRequestInput] = useState(initialRequest);
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [sourceMode, setSourceMode] = useState<'catalog' | 'search'>('catalog');

  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [searching, setSearching] = useState(false);
  const [compiling, setCompiling] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [catalogData, setCatalogData] = useState<CatalogResponse | null>(null);
  const [searchData, setSearchData] = useState<SearchResponse | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Filters on the left slide browser
  const [kindFilter, setKindFilter] = useState<'all' | 'pptx_slide' | 'doc_section'>('all');
  const [docFilter, setDocFilter] = useState<string>('all');
  const [slideTypeFilter, setSlideTypeFilter] = useState<'all' | SlideSectionType>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');

  // Slide-level bookmarks & saved drafts/templates
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => new Set());
  const [savedDrafts, setSavedDrafts] = useState<SavedDeckDraft[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(false);
  const [saveFormOpen, setSaveFormOpen] = useState(false);
  const [draftNameInput, setDraftNameInput] = useState('');
  const [saveAsSharedTemplate, setSaveAsSharedTemplate] = useState(false);
  const [saveAutoUpdateLatest, setSaveAutoUpdateLatest] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [busyDraftId, setBusyDraftId] = useState<string | null>(null);
  const [diffDraftId, setDiffDraftId] = useState<string | null>(null);

  // Right-hand Compilation Tray (ordered array of confirmed slides; survives multiple searches!)
  const [traySlides, setTraySlides] = useState<CandidateItem[]>([]);
  const [trayDragIndex, setTrayDragIndex] = useState<number | null>(null);
  const [trayDragOverIndex, setTrayDragOverIndex] = useState<number | null>(null);
  const [includeStandardTitle, setIncludeStandardTitle] = useState(true);
  const [rightTab, setRightTab] = useState<'tray' | 'drafts' | 'output' | 'history'>('tray');
  const [mobilePane, setMobilePane] = useState<'browse' | 'tray'>('browse');

  const [compiledResult, setCompiledResult] = useState<AssembleResponse | null>(null);
  const [expandedNotesSlide, setExpandedNotesSlide] = useState<number | null>(null);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [initialInspectorSlideId, setInitialInspectorSlideId] = useState<string | null>(null);
  const [candidateViewMode, setCandidateViewMode] = useState<'grid' | 'list'>('grid');

  const openSlideInspector = useCallback((candidateId: string) => {
    setInitialInspectorSlideId(candidateId);
    setReviewModalOpen(true);
  }, []);

  const openSideBySideReview = useCallback(() => {
    setInitialInspectorSlideId(null);
    setReviewModalOpen(true);
  }, []);

  const isAdmin = hasPermission(user.role, 'approve_governance');

  const loadCatalogAndHistory = useCallback(async () => {
    if (!allowed || previewMode) return;
    setLoadingCatalog(true);
    setLoadingHistory(true);
    setLoadingDrafts(true);
    setError(null);
    try {
      const [cat, hist, draftsRes, bookmarksRes] = await Promise.all([
        hubApi.getDeckAssemblyCatalog(),
        hubApi.getDeckAssemblyHistory().catch(() => ({ history: [] })),
        hubApi.getDeckDrafts().catch(() => ({ drafts: [] })),
        hubApi.getSlideBookmarks().catch(() => ({ bookmarkedIds: [] })),
      ]);
      setCatalogData(cat);
      setHistory(hist.history);
      setSavedDrafts(draftsRes.drafts);
      setBookmarkedIds(new Set(bookmarksRes.bookmarkedIds));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load verified slides from knowledge base.',
      );
    } finally {
      setLoadingCatalog(false);
      setLoadingHistory(false);
      setLoadingDrafts(false);
    }
  }, [allowed, previewMode]);

  useEffect(() => {
    loadCatalogAndHistory();
  }, [loadCatalogAndHistory]);

  const runDeckSearch = useCallback(
    async (queryText: string, loadRecommendedIntoTray = true) => {
      const trimmed = queryText.trim();
      if (!trimmed) {
        setSourceMode('catalog');
        setActiveSearchQuery('');
        setSearchData(null);
        return;
      }
      if (previewMode) {
        onRequireSignIn();
        return;
      }
      setSearching(true);
      setError(null);
      setRequestInput(trimmed);
      setActiveSearchQuery(trimmed);
      try {
        const res = await hubApi.searchDeckAssemblyCandidates(trimmed);
        setSearchData(res);
        setSourceMode('search');
        setDocFilter('all');
        setKindFilter('all');
        setSlideTypeFilter('all');
        if (loadRecommendedIntoTray) {
          const recIds = new Set(res.recommendedIds || []);
          const recommendedSlides =
            recIds.size > 0
              ? (res.recommendedIds || [])
                  .map((id) => res.candidates.find((c) => c.candidateId === id))
                  .filter((c): c is CandidateItem => Boolean(c))
              : res.candidates.slice(0, res.targetSlideRange?.max ?? 12);
          setTraySlides(recommendedSlides);
          setRightTab('tray');
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to search governed sources for deck assembly.',
        );
      } finally {
        setSearching(false);
      }
    },
    [previewMode, onRequireSignIn],
  );

  // If navigated here from AI Assistant or Enterprise Search with a seeded request, run search automatically
  useEffect(() => {
    const trimmed = initialRequest.trim();
    if (!trimmed || !allowed || previewMode) return;
    setRequestInput(trimmed);
    runDeckSearch(trimmed, true);
  }, [initialRequest, allowed, previewMode, runDeckSearch]);

  const activeCandidates: CandidateItem[] = useMemo(() => {
    if (sourceMode === 'search' && searchData) return searchData.candidates;
    return catalogData?.candidates ?? [];
  }, [sourceMode, searchData, catalogData]);

  const excludedSummary = useMemo(() => {
    if (sourceMode === 'search' && searchData) return searchData.excludedSummary;
    return catalogData?.excludedSummary ?? null;
  }, [sourceMode, searchData, catalogData]);

  const availableDocsForFilter = useMemo(() => {
    const byId = new Map<number, { documentId: number; title: string; fileName: string; count: number }>();
    for (const c of activeCandidates) {
      const existing = byId.get(c.documentId);
      if (existing) {
        existing.count += 1;
      } else {
        byId.set(c.documentId, {
          documentId: c.documentId,
          title: c.documentTitle,
          fileName: c.fileName,
          count: 1,
        });
      }
    }
    return Array.from(byId.values());
  }, [activeCandidates]);

  const topicChipCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const chip of DECK_TOPIC_CHIPS) {
      counts.set(
        chip.id,
        activeCandidates.filter((c) => matchesDeckTopicChip(c, chip.id)).length,
      );
    }
    return counts;
  }, [activeCandidates]);

  const bookmarkedInActiveCount = useMemo(
    () => activeCandidates.filter((c) => bookmarkedIds.has(c.candidateId)).length,
    [activeCandidates, bookmarkedIds],
  );

  const filteredCandidates = useMemo(() => {
    return activeCandidates.filter((c) => {
      if (kindFilter !== 'all' && c.sourceKind !== kindFilter) return false;
      if (docFilter !== 'all' && String(c.documentId) !== docFilter) return false;
      if (slideTypeFilter !== 'all' && c.slideType !== slideTypeFilter) return false;
      if (topicFilter === 'bookmarked' && !bookmarkedIds.has(c.candidateId)) return false;
      if (topicFilter !== 'all' && topicFilter !== 'bookmarked' && !matchesDeckTopicChip(c, topicFilter)) {
        return false;
      }
      return true;
    });
  }, [activeCandidates, kindFilter, docFilter, slideTypeFilter, topicFilter, bookmarkedIds]);

  const trayIdSet = useMemo(() => new Set(traySlides.map((s) => s.candidateId)), [traySlides]);

  const trayHasTitleSlide = useMemo(
    () => traySlides.some((s) => s.slideType === 'title'),
    [traySlides],
  );

  const distinctPptxTemplatesInTray = useMemo(() => {
    const ids = new Set(
      traySlides.filter((s) => s.sourceKind === 'pptx_slide').map((s) => s.documentId),
    );
    return ids.size;
  }, [traySlides]);

  const toggleSlideInTray = (candidate: CandidateItem) => {
    setTraySlides((prev) => {
      const exists = prev.some((item) => item.candidateId === candidate.candidateId);
      if (exists) {
        return prev.filter((item) => item.candidateId !== candidate.candidateId);
      }
      if (prev.length >= 60) {
        onShowToast('A compiled deck can include up to 60 slides.', 'info');
        return prev;
      }
      return [...prev, candidate];
    });
    if (rightTab === 'output') setRightTab('tray');
  };

  const addAllFilteredToTray = () => {
    setTraySlides((prev) => {
      const existing = new Set(prev.map((s) => s.candidateId));
      const additions = filteredCandidates.filter((c) => !existing.has(c.candidateId));
      if (additions.length === 0) return prev;
      const merged = [...prev, ...additions].slice(0, 60);
      return merged;
    });
    setRightTab('tray');
  };

  const moveTraySlide = (index: number, delta: -1 | 1) => {
    setTraySlides((prev) => reorderSlideList(prev, index, index + delta));
  };

  const reorderTraySlide = (fromIndex: number, toIndex: number) => {
    setTraySlides((prev) => reorderSlideList(prev, fromIndex, toIndex));
  };

  const removeTraySlide = (candidateId: string) => {
    setTraySlides((prev) => prev.filter((s) => s.candidateId !== candidateId));
  };

  const handleToggleBookmark = async (candidateId: string) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    const wasBookmarked = bookmarkedIds.has(candidateId);
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (wasBookmarked) next.delete(candidateId);
      else next.add(candidateId);
      return next;
    });
    try {
      const res = await hubApi.toggleSlideBookmark(candidateId);
      setBookmarkedIds(new Set(res.bookmarkedIds));
    } catch (err) {
      // Revert optimistic update on failure
      setBookmarkedIds((prev) => {
        const next = new Set(prev);
        if (wasBookmarked) next.add(candidateId);
        else next.delete(candidateId);
        return next;
      });
      onShowToast(
        err instanceof Error ? err.message : 'Unable to update slide bookmark.',
        'error',
      );
    }
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    const trimmedName = draftNameInput.trim();
    if (!trimmedName || traySlides.length === 0) return;
    setSavingDraft(true);
    try {
      const res = await hubApi.saveDeckDraft({
        name: trimmedName,
        requestText: activeSearchQuery || requestInput.trim(),
        includeStandardTitle,
        isTemplate: saveAsSharedTemplate,
        isShared: saveAsSharedTemplate,
        autoUpdateToLatest: saveAutoUpdateLatest,
        slides: traySlides.map((s) => ({
          candidateId: s.candidateId,
          documentId: s.documentId,
          sourceKind: s.sourceKind,
          sourceIndex: s.sourceIndex,
          title: s.title,
          fileName: s.fileName,
          slideType: s.slideType,
          sourceVersion: s.version,
        })),
      });
      setSavedDrafts((prev) => [res.draft, ...prev]);
      setSaveFormOpen(false);
      setDraftNameInput('');
      setSaveAsSharedTemplate(false);
      setSaveAutoUpdateLatest(false);
      onShowToast(
        res.draft.isShared
          ? `Saved shared team template "${res.draft.name}".`
          : `Saved draft "${res.draft.name}".`,
        'success',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to save draft.', 'error');
    } finally {
      setSavingDraft(false);
    }
  };

  const buildCandidateLookup = () => {
    const lookup = new Map<string, CandidateItem>();
    for (const c of catalogData?.candidates ?? []) lookup.set(c.candidateId, c);
    for (const c of searchData?.candidates ?? []) lookup.set(c.candidateId, c);
    return lookup;
  };

  const handleRefreshDraftToLatest = async (draft: SavedDeckDraft) => {
    const lookup = buildCandidateLookup();
    const refreshedSlides = draft.slides
      .map((ref) => lookup.get(ref.candidateId))
      .filter((c): c is CandidateItem => Boolean(c));

    if (refreshedSlides.length === 0) {
      onShowToast('No verified slides from this draft are available to refresh.', 'error');
      return;
    }

    setBusyDraftId(draft.id);
    try {
      const res = await hubApi.updateDeckDraft(draft.id, {
        slides: refreshedSlides.map((s) => ({
          candidateId: s.candidateId,
          documentId: s.documentId,
          sourceKind: s.sourceKind,
          sourceIndex: s.sourceIndex,
          title: s.title,
          fileName: s.fileName,
          slideType: s.slideType,
          sourceVersion: s.version,
        })),
      });
      setSavedDrafts((prev) => prev.map((d) => (d.id === draft.id ? res.draft : d)));
      setTraySlides(refreshedSlides);
      setIncludeStandardTitle(draft.includeStandardTitle);
      setRightTab('tray');
      onShowToast(
        `Refreshed "${draft.name}" to the latest verified slide versions (${refreshedSlides.length} slides).`,
        'success',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to refresh draft.', 'error');
    } finally {
      setBusyDraftId(null);
    }
  };

  const handleApplySelectedDraftUpdates = async (
    draft: SavedDeckDraft,
    selectedCandidateIds: string[],
  ) => {
    const selectedSet = new Set(selectedCandidateIds);
    const lookup = buildCandidateLookup();
    let updatedCount = 0;

    const nextSlides = draft.slides.map((ref) => {
      if (!selectedSet.has(ref.candidateId)) return ref;
      const latest = lookup.get(ref.candidateId);
      if (!latest) return ref;
      updatedCount += 1;
      return {
        candidateId: latest.candidateId,
        documentId: latest.documentId,
        sourceKind: latest.sourceKind,
        sourceIndex: latest.sourceIndex,
        title: latest.title,
        fileName: latest.fileName,
        slideType: latest.slideType,
        sourceVersion: latest.version,
      };
    });

    if (updatedCount === 0) {
      onShowToast('No matching verified slides selected to update.', 'info');
      return;
    }

    setBusyDraftId(draft.id);
    try {
      const res = await hubApi.updateDeckDraft(draft.id, { slides: nextSlides });
      setSavedDrafts((prev) => prev.map((d) => (d.id === draft.id ? res.draft : d)));
      setDiffDraftId(null);
      onShowToast(
        `Updated ${updatedCount} slide${updatedCount === 1 ? '' : 's'} in "${draft.name}" to the latest verified version.`,
        'success',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to apply slide updates.', 'error');
    } finally {
      setBusyDraftId(null);
    }
  };

  const handleToggleAutoUpdateDraft = async (draft: SavedDeckDraft) => {
    setBusyDraftId(draft.id);
    try {
      const nextAuto = !draft.autoUpdateToLatest;
      const res = await hubApi.updateDeckDraft(draft.id, { autoUpdateToLatest: nextAuto });
      setSavedDrafts((prev) => prev.map((d) => (d.id === draft.id ? res.draft : d)));
      onShowToast(
        nextAuto
          ? `"${draft.name}" will auto-pull the latest verified versions when reopened.`
          : `Auto-update turned off for "${draft.name}".`,
        'info',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to update draft setting.', 'error');
    } finally {
      setBusyDraftId(null);
    }
  };

  const handleReopenDraft = (draft: SavedDeckDraft) => {
    const candidateLookup = buildCandidateLookup();
    const drift = analyzeDraftVersionDrift(draft.slides, Array.from(candidateLookup.values()));

    const hydrated: CandidateItem[] = [];
    for (const ref of draft.slides) {
      const found = candidateLookup.get(ref.candidateId);
      if (found) hydrated.push(found);
    }

    if (hydrated.length === 0) {
      onShowToast(
        'None of the slides in this draft are currently available as Approved/Verified assets.',
        'error',
      );
      return;
    }

    setTraySlides(hydrated);
    setIncludeStandardTitle(draft.includeStandardTitle);
    if (draft.requestText) {
      setRequestInput(draft.requestText);
    }
    setRightTab('tray');

    if (draft.autoUpdateToLatest && drift.outdatedCount > 0 && (draft.creatorUid === user.uid || isAdmin)) {
      void hubApi
        .updateDeckDraft(draft.id, {
          slides: hydrated.map((s) => ({
            candidateId: s.candidateId,
            documentId: s.documentId,
            sourceKind: s.sourceKind,
            sourceIndex: s.sourceIndex,
            title: s.title,
            fileName: s.fileName,
            slideType: s.slideType,
            sourceVersion: s.version,
          })),
        })
        .then((res) =>
          setSavedDrafts((prev) => prev.map((d) => (d.id === draft.id ? res.draft : d))),
        )
        .catch(() => null);
      onShowToast(
        `Auto-updated "${draft.name}" with ${drift.outdatedCount} newer verified slide${drift.outdatedCount === 1 ? '' : 's'}.`,
        'success',
      );
      return;
    }

    const parts: string[] = [];
    if (drift.outdatedCount > 0) {
      parts.push(`${drift.outdatedCount} updated to newer verified version`);
    }
    if (drift.missingCount > 0) {
      parts.push(`${drift.missingCount} retired or unverified skipped`);
    }
    onShowToast(
      parts.length > 0
        ? `Loaded "${draft.name}" (${hydrated.length} slides; ${parts.join(', ')}).`
        : `Loaded "${draft.name}" (${hydrated.length} slides) into Deck Tray.`,
      drift.outdatedCount > 0 ? 'info' : 'success',
    );
  };

  const handleToggleShareDraft = async (draft: SavedDeckDraft) => {
    setBusyDraftId(draft.id);
    try {
      const nextShared = !draft.isShared;
      const res = await hubApi.updateDeckDraft(draft.id, {
        isShared: nextShared,
        isTemplate: nextShared,
      });
      setSavedDrafts((prev) => prev.map((d) => (d.id === draft.id ? res.draft : d)));
      onShowToast(
        nextShared
          ? `"${draft.name}" is now shared as a reusable team template.`
          : `"${draft.name}" moved back to personal drafts.`,
        'info',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to update draft.', 'error');
    } finally {
      setBusyDraftId(null);
    }
  };

  const handleDeleteDraft = async (draft: SavedDeckDraft) => {
    setBusyDraftId(draft.id);
    try {
      await hubApi.deleteDeckDraft(draft.id);
      setSavedDrafts((prev) => prev.filter((d) => d.id !== draft.id));
      onShowToast(`Deleted "${draft.name}".`, 'info');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to delete draft.', 'error');
    } finally {
      setBusyDraftId(null);
    }
  };

  const handleSelectDeckSlides = (slides: CandidateItem[], mode: 'add' | 'remove') => {
    const targetIds = new Set(slides.map((s) => s.candidateId));
    setTraySlides((prev) => {
      if (mode === 'remove') {
        return prev.filter((s) => !targetIds.has(s.candidateId));
      }
      const existing = new Set(prev.map((s) => s.candidateId));
      const additions = slides.filter((s) => !existing.has(s.candidateId));
      return [...prev, ...additions].slice(0, 60);
    });
    if (rightTab === 'output') setRightTab('tray');
  };

  const applyTrayOrder = (mode: 'recommended' | 'source') => {
    setTraySlides((prev) =>
      orderCandidatesForAssembly(prev as DeckCandidateSlide[], mode) as CandidateItem[],
    );
    onShowToast(
      mode === 'recommended'
        ? 'Ordered slides by canonical pitch flow.'
        : 'Grouped slides by source document.',
      'info',
    );
  };

  const triggerDownload = async (assemblyId: string, fileName: string) => {
    setDownloadingId(assemblyId);
    setError(null);
    try {
      const blob = await hubApi.downloadAssembledDeckBlob(assemblyId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to download assembled .pptx file.';
      setError(msg);
      onShowToast(msg, 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCompileDeck = async () => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    if (traySlides.length === 0) {
      setError('Add at least one Approved or Verified slide to the compilation tray.');
      return;
    }

    const effectiveRequest =
      requestInput.trim() ||
      activeSearchQuery.trim() ||
      `Compiled deck from ${new Set(traySlides.map((s) => s.documentTitle)).size} verified sources`;

    setCompiling(true);
    setError(null);
    try {
      const res = await hubApi.assembleDeck({
        requestText: effectiveRequest,
        selectedCandidates: traySlides.map((c) => ({
          candidateId: c.candidateId,
          documentId: c.documentId,
          sourceKind: c.sourceKind,
          sourceIndex: c.sourceIndex,
        })),
        orderMode: 'custom',
        includeStandardTitleSlideIfMissing: includeStandardTitle,
      });
      setCompiledResult(res);
      setRightTab('output');
      setExpandedNotesSlide(res.manifest[0]?.outputSlideNumber ?? null);
      onShowToast(`Compiled ${res.slideCount} verbatim slides into ${res.fileName}`, 'success');
      // Refresh audit history and auto-download
      hubApi
        .getDeckAssemblyHistory()
        .then((h) => setHistory(h.history))
        .catch(() => null);
      await triggerDownload(res.assemblyId, res.fileName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Deck compilation failed.';
      setError(msg);
      onShowToast(msg, 'error');
    } finally {
      setCompiling(false);
    }
  };

  if (!allowed) {
    return (
      <div className="max-w-2xl mx-auto my-12 bg-white border border-slate-200 rounded-xl p-8 text-center">
        <Presentation className="w-8 h-8 text-slate-400 mx-auto mb-3" />
        <h1 className="text-lg font-semibold text-slate-900">Workspace role assignment required</h1>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">
          Your account is awaiting administrator role assignment. Once assigned a workspace role, you can assemble verbatim PowerPoint decks from Approved and Verified knowledge base assets.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="deck-compiler-screen">
      {/* Standalone Workspace Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Assemble Deck
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Standalone PowerPoint compiler pulling Approved and Verified slides verbatim — zero AI copy rewrites, zero cosmetic drift.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {excludedSummary && (
            <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap mr-1">
              {excludedSummary.totalExcluded} non-verified assets excluded
            </span>
          )}
          <button
            type="button"
            data-testid="open-visual-review-btn"
            onClick={() => setReviewModalOpen(true)}
            disabled={activeCandidates.length === 0 && traySlides.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Columns2 className="w-3.5 h-3.5 text-[#4C4CDE]" />
            <span>Side-by-Side Review</span>
          </button>
          <button
            type="button"
            data-testid="compiler-header-compile-btn"
            onClick={handleCompileDeck}
            disabled={compiling || traySlides.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4C4CDE] hover:bg-[#3E3EC8] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {compiling ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Compiling .pptx...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>Compile &amp; Download ({traySlides.length})</span>
              </>
            )}
          </button>
        </div>
      </div>

      {previewMode && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
          <span>Sign in with any workspace persona to browse verified slide binaries and compile PowerPoint decks.</span>
          <button
            type="button"
            onClick={onRequireSignIn}
            className="px-3.5 py-1.5 rounded-lg bg-[#4C4CDE] hover:bg-[#3E3EC8] text-white font-medium whitespace-nowrap cursor-pointer"
          >
            Sign in with Persona
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs text-red-700">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-700 hover:text-red-900 font-medium whitespace-nowrap cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Mobile & Tablet (<1280px) Single-Column Pane Switcher */}
      <div
        role="tablist"
        aria-label="Assemble Deck workspace panels"
        className="xl:hidden sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl p-1 grid grid-cols-2 gap-1 shadow-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'browse'}
          onClick={() => setMobilePane('browse')}
          className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
            mobilePane === 'browse'
              ? 'bg-[#4C4CDE] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Browse Slides ({filteredCandidates.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'tray'}
          onClick={() => setMobilePane('tray')}
          className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
            mobilePane === 'tray'
              ? 'bg-[#4C4CDE] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Deck Tray ({traySlides.length})
        </button>
      </div>

      {/* Main Split Studio Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (7/12): Search & Verified Slide Browser */}
        <section
          className={`xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0 ${
            mobilePane === 'browse' ? 'block' : 'hidden xl:block'
          }`}
        >
          {/* Request Search Bar */}
          <div className="p-4 border-b border-slate-200 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runDeckSearch(requestInput, true);
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="compiler-search-input"
                  value={requestInput}
                  onChange={(e) => setRequestInput(e.target.value)}
                  placeholder="Describe your pitch deck (e.g., Healthcare industry pitch deck with case studies)"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#4C4CDE]"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="submit"
                  data-testid="compiler-search-submit"
                  disabled={searching || !requestInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
                >
                  {searching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>Build Plan</span>
                </button>
                {sourceMode === 'search' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSourceMode('catalog');
                      setActiveSearchQuery('');
                      setSearchData(null);
                      setDocFilter('all');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>All Verified</span>
                  </button>
                )}
              </div>
            </form>

            {/* Quick Example Queries */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="font-medium text-slate-600">Try:</span>
              {QUICK_REQUEST_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => runDeckSearch(example, true)}
                  className="text-left text-[#4C4CDE] hover:underline cursor-pointer truncate max-w-[300px]"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pptx_slide', label: 'PPTX Slides' },
                    { id: 'doc_section', label: 'Doc Sections' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setKindFilter(tab.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                      kindFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter by source document"
                value={docFilter}
                onChange={(e) => setDocFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 max-w-[220px] truncate focus:outline-none focus:border-[#4C4CDE]"
              >
                <option value="all">
                  All verified sources ({availableDocsForFilter.length})
                </option>
                {availableDocsForFilter.map((doc) => (
                  <option key={doc.documentId} value={String(doc.documentId)}>
                    {doc.fileName} ({doc.count})
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by slide type"
                value={slideTypeFilter}
                onChange={(e) => setSlideTypeFilter(e.target.value as 'all' | SlideSectionType)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#4C4CDE]"
              >
                {SLIDE_TYPE_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2.5 text-xs">
              <span className="text-slate-500 tabular-nums whitespace-nowrap">
                {filteredCandidates.length} verified{' '}
                {filteredCandidates.length === 1 ? 'item' : 'items'}
              </span>
              {filteredCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={addAllFilteredToTray}
                  className="text-[#4C4CDE] hover:underline font-medium whitespace-nowrap cursor-pointer"
                >
                  Add all visible
                </button>
              )}
              <div
                role="group"
                aria-label="Slide layout view"
                className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg shrink-0"
              >
                <button
                  type="button"
                  data-testid="candidate-view-grid"
                  onClick={() => setCandidateViewMode('grid')}
                  title="Visual slide grid"
                  aria-label="Visual slide grid"
                  aria-pressed={candidateViewMode === 'grid'}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    candidateViewMode === 'grid'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="candidate-view-list"
                  onClick={() => setCandidateViewMode('list')}
                  title="Detailed list view"
                  aria-label="Detailed list view"
                  aria-pressed={candidateViewMode === 'list'}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    candidateViewMode === 'list'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Topic & Bookmark Quick Filter Strip */}
          <div
            data-testid="compiler-topic-chips"
            className="px-4 py-2 bg-white border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto text-[11px]"
          >
            <button
              type="button"
              onClick={() => setTopicFilter('all')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer ${
                topicFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              All Topics
            </button>
            <button
              type="button"
              data-testid="topic-chip-bookmarked"
              onClick={() =>
                setTopicFilter((prev) => (prev === 'bookmarked' ? 'all' : 'bookmarked'))
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                topicFilter === 'bookmarked'
                  ? 'bg-[#4C4CDE] text-white'
                  : 'bg-[#EEF0FF]/70 text-[#4C4CDE] hover:bg-[#EEF0FF]'
              }`}
            >
              <Bookmark className="w-3 h-3" />
              <span>Bookmarked ({bookmarkedInActiveCount})</span>
            </button>
            {DECK_TOPIC_CHIPS.filter((chip) => (topicChipCounts.get(chip.id) ?? 0) > 0).map(
              (chip) => {
                const count = topicChipCounts.get(chip.id) ?? 0;
                const active = topicFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    data-testid={`topic-chip-${chip.id}`}
                    onClick={() => setTopicFilter((prev) => (prev === chip.id ? 'all' : chip.id))}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#4C4CDE] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    {chip.label} ({count})
                  </button>
                );
              },
            )}
          </div>

          {/* Multi-Deck Assembly Plan Breakdown (Search Mode) */}
          {sourceMode === 'search' &&
            searchData &&
            searchData.sourceBreakdown &&
            searchData.sourceBreakdown.length > 0 && (
              <div
                data-testid="compiler-multi-deck-plan"
                className="mx-4 mt-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 tabular-nums">
                    Multi-deck pitch plan: {searchData.recommendedIds.length} slides combined from{' '}
                    {searchData.sourceBreakdown.length}{' '}
                    {searchData.sourceBreakdown.length === 1 ? 'presentation' : 'presentations'}
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      data-testid="plan-visual-review-btn"
                      onClick={openSideBySideReview}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#4C4CDE] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      <Columns2 className="w-3.5 h-3.5" />
                      <span>Review thumbnails side-by-side</span>
                    </button>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const rec = searchData.recommendedIds
                          .map((id) => searchData.candidates.find((c) => c.candidateId === id))
                          .filter((c): c is CandidateItem => Boolean(c));
                        setTraySlides(rec);
                        setRightTab('tray');
                        onShowToast('Loaded recommended multi-deck pitch plan into tray.', 'info');
                      }}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Reset tray to plan
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-slate-200/70 border-t border-slate-200/70 pt-1.5">
                  {searchData.sourceBreakdown.map((src) => (
                    <div
                      key={src.documentId}
                      className="py-1.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-medium text-slate-800 truncate">{src.fileName}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-500 whitespace-nowrap">{src.deckRoleLabel}</span>
                      </div>
                      <span className="font-mono text-[11px] font-medium text-slate-700 tabular-nums shrink-0">
                        {src.recommendedCount} {src.recommendedCount === 1 ? 'slide' : 'slides'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* Explicit Gap Handling Callout (Search Mode Only) */}
          {sourceMode === 'search' && searchData && searchData.gaps.length > 0 && (
            <div
              data-testid="compiler-gap-report"
              className="mx-4 mt-4 p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-xs font-semibold text-amber-950">
                      Content gaps detected — nothing generated
                    </h2>
                    <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                      Assemble Deck strictly compiles existing Approved and Verified content. The following requested items were not found in governed sources:
                    </p>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-amber-200/70 border-t border-amber-200/70 pt-2 space-y-2">
                {searchData.gaps.map((gap) => (
                  <div
                    key={gap.requestedTopic}
                    className="pt-2 first:pt-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-amber-950">{gap.requestedTopic}</p>
                      <p className="text-xs text-amber-800 mt-0.5">{gap.reason}</p>
                      {gap.excludedMatches && gap.excludedMatches.length > 0 && (
                        <p className="text-[11px] text-amber-700 mt-0.5">
                          Excluded by governance:{' '}
                          {gap.excludedMatches
                            .map((m) => `${m.title} (${m.exclusionReason})`)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid={`compiler-draft-gap-${gap.requestedTopic}`}
                      onClick={() =>
                        onDraftGapInAssistant(
                          `[Separate AI Draft — Not Verbatim Assembled Content] Draft slide copy for "${gap.requestedTopic}" to complement a deck on: ${activeSearchQuery || requestInput}`,
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100/60 text-amber-950 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                      <span>Draft New Slide (Separate AI Flow)</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Candidate Slide List */}
          <div className="p-4">
            {loadingCatalog || searching ? (
              <div
                className={
                  candidateViewMode === 'grid'
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-3.5'
                    : 'space-y-3'
                }
              >
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={`${
                      candidateViewMode === 'grid' ? 'aspect-[4/3]' : 'h-36'
                    } rounded-xl bg-slate-100 animate-pulse border border-slate-200`}
                  />
                ))}
              </div>
            ) : filteredCandidates.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Presentation className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-800">
                  No matching Approved or Verified slides found
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Try broadening your search terms or switch back to Browse All Verified Sources. Stale, Pending Review, Draft, and Archived assets are automatically excluded.
                </p>
                {sourceMode === 'search' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSourceMode('catalog');
                      setActiveSearchQuery('');
                      setSearchData(null);
                      setDocFilter('all');
                      setKindFilter('all');
                      setSlideTypeFilter('all');
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Browse All Verified Sources
                  </button>
                )}
              </div>
            ) : candidateViewMode === 'grid' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[720px] overflow-y-auto pr-1">
                {filteredCandidates.map((cand) => {
                  const inTray = trayIdSet.has(cand.candidateId);
                  const isBookmarked = bookmarkedIds.has(cand.candidateId);
                  const trayPos = inTray
                    ? traySlides.findIndex((s) => s.candidateId === cand.candidateId) + 1
                    : 0;

                  return (
                    <div
                      key={cand.candidateId}
                      data-testid={`compiler-candidate-${cand.candidateId}`}
                      className={`atlas-card-lift-subtle p-2.5 rounded-xl border transition-all flex flex-col gap-2.5 ${
                        inTray
                          ? 'bg-[#EEF0FF]/45 border-[#4C4CDE]/45 ring-1 ring-[#4C4CDE]/20'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {/* Full-Width Live 16:9 PPTX Canvas Slide Preview */}
                      <button
                        type="button"
                        onClick={() => openSlideInspector(cand.candidateId)}
                        title="Open full-screen slide preview"
                        className="group relative block w-full text-left rounded-lg overflow-hidden cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#4C4CDE]"
                      >
                        <PptxSlideThumbnail
                          documentId={cand.documentId}
                          sourceKind={cand.sourceKind}
                          sourceIndex={cand.sourceIndex}
                          totalSourceItems={cand.totalSourceItems}
                          title={cand.title}
                          fileName={cand.fileName}
                          verbatimLines={cand.verbatimLines}
                          excerpt={cand.excerpt}
                          visualPreview={cand.visualPreview}
                          enableLiveRender
                          className={
                            inTray
                              ? 'border-[#4C4CDE]/50'
                              : 'group-hover:border-[#4C4CDE]/40 transition-colors'
                          }
                        />
                        {inTray && (
                          <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#4C4CDE] text-white text-[10px] font-semibold tabular-nums shadow-sm">
                            <Check className="w-3 h-3" />
                            <span>#{trayPos}</span>
                          </span>
                        )}
                        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/75 text-white text-[10px] font-medium opacity-100 md:opacity-0 md:group-hover:opacity-100 group-focus-visible:opacity-100 atlas-touch-reveal transition-opacity backdrop-blur-[1px]">
                          <Maximize2 className="w-3 h-3" />
                          <span>Inspect</span>
                        </span>
                      </button>

                      {/* Card Footer */}
                      <div className="flex flex-col gap-1.5 px-0.5 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3
                            className="text-xs font-semibold text-slate-900 leading-snug line-clamp-1"
                            title={cand.title}
                          >
                            {cand.title}
                          </h3>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              data-testid={`bookmark-slide-${cand.candidateId}`}
                              onClick={() => void handleToggleBookmark(cand.candidateId)}
                              aria-label={
                                isBookmarked
                                  ? `Remove bookmark for ${cand.title}`
                                  : `Bookmark ${cand.title}`
                              }
                              title={
                                isBookmarked ? 'Remove slide bookmark' : 'Bookmark slide for reuse'
                              }
                              className={`p-1 rounded-md border transition-colors cursor-pointer ${
                                isBookmarked
                                  ? 'border-[#4C4CDE]/30 bg-[#EEF0FF] text-[#4C4CDE]'
                                  : 'border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <Bookmark
                                className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSlideInTray(cand)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                inTray
                                  ? 'bg-[#4C4CDE] text-white hover:bg-[#3E3EC8]'
                                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                              }`}
                            >
                              {inTray ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>In Deck</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3 h-3" />
                                  <span>Add</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {cand.selectionReason && (
                          <p className="text-[11px] font-medium text-[#4C4CDE] truncate">
                            {cand.selectionReason}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-500 tabular-nums pt-1 border-t border-slate-100">
                          <div className="flex items-center gap-1.5 min-w-0 truncate">
                            <span>
                              {cand.sourceKind === 'pptx_slide'
                                ? `Slide ${cand.sourceIndex}/${cand.totalSourceItems}`
                                : `Sec ${cand.sourceIndex}/${cand.totalSourceItems}`}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{SLIDE_TYPE_LABELS[cand.slideType]}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-emerald-700">
                              {cand.governanceLabel}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenDocument(cand.documentId, 'doc-preview')}
                            title={`Open ${cand.fileName}`}
                            className="inline-flex items-center gap-1 text-[#4C4CDE] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <span className="max-w-[110px] truncate">{cand.fileName}</span>
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3 max-h-[720px] overflow-y-auto pr-1">
                {filteredCandidates.map((cand) => {
                  const inTray = trayIdSet.has(cand.candidateId);
                  const isBookmarked = bookmarkedIds.has(cand.candidateId);

                  return (
                    <div
                      key={cand.candidateId}
                      data-testid={`compiler-candidate-${cand.candidateId}`}
                      className={`p-3.5 rounded-xl border transition-colors flex flex-col sm:flex-row gap-4 ${
                        inTray
                          ? 'bg-[#EEF0FF]/45 border-[#4C4CDE]/40'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {/* Live 16:9 PPTX Canvas Slide Thumbnail */}
                      <button
                        type="button"
                        onClick={() => openSlideInspector(cand.candidateId)}
                        title="Open full-screen slide preview"
                        className="group relative w-full sm:w-60 md:w-64 shrink-0 text-left rounded-lg overflow-hidden cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#4C4CDE] self-start"
                      >
                        <PptxSlideThumbnail
                          documentId={cand.documentId}
                          sourceKind={cand.sourceKind}
                          sourceIndex={cand.sourceIndex}
                          totalSourceItems={cand.totalSourceItems}
                          title={cand.title}
                          fileName={cand.fileName}
                          verbatimLines={cand.verbatimLines}
                          excerpt={cand.excerpt}
                          visualPreview={cand.visualPreview}
                          enableLiveRender
                          className={
                            inTray
                              ? 'border-[#4C4CDE]/50'
                              : 'group-hover:border-[#4C4CDE]/40 transition-colors'
                          }
                        />
                        <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-medium opacity-100 md:opacity-0 md:group-hover:opacity-100 group-focus-visible:opacity-100 atlas-touch-reveal transition-opacity">
                          <Maximize2 className="w-2.5 h-2.5" />
                          <span>Inspect</span>
                        </span>
                      </button>

                      {/* Verbatim Details & Quiet Unboxed Metadata */}
                      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold text-slate-900 leading-snug line-clamp-1">
                              {cand.title}
                            </h3>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                data-testid={`bookmark-slide-${cand.candidateId}`}
                                onClick={() => void handleToggleBookmark(cand.candidateId)}
                                aria-label={
                                  isBookmarked
                                    ? `Remove bookmark for ${cand.title}`
                                    : `Bookmark ${cand.title}`
                                }
                                title={
                                  isBookmarked
                                    ? 'Remove slide bookmark'
                                    : 'Bookmark slide for reuse'
                                }
                                className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                  isBookmarked
                                    ? 'border-[#4C4CDE]/30 bg-[#EEF0FF] text-[#4C4CDE]'
                                    : 'border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <Bookmark
                                  className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSlideInTray(cand)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                  inTray
                                    ? 'bg-[#4C4CDE] text-white hover:bg-[#3E3EC8]'
                                    : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                                }`}
                              >
                                {inTray ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    <span>In Deck</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Add</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          {cand.selectionReason && (
                            <p className="text-[11px] font-medium text-[#4C4CDE] mt-0.5 truncate">
                              {cand.selectionReason}
                            </p>
                          )}

                          <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                            {cand.excerpt ||
                              cand.verbatimLines.join(' · ') ||
                              'Visual / graphic slide preserved verbatim.'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-500">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0 tabular-nums">
                            <span>
                              {cand.sourceKind === 'pptx_slide'
                                ? `Slide ${cand.sourceIndex}/${cand.totalSourceItems}`
                                : `Sec ${cand.sourceIndex}/${cand.totalSourceItems}`}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-emerald-700">
                              {cand.governanceLabel}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{SLIDE_TYPE_LABELS[cand.slideType]}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[180px]" title={cand.fileName}>
                              {cand.fileName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              v{cand.version} · {formatShortDate(cand.lastVerifiedOrUpdatedAt)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenDocument(cand.documentId, 'doc-preview')}
                            className="inline-flex items-center gap-1 text-[#4C4CDE] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <span>Source</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN (5/12): Compilation Tray, Output Manifest & History */}
        <aside
          className={`xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden xl:sticky xl:top-20 min-w-0 ${
            mobilePane === 'tray' ? 'block' : 'hidden xl:block'
          }`}
        >
          {/* Segmented Tabs */}
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 overflow-x-auto">
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setRightTab('tray')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                  rightTab === 'tray'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Deck Tray ({traySlides.length})
              </button>
              <button
                type="button"
                data-testid="compiler-tab-drafts"
                onClick={() => setRightTab('drafts')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                  rightTab === 'drafts'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Drafts ({savedDrafts.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('output')}
                disabled={!compiledResult}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  rightTab === 'output'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Output
              </button>
              <button
                type="button"
                onClick={() => setRightTab('history')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                  rightTab === 'history'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                History ({history.length})
              </button>
            </div>
          </div>

          {/* TAB 1: COMPILATION TRAY */}
          {rightTab === 'tray' && (
            <div className="p-4 space-y-4">
              {/* Quiet Compilation Metrics */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-1.5 tabular-nums">
                  <span className="font-semibold text-slate-900">{traySlides.length} slides</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {distinctPptxTemplatesInTray}{' '}
                    {distinctPptxTemplatesInTray === 1 ? 'PPTX template' : 'PPTX templates'} preserved verbatim
                  </span>
                </div>
                {traySlides.length > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => applyTrayOrder('recommended')}
                      className="text-[#4C4CDE] hover:underline font-medium whitespace-nowrap cursor-pointer"
                    >
                      Auto-order flow
                    </button>
                    <span aria-hidden="true" className="text-slate-300">
                      |
                    </span>
                    <button
                      type="button"
                      onClick={() => applyTrayOrder('source')}
                      className="text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap cursor-pointer"
                    >
                      Group by source
                    </button>
                  </div>
                )}
              </div>

              {traySlides.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <Layers className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="text-sm font-medium text-slate-800">Your deck tray is empty</p>
                  <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                    Add verified slides from one or multiple source decks on the left. Original fonts, colors, layouts, and mixed templates remain completely untouched.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {traySlides.map((slide, idx) => (
                    <div
                      key={slide.candidateId}
                      data-testid={`tray-slide-${idx + 1}`}
                      draggable
                      onDragStart={(e) => {
                        setTrayDragIndex(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (trayDragOverIndex !== idx) setTrayDragOverIndex(idx);
                      }}
                      onDragLeave={() => {
                        if (trayDragOverIndex === idx) setTrayDragOverIndex(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from =
                          trayDragIndex !== null
                            ? trayDragIndex
                            : Number(e.dataTransfer.getData('text/plain'));
                        if (Number.isInteger(from) && from !== idx) {
                          reorderTraySlide(from, idx);
                        }
                        setTrayDragIndex(null);
                        setTrayDragOverIndex(null);
                      }}
                      onDragEnd={() => {
                        setTrayDragIndex(null);
                        setTrayDragOverIndex(null);
                      }}
                      className={`p-2.5 rounded-lg border flex items-center gap-2 transition-colors ${
                        trayDragIndex === idx
                          ? 'opacity-50 border-[#4C4CDE] bg-[#EEF0FF]/40'
                          : trayDragOverIndex === idx
                            ? 'border-[#4C4CDE] ring-2 ring-[#4C4CDE]/30 bg-[#EEF0FF]/40'
                            : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <span
                        title="Drag to reorder"
                        className="text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                      <span className="w-5 text-center text-xs font-mono font-semibold text-slate-500 tabular-nums shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <button
                        type="button"
                        onClick={() => openSlideInspector(slide.candidateId)}
                        title={`Inspect ${slide.title}`}
                        className="w-16 shrink-0 rounded overflow-hidden cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#4C4CDE]"
                      >
                        <PptxSlideThumbnail
                          documentId={slide.documentId}
                          sourceKind={slide.sourceKind}
                          sourceIndex={slide.sourceIndex}
                          totalSourceItems={slide.totalSourceItems}
                          title={slide.title}
                          fileName={slide.fileName}
                          verbatimLines={slide.verbatimLines}
                          excerpt={slide.excerpt}
                          visualPreview={slide.visualPreview}
                          enableLiveRender
                          className="rounded"
                        />
                      </button>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {slide.title}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5 tabular-nums">
                          {slide.fileName} ·{' '}
                          {slide.sourceKind === 'pptx_slide'
                            ? `Slide ${slide.sourceIndex}`
                            : `Section ${slide.sourceIndex}`}{' '}
                          · {slide.governanceLabel}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveTraySlide(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`Move slide ${idx + 1} up`}
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveTraySlide(idx, 1)}
                          disabled={idx === traySlides.length - 1}
                          aria-label={`Move slide ${idx + 1} down`}
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeTraySlide(slide.candidateId)}
                          aria-label={`Remove slide ${idx + 1}`}
                          className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Standard Title Slide Option + Compile Action */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeStandardTitle && !trayHasTitleSlide}
                    disabled={trayHasTitleSlide}
                    onChange={(e) => setIncludeStandardTitle(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#4C4CDE] focus:ring-[#4C4CDE]"
                  />
                  <span className="leading-snug">
                    Prepend standard 1CloudHub title slide if no source title slide is selected
                    {trayHasTitleSlide && (
                      <span className="block text-[11px] text-slate-400 mt-0.5">
                        A verified source title slide is already in your tray.
                      </span>
                    )}
                  </span>
                </label>

                <div className="space-y-2">
                  <button
                    type="button"
                    data-testid="tray-visual-review-btn"
                    onClick={openSideBySideReview}
                    disabled={activeCandidates.length === 0 && traySlides.length === 0}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Columns2 className="w-3.5 h-3.5 text-[#4C4CDE]" />
                    <span>Visual Side-by-Side Review Before Compiling</span>
                  </button>

                  {/* Inline Save as Draft or Team Template Form */}
                  {saveFormOpen && traySlides.length > 0 && (
                    <form
                      onSubmit={handleSaveDraft}
                      data-testid="save-draft-form"
                      className="p-3 rounded-lg border border-[#4C4CDE]/30 bg-[#EEF0FF]/35 space-y-2.5"
                    >
                      <input
                        type="text"
                        value={draftNameInput}
                        onChange={(e) => setDraftNameInput(e.target.value)}
                        placeholder="Draft or template name (e.g., Healthcare Executive Pitch)"
                        maxLength={120}
                        required
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-[#4C4CDE]"
                      />
                      <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={saveAsSharedTemplate}
                          onChange={(e) => setSaveAsSharedTemplate(e.target.checked)}
                          className="rounded border-slate-300 text-[#4C4CDE] focus:ring-[#4C4CDE]"
                        />
                        <span>Share as reusable team template</span>
                      </label>
                      <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={saveAutoUpdateLatest}
                          onChange={(e) => setSaveAutoUpdateLatest(e.target.checked)}
                          className="rounded border-slate-300 text-[#4C4CDE] focus:ring-[#4C4CDE]"
                        />
                        <span>Auto-update to latest verified versions when reopened</span>
                      </label>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setSaveFormOpen(false)}
                          className="px-2.5 py-1 rounded-md text-xs text-slate-600 hover:bg-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingDraft || !draftNameInput.trim()}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-[#4C4CDE] hover:bg-[#3E3EC8] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                        >
                          {savingDraft ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Save className="w-3 h-3" />
                          )}
                          <span>Save</span>
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="compiler-tray-compile-btn"
                      onClick={handleCompileDeck}
                      disabled={compiling || traySlides.length === 0}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#4C4CDE] hover:bg-[#3E3EC8] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-medium transition-colors cursor-pointer"
                    >
                      {compiling ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Compiling PowerPoint...</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          <span>Compile &amp; Download .pptx</span>
                        </>
                      )}
                    </button>
                    {traySlides.length > 0 && (
                      <>
                        <button
                          type="button"
                          data-testid="open-save-draft-btn"
                          onClick={() => {
                            if (!saveFormOpen) {
                              setDraftNameInput(
                                (activeSearchQuery || requestInput || '').slice(0, 80) ||
                                  `Pitch Deck (${traySlides.length} slides)`,
                              );
                            }
                            setSaveFormOpen((o) => !o);
                          }}
                          title="Save draft or reusable team template"
                          className="inline-flex items-center gap-1 px-3 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTraySlides([]);
                            setSaveFormOpen(false);
                          }}
                          className="px-3 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 whitespace-nowrap cursor-pointer"
                        >
                          Clear
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 leading-relaxed flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    Speaker notes &amp; hidden XML traceability embedded on every slide; logged to audit history.
                  </span>
                </p>
              </div>
            </div>
          )}

          {/* TAB 1B: SAVED DRAFTS & REUSABLE TEAM TEMPLATES */}
          {rightTab === 'drafts' && (
            <div className="p-4 space-y-3" data-testid="compiler-drafts-panel">
              {loadingDrafts ? (
                <div className="space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-16 rounded-lg bg-slate-100 animate-pulse" />
                  ))}
                </div>
              ) : savedDrafts.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <FolderOpen className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="text-sm font-medium text-slate-800">
                    No saved drafts or team templates yet
                  </p>
                  <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                    Build a slide sequence in Deck Tray and click Save to keep a personal draft or publish a reusable template for Sales and Presales.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                  {savedDrafts.map((draft) => {
                    const canModify = draft.creatorUid === user.uid || isAdmin;
                    const uniqueDecks = new Set(draft.slides.map((s) => s.documentId)).size;
                    const drift = catalogData
                      ? analyzeDraftVersionDrift(draft.slides, catalogData.candidates)
                      : null;
                    return (
                      <div
                        key={draft.id}
                        data-testid={`saved-draft-${draft.id}`}
                        className={`p-3 rounded-lg border space-y-2 ${
                          drift && drift.outdatedCount > 0
                            ? 'border-amber-200 bg-amber-50/35'
                            : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {draft.name}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                              <span
                                className={
                                  draft.isShared
                                    ? 'text-[#4C4CDE] font-medium'
                                    : 'text-slate-600 font-medium'
                                }
                              >
                                {draft.isShared ? 'Team Template' : 'Personal Draft'}
                              </span>{' '}
                              · {draft.slides.length}{' '}
                              {draft.slides.length === 1 ? 'slide' : 'slides'} · {uniqueDecks}{' '}
                              {uniqueDecks === 1 ? 'source' : 'sources'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleReopenDraft(draft)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#4C4CDE] hover:bg-[#3E3EC8] text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <FolderOpen className="w-3 h-3" />
                            <span>Reopen</span>
                          </button>
                        </div>

                        {drift && drift.hasDrift && (
                          <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900">
                            <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                              <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                              {drift.outdatedCount > 0 && (
                                <span>
                                  {drift.outdatedCount} slide{drift.outdatedCount === 1 ? '' : 's'} updated upstream
                                </span>
                              )}
                              {drift.outdatedCount > 0 && drift.missingCount > 0 && <span>·</span>}
                              {drift.missingCount > 0 && (
                                <span>{drift.missingCount} unavailable</span>
                              )}
                            </span>
                            <div className="flex flex-wrap items-center gap-2.5">
                              <button
                                type="button"
                                data-testid={`compare-draft-diff-${draft.id}`}
                                onClick={() => setDiffDraftId(draft.id)}
                                className="inline-flex items-center gap-1 text-amber-950 hover:underline font-semibold cursor-pointer"
                              >
                                <GitCompare className="w-3 h-3" />
                                <span>Compare Diff</span>
                              </button>
                              {canModify && (
                                <button
                                  type="button"
                                  disabled={busyDraftId === draft.id}
                                  onClick={() => void handleRefreshDraftToLatest(draft)}
                                  className="inline-flex items-center gap-1 text-amber-900 hover:underline font-semibold cursor-pointer disabled:opacity-40"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>Auto-Swap All</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {draft.requestText && (
                          <p className="text-[11px] text-slate-600 line-clamp-1">
                            {draft.requestText}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-400">
                          <span className="truncate tabular-nums">
                            {draft.creatorName} · {formatShortDate(draft.updatedAt)}
                          </span>
                          {canModify && (
                            <div className="flex items-center gap-2.5 shrink-0">
                              <button
                                type="button"
                                disabled={busyDraftId === draft.id}
                                onClick={() => void handleToggleAutoUpdateDraft(draft)}
                                className={`inline-flex items-center gap-1 font-medium cursor-pointer disabled:opacity-40 ${
                                  draft.autoUpdateToLatest
                                    ? 'text-emerald-700'
                                    : 'text-slate-500 hover:text-slate-800'
                                }`}
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>{draft.autoUpdateToLatest ? 'Auto-sync On' : 'Auto-sync Off'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyDraftId === draft.id}
                                onClick={() => void handleToggleShareDraft(draft)}
                                className="inline-flex items-center gap-1 text-slate-600 hover:text-[#4C4CDE] font-medium cursor-pointer disabled:opacity-40"
                              >
                                <Share2 className="w-3 h-3" />
                                <span>{draft.isShared ? 'Unshare' : 'Share'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyDraftId === draft.id}
                                onClick={() => void handleDeleteDraft(draft)}
                                aria-label={`Delete ${draft.name}`}
                                className="text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: COMPILED OUTPUT & TRACEABILITY MANIFEST */}
          {rightTab === 'output' && compiledResult && (
            <div className="p-4 space-y-4" data-testid="compiler-output-manifest">
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-emerald-950 truncate">
                      {compiledResult.fileName}
                    </p>
                    <p className="text-[11px] text-emerald-800 mt-0.5 tabular-nums">
                      {compiledResult.slideCount} slides · {compiledResult.sourceDocuments.length}{' '}
                      governed {compiledResult.sourceDocuments.length === 1 ? 'source' : 'sources'}{' '}
                      · Compiled {formatDateTime(compiledResult.assembledAt)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => triggerDownload(compiledResult.assemblyId, compiledResult.fileName)}
                  disabled={downloadingId === compiledResult.assemblyId}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium cursor-pointer"
                >
                  {downloadingId === compiledResult.assemblyId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>Download .pptx Again</span>
                </button>
              </div>

              <div className="space-y-2 max-h-[430px] overflow-y-auto pr-1">
                <p className="text-xs font-semibold text-slate-800">
                  Slide-by-Slide Source Traceability
                </p>
                {compiledResult.manifest.map((entry) => {
                  const expanded = expandedNotesSlide === entry.outputSlideNumber;
                  return (
                    <div
                      key={entry.outputSlideNumber}
                      className="rounded-lg border border-slate-200 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedNotesSlide(expanded ? null : entry.outputSlideNumber)
                        }
                        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-900 truncate tabular-nums">
                            {String(entry.outputSlideNumber).padStart(2, '0')}. {entry.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {entry.fileName} · {entry.sourceSlideOrSection} · {entry.governanceStatus}
                          </p>
                        </div>
                        {expanded ? (
                          <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                      </button>
                      {expanded && (
                        <div className="px-3 pb-3 pt-2 border-t border-slate-100 bg-slate-50 space-y-2">
                          <p className="text-[11px] font-medium text-slate-600">
                            Embedded Speaker Notes Metadata
                          </p>
                          <pre className="text-[11px] font-mono text-slate-700 whitespace-pre-wrap leading-relaxed">
                            {entry.speakerNotesTraceability}
                          </pre>
                          {entry.documentId && (
                            <button
                              type="button"
                              onClick={() => onOpenDocument(entry.documentId!, 'doc-preview')}
                              className="inline-flex items-center gap-1 text-[11px] text-[#4C4CDE] hover:underline font-medium cursor-pointer"
                            >
                              <span>Inspect original source document</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: RECENT AUDIT HISTORY */}
          {rightTab === 'history' && (
            <div className="p-4 space-y-3">
              {loadingHistory ? (
                <div className="space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-16 rounded-lg bg-slate-100 animate-pulse" />
                  ))}
                </div>
              ) : history.length === 0 ? (
                <div className="py-10 text-center space-y-1.5">
                  <Clock className="w-6 h-6 text-slate-300 mx-auto" />
                  <p className="text-sm font-medium text-slate-800">No compiled decks yet</p>
                  <p className="text-xs text-slate-500">
                    Every assembled deck is recorded in the platform audit log with its source files and timestamp.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-lg border border-slate-200 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {item.fileName}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {item.slideCount} slides · {item.sourceDocuments.length}{' '}
                            {item.sourceDocuments.length === 1 ? 'source' : 'sources'} ·{' '}
                            {formatDateTime(item.assembledAt)}
                          </p>
                        </div>
                        {item.downloadable && (
                          <button
                            type="button"
                            onClick={() => triggerDownload(item.assemblyId, item.fileName)}
                            disabled={downloadingId === item.assemblyId}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-[11px] font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {downloadingId === item.assemblyId ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>Download</span>
                          </button>
                        )}
                      </div>
                      {item.requestText && (
                        <p className="text-[11px] text-slate-600 line-clamp-2">
                          {item.requestText}
                        </p>
                      )}
                      {item.sourceDocuments.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                          <FileText className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">
                            {item.sourceDocuments.map((s) => s.fileName).join(' · ')}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Visual Side-by-Side Thumbnail Review Modal */}
      <SlideThumbnailReviewModal
        open={reviewModalOpen}
        onClose={() => {
          setReviewModalOpen(false);
          setInitialInspectorSlideId(null);
        }}
        initialInspectorSlideId={initialInspectorSlideId}
        requestSummary={activeSearchQuery || requestInput.trim()}
        candidates={activeCandidates as DeckCandidateSlide[]}
        traySlides={traySlides as DeckCandidateSlide[]}
        compiling={compiling}
        includeStandardTitle={includeStandardTitle}
        trayHasTitleSlide={trayHasTitleSlide}
        onChangeIncludeStandardTitle={setIncludeStandardTitle}
        onToggleSlide={(slide) => toggleSlideInTray(slide as CandidateItem)}
        onMoveTraySlide={moveTraySlide}
        onReorderTraySlide={reorderTraySlide}
        onRemoveTraySlide={removeTraySlide}
        onApplyTrayOrder={applyTrayOrder}
        onSelectDeckSlides={(slides, mode) =>
          handleSelectDeckSlides(slides as CandidateItem[], mode)
        }
        bookmarkedIds={bookmarkedIds}
        onToggleBookmark={(candidateId) => void handleToggleBookmark(candidateId)}
        onOpenDocument={onOpenDocument}
        onExecuteCompile={handleCompileDeck}
      />

      {/* Side-by-Side Slide Version Diff Modal */}
      {(() => {
        const diffDraft = diffDraftId ? savedDrafts.find((d) => d.id === diffDraftId) ?? null : null;
        return (
          <SlideDiffModal
            open={Boolean(diffDraft)}
            draft={diffDraft}
            candidates={Array.from(buildCandidateLookup().values()) as DeckCandidateSlide[]}
            canModify={Boolean(diffDraft && (diffDraft.creatorUid === user.uid || isAdmin))}
            busy={Boolean(diffDraft && busyDraftId === diffDraft.id)}
            onClose={() => setDiffDraftId(null)}
            onApplyUpdates={async (selectedIds) => {
              if (diffDraft) await handleApplySelectedDraftUpdates(diffDraft, selectedIds);
            }}
            onAutoSwapAll={async () => {
              if (diffDraft) {
                await handleRefreshDraftToLatest(diffDraft);
                setDiffDraftId(null);
              }
            }}
            onToggleAutoSync={async () => {
              if (diffDraft) await handleToggleAutoUpdateDraft(diffDraft);
            }}
            onOpenSourceDocument={(docId) => onOpenDocument(docId, 'doc-preview')}
          />
        );
      })()}
    </div>
  );
};
