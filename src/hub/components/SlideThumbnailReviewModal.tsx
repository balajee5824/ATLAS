import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  Check,
  Columns2,
  Download,
  ExternalLink,
  GripVertical,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DECK_TOPIC_CHIPS,
  groupCandidatesBySourceDeck,
  matchesDeckTopicChip,
  SLIDE_TYPE_LABELS,
  type DeckCandidateSlide,
} from '../../utils/deckAssembly';
import { formatShortDate } from '../sourceMeta';
import { PptxSlideThumbnail } from './PptxSlideThumbnail';

export interface SlideThumbnailReviewModalProps<T extends DeckCandidateSlide = DeckCandidateSlide> {
  open: boolean;
  onClose: () => void;
  requestSummary: string;
  /** All retrieved/available candidate slides across source presentations */
  candidates: T[];
  /** Currently selected slides in exact compilation sequence */
  traySlides: T[];
  compiling: boolean;
  includeStandardTitle: boolean;
  trayHasTitleSlide: boolean;
  onChangeIncludeStandardTitle: (next: boolean) => void;
  onToggleSlide: (slide: T) => void;
  onMoveTraySlide: (index: number, delta: -1 | 1) => void;
  onReorderTraySlide?: (fromIndex: number, toIndex: number) => void;
  onRemoveTraySlide: (candidateId: string) => void;
  onApplyTrayOrder: (mode: 'recommended' | 'source') => void;
  onSelectDeckSlides: (slides: T[], mode: 'add' | 'remove') => void;
  bookmarkedIds?: Set<string>;
  onToggleBookmark?: (candidateId: string) => void;
  initialInspectorSlideId?: string | null;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onExecuteCompile: () => Promise<void> | void;
}

type ReviewViewMode = 'by_source' | 'sequence' | 'compare';

