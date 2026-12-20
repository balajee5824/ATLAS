import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  GitCompare,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import type { HubDocumentVersion } from '../types';
import { analyzeDraftVersionDrift, type DraftSlideRefLike, type DraftSlideSyncDetail } from '../../utils/deckDraftVersioning';
import { computeVersionDiff, type ComparableVersionSnapshot } from '../../utils/versionDiff';
import type { DeckCandidateSlide } from '../../utils/deckAssembly';
import { PptxSlideThumbnail } from './PptxSlideThumbnail';

export interface SlideDiffDraftLike {
  id: string;
  name: string;
  creatorUid: string;
  autoUpdateToLatest?: boolean;
  slides: Array<
    DraftSlideRefLike & {
      sourceKind: 'pptx_slide' | 'doc_section';
      sourceIndex: number;
      slideType: string;
    }
  >;
}

interface SlideDiffModalProps {
  open: boolean;
  draft: SlideDiffDraftLike | null;
  candidates: DeckCandidateSlide[];
  canModify: boolean;
  busy?: boolean;
  onClose: () => void;
  onApplyUpdates: (selectedCandidateIds: string[]) => Promise<void>;
  onAutoSwapAll: () => Promise<void>;
  onToggleAutoSync: () => Promise<void>;
  onOpenSourceDocument: (docId: number) => void;
}

interface DocVersionBundle {
  loading: boolean;
  error: string | null;
  versions: HubDocumentVersion[];
}

