import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, FileDiff, Filter, X } from 'lucide-react';
import type { HubDocumentVersion } from '../types';
import { computeVersionDiff } from '../../utils/versionDiff';

interface VersionCompareViewProps {
  versions: HubDocumentVersion[];
  initialLeftId?: number;
  initialRightId?: number;
  onClose?: () => void;
}

export const VersionCompareView: React.FC<VersionCompareViewProps> = ({
  versions,
  initialLeftId,
  initialRightId,
  onClose,
}) => {
  // Sort versions descending by versionNumber so newest is first
  const sorted = useMemo(
    () => [...versions].sort((a, b) => b.versionNumber - a.versionNumber),
    [versions],
  );

  const defaultRight = initialRightId ?? sorted[0]?.id ?? 0;
  const defaultLeft = initialLeftId ?? sorted[1]?.id ?? sorted[0]?.id ?? 0;

  const [leftId, setLeftId] = useState<number>(defaultLeft);
  const [rightId, setRightId] = useState<number>(defaultRight);
  const [onlyChanges, setOnlyChanges] = useState<boolean>(false);

  const leftVersion = useMemo(
    () => sorted.find((v) => v.id === leftId) ?? sorted[1] ?? sorted[0],
    [sorted, leftId],
  );
  const rightVersion = useMemo(
    () => sorted.find((v) => v.id === rightId) ?? sorted[0],
    [sorted, rightId],
  );

  const diff = useMemo(() => {
    if (!leftVersion || !rightVersion) return null;
    return computeVersionDiff(leftVersion, rightVersion);
  }, [leftVersion, rightVersion]);

  const visibleRows = useMemo(() => {
    if (!diff) return [];
    if (!onlyChanges) return diff.rows;
    return diff.rows.filter((r) => r.kind !== 'equal');
  }, [diff, onlyChanges]);

  if (!leftVersion || !rightVersion || !diff) {
    return (
      <div className="rounded-xl border border-[#EBECEF] bg-white p-6 text-center text-sm text-[#6B7280]">
        At least two saved versions are needed to run a side-by-side comparison.
      </div>
    );
  }

  const totalChanges =
    diff.stats.addedLines + diff.stats.removedLines + diff.stats.modifiedLines;

  return (
    <div className="rounded-2xl border border-[#D8E0FF] bg-white shadow-sm overflow-hidden">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EBECEF] bg-[#F8FAFF] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2F55FA]/10 text-[#2F55FA]">
            <FileDiff className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#111827]">
              Side-by-Side Version Comparison
            </h3>
            <p className="text-xs text-[#6B7280]">
              Compare metadata and line-level content differences between any two saved snapshots.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
            +{diff.stats.addedLines} added
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700 border border-amber-200">
            ~{diff.stats.modifiedLines} changed
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 border border-rose-200">
            -{diff.stats.removedLines} removed
          </span>
          <button
            type="button"
            onClick={() => setOnlyChanges((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              onlyChanges
                ? 'border-[#2F55FA] bg-[#2F55FA] text-white'
                : 'border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F3F4F6]'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            {onlyChanges ? 'Showing changes only' : 'Changes only'}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6]"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          )}
        </div>
      </div>

      {/* Version Selectors */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-[#EBECEF] bg-[#FAFAFC] px-5 py-3">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
            Base Version (Left)
          </label>
          <select
            value={leftVersion.id}
            onChange={(e) => setLeftId(Number(e.target.value))}
            className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] focus:border-[#2F55FA] focus:outline-none"
          >
            {sorted.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.versionNumber} · {v.status} · {v.changedByName || 'Unknown'} (
                {new Date(v.createdAt).toLocaleDateString()})
              </option>
            ))}
          </select>
          {leftVersion.changeNote && (
            <span className="text-[11px] text-[#6B7280] truncate">
              Note: {leftVersion.changeNote}
            </span>
          )}
        </div>

        <button
          type="button"
          title="Swap versions"
          onClick={() => {
            setLeftId(rightVersion.id);
            setRightId(leftVersion.id);
          }}
          className="mx-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
        </button>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
            Comparison Version (Right)
          </label>
          <select
            value={rightVersion.id}
            onChange={(e) => setRightId(Number(e.target.value))}
            className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] focus:border-[#2F55FA] focus:outline-none"
          >
            {sorted.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.versionNumber} · {v.status} · {v.changedByName || 'Unknown'} (
                {new Date(v.createdAt).toLocaleDateString()})
              </option>
            ))}
          </select>
          {rightVersion.changeNote && (
            <span className="text-[11px] text-[#6B7280] truncate">
              Note: {rightVersion.changeNote}
            </span>
          )}
        </div>
      </div>

      {/* Metadata Changes Strip */}
      {diff.metadataChanges.length > 0 && (
        <div className="border-b border-[#EBECEF] bg-amber-50/40 px-5 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 mb-2">
            Metadata Differences ({diff.metadataChanges.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {diff.metadataChanges.map((change) => (
              <div
                key={change.field}
                className="rounded-lg border border-amber-200/80 bg-white px-3 py-2 text-xs"
              >
                <div className="font-semibold text-[#111827] mb-1">{change.label}</div>
                <div className="flex flex-col gap-1">
                  <div className="rounded bg-rose-50 px-2 py-0.5 text-rose-800 line-through break-words">
                    {change.before}
                  </div>
                  <div className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-800 font-medium break-words">
                    {change.after}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Side-by-Side Content Diff Table */}
      <div className="max-h-[540px] overflow-auto">
        {totalChanges === 0 && diff.metadataChanges.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
            <CheckCircle2 className="h-7 w-7 text-emerald-500 mb-2" />
            <p className="text-sm font-semibold text-[#111827]">
              No differences between v{leftVersion.versionNumber} and v{rightVersion.versionNumber}
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Both snapshots have identical metadata and extracted text content.
            </p>
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="py-8 px-4 text-center text-xs text-[#6B7280]">
            No line-level text changes (only metadata changed above).
          </div>
        ) : (
          <div className="min-w-[680px]">
            <div className="grid grid-cols-2 border-b border-[#EBECEF] bg-[#F3F4F6] text-[11px] font-semibold text-[#4B5563] sticky top-0 z-10">
              <div className="px-4 py-2 border-r border-[#E5E7EB]">
                v{leftVersion.versionNumber} — {leftVersion.fileName || leftVersion.title}
              </div>
              <div className="px-4 py-2">
                v{rightVersion.versionNumber} — {rightVersion.fileName || rightVersion.title}
              </div>
            </div>
            <div className="divide-y divide-[#F3F4F6] font-mono text-[12px] leading-relaxed">
              {visibleRows.map((row, idx) => {
                const leftBg =
                  row.kind === 'removed' || row.kind === 'modified'
                    ? 'bg-rose-50/85 text-rose-950'
                    : row.kind === 'added'
                      ? 'bg-[#FAFAFC] text-[#9CA3AF]'
                      : 'bg-white text-[#374151]';
                const rightBg =
                  row.kind === 'added' || row.kind === 'modified'
                    ? 'bg-emerald-50/85 text-emerald-950'
                    : row.kind === 'removed'
                      ? 'bg-[#FAFAFC] text-[#9CA3AF]'
                      : 'bg-white text-[#374151]';
                return (
                  <div key={idx} className="grid grid-cols-2">
                    <div
                      className={`flex items-start gap-2.5 border-r border-[#E5E7EB] px-3 py-1.5 ${leftBg}`}
                    >
                      <span className="w-8 shrink-0 select-none text-right text-[11px] text-[#9CA3AF]">
                        {row.leftLineNumber ?? ''}
                      </span>
                      <span className="w-3 shrink-0 select-none font-bold text-rose-600">
                        {row.kind === 'removed' || row.kind === 'modified' ? '-' : ''}
                      </span>
                      <span className="whitespace-pre-wrap break-words flex-1">
                        {row.leftText || (row.kind === 'added' ? '' : ' ')}
                      </span>
                    </div>
                    <div className={`flex items-start gap-2.5 px-3 py-1.5 ${rightBg}`}>
                      <span className="w-8 shrink-0 select-none text-right text-[11px] text-[#9CA3AF]">
                        {row.rightLineNumber ?? ''}
                      </span>
                      <span className="w-3 shrink-0 select-none font-bold text-emerald-600">
                        {row.kind === 'added' || row.kind === 'modified' ? '+' : ''}
                      </span>
                      <span className="whitespace-pre-wrap break-words flex-1">
                        {row.rightText || (row.kind === 'removed' ? '' : ' ')}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {diff.truncated && (
        <div className="border-t border-[#EBECEF] bg-[#F9FAFB] px-5 py-2 text-[11px] text-[#6B7280]">
          Showing the first 600 lines per snapshot for fast side-by-side comparison.
        </div>
      )}
    </div>
  );
};
