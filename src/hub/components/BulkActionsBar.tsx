import React, { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckSquare,
  FolderInput,
  Loader2,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { HubCollection, HubDocument } from '../types';
import { getAllowedBulkStatuses, hasPermission } from '../../utils/rbac';
import { GleanStarfieldModal } from './GleanBrand';

export type BulkActionPayload = {
  documentIds: number[];
  action: 'move_collection' | 'add_tag' | 'archive' | 'delete' | 'change_status';
  collectionId?: number;
  tag?: string;
  status?: string;
};

interface BulkActionsBarProps {
  selectedDocs: HubDocument[];
  totalVisibleCount: number;
  allVisibleSelected: boolean;
  collections: HubCollection[];
  userRole: string;
  busy?: boolean;
  onToggleSelectAll: () => void;
  onClearSelection: () => void;
  onExecuteBulkAction: (payload: BulkActionPayload) => Promise<void> | void;
}

export const BulkActionsBar: React.FC<BulkActionsBarProps> = ({
  selectedDocs,
  totalVisibleCount,
  allVisibleSelected,
  collections,
  userRole,
  busy = false,
  onToggleSelectAll,
  onClearSelection,
  onExecuteBulkAction,
}) => {
  const [targetCollectionId, setTargetCollectionId] = useState<string>(
    collections[0] ? String(collections[0].id) : '',
  );
  const [tagInput, setTagInput] = useState('');
  const [targetStatus, setTargetStatus] = useState('in_review');
  const [confirmDestructive, setConfirmDestructive] = useState<'archive' | 'delete' | null>(null);

  const canBulk = hasPermission(userRole, 'bulk_actions');
  const allowedStatuses = getAllowedBulkStatuses(userRole);
  const effectiveTargetStatus = allowedStatuses.includes(
    targetStatus as (typeof allowedStatuses)[number],
  )
    ? targetStatus
    : allowedStatuses[0] || 'in_review';

  if (!canBulk || selectedDocs.length === 0) return null;

  const selectedIds = selectedDocs.map((d) => d.id);
  const STATUS_LABELS: Record<string, string> = {
    draft: 'Draft',
    in_review: 'In Review',
    approved: 'Approved',
    published: 'Published',
    archived: 'Archived',
  };

  const effectiveCollectionId =
    targetCollectionId || (collections[0] ? String(collections[0].id) : '');

  const handleConfirmDestructive = async () => {
    if (!confirmDestructive) return;
    const action = confirmDestructive;
    await onExecuteBulkAction({
      documentIds: selectedIds,
      action,
    });
    setConfirmDestructive(null);
  };

  return (
    <>
      <div
        data-testid="bulk-actions-bar"
        className="rounded-2xl border border-[#5B5BF5]/35 bg-[#EEF2FF]/90 px-4 py-3 flex flex-col gap-3 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#3B3CE0]">
              <CheckSquare className="w-4 h-4 shrink-0" />
              <span className="tabular-nums">{selectedDocs.length} selected</span>
            </span>
            {totalVisibleCount > 0 && (
              <button
                type="button"
                onClick={onToggleSelectAll}
                className="text-[11px] font-medium text-[#4C4CDE] hover:underline cursor-pointer"
              >
                {allVisibleSelected
                  ? 'Deselect visible'
                  : `Select all ${totalVisibleCount} visible`}
              </button>
            )}
            <button
              type="button"
              onClick={onClearSelection}
              className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Clear selection
            </button>
          </div>

          {busy && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4C4CDE]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Applying bulk action...</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Move to Collection */}
          <div className="inline-flex items-center gap-1 bg-white rounded-lg border border-slate-200 p-1">
            <FolderInput className="w-3.5 h-3.5 text-slate-400 ml-1.5 shrink-0" />
            <select
              value={effectiveCollectionId}
              onChange={(e) => setTargetCollectionId(e.target.value)}
              aria-label="Target collection for bulk move"
              disabled={busy || collections.length === 0}
              className="px-1.5 py-1 text-xs text-slate-800 bg-transparent focus:outline-none max-w-[170px]"
            >
              {collections.length === 0 ? (
                <option value="">No collections</option>
              ) : (
                collections.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.emoji} {c.name}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={busy || !effectiveCollectionId}
              onClick={() =>
                onExecuteBulkAction({
                  documentIds: selectedIds,
                  action: 'move_collection',
                  collectionId: Number(effectiveCollectionId),
                })
              }
              className="px-2.5 py-1 rounded-md bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-[11px] font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              Move to Collection
            </button>
          </div>

          {/* Add Tag */}
          <div className="inline-flex items-center gap-1 bg-white rounded-lg border border-slate-200 p-1">
            <Tag className="w-3.5 h-3.5 text-slate-400 ml-1.5 shrink-0" />
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && tagInput.trim()) {
                  e.preventDefault();
                  void onExecuteBulkAction({
                    documentIds: selectedIds,
                    action: 'add_tag',
                    tag: tagInput.trim(),
                  });
                  setTagInput('');
                }
              }}
              disabled={busy}
              placeholder="Add tag..."
              aria-label="Tag to add to selected documents"
              className="w-28 px-1.5 py-1 text-xs text-slate-800 bg-transparent focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !tagInput.trim()}
              onClick={async () => {
                const t = tagInput.trim();
                if (!t) return;
                await onExecuteBulkAction({
                  documentIds: selectedIds,
                  action: 'add_tag',
                  tag: t,
                });
                setTagInput('');
              }}
              className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-black text-white text-[11px] font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              Add Tag
            </button>
          </div>

          {/* Change Status (filtered by RBAC role permissions) */}
          <div className="inline-flex items-center gap-1 bg-white rounded-lg border border-slate-200 p-1">
            <ShieldCheck className="w-3.5 h-3.5 text-slate-400 ml-1.5 shrink-0" />
            <select
              value={effectiveTargetStatus}
              onChange={(e) => setTargetStatus(e.target.value)}
              aria-label="Target status for selected documents"
              disabled={busy}
              className="px-1.5 py-1 text-xs text-slate-800 bg-transparent focus:outline-none"
            >
              {allowedStatuses.map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABELS[st] || st}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onExecuteBulkAction({
                  documentIds: selectedIds,
                  action: 'change_status',
                  status: effectiveTargetStatus,
                })
              }
              className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              Set Status
            </button>
          </div>

          {/* Destructive Bulk Actions (always trigger confirmation modal) */}
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmDestructive('archive')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            <Archive className="w-3.5 h-3.5 shrink-0" />
            <span>Archive</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmDestructive('delete')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-medium disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {/* Confirmation Dialog for Destructive Bulk Actions */}
      <GleanStarfieldModal
        open={Boolean(confirmDestructive)}
        onClose={() => !busy && setConfirmDestructive(null)}
        maxWidthClass="max-w-[460px]"
      >
        {confirmDestructive && (
          <div className="p-6 space-y-4 text-xs" data-testid="bulk-destructive-confirm-modal">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    confirmDestructive === 'delete'
                      ? 'bg-red-50 text-red-600'
                      : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  <AlertTriangle className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h2 className="workspace-heading text-base font-semibold text-slate-900">
                    {confirmDestructive === 'delete'
                      ? `Permanently delete ${selectedDocs.length} ${
                          selectedDocs.length === 1 ? 'document' : 'documents'
                        }?`
                      : `Archive ${selectedDocs.length} ${
                          selectedDocs.length === 1 ? 'document' : 'documents'
                        }?`}
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {confirmDestructive === 'delete'
                      ? 'This action cannot be undone and removes the selected assets and their stored files.'
                      : 'Archived assets are removed from active search and marked as retired.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDestructive(null)}
                aria-label="Cancel confirmation"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 max-h-36 overflow-y-auto space-y-1">
              {selectedDocs.slice(0, 6).map((d) => (
                <p key={d.id} className="text-[11px] text-slate-700 truncate font-medium">
                  · {d.title}
                </p>
              ))}
              {selectedDocs.length > 6 && (
                <p className="text-[11px] text-slate-500">
                  ...and {selectedDocs.length - 6} more selected
                </p>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDestructive(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid="confirm-destructive-bulk-btn"
                onClick={handleConfirmDestructive}
                className={`px-4 py-2 rounded-lg text-white font-semibold disabled:opacity-50 cursor-pointer ${
                  confirmDestructive === 'delete'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {busy
                  ? 'Processing...'
                  : confirmDestructive === 'delete'
                    ? `Confirm Delete (${selectedDocs.length})`
                    : `Confirm Archive (${selectedDocs.length})`}
              </button>
            </div>
          </div>
        )}
      </GleanStarfieldModal>
    </>
  );
};
