import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Presentation,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import { formatShortDate } from '../sourceMeta';
import { SLIDE_TYPE_LABELS, type SlideSectionType } from '../../utils/deckAssembly';
import { PptxSlideThumbnail } from './PptxSlideThumbnail';

interface AssembleDeckModalProps {
  open: boolean;
  initialRequest?: string;
  previewMode: boolean;
  onClose: () => void;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onDraftGapSeparately?: (gapTopic: string, originalRequest: string) => void;
  onRequireSignIn: () => void;
}

type SearchResponse = Awaited<ReturnType<typeof hubApi.searchDeckAssemblyCandidates>>;
type CandidateItem = SearchResponse['candidates'][number];
type AssembleResponse = Awaited<ReturnType<typeof hubApi.assembleDeck>>;

const QUICK_EXAMPLES = [
  'AWS migration and FinOps deck for a BFSI client, 10-12 slides',
  'Gen AI transformation on AWS executive overview',
  'AWS migration offering for a healthcare prospect with pricing',
];

export const AssembleDeckModal: React.FC<AssembleDeckModalProps> = ({
  open,
  initialRequest = '',
  previewMode,
  onClose,
  onOpenDocument,
  onDraftGapSeparately,
  onRequireSignIn,
}) => {
  const [step, setStep] = useState<'request' | 'review' | 'complete'>('request');
  const [requestText, setRequestText] = useState(initialRequest);
  const [searching, setSearching] = useState(false);
  const [assembling, setAssembling] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchResult, setSearchResult] = useState<SearchResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [orderMode, setOrderMode] = useState<'recommended' | 'source'>('recommended');
  const [includeStandardTitle, setIncludeStandardTitle] = useState(true);

  const [assembledResult, setAssembledResult] = useState<AssembleResponse | null>(null);
  const [expandedNotesSlide, setExpandedNotesSlide] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialRequest.trim() && !requestText.trim()) {
      setRequestText(initialRequest.trim());
    }
  }, [open, initialRequest, requestText]);

  const orderedReviewCandidates = useMemo(() => {
    if (!searchResult) return [];
    if (orderMode === 'recommended') return searchResult.candidates;
    return [...searchResult.candidates].sort(
      (a, b) => a.documentId - b.documentId || a.sourceIndex - b.sourceIndex,
    );
  }, [searchResult, orderMode]);

  const selectedCandidates = useMemo(
    () => orderedReviewCandidates.filter((c) => selectedIds.has(c.candidateId)),
    [orderedReviewCandidates, selectedIds],
  );

  const selectedHasTitleSlide = useMemo(
    () => selectedCandidates.some((c) => c.slideType === 'title'),
    [selectedCandidates],
  );

  if (!open) return null;

  const handleSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? requestText).trim();
    if (!q) {
      setError('Describe the topic, audience, or use case for your deck.');
      return;
    }
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setRequestText(q);
    setError(null);
    setSearching(true);
    try {
      const res = await hubApi.searchDeckAssemblyCandidates(q);
      setSearchResult(res);
      // Pre-select the cohesive multi-deck blueprint (or top candidates up to target max)
      const defaultLimit = res.targetSlideRange?.max ?? 12;
      const preselected = new Set(
        res.recommendedIds && res.recommendedIds.length > 0
          ? res.recommendedIds
          : res.candidates.slice(0, defaultLimit).map((c) => c.candidateId),
      );
      setSelectedIds(preselected);
      setStep('review');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to search governed sources for deck assembly.',
      );
    } finally {
      setSearching(false);
    }
  };

  const toggleCandidate = (candidateId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(candidateId)) next.delete(candidateId);
      else next.add(candidateId);
      return next;
    });
  };

  const triggerDownload = async (assemblyId: string, fileName: string) => {
    setDownloading(true);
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
      setError(err instanceof Error ? err.message : 'Unable to download assembled .pptx file.');
    } finally {
      setDownloading(false);
    }
  };

  const handleAssemble = async () => {
    if (selectedCandidates.length === 0) {
      setError('Select at least one Approved or Verified slide/section to assemble.');
      return;
    }
    setError(null);
    setAssembling(true);
    try {
      const res = await hubApi.assembleDeck({
        requestText: requestText.trim(),
        selectedCandidates: selectedCandidates.map((c) => ({
          candidateId: c.candidateId,
          documentId: c.documentId,
          sourceKind: c.sourceKind,
          sourceIndex: c.sourceIndex,
        })),
        orderMode,
        includeStandardTitleSlideIfMissing: includeStandardTitle,
      });
      setAssembledResult(res);
      setStep('complete');
      await triggerDownload(res.assemblyId, res.fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assemble deck.');
    } finally {
      setAssembling(false);
    }
  };

  const handleReset = () => {
    setStep('request');
    setSearchResult(null);
    setAssembledResult(null);
    setSelectedIds(new Set());
    setError(null);
    setExpandedNotesSlide(null);
  };

  const renderSlidePreview = (c: CandidateItem) => (
    <PptxSlideThumbnail
      documentId={c.documentId}
      sourceKind={c.sourceKind}
      sourceIndex={c.sourceIndex}
      totalSourceItems={c.totalSourceItems}
      title={c.title}
      fileName={c.fileName}
      verbatimLines={c.verbatimLines}
      excerpt={c.excerpt}
      visualPreview={c.visualPreview}
      enableLiveRender
    />
  );

  return (
    <div
      className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Assemble Deck from Governed Knowledge Base"
    >
      <div className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="atlas-topbar-glass px-6 py-4 border-b border-slate-200/80 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="atlas-icon-well w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#2F55FA] flex items-center justify-center shrink-0">
              <Presentation className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="workspace-heading text-base font-semibold text-slate-900">
                  Assemble Deck
                </h2>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Zero AI Copy · Verbatim Compiler
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Compiles existing Approved &amp; Verified slides and sections as-is — preserving
                original layouts, fonts, colors, and source traceability in speaker notes.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Assemble Deck"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-6 py-2.5 bg-[#F8F9FA] border-b border-slate-200 flex items-center gap-4 text-xs">
          {(
            [
              { id: 'request', num: 1, label: 'Describe Deck' },
              { id: 'review', num: 2, label: 'Review & Select Sources' },
              { id: 'complete', num: 3, label: 'Download & Traceability' },
            ] as const
          ).map((s) => {
            const active = step === s.id;
            const done =
              (s.id === 'request' && step !== 'request') ||
              (s.id === 'review' && step === 'complete');
            return (
              <div
                key={s.id}
                className={`inline-flex items-center gap-1.5 font-medium ${
                  active ? 'text-[#2F55FA]' : done ? 'text-emerald-700' : 'text-slate-400'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[10px] font-semibold flex items-center justify-center ${
                    active
                      ? 'bg-[#2F55FA] text-white'
                      : done
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {done ? <Check className="w-3 h-3" /> : s.num}
                </span>
                <span>{s.label}</span>
              </div>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: REQUEST INPUT */}
          {step === 'request' && (
            <div className="space-y-5 max-w-3xl mx-auto py-3">
              <div className="space-y-2">
                <label
                  htmlFor="assemble-deck-request-input"
                  className="block text-xs font-semibold text-slate-800"
                >
                  What is this deck for? (audience, topic, industry, slide target)
                </label>
                <textarea
                  id="assemble-deck-request-input"
                  rows={3}
                  value={requestText}
                  onChange={(e) => setRequestText(e.target.value)}
                  placeholder='e.g. "AWS cost optimization and migration deck for a BFSI client, 10-12 slides"'
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F55FA] focus:ring-2 focus:ring-[#2F55FA]/15"
                />
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-medium text-slate-500">Quick examples:</p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_EXAMPLES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => setRequestText(ex)}
                      className="text-left px-3 py-1.5 rounded-lg bg-[#F5F6F8] hover:bg-[#EEF2FF] hover:text-[#2F55FA] border border-slate-200 text-xs text-slate-700 cursor-pointer transition-colors"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-2 text-xs text-slate-600">
                <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Strict Governance &amp; Fidelity Rules
                </p>
                <ul className="space-y-1 list-disc ml-5">
                  <li>
                    Retrieves <strong>only Approved or Verified</strong> content (excludes Stale,
                    Pending Review, Draft, Rejected, and Archived files).
                  </li>
                  <li>
                    Copies `.pptx` slides verbatim with original layout, fonts, colors, and brand
                    templates untouched — even when combining slides from mixed templates.
                  </li>
                  <li>
                    Never invents copy, bullet points, or statistics; missing sections are reported
                    explicitly as gaps before assembly.
                  </li>
                </ul>
              </div>
            </div>
          )}

          {/* STEP 2: CANDIDATE REVIEW & GAP HANDLING */}
          {step === 'review' && searchResult && (
            <div className="space-y-5">
              {/* Compact Request + Governance Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F5F6F8] border border-slate-200 px-4 py-3 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Deck Request
                  </p>
                  <p className="font-medium text-slate-900 truncate">{searchResult.request}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                    <ShieldCheck className="w-3 h-3" />
                    Approved / Verified only
                  </span>
                  {searchResult.excludedSummary.totalExcluded > 0 && (
                    <span className="text-slate-500">
                      Excluded {searchResult.excludedSummary.totalExcluded} non-eligible doc
                      {searchResult.excludedSummary.totalExcluded === 1 ? '' : 's'} (
                      {searchResult.excludedSummary.pendingCount} pending/draft,{' '}
                      {searchResult.excludedSummary.staleCount} stale,{' '}
                      {searchResult.excludedSummary.archivedOrDeprecatedCount} archived/other)
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setStep('request')}
                    className="text-[#2F55FA] font-medium hover:underline cursor-pointer"
                  >
                    Edit request
                  </button>
                </div>
              </div>

              {/* EXPLICIT GAP HANDLING PANEL */}
              {searchResult.gaps.length > 0 && (
                <div
                  data-testid="deck-assembly-gaps-panel"
                  className="rounded-xl bg-amber-50/90 border border-amber-200 p-4 space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0 flex-1">
                      <p className="text-xs font-semibold text-amber-950">
                        Missing Source Content Detected ({searchResult.gaps.length}{' '}
                        {searchResult.gaps.length === 1 ? 'gap' : 'gaps'}) — No slides will be
                        fabricated
                      </p>
                      <p className="text-xs text-amber-800">
                        Assemble Deck never invents copy to fill missing topics. You can assemble a
                        partial deck from the verified slides below, stop here, or route a missing
                        topic to the separate AI Draft workflow.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {searchResult.gaps.map((gap, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg bg-white/90 border border-amber-200/80 px-3.5 py-2.5 flex flex-wrap items-start justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <p className="font-semibold text-slate-900">
                            No existing content found for: {gap.requestedTopic}
                          </p>
                          <p className="text-slate-600">{gap.reason}</p>
                        </div>
                        {onDraftGapSeparately && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onDraftGapSeparately(gap.requestedTopic, searchResult.request);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-medium text-amber-900 shrink-0 cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Draft New Slide (Separate AI Flow)</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CANDIDATE SELECTION CONTROLS & GRID */}
              {orderedReviewCandidates.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-[#F8F9FA] p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-900">
                    No Approved or Verified source slides matched your request
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Nothing was fabricated. Try broadening your topic keywords or check whether
                    relevant documents are still Pending Review.
                  </p>
                  <button
                    type="button"
                    onClick={() => setStep('request')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Modify Request</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {selectedCandidates.length} of {orderedReviewCandidates.length} candidates
                        selected
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedIds(new Set(orderedReviewCandidates.map((c) => c.candidateId)))
                        }
                        className="text-[#2F55FA] hover:underline font-medium cursor-pointer"
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedIds(new Set())}
                        className="text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
                      >
                        Clear all
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="inline-flex items-center rounded-lg border border-slate-200 p-0.5 bg-white">
                        <button
                          type="button"
                          onClick={() => setOrderMode('recommended')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                            orderMode === 'recommended'
                              ? 'bg-[#EEF2FF] text-[#2F55FA]'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Recommended Flow
                        </button>
                        <button
                          type="button"
                          onClick={() => setOrderMode('source')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                            orderMode === 'source'
                              ? 'bg-[#EEF2FF] text-[#2F55FA]'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Source Order
                        </button>
                      </div>

                      {!selectedHasTitleSlide && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeStandardTitle}
                            onChange={(e) => setIncludeStandardTitle(e.target.checked)}
                            className="rounded border-slate-300 text-[#2F55FA] focus:ring-[#2F55FA]"
                          />
                          <span>Prepend standard 1CloudHub title slide</span>
                        </label>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {orderedReviewCandidates.map((c) => {
                      const checked = selectedIds.has(c.candidateId);
                      return (
                        <div
                          key={c.candidateId}
                          className={`rounded-xl border p-3 space-y-2.5 transition-all bg-white flex flex-col justify-between ${
                            checked
                              ? 'border-[#2F55FA] ring-2 ring-[#2F55FA]/15 shadow-sm'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="space-y-2.5">
                            {/* Top Checkbox + Slide Type + Governance */}
                            <div className="flex items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleCandidate(c.candidateId)}
                                  className="rounded border-slate-300 text-[#2F55FA] focus:ring-[#2F55FA]"
                                />
                                <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 truncate">
                                  {SLIDE_TYPE_LABELS[c.slideType as SlideSectionType] ||
                                    'Source Slide'}
                                </span>
                              </label>

                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0">
                                <ShieldCheck className="w-3 h-3" />
                                {c.governanceLabel}
                              </span>
                            </div>

                            {/* Slide Thumbnail / Excerpt Preview */}
                            <button
                              type="button"
                              onClick={() => toggleCandidate(c.candidateId)}
                              className="w-full text-left cursor-pointer"
                            >
                              {renderSlidePreview(c)}
                            </button>
                          </div>

                          {/* Source Metadata & Direct Link */}
                          <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenDocument(c.documentId, 'doc-preview');
                                }}
                                className="inline-flex items-center gap-1 font-medium text-[#2F55FA] hover:underline truncate min-w-0 cursor-pointer"
                                title={`Open source document: ${c.documentTitle}`}
                              >
                                <span className="truncate">{c.fileName}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </button>
                              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                v{c.version}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[10px] text-slate-400">
                              <span className="truncate">{c.department || c.serviceLine}</span>
                              <span className="shrink-0 tabular-nums">
                                Updated {formatShortDate(c.lastVerifiedOrUpdatedAt)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* STEP 3: ASSEMBLY COMPLETE & TRACEABILITY MANIFEST */}
          {step === 'complete' && assembledResult && (
            <div className="space-y-5">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-emerald-950">
                      Deck Compiled Verbatim ({assembledResult.slideCount} slides)
                    </h3>
                    <p className="text-xs text-emerald-800 mt-0.5 break-all">
                      {assembledResult.fileName} · Logged to 1CH ATLAS Audit Trail by{' '}
                      {assembledResult.requesterName} ({assembledResult.requesterRole})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() =>
                    triggerDownload(assembledResult.assemblyId, assembledResult.fileName)
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {downloading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>Download .pptx</span>
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Slide-by-Slide Source Traceability Manifest (Embedded in Speaker Notes)
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    {assembledResult.sourceDocuments.length} governed source document
                    {assembledResult.sourceDocuments.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
                  {assembledResult.manifest.map((entry) => {
                    const isExpanded = expandedNotesSlide === entry.outputSlideNumber;
                    return (
                      <div key={entry.outputSlideNumber} className="bg-white">
                        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <span className="w-6 h-6 rounded-md bg-[#EEF2FF] text-[#2F55FA] text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                              {entry.outputSlideNumber}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-slate-900 truncate">{entry.title}</p>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                                {entry.documentId ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onOpenDocument(entry.documentId!, 'doc-preview');
                                    }}
                                    className="text-[#2F55FA] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>{entry.fileName}</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                ) : (
                                  <span>{entry.fileName}</span>
                                )}
                                <span>· {entry.sourceSlideOrSection}</span>
                                {entry.version !== null && <span>· v{entry.version}</span>}
                                <span className="text-emerald-700 font-medium">
                                  · {entry.governanceStatus}
                                </span>
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedNotesSlide(isExpanded ? null : entry.outputSlideNumber)
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
                          >
                            <span>Speaker Notes</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="px-4 pb-3">
                            <pre className="text-[11px] font-mono bg-[#F8FAFC] border border-slate-200 rounded-lg p-3 text-slate-700 whitespace-pre-wrap">
                              {entry.speakerNotesTraceability}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {step === 'request'
                ? 'Only Approved & Verified knowledge base material will be searched.'
                : step === 'review'
                  ? 'Mixed brand templates are preserved untouched without forced restyling.'
                  : 'Traceability metadata embedded in speaker notes & hidden package manifest.'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {step === 'request' && (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={searching || !requestText.trim()}
                  onClick={() => handleSearch()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2F55FA] hover:bg-[#2344D8] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  {searching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>{searching ? 'Scanning Governed Sources...' : 'Find Matching Sources'}</span>
                </button>
              </>
            )}

            {step === 'review' && (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Stop Without Assembling
                </button>
                <button
                  type="button"
                  disabled={assembling || selectedCandidates.length === 0}
                  onClick={handleAssemble}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2F55FA] hover:bg-[#2344D8] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  {assembling ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {assembling
                      ? 'Compiling .pptx...'
                      : searchResult && searchResult.gaps.length > 0
                        ? `Assemble Partial Deck (${selectedCandidates.length + (!selectedHasTitleSlide && includeStandardTitle ? 1 : 0)} slides)`
                        : `Assemble & Download .pptx (${selectedCandidates.length + (!selectedHasTitleSlide && includeStandardTitle ? 1 : 0)} slides)`}
                  </span>
                </button>
              </>
            )}

            {step === 'complete' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('review')}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Modify Selection
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Assemble Another Deck
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-[#2F55FA] hover:bg-[#2344D8] text-white text-xs font-medium cursor-pointer"
                >
                  Done
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
