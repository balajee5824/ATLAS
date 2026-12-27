import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ChevronRight,
  Download,
  ExternalLink,
  FolderKanban,
  Layers,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { HubDealKit, HubDocument, HubUser } from '../types';
import { hubApi } from '../api';
import { DocumentFileIcon } from '../sourceMeta';

interface DealKitsPanelProps {
  user: HubUser;
  documents: HubDocument[];
  dealKits: HubDealKit[];
  previewMode: boolean;
  onDealKitsChange: (next: HubDealKit[]) => void;
  onOpenDocument: (docId: number, mode?: 'doc-preview' | 'doc-details') => void;
  onDownloadDocument?: (doc: HubDocument) => void;
  onShowToast?: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn?: () => void;
  onAssembleDeckFromKit?: (seedQuery: string) => void;
  compact?: boolean;
}

const DEAL_STAGES = [
  'Discovery',
  'Technical Validation',
  'Proposal & Commercial',
  'Executive Sign-off',
  'Delivery Handover',
];

export const DealKitsPanel: React.FC<DealKitsPanelProps> = ({
  user,
  documents,
  dealKits,
  previewMode,
  onDealKitsChange,
  onOpenDocument,
  onDownloadDocument,
  onShowToast,
  onRequireSignIn,
  onAssembleDeckFromKit,
  compact = false,
}) => {
  const [selectedKitId, setSelectedKitId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [kitName, setKitName] = useState('');
  const [kitDescription, setKitDescription] = useState('');
  const [kitStage, setKitStage] = useState('Discovery');
  const [kitShared, setKitShared] = useState(user.role === 'admin' || user.role === 'presales');
  const [docSearch, setDocSearch] = useState('');
  const [pickedDocIds, setPickedDocIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  useEffect(() => {
    if (!createOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCreateOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createOpen]);

  const canShareWithTeam = user.role === 'admin' || user.role === 'presales';

  const docMap = useMemo(() => {
    const m = new Map<number, HubDocument>();
    for (const d of documents) m.set(d.id, d);
    return m;
  }, [documents]);

  const selectedKit = useMemo(
    () => dealKits.find((k) => k.id === selectedKitId) ?? null,
    [dealKits, selectedKitId],
  );

  const filteredCandidates = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return documents
      .filter((d) => d.status !== 'archived')
      .filter((d) => {
        if (!q) return true;
        return (
          d.title.toLowerCase().includes(q) ||
          (d.fileName || '').toLowerCase().includes(q) ||
          (d.department || '').toLowerCase().includes(q) ||
          (d.serviceLine || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [documents, docSearch]);

  const togglePickedDoc = (docId: number) => {
    setPickedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId].slice(0, 25),
    );
  };

  const handleSaveKit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn?.();
      return;
    }
    if (!kitName.trim() || pickedDocIds.length === 0) return;

    setSaving(true);
    try {
      const { dealKit } = await hubApi.createDealKit({
        name: kitName.trim(),
        description: kitDescription.trim(),
        stage: kitStage,
        audience: user.role === 'presales' ? 'Presales' : user.role === 'delivery' ? 'Delivery' : 'Sales',
        documentIds: pickedDocIds,
        isShared: canShareWithTeam ? kitShared : false,
      });
      onDealKitsChange([dealKit, ...dealKits]);
      setSelectedKitId(dealKit.id);
      setCreateOpen(false);
      setKitName('');
      setKitDescription('');
      setPickedDocIds([]);
      setDocSearch('');
      onShowToast?.(`Saved Deal Kit "${dealKit.name}".`, 'success');
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : 'Unable to save Deal Kit.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteKit = async (kit: HubDealKit) => {
    if (previewMode) {
      onRequireSignIn?.();
      return;
    }
    setDeletingId(kit.id);
    try {
      await hubApi.deleteDealKit(kit.id);
      const next = dealKits.filter((k) => k.id !== kit.id);
      onDealKitsChange(next);
      if (selectedKitId === kit.id) setSelectedKitId(null);
      onShowToast?.(`Removed Deal Kit "${kit.name}".`, 'info');
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : 'Unable to remove Deal Kit.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
      data-testid="deal-kits-panel"
    >
      <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#EEF2FF] text-[#2F55FA] flex items-center justify-center shrink-0">
            <Briefcase className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">
              Saved Deal Kits
            </h2>
            <p className="text-xs text-slate-500">
              One-click pitch, security, and commercial bundles ready for client meetings.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (previewMode) {
              onRequireSignIn?.();
              return;
            }
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2F55FA] hover:bg-[#1E40AF] text-white text-xs font-semibold transition cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Save Deal Kit</span>
        </button>
      </div>

      <div className={`p-4 grid gap-3 ${compact ? 'grid-cols-1 md:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
        {dealKits.map((kit) => {
          const kitDocs = kit.documentIds
            .map((id) => docMap.get(id))
            .filter((d): d is HubDocument => Boolean(d));
          const verifiedCount = kitDocs.filter((d) => d.verificationStatus === 'verified').length;
          const isSelected = selectedKit?.id === kit.id;
          const canDelete = user.role === 'admin' || kit.creatorUid === user.uid;

          return (
            <div
              key={kit.id}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 atlas-card-lift ${
                isSelected
                  ? 'border-[#2F55FA] bg-[#F5F7FF]'
                  : 'border-slate-200/80 bg-[#FAFBFD] hover:border-[#2F55FA]/40 hover:bg-white'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {kit.stage}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                        kit.isShared
                          ? 'bg-indigo-50 text-[#2F55FA]'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {kit.isShared ? (
                        <>
                          <Users className="w-2.5 h-2.5" />
                          Team Kit
                        </>
                      ) : (
                        <>
                          <Lock className="w-2.5 h-2.5" />
                          My Shortcut
                        </>
                      )}
                    </span>
                  </div>
                  {canDelete && kit.creatorUid !== 'system' && (
                    <button
                      type="button"
                      title="Delete Deal Kit"
                      disabled={deletingId === kit.id}
                      onClick={() => void handleDeleteKit(kit)}
                      className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 leading-snug">{kit.name}</h3>
                  {kit.description && (
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                      {kit.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-700 tabular-nums">
                    {kitDocs.length} {kitDocs.length === 1 ? 'asset' : 'assets'}
                  </span>
                  {verifiedCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-emerald-700 font-medium">
                      <ShieldCheck className="w-3 h-3" />
                      {verifiedCount} verified
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedKitId(isSelected ? null : kit.id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2F55FA] hover:text-[#1E40AF] cursor-pointer"
                >
                  <span>{isSelected ? 'Hide Kit' : 'Open Kit'}</span>
                  <ChevronRight
                    className={`w-3.5 h-3.5 transition-transform ${isSelected ? 'rotate-90' : ''}`}
                  />
                </button>
              </div>
            </div>
          );
        })}

        {dealKits.length === 0 && (
          <div className="col-span-full py-8 text-center text-xs text-slate-500">
            No Deal Kits saved yet. Click <strong>Save Deal Kit</strong> to bundle your go-to documents.
          </div>
        )}
      </div>

      {/* Expanded Deal Kit Drawer */}
      {selectedKit && (
        <div className="border-t border-[#D8E0FF] bg-[#F8FAFF] px-5 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-[#2F55FA]" />
                <h4 className="text-sm font-semibold text-slate-900">{selectedKit.name}</h4>
                <span className="text-[11px] text-slate-500">
                  Curated by {selectedKit.creatorName || '1CH ATLAS'}
                </span>
              </div>
              {selectedKit.description && (
                <p className="text-xs text-slate-600 mt-0.5">{selectedKit.description}</p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onAssembleDeckFromKit && (
                <button
                  type="button"
                  data-testid={`assemble-from-kit-${selectedKit.id}`}
                  onClick={() => {
                    const kitDocs = selectedKit.documentIds
                      .map((id) => docMap.get(id))
                      .filter((d): d is HubDocument => Boolean(d));
                    const seed =
                      kitDocs.length > 0
                        ? `${selectedKit.name} pitch deck covering ${kitDocs
                            .slice(0, 3)
                            .map((d) => d.title)
                            .join(', ')}`
                        : `${selectedKit.name} pitch deck`;
                    onAssembleDeckFromKit(seed);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F55FA] hover:bg-[#1E40AF] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Assemble Deck</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedKitId(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Close
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {selectedKit.documentIds
              .map((id) => docMap.get(id))
              .filter((d): d is HubDocument => Boolean(d))
              .map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 hover:border-[#2F55FA]/40 atlas-card-lift-subtle"
                >
                  <button
                    type="button"
                    onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <DocumentFileIcon doc={doc} className="w-5 h-5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate hover:text-[#2F55FA]">
                        {doc.title}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5">
                        <span className="truncate">{doc.department || 'General'}</span>
                        <span>·</span>
                        <span>v{doc.currentVersion}</span>
                        {doc.verificationStatus === 'verified' && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3 h-3" />
                            Verified
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-[#2F55FA] hover:text-[#2F55FA] cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open
                    </button>
                    {onDownloadDocument && (
                      <button
                        type="button"
                        title="Download document"
                        onClick={() => onDownloadDocument(doc)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:border-[#2F55FA] hover:text-[#2F55FA] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Save Deal Kit Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Save Deal Kit Shortcut"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center atlas-glass-backdrop p-3 sm:p-4 overflow-y-auto"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200/80 atlas-glass-modal atlas-modal-scroll my-auto glean-modal-enter">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 sm:px-5 py-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900">Save Deal Kit Shortcut</h3>
                <p className="text-xs text-slate-500">
                  Bundle documents you reuse for pitches, security reviews, or commercial proposals.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close Save Deal Kit dialog"
                className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveKit} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kit Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={kitName}
                    onChange={(e) => setKitName(e.target.value)}
                    placeholder="e.g. ASEAN FSI Discovery Pack"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#2F55FA] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Deal Stage
                  </label>
                  <select
                    value={kitStage}
                    onChange={(e) => setKitStage(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#2F55FA] focus:outline-none bg-white"
                  >
                    {DEAL_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={kitDescription}
                  onChange={(e) => setKitDescription(e.target.value)}
                  placeholder="When should reps use this kit?"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#2F55FA] focus:outline-none"
                />
              </div>

              {canShareWithTeam && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={kitShared}
                    onChange={(e) => setKitShared(e.target.checked)}
                    className="rounded border-slate-300 text-[#2F55FA]"
                  />
                  <span>
                    Share this Deal Kit across the entire company (visible to Sales, Presales &amp; Delivery)
                  </span>
                </label>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Select Documents ({pickedDocIds.length} selected) *
                  </label>
                  {pickedDocIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPickedDocIds([])}
                      className="text-[11px] text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      Clear selection
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={docSearch}
                    onChange={(e) => setDocSearch(e.target.value)}
                    placeholder="Filter workspace documents by title, file, or department..."
                    className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-[#2F55FA] focus:outline-none"
                  />
                </div>
                <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {filteredCandidates.map((doc) => {
                    const checked = pickedDocIds.includes(doc.id);
                    return (
                      <label
                        key={doc.id}
                        className={`flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer transition ${
                          checked ? 'bg-[#EEF2FF]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePickedDoc(doc.id)}
                          className="rounded border-slate-300 text-[#2F55FA]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-slate-900 truncate">{doc.title}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {doc.department} · {doc.fileName}
                          </div>
                        </div>
                        {doc.verificationStatus === 'verified' && (
                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                            Verified
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !kitName.trim() || pickedDocIds.length === 0}
                  className="px-4 py-2 rounded-lg bg-[#2F55FA] hover:bg-[#1E40AF] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Deal Kit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