export function SlideThumbnailReviewModal<T extends DeckCandidateSlide>({
  open,
  onClose,
  requestSummary,
  candidates,
  traySlides,
  compiling,
  includeStandardTitle,
  trayHasTitleSlide,
  onChangeIncludeStandardTitle,
  onToggleSlide,
  onMoveTraySlide,
  onReorderTraySlide,
  onRemoveTraySlide,
  onApplyTrayOrder,
  onSelectDeckSlides,
  bookmarkedIds,
  onToggleBookmark,
  initialInspectorSlideId = null,
  onOpenDocument,
  onExecuteCompile,
}: SlideThumbnailReviewModalProps<T>) {
  const [viewMode, setViewMode] = useState<ReviewViewMode>('by_source');
  const [filterText, setFilterText] = useState('');
  const [onlySelectedInColumns, setOnlySelectedInColumns] = useState(false);
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [inspectorSlideId, setInspectorSlideId] = useState<string | null>(null);
  const [inspectorZoom, setInspectorZoom] = useState<number>(100);

  // Merge candidates and traySlides so every slide in the tray is always visible even after a second search
  const reviewPool = useMemo(() => {
    const seen = new Set<string>();
    const combined: T[] = [];
    for (const s of candidates) {
      if (!seen.has(s.candidateId)) {
        seen.add(s.candidateId);
        combined.push(s);
      }
    }
    for (const s of traySlides) {
      if (!seen.has(s.candidateId)) {
        seen.add(s.candidateId);
        combined.push(s);
      }
    }
    return combined;
  }, [candidates, traySlides]);

  const trayPositionMap = useMemo(() => {
    const map = new Map<string, number>();
    traySlides.forEach((s, idx) => map.set(s.candidateId, idx + 1));
    return map;
  }, [traySlides]);

  const trayIdSet = useMemo(() => new Set(traySlides.map((s) => s.candidateId)), [traySlides]);

  const topicChipCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const chip of DECK_TOPIC_CHIPS) {
      counts.set(
        chip.id,
        reviewPool.filter((c) => matchesDeckTopicChip(c, chip.id)).length,
      );
    }
    return counts;
  }, [reviewPool]);

  const bookmarkedCount = useMemo(
    () => (bookmarkedIds ? reviewPool.filter((c) => bookmarkedIds.has(c.candidateId)).length : 0),
    [reviewPool, bookmarkedIds],
  );

  const filteredPool = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return reviewPool.filter((c) => {
      if (onlySelectedInColumns && !trayIdSet.has(c.candidateId)) return false;
      if (topicFilter === 'bookmarked' && !bookmarkedIds?.has(c.candidateId)) return false;
      if (topicFilter !== 'all' && topicFilter !== 'bookmarked' && !matchesDeckTopicChip(c, topicFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.fileName.toLowerCase().includes(q) ||
        c.documentTitle.toLowerCase().includes(q) ||
        (c.selectionReason || '').toLowerCase().includes(q) ||
        c.excerpt.toLowerCase().includes(q)
      );
    });
  }, [reviewPool, filterText, onlySelectedInColumns, trayIdSet, topicFilter, bookmarkedIds]);

  const sourceGroups = useMemo(
    () => groupCandidatesBySourceDeck(filteredPool, trayIdSet),
    [filteredPool, trayIdSet],
  );

  const allSourceGroups = useMemo(
    () => groupCandidatesBySourceDeck(reviewPool, trayIdSet),
    [reviewPool, trayIdSet],
  );

  const distinctSelectedDeckCount = useMemo(() => {
    return new Set(traySlides.map((s) => s.documentId)).size;
  }, [traySlides]);

  // Seed initial Compare slots with slides from two distinct source decks whenever available
  useEffect(() => {
    if (!open || reviewPool.length === 0) return;
    const poolIds = new Set(reviewPool.map((c) => c.candidateId));
    const leftValid = compareLeftId && poolIds.has(compareLeftId);
    const rightValid = compareRightId && poolIds.has(compareRightId);
    if (leftValid && rightValid) return;

    const firstGroup = allSourceGroups[0];
    const secondGroup = allSourceGroups[1];
    const defaultLeft =
      firstGroup?.slides.find((s) => trayIdSet.has(s.candidateId))?.candidateId ||
      firstGroup?.slides[0]?.candidateId ||
      reviewPool[0]?.candidateId ||
      '';
    const defaultRight =
      secondGroup?.slides.find((s) => trayIdSet.has(s.candidateId))?.candidateId ||
      secondGroup?.slides[0]?.candidateId ||
      reviewPool.find((c) => c.candidateId !== defaultLeft)?.candidateId ||
      defaultLeft;

    if (!leftValid) setCompareLeftId(defaultLeft);
    if (!rightValid) setCompareRightId(defaultRight);
  }, [open, reviewPool, allSourceGroups, trayIdSet, compareLeftId, compareRightId]);

  // Reset modal view to By Source Deck when opened with multiple source decks, or Final Sequence if 1 deck
  useEffect(() => {
    if (!open) return;
    setFilterText('');
    setOnlySelectedInColumns(false);
    setTopicFilter('all');
    setDragIndex(null);
    setDragOverIndex(null);
    setViewMode(allSourceGroups.length >= 2 ? 'by_source' : 'sequence');
  }, [open, allSourceGroups.length]);

  useEffect(() => {
    if (open) {
      setInspectorSlideId(initialInspectorSlideId || null);
      setInspectorZoom(100);
    } else {
      setInspectorSlideId(null);
      setInspectorZoom(100);
    }
  }, [open, initialInspectorSlideId]);

  // Close on Escape, and navigate inspector with Left/Right arrow keys
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (inspectorSlideId) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setInspectorSlideId(null);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          const idx = reviewPool.findIndex((c) => c.candidateId === inspectorSlideId);
          if (idx >= 0 && reviewPool.length > 1) {
            e.preventDefault();
            const delta = e.key === 'ArrowRight' ? 1 : -1;
            const nextIdx = (idx + delta + reviewPool.length) % reviewPool.length;
            setInspectorSlideId(reviewPool[nextIdx].candidateId);
          }
          return;
        }
      }
      if (e.key === 'Escape' && !compiling) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, compiling, onClose, inspectorSlideId, reviewPool]);

  const openInspector = (slideId: string) => {
    setInspectorSlideId(slideId);
    setInspectorZoom(100);
  };

  if (!open || typeof document === 'undefined') return null;

  const candidateById = new Map(reviewPool.map((c) => [c.candidateId, c]));
  const compareLeft = candidateById.get(compareLeftId) || reviewPool[0] || null;
  const compareRight =
    candidateById.get(compareRightId) ||
    reviewPool.find((c) => c.candidateId !== compareLeft?.candidateId) ||
    compareLeft;

  const handlePinToCompare = (slide: T) => {
    if (!compareLeft || compareLeft.candidateId === slide.candidateId) {
      setCompareLeftId(slide.candidateId);
    } else if (compareLeft.documentId !== slide.documentId) {
      // Pin into right slot when comparing against a slide from another deck
      setCompareRightId(slide.candidateId);
    } else {
      setCompareLeftId(slide.candidateId);
    }
    setViewMode('compare');
  };

  const totalOutputSlides =
    traySlides.length + (!trayHasTitleSlide && includeStandardTitle && traySlides.length > 0 ? 1 : 0);

  const renderCompareSlot = (
    slotLabel: string,
    selectedSlide: T | null,
    onSelectId: (id: string) => void,
    testId: string,
  ) => {
    const pos = selectedSlide ? trayPositionMap.get(selectedSlide.candidateId) : undefined;
    const isIncluded = Boolean(pos);
    return (
      <div
        data-testid={testId}
        className="flex flex-col border border-slate-200 rounded-xl bg-white overflow-hidden h-full"
      >
        {/* Slot Selector Header */}
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0">
              {slotLabel}
            </span>
            <select
              aria-label={`Select slide for ${slotLabel}`}
              value={selectedSlide?.candidateId || ''}
              onChange={(e) => onSelectId(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 truncate focus:outline-none focus:border-[#4C4CDE]"
            >
              {allSourceGroups.map((group) => (
                <optgroup key={group.documentId} label={`${group.fileName} (${group.deckRoleLabel})`}>
                  {group.slides.map((s) => {
                    const orderNum = trayPositionMap.get(s.candidateId);
                    return (
                      <option key={s.candidateId} value={s.candidateId}>
                        {orderNum ? `[#${String(orderNum).padStart(2, '0')}] ` : ''}
                        {s.sourceKind === 'pptx_slide' ? `Slide ${s.sourceIndex}` : `Sec ${s.sourceIndex}`} —{' '}
                        {s.title}
                      </option>
                    );
                  })}
                </optgroup>
              ))}
            </select>
          </div>
          {selectedSlide && (
            <button
              type="button"
              onClick={() => onToggleSlide(selectedSlide)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isIncluded
                  ? 'bg-[#4C4CDE] text-white hover:bg-[#3E3EC8]'
                  : 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {isIncluded ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span className="tabular-nums">In Deck (#{pos})</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add to Deck</span>
                </>
              )}
            </button>
          )}
        </div>

        {selectedSlide ? (
          <div className="p-4 flex-1 flex flex-col gap-4 overflow-y-auto">
            {/* Large 16:9 Live Slide Render */}
            <PptxSlideThumbnail
              documentId={selectedSlide.documentId}
              sourceKind={selectedSlide.sourceKind}
              sourceIndex={selectedSlide.sourceIndex}
              totalSourceItems={selectedSlide.totalSourceItems}
              title={selectedSlide.title}
              fileName={selectedSlide.fileName}
              verbatimLines={selectedSlide.verbatimLines}
              excerpt={selectedSlide.excerpt}
              visualPreview={selectedSlide.visualPreview}
              enableLiveRender
            />

            {/* Unboxed Slide Provenance & Metadata */}
            <div className="space-y-1.5 pb-3 border-b border-slate-100">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                  {selectedSlide.title}
                </h3>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openInspector(selectedSlide.candidateId)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Inspect</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDocument(selectedSlide.documentId, 'doc-preview');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#4C4CDE] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    <span>Open source</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
              {selectedSlide.selectionReason && (
                <p className="text-xs font-medium text-[#4C4CDE]">{selectedSlide.selectionReason}</p>
              )}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                <span className="font-medium text-emerald-700">{selectedSlide.governanceLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedSlide.fileName}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {selectedSlide.sourceKind === 'pptx_slide'
                    ? `Slide ${selectedSlide.sourceIndex} of ${selectedSlide.totalSourceItems}`
                    : `Section ${selectedSlide.sourceIndex} of ${selectedSlide.totalSourceItems}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>{SLIDE_TYPE_LABELS[selectedSlide.slideType]}</span>
                <span aria-hidden="true">·</span>
                <span>
                  v{selectedSlide.version} · {formatShortDate(selectedSlide.lastVerifiedOrUpdatedAt)}
                </span>
              </div>
              {selectedSlide.visualPreview && (
                <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 tabular-nums">
                  {selectedSlide.visualPreview.fontFamily && (
                    <>
                      <span>Font: {selectedSlide.visualPreview.fontFamily}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>{selectedSlide.visualPreview.shapeCount} shapes</span>
                  {selectedSlide.visualPreview.imageCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{selectedSlide.visualPreview.imageCount} embedded images</span>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Verbatim Copy Inspection */}
            <div className="space-y-1.5 flex-1">
              <p className="text-xs font-medium text-slate-700">Verbatim slide text</p>
              {selectedSlide.verbatimLines.length > 0 ? (
                <ul className="space-y-1 text-xs text-slate-600 leading-relaxed max-h-40 overflow-y-auto pr-1">
                  {selectedSlide.verbatimLines.map((line, i) => (
                    <li key={i} className="leading-snug">
                      {line}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">
                  Visual or graphic-only slide preserved verbatim from source file.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="p-8 text-center text-xs text-slate-500">No slide selected to compare.</div>
        )}
      </div>
    );
  };

  return createPortal(
    <div
      className="atlas-app-shell workspace-theme fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Visual Side-by-Side Slide Review"
      data-testid="visual-review-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !compiling) onClose();
      }}
    >
      <div className="atlas-glass-modal border border-slate-200/80 w-full max-w-7xl h-[90vh] flex flex-col overflow-hidden glean-modal-enter">
        {/* Top Modal Bar */}
        <header className="px-6 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-4 shrink-0 atlas-topbar-glass">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              Visual Side-by-Side Slide Review
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate max-w-2xl tabular-nums">
              {allSourceGroups.length}{' '}
              {allSourceGroups.length === 1 ? 'source presentation' : 'source presentations'} ·{' '}
              {traySlides.length} of {reviewPool.length} candidate slides included
              {requestSummary ? ` · ${requestSummary}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* View Mode Segmented Control */}
            <div
              role="tablist"
              aria-label="Review layout mode"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'by_source'}
                data-testid="review-tab-by-source"
                onClick={() => setViewMode('by_source')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  viewMode === 'by_source'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>By Source Deck ({allSourceGroups.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'sequence'}
                data-testid="review-tab-sequence"
                onClick={() => setViewMode('sequence')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                  viewMode === 'sequence'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Final Sequence ({traySlides.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'compare'}
                data-testid="review-tab-compare"
                onClick={() => setViewMode('compare')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  viewMode === 'compare'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Compare 2 Slides</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={compiling}
              aria-label="Close visual review"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Contextual Toolbar for By-Source or Sequence Mode */}
        {viewMode === 'by_source' && (
          <div className="bg-slate-50 border-b border-slate-200 shrink-0">
            <div className="px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter candidate slides by title, deck, or topic..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#4C4CDE]"
                />
              </div>

              <div className="flex items-center gap-3 text-xs">
                <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setOnlySelectedInColumns(false)}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                      !onlySelectedInColumns
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All candidates ({reviewPool.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlySelectedInColumns(true)}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                      onlySelectedInColumns
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Included only ({traySlides.length})
                  </button>
                </div>
                <span className="text-slate-500 hidden md:inline">
                  Click any slide to include/remove, or Compare to inspect two slides side-by-side.
                </span>
              </div>
            </div>

            {/* Topic & Bookmark Filter Chips */}
            <div className="px-6 pb-2.5 flex items-center gap-1.5 overflow-x-auto text-[11px]">
              <button
                type="button"
                onClick={() => setTopicFilter('all')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  topicFilter === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                All Topics
              </button>
              {onToggleBookmark && (
                <button
                  type="button"
                  onClick={() =>
                    setTopicFilter((prev) => (prev === 'bookmarked' ? 'all' : 'bookmarked'))
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                    topicFilter === 'bookmarked'
                      ? 'bg-[#4C4CDE] text-white'
                      : 'bg-[#EEF0FF] text-[#4C4CDE] hover:bg-[#E1E5FF]'
                  }`}
                >
                  <Bookmark className="w-3 h-3" />
                  <span>Bookmarked ({bookmarkedCount})</span>
                </button>
              )}
              {DECK_TOPIC_CHIPS.filter((chip) => (topicChipCounts.get(chip.id) ?? 0) > 0).map(
                (chip) => {
                  const count = topicChipCounts.get(chip.id) ?? 0;
                  const active = topicFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() =>
                        setTopicFilter((prev) => (prev === chip.id ? 'all' : chip.id))
                      }
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                        active
                          ? 'bg-[#4C4CDE] text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {chip.label} ({count})
                    </button>
                  );
                },
              )}
            </div>
          </div>
        )}

        {viewMode === 'sequence' && (
          <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
            <span className="text-slate-600 tabular-nums">
              Final compilation order: <strong className="text-slate-900">{traySlides.length}</strong>{' '}
              verbatim {traySlides.length === 1 ? 'slide' : 'slides'} across{' '}
              <strong className="text-slate-900">{distinctSelectedDeckCount}</strong>{' '}
              {distinctSelectedDeckCount === 1 ? 'presentation' : 'presentations'}
              {traySlides.length > 1 && (
                <span className="hidden sm:inline text-slate-500">
                  {' '}
                  · Drag slide cards to reorder
                </span>
              )}
            </span>
            {traySlides.length > 1 && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onApplyTrayOrder('recommended')}
                  className="text-[#4C4CDE] hover:underline font-medium whitespace-nowrap cursor-pointer"
                >
                  Auto-order pitch flow
                </button>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => onApplyTrayOrder('source')}
                  className="text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap cursor-pointer"
                >
                  Group by source deck
                </button>
              </div>
            )}
          </div>
        )}

        {viewMode === 'compare' && (
          <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
            <span className="text-slate-600">
              Inspect visual layout, branding, and verbatim copy side-by-side across source presentations before compiling.
            </span>
            <button
              type="button"
              onClick={() => {
                setCompareLeftId(compareRightId);
                setCompareRightId(compareLeftId);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-medium whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Swap Left / Right</span>
            </button>
          </div>
        )}

        {/* Main Scrollable Review Viewport */}
        <div className="flex-1 overflow-hidden bg-slate-50/50">
          {/* VIEW 1: SIDE-BY-SIDE SOURCE PRESENTATION COLUMNS */}
          {viewMode === 'by_source' && (
            <div className="h-full overflow-x-auto overflow-y-hidden p-5">
              {sourceGroups.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-2">
                  <Layers className="w-7 h-7 text-slate-300" />
                  <p className="text-sm font-medium text-slate-800">No slides match your filter</p>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterText('');
                      setOnlySelectedInColumns(false);
                      setTopicFilter('all');
                    }}
                    className="text-xs font-medium text-[#4C4CDE] hover:underline cursor-pointer"
                  >
                    Clear filter
                  </button>
                </div>
              ) : (
                <div
                  data-testid="review-source-columns"
                  className={`h-full grid gap-5 ${
                    sourceGroups.length === 1
                      ? 'grid-cols-1 max-w-3xl mx-auto'
                      : sourceGroups.length === 2
                        ? 'grid-cols-1 lg:grid-cols-2'
                        : 'grid-flow-col auto-cols-[minmax(min(360px,calc(100vw-2.5rem)),1fr)]'
                  }`}
                >
                  {sourceGroups.map((group) => {
                    const allInGroupSelected = group.slides.every((s) => trayIdSet.has(s.candidateId));
                    return (
                      <section
                        key={group.documentId}
                        data-testid={`review-source-column-${group.documentId}`}
                        className="h-full flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden min-h-0"
                      >
                        {/* Column Header */}
                        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/80 space-y-1 shrink-0">
                          <div className="flex items-start justify-between gap-2">
                            <h3
                              className="text-xs font-semibold text-slate-900 truncate"
                              title={group.fileName}
                            >
                              {group.fileName}
                            </h3>
                            <button
                              type="button"
                              onClick={() =>
                                onSelectDeckSlides(
                                  group.slides,
                                  allInGroupSelected ? 'remove' : 'add',
                                )
                              }
                              className="text-[11px] font-medium text-[#4C4CDE] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {allInGroupSelected ? 'Remove deck' : 'Include all'}
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                            <span className="truncate">{group.deckRoleLabel}</span>
                            <span className="shrink-0 font-medium text-slate-700">
                              {group.selectedCount} of {group.slides.length} selected
                            </span>
                          </div>
                        </div>

                        {/* Column Thumbnail Cards */}
                        <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
                          {group.slides.map((slide) => {
                            const orderPos = trayPositionMap.get(slide.candidateId);
                            const isSelected = Boolean(orderPos);
                            return (
                              <article
                                key={slide.candidateId}
                                data-testid={`review-thumb-${slide.candidateId}`}
                                className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
                                  isSelected
                                    ? 'border-[#4C4CDE] bg-[#EEF0FF]/35'
                                    : 'border-slate-200 bg-white hover:border-slate-300'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => onToggleSlide(slide)}
                                  className="block w-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#4C4CDE] rounded-lg"
                                  aria-label={`${isSelected ? 'Remove' : 'Include'} ${slide.title}`}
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
                                  />
                                </button>

                                <div className="space-y-1.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-slate-900 line-clamp-1">
                                        {isSelected && (
                                          <span className="font-mono text-[#4C4CDE] mr-1.5 tabular-nums">
                                            #{String(orderPos).padStart(2, '0')}
                                          </span>
                                        )}
                                        {slide.title}
                                      </p>
                                      {slide.selectionReason && (
                                        <p className="text-[11px] text-[#4C4CDE] truncate mt-0.5">
                                          {slide.selectionReason}
                                        </p>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {onToggleBookmark && (
                                        <button
                                          type="button"
                                          onClick={() => onToggleBookmark(slide.candidateId)}
                                          aria-label={
                                            bookmarkedIds?.has(slide.candidateId)
                                              ? `Remove bookmark for ${slide.title}`
                                              : `Bookmark ${slide.title}`
                                          }
                                          className={`p-1 rounded-md border transition-colors cursor-pointer ${
                                            bookmarkedIds?.has(slide.candidateId)
                                              ? 'border-[#4C4CDE]/30 bg-[#EEF0FF] text-[#4C4CDE]'
                                              : 'border-slate-200 bg-white text-slate-400 hover:text-slate-700'
                                          }`}
                                        >
                                          <Bookmark
                                            className={`w-3 h-3 ${
                                              bookmarkedIds?.has(slide.candidateId)
                                                ? 'fill-current'
                                                : ''
                                            }`}
                                          />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => onToggleSlide(slide)}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                                          isSelected
                                            ? 'bg-[#4C4CDE] text-white hover:bg-[#3E3EC8]'
                                            : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                                        }`}
                                      >
                                        {isSelected ? (
                                          <>
                                            <Check className="w-3 h-3" />
                                            <span>Included</span>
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

                                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-500 tabular-nums">
                                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                                      <span>
                                        {slide.sourceKind === 'pptx_slide'
                                          ? `Slide ${slide.sourceIndex}/${slide.totalSourceItems}`
                                          : `Sec ${slide.sourceIndex}/${slide.totalSourceItems}`}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>{SLIDE_TYPE_LABELS[slide.slideType]}</span>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-emerald-700 font-medium">
                                        {slide.governanceLabel}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2.5 shrink-0">
                                      <button
                                        type="button"
                                        data-testid={`inspect-slide-${slide.candidateId}`}
                                        onClick={() => openInspector(slide.candidateId)}
                                        className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap cursor-pointer"
                                      >
                                        <Maximize2 className="w-3 h-3" />
                                        <span>Inspect</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handlePinToCompare(slide)}
                                        className="text-[#4C4CDE] hover:underline font-medium whitespace-nowrap cursor-pointer"
                                      >
                                        Compare
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* VIEW 2: FINAL DECK FILMSTRIP (EXACT COMPILED ORDER) */}
          {viewMode === 'sequence' && (
            <div className="h-full overflow-y-auto p-5">
              {traySlides.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-2">
                  <Layers className="w-8 h-8 text-slate-300" />
                  <p className="text-sm font-medium text-slate-800">No slides selected for compilation</p>
                  <p className="text-xs text-slate-500 max-w-sm">
                    Switch to By Source Deck to pick verified slides from your retrieved presentations.
                  </p>
                  <button
                    type="button"
                    onClick={() => setViewMode('by_source')}
                    className="mt-1 px-3.5 py-1.5 rounded-lg bg-[#4C4CDE] text-white text-xs font-medium cursor-pointer"
                  >
                    Browse By Source Deck
                  </button>
                </div>
              ) : (
                <div
                  data-testid="review-sequence-grid"
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
                >
                  {traySlides.map((slide, idx) => (
                    <article
                      key={slide.candidateId}
                      data-testid={`review-sequence-slide-${idx + 1}`}
                      draggable={Boolean(onReorderTraySlide)}
                      onDragStart={(e) => {
                        setDragIndex(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragOver={(e) => {
                        if (!onReorderTraySlide) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverIndex !== idx) setDragOverIndex(idx);
                      }}
                      onDragLeave={() => {
                        if (dragOverIndex === idx) setDragOverIndex(null);
                      }}
                      onDrop={(e) => {
                        if (!onReorderTraySlide) return;
                        e.preventDefault();
                        const from =
                          dragIndex !== null
                            ? dragIndex
                            : Number(e.dataTransfer.getData('text/plain'));
                        if (Number.isInteger(from) && from !== idx) {
                          onReorderTraySlide(from, idx);
                        }
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-all ${
                        dragIndex === idx
                          ? 'opacity-50 border-[#4C4CDE] bg-[#EEF0FF]/35'
                          : dragOverIndex === idx
                            ? 'border-[#4C4CDE] ring-2 ring-[#4C4CDE]/35 bg-[#EEF0FF]/40'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#4C4CDE]">
                            {onReorderTraySlide && (
                              <GripVertical
                                className="w-3.5 h-3.5 text-slate-400 cursor-grab active:cursor-grabbing shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span>Slide {String(idx + 1).padStart(2, '0')}</span>
                          </span>
                          <span className="text-slate-500 truncate max-w-[165px]" title={slide.fileName}>
                            {slide.fileName}
                          </span>
                        </div>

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
                        />

                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 line-clamp-1">
                            {slide.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5 tabular-nums">
                            {slide.sourceKind === 'pptx_slide'
                              ? `Src Slide ${slide.sourceIndex}`
                              : `Src Sec ${slide.sourceIndex}`}{' '}
                            · {SLIDE_TYPE_LABELS[slide.slideType]} · {slide.governanceLabel}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onMoveTraySlide(idx, -1)}
                            disabled={idx === 0}
                            aria-label={`Move slide ${idx + 1} earlier`}
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onMoveTraySlide(idx, 1)}
                            disabled={idx === traySlides.length - 1}
                            aria-label={`Move slide ${idx + 1} later`}
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openInspector(slide.candidateId)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            <Maximize2 className="w-3 h-3" />
                            <span>Inspect</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePinToCompare(slide)}
                            className="text-[11px] font-medium text-[#4C4CDE] hover:underline cursor-pointer"
                          >
                            Compare
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveTraySlide(slide.candidateId)}
                            aria-label={`Remove slide ${idx + 1} from deck`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* VIEW 3: SIDE-BY-SIDE 2-SLIDE VISUAL INSPECTOR */}
          {viewMode === 'compare' && (
            <div className="h-full overflow-y-auto p-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch min-h-full">
                {renderCompareSlot('Left Slide', compareLeft, setCompareLeftId, 'review-compare-left')}
                {renderCompareSlot('Right Slide', compareRight, setCompareRightId, 'review-compare-right')}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Execution Bar */}
        <footer className="px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 tabular-nums">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {totalOutputSlides} {totalOutputSlides === 1 ? 'slide' : 'slides'} ready from{' '}
                {distinctSelectedDeckCount}{' '}
                {distinctSelectedDeckCount === 1 ? 'presentation' : 'presentations'}
              </span>
            </span>

            {!trayHasTitleSlide && traySlides.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeStandardTitle}
                  onChange={(e) => onChangeIncludeStandardTitle(e.target.checked)}
                  className="rounded border-slate-300 text-[#4C4CDE] focus:ring-[#4C4CDE]"
                />
                <span>Prepend standard 1CloudHub cover slide</span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={compiling}
              className="px-4 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              Back to Workspace
            </button>
            <button
              type="button"
              data-testid="review-modal-compile-btn"
              disabled={compiling || traySlides.length === 0}
              onClick={async () => {
                await onExecuteCompile();
                onClose();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4C4CDE] hover:bg-[#3E3EC8] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
            >
              {compiling ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Compiling .pptx...</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span className="tabular-nums">
                    Compile &amp; Download .pptx ({totalOutputSlides})
                  </span>
                </>
              )}
            </button>
          </div>
        </footer>
      </div>

      {/* Full-Screen Slide Inspector Lightbox */}
      {inspectorSlideId && (() => {
        const inspectorIdx = reviewPool.findIndex((c) => c.candidateId === inspectorSlideId);
        const inspected = inspectorIdx >= 0 ? reviewPool[inspectorIdx] : null;
        if (!inspected) return null;
        const inspectedPos = trayPositionMap.get(inspected.candidateId);
        const isIncluded = Boolean(inspectedPos);
        const isBookmarked = Boolean(bookmarkedIds?.has(inspected.candidateId));
        const zoomLevels = [100, 125, 150, 200];
        return (
          <div
            data-testid="slide-fullscreen-inspector"
            className="fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-sm flex flex-col"
            onClick={(e) => {
              if (e.target === e.currentTarget) setInspectorSlideId(null);
            }}
          >
            {/* Inspector Top Bar */}
            <div className="px-5 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 text-white shrink-0">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{inspected.title}</p>
                <p className="text-[11px] text-slate-300 tabular-nums truncate">
                  {inspected.fileName} ·{' '}
                  {inspected.sourceKind === 'pptx_slide'
                    ? `Slide ${inspected.sourceIndex} of ${inspected.totalSourceItems}`
                    : `Section ${inspected.sourceIndex} of ${inspected.totalSourceItems}`}{' '}
                  · v{inspected.version} · {inspected.governanceLabel}
                  {inspected.department ? ` · ${inspected.department}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="inline-flex items-center rounded-lg bg-white/10 p-0.5 text-[11px] tabular-nums">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    disabled={inspectorZoom <= 100}
                    onClick={() => {
                      const i = zoomLevels.indexOf(inspectorZoom);
                      setInspectorZoom(zoomLevels[Math.max(0, i - 1)]);
                    }}
                    className="p-1.5 rounded hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 font-medium">{inspectorZoom}%</span>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    disabled={inspectorZoom >= 200}
                    onClick={() => {
                      const i = zoomLevels.indexOf(inspectorZoom);
                      setInspectorZoom(zoomLevels[Math.min(zoomLevels.length - 1, i + 1)]);
                    }}
                    className="p-1.5 rounded hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
                {onToggleBookmark && (
                  <button
                    type="button"
                    onClick={() => onToggleBookmark(inspected.candidateId)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      isBookmarked
                        ? 'bg-[#4C4CDE] text-white'
                        : 'bg-white/10 text-slate-100 hover:bg-white/20'
                    }`}
                  >
                    <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                    <span>{isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggleSlide(inspected)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    isIncluded
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-white text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {isIncluded ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>In Deck (#{inspectedPos})</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add to Deck</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorSlideId(null)}
                  aria-label="Close slide inspector"
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Inspector Main Area: Zoomable Slide + Verbatim Notes Sidebar */}
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              <div className="flex-1 min-w-0 relative overflow-auto p-6 flex items-center justify-center">
                {reviewPool.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous slide"
                      onClick={() => {
                        const prevIdx = (inspectorIdx - 1 + reviewPool.length) % reviewPool.length;
                        setInspectorSlideId(reviewPool[prevIdx].candidateId);
                      }}
                      className="fixed lg:absolute left-4 top-1/2 -translate-y-1/2 z-10 p-2.5 rounded-full bg-slate-900/80 border border-white/15 text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next slide"
                      onClick={() => {
                        const nextIdx = (inspectorIdx + 1) % reviewPool.length;
                        setInspectorSlideId(reviewPool[nextIdx].candidateId);
                      }}
                      className="fixed lg:absolute right-4 top-1/2 -translate-y-1/2 z-10 p-2.5 rounded-full bg-slate-900/80 border border-white/15 text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <div
                  className="w-full max-w-4xl transition-transform duration-150 origin-center"
                  style={{ transform: `scale(${inspectorZoom / 100})` }}
                >
                  <PptxSlideThumbnail
                    documentId={inspected.documentId}
                    sourceKind={inspected.sourceKind}
                    sourceIndex={inspected.sourceIndex}
                    totalSourceItems={inspected.totalSourceItems}
                    title={inspected.title}
                    fileName={inspected.fileName}
                    verbatimLines={inspected.verbatimLines}
                    excerpt={inspected.excerpt}
                    visualPreview={inspected.visualPreview}
                    enableLiveRender
                  />
                </div>
              </div>

              {/* Right Traceability & Speaker Notes Panel */}
              <aside className="w-full lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-l border-white/10 bg-slate-900 text-slate-100 p-5 overflow-y-auto space-y-4 shrink-0">
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                    Slide Traceability
                  </p>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    Position {inspectorIdx + 1} of {reviewPool.length} ·{' '}
                    {SLIDE_TYPE_LABELS[inspected.slideType]} · Verified{' '}
                    {formatShortDate(inspected.lastVerifiedOrUpdatedAt)}
                  </p>
                  {inspected.selectionReason && (
                    <p className="text-xs text-indigo-300 pt-1">{inspected.selectionReason}</p>
                  )}
                </div>

                <div className="space-y-1.5 border-t border-white/10 pt-3">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                    Verbatim Slide Copy
                  </p>
                  {inspected.verbatimLines.length > 0 ? (
                    <ul className="space-y-1.5 text-xs text-slate-200 leading-relaxed">
                      {inspected.verbatimLines.map((line, i) => (
                        <li key={i} className="leading-snug border-l-2 border-indigo-400/50 pl-2.5">
                          {line}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Graphic or visual-only slide preserved verbatim from the source presentation.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 border-t border-white/10 pt-3">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                    Embedded Speaker Notes Metadata
                  </p>
                  <div className="rounded-lg bg-slate-950/70 border border-white/10 p-3 text-[11px] font-mono text-slate-300 space-y-1 leading-relaxed">
                    <div>Source: {inspected.fileName}</div>
                    <div>Ref: {inspected.sourceKind === 'pptx_slide' ? `Slide ${inspected.sourceIndex}` : `Section ${inspected.sourceIndex}`}</div>
                    <div>Version: v{inspected.version} ({inspected.governanceLabel})</div>
                    <div>Department: {inspected.department || 'General'}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setInspectorSlideId(null);
                    onClose();
                    onOpenDocument(inspected.documentId, 'doc-preview');
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-white/20 text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
                >
                  <span>Open Original Source File</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </aside>
            </div>
          </div>
        );
      })()}
    </div>,
    document.body,
  );
}