export const SlideDiffModal: React.FC<SlideDiffModalProps> = ({
  open,
  draft,
  candidates,
  canModify,
  busy = false,
  onClose,
  onApplyUpdates,
  onAutoSwapAll,
  onToggleAutoSync,
  onOpenSourceDocument,
}) => {
  const [selectedSlideKey, setSelectedSlideKey] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [versionBundles, setVersionBundles] = useState<Record<number, DocVersionBundle>>({});

  const candidateMap = useMemo(() => {
    const map = new Map<string, DeckCandidateSlide>();
    for (const c of candidates) map.set(c.candidateId, c);
    return map;
  }, [candidates]);

  const drift = useMemo(() => {
    if (!draft) return null;
    return analyzeDraftVersionDrift(draft.slides, candidates);
  }, [draft, candidates]);

  const changedDetails = useMemo<DraftSlideSyncDetail[]>(() => {
    if (!drift) return [];
    return drift.details.filter((d) => d.status !== 'current');
  }, [drift]);

  useEffect(() => {
    if (!open || !draft) return;
    const outdatedIds = new Set(
      changedDetails.filter((d) => d.status === 'outdated').map((d) => d.candidateId),
    );
    setCheckedIds(outdatedIds);
    setSelectedSlideKey(changedDetails[0]?.candidateId ?? drift?.details[0]?.candidateId ?? null);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, draft?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeDetail = useMemo(() => {
    if (!drift) return null;
    return (
      drift.details.find((d) => d.candidateId === selectedSlideKey) ??
      changedDetails[0] ??
      drift.details[0] ??
      null
    );
  }, [drift, changedDetails, selectedSlideKey]);

  const activeCandidate = activeDetail ? candidateMap.get(activeDetail.candidateId) ?? null : null;

  // Fetch real PostgreSQL document version history for the selected outdated source deck
  useEffect(() => {
    if (!open || !activeDetail) return;
    const docId = activeDetail.documentId;
    if (versionBundles[docId]) return;

    let cancelled = false;
    setVersionBundles((prev) => ({
      ...prev,
      [docId]: { loading: true, error: null, versions: [] },
    }));

    hubApi
      .getDocument(docId)
      .then((res) => {
        if (cancelled) return;
        setVersionBundles((prev) => ({
          ...prev,
          [docId]: { loading: false, error: null, versions: res.versions ?? [] },
        }));
      })
      .catch((err) => {
        if (cancelled) return;
        setVersionBundles((prev) => ({
          ...prev,
          [docId]: {
            loading: false,
            error: err instanceof Error ? err.message : 'Unable to load source version history.',
            versions: [],
          },
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeDetail?.documentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const diffResult = useMemo(() => {
    if (!activeDetail) return null;
    const bundle = versionBundles[activeDetail.documentId];
    const versions = [...(bundle?.versions ?? [])].sort((a, b) => a.versionNumber - b.versionNumber);
    if (versions.length < 2) return null;

    const savedVer =
      activeDetail.savedVersion !== null
        ? versions.find((v) => v.versionNumber === activeDetail.savedVersion) ?? versions[0]
        : versions[0];
    const latestVer =
      activeDetail.currentVersion !== null
        ? versions.find((v) => v.versionNumber === activeDetail.currentVersion) ??
          versions[versions.length - 1]
        : versions[versions.length - 1];

    if (!savedVer || !latestVer || savedVer.id === latestVer.id) return null;

    const toSnapshot = (v: HubDocumentVersion): ComparableVersionSnapshot => ({
      id: v.id,
      versionNumber: v.versionNumber,
      title: v.title,
      fileName: v.fileName,
      mimeType: v.mimeType,
      fileSize: v.fileSize,
      status: v.status,
      summary: v.summary,
      content: v.content,
      changeNote: v.changeNote,
      changedByName: v.changedByName,
      createdAt: v.createdAt,
    });

    return {
      left: savedVer,
      right: latestVer,
      diff: computeVersionDiff(toSnapshot(savedVer), toSnapshot(latestVer)),
    };
  }, [activeDetail, versionBundles]);

  if (!open || !draft || !drift) return null;

  const toggleChecked = (candidateId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(candidateId)) next.delete(candidateId);
      else next.add(candidateId);
      return next;
    });
  };

  const activeBundle = activeDetail ? versionBundles[activeDetail.documentId] : undefined;
  const visibleDiffRows = diffResult
    ? diffResult.diff.rows.filter((r) => r.kind !== 'equal').slice(0, 60)
    : [];

  const modal = (
    <div
      className="atlas-app-shell fixed inset-0 z-[115] flex items-center justify-center p-2.5 sm:p-5 atlas-glass-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Compare slide updates for ${draft.name}`}
      data-testid="slide-diff-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[92dvh] rounded-2xl border border-slate-200/80 atlas-glass-modal flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200/80 bg-white/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-700 flex items-center justify-center shrink-0">
              <GitCompare className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="workspace-heading text-sm sm:text-base font-semibold text-slate-900 truncate">
                Slide Version Diff · {draft.name}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 tabular-nums">
                {drift.outdatedCount} outdated · {drift.missingCount} unavailable · {drift.upToDateCount} up to date
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canModify && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onToggleAutoSync()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                  draft.autoUpdateToLatest
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{draft.autoUpdateToLatest ? 'Auto-Swap On' : 'Auto-Swap Off'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close slide diff modal"
              className="min-w-[38px] min-h-[38px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Responsive Split Pane (stacks on <lg) */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden atlas-modal-scroll">
          {/* Left Rail: Slide Status List */}
          <aside className="lg:w-[320px] xl:w-[350px] border-b lg:border-b-0 lg:border-r border-slate-200/80 bg-slate-50/70 lg:overflow-y-auto p-3 space-y-2 shrink-0">
            <div className="px-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <span>Draft Slides ({drift.details.length})</span>
              {canModify && drift.outdatedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const allOutdated = drift.details
                      .filter((d) => d.status === 'outdated')
                      .map((d) => d.candidateId);
                    setCheckedIds((prev) =>
                      prev.size === allOutdated.length ? new Set() : new Set(allOutdated),
                    );
                  }}
                  className="text-[#4C4CDE] hover:underline normal-case font-medium cursor-pointer"
                >
                  {checkedIds.size === drift.outdatedCount ? 'Clear' : 'Select all'}
                </button>
              )}
            </div>

            {drift.details.map((detail) => {
              const isSelected = activeDetail?.candidateId === detail.candidateId;
              const isChecked = checkedIds.has(detail.candidateId);
              return (
                <div
                  key={detail.candidateId}
                  onClick={() => setSelectedSlideKey(detail.candidateId)}
                  className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                    isSelected
                      ? 'bg-white border-[#4C4CDE]/45 shadow-sm'
                      : 'bg-white/75 border-slate-200/80 hover:border-slate-300'
                  }`}
                >
                  {canModify && detail.status === 'outdated' && (
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleChecked(detail.candidateId)}
                      aria-label={`Include update for ${detail.title}`}
                      className="mt-0.5 w-4 h-4 accent-[#4C4CDE] cursor-pointer shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 line-clamp-1">
                      {detail.title}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {detail.fileName}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {detail.status === 'outdated' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold tabular-nums">
                          <span>v{detail.savedVersion ?? '?'}</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                          <span>v{detail.currentVersion}</span>
                        </span>
                      ) : detail.status === 'missing' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[10px] font-semibold">
                          Unavailable
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold tabular-nums">
                          <Check className="w-2.5 h-2.5" />
                          <span>v{detail.currentVersion ?? detail.savedVersion ?? 1} Current</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </aside>

          {/* Right Pane: Side-by-Side Comparison */}
          <div className="flex-1 min-w-0 lg:overflow-y-auto p-4 sm:p-6 space-y-5 bg-white">
            {!activeDetail ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Select a slide to inspect version differences.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                      {activeDetail.title}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Source deck: <span className="font-medium text-slate-700">{activeDetail.fileName}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSourceDocument(activeDetail.documentId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer shrink-0"
                  >
                    <span>Open Source Deck</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Visual Side-by-Side Snapshot Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Left: Saved Draft Snapshot */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        In Your Draft
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-700 text-[10px] font-semibold tabular-nums">
                        v{activeDetail.savedVersion ?? 1} Snapshot
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {activeBundle?.versions.find(
                        (v) => v.versionNumber === activeDetail.savedVersion,
                      )?.summary ||
                        'Saved slide reference captured when this deck draft was last updated.'}
                    </p>
                    {diffResult?.left.changeNote && (
                      <p className="text-[11px] text-slate-500 border-t border-slate-200/80 pt-2">
                        Note: {diffResult.left.changeNote}
                      </p>
                    )}
                  </div>

                  {/* Right: Latest Verified Version */}
                  <div
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      activeDetail.status === 'outdated'
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : activeDetail.status === 'missing'
                        ? 'border-red-200 bg-red-50/40'
                        : 'border-slate-200 bg-slate-50/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Latest Verified</span>
                      </span>
                      {activeDetail.currentVersion !== null ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold tabular-nums">
                          v{activeDetail.currentVersion} Active
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-semibold">
                          Retired / Unverified
                        </span>
                      )}
                    </div>

                    {activeCandidate && activeCandidate.sourceKind === 'pptx_slide' && (
                      <div className="rounded-lg overflow-hidden border border-slate-200 bg-white">
                        <PptxSlideThumbnail
                          documentId={activeCandidate.documentId}
                          sourceKind={activeCandidate.sourceKind}
                          sourceIndex={activeCandidate.sourceIndex}
                          totalSourceItems={activeCandidate.totalSourceItems}
                          title={activeCandidate.title}
                          fileName={activeCandidate.fileName}
                          verbatimLines={activeCandidate.verbatimLines}
                          excerpt={activeCandidate.excerpt}
                          visualPreview={activeCandidate.visualPreview}
                          enableLiveRender
                          className="aspect-[16/9]"
                        />
                      </div>
                    )}

                    <p className="text-xs text-slate-700 leading-relaxed">
                      {activeCandidate?.excerpt ||
                        (activeDetail.status === 'missing'
                          ? 'This source slide is no longer in the verified catalog. It will be skipped on refresh unless re-verified.'
                          : 'Slide matches the latest verified version in the catalog.')}
                    </p>
                  </div>
                </div>

                {/* Line-by-Line LCS Diff Section */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Source Content Diff
                    </span>
                    {diffResult && (
                      <div className="flex items-center gap-2 text-[11px] font-medium tabular-nums">
                        <span className="text-emerald-700">+{diffResult.diff.stats.addedLines} added</span>
                        <span className="text-amber-700">~{diffResult.diff.stats.modifiedLines} changed</span>
                        <span className="text-red-600">-{diffResult.diff.stats.removedLines} removed</span>
                      </div>
                    )}
                  </div>

                  {activeBundle?.loading ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-[#4C4CDE]" />
                      <span>Loading version diff from source deck...</span>
                    </div>
                  ) : activeBundle?.error ? (
                    <div className="p-4 text-xs text-red-700 bg-red-50/50 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{activeBundle.error}</span>
                    </div>
                  ) : !diffResult ? (
                    <div className="p-5 text-center text-xs text-slate-500">
                      {activeDetail.status === 'current' ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-4 h-4" />
                          No version drift detected — draft slide matches the latest verified version.
                        </span>
                      ) : (
                        'Line-level text snapshot is not available for this version jump, but you can still swap to the latest verified slide.'
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {diffResult.diff.metadataChanges.length > 0 && (
                        <div className="p-3 bg-slate-50/50 space-y-1.5">
                          <p className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                            Metadata Changes
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {diffResult.diff.metadataChanges.map((mc) => (
                              <div
                                key={mc.field}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px]"
                              >
                                <p className="font-semibold text-slate-700">{mc.label}</p>
                                <p className="text-red-600 line-through truncate mt-0.5">{mc.before}</p>
                                <p className="text-emerald-700 truncate">{mc.after}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {visibleDiffRows.length === 0 ? (
                        <div className="p-4 text-xs text-slate-500 text-center">
                          Metadata updated; extracted body text is identical between versions.
                        </div>
                      ) : (
                        <div className="atlas-table-wrap max-h-[300px] overflow-auto">
                          <table className="w-full min-w-[540px] border-collapse font-mono text-[11px]">
                            <thead className="sticky top-0 bg-slate-100 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="w-1/2 px-3 py-1.5 text-left font-semibold border-r border-slate-200">
                                  v{diffResult.left.versionNumber} (Draft)
                                </th>
                                <th className="w-1/2 px-3 py-1.5 text-left font-semibold">
                                  v{diffResult.right.versionNumber} (Latest Verified)
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {visibleDiffRows.map((row, idx) => (
                                <tr key={idx} className="border-b border-slate-100 align-top">
                                  <td
                                    className={`px-3 py-1.5 border-r border-slate-200 whitespace-pre-wrap break-words ${
                                      row.kind === 'removed' || row.kind === 'modified'
                                        ? 'bg-red-50/80 text-red-900'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {row.leftLineNumber !== null && (
                                      <span className="inline-block w-6 text-slate-400 select-none mr-1 tabular-nums">
                                        {row.leftLineNumber}
                                      </span>
                                    )}
                                    {row.leftText || ' '}
                                  </td>
                                  <td
                                    className={`px-3 py-1.5 whitespace-pre-wrap break-words ${
                                      row.kind === 'added' || row.kind === 'modified'
                                        ? 'bg-emerald-50/80 text-emerald-900'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {row.rightLineNumber !== null && (
                                      <span className="inline-block w-6 text-slate-400 select-none mr-1 tabular-nums">
                                        {row.rightLineNumber}
                                      </span>
                                    )}
                                    {row.rightText || ' '}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200/80 bg-slate-50/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500">
            {canModify
              ? 'Keep your saved snapshot or swap selected slides to the latest verified source version.'
              : 'Read-only preview — only the draft creator or an Admin can update this saved draft.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer min-h-[40px]"
            >
              Keep Snapshot
            </button>
            {canModify && drift.outdatedCount > 0 && (
              <>
                <button
                  type="button"
                  disabled={busy || checkedIds.size === 0}
                  onClick={() => void onApplyUpdates(Array.from(checkedIds))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#4C4CDE]/30 bg-[#EEF0FF] hover:bg-[#E1E5FF] text-xs font-semibold text-[#4C4CDE] cursor-pointer disabled:opacity-45 min-h-[40px]"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>Update Selected ({checkedIds.size})</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onAutoSwapAll()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4C4CDE] hover:bg-[#3E3EC8] text-white text-xs font-semibold cursor-pointer disabled:opacity-45 min-h-[40px]"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>Auto-Swap All Verified</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};
