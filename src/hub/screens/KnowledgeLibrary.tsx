import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileUp,
  Globe,
  Layers,
  LayoutGrid,
  List,
  Network,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { HubCategory, HubCollection, HubDealKit, HubDocument } from '../types';
import {
  DEAL_STAGES,
  INDUSTRIES,
  isPlaceholderDocument,
  ONE_CLOUD_HUB_TAXONOMY,
  PRIORITY_COUNTRIES,
  SERVICE_LINES,
} from '../../utils/taxonomy';
import {
  type ReviewStalenessFilter,
  compareByReviewUrgency,
  matchesStalenessFilter,
} from '../../utils/knowledgeEngine';
import {
  DocumentFileIcon,
  StatusIndicator,
  formatShortDate,
  getDocumentFileTypeDisplay,
  getSourceMeta,
} from '../sourceMeta';
import { VerificationBadge } from '../components/GleanBrand';
import { StalenessBadge } from '../components/StalenessBadge';
import { type BulkActionPayload, BulkActionsBar } from '../components/BulkActionsBar';
import { KnowledgeGraphExplorer } from '../components/KnowledgeGraphExplorer';
import { hasPermission } from '../../utils/rbac';

interface KnowledgeLibraryProps {
  documents: HubDocument[];
  categories: HubCategory[];
  collections: HubCollection[];
  dealKits?: HubDealKit[];
  previewMode?: boolean;
  userRole: string;
  initialStalenessFilter?: ReviewStalenessFilter;
  bulkBusy?: boolean;
  onBulkAction: (payload: BulkActionPayload) => Promise<void> | void;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onSummarizeDocument: (doc: HubDocument) => void;
  onDownloadDocument: (doc: HubDocument) => void;
  onNavigateUpload: () => void;
  onAskAi?: (prompt: string) => void;
}

export const KnowledgeLibrary: React.FC<KnowledgeLibraryProps> = ({
  documents,
  categories,
  collections,
  dealKits = [],
  previewMode = false,
  userRole,
  initialStalenessFilter = 'all',
  bulkBusy = false,
  onBulkAction,
  onOpenDocument,
  onSummarizeDocument,
  onDownloadDocument,
  onNavigateUpload,
  onAskAi,
}) => {
  const [searchText, setSearchText] = useState('');
  const [selectedTaxSlug, setSelectedTaxSlug] = useState<string>('all');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('all');
  const [caseStudyDimension, setCaseStudyDimension] = useState<'service_line' | 'industry'>(
    'service_line',
  );
  const [selectedServiceLine, setSelectedServiceLine] = useState<string>('all');
  const [selectedIndustry, setSelectedIndustry] = useState<string>('all');
  const [selectedCountry, setSelectedCountry] = useState<string>('all');
  const [selectedDealStage, setSelectedDealStage] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [stalenessFilter, setStalenessFilter] = useState<ReviewStalenessFilter>(
    initialStalenessFilter,
  );
  const [sortBy, setSortBy] = useState<'default' | 'review_urgency' | 'updated' | 'title'>(
    initialStalenessFilter !== 'all' ? 'review_urgency' : 'default',
  );
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [viewMode, setViewMode] = useState<'table' | 'grid' | 'country' | 'graph'>('table');
  const [graphFocusDocId, setGraphFocusDocId] = useState<number | null>(null);

  const canUpload = hasPermission(userRole, 'upload_documents');
  const canBulk = hasPermission(userRole, 'bulk_actions');
  const canApproveGov = hasPermission(userRole, 'approve_governance');
  const canEditOrApprove = hasPermission(userRole, 'edit_documents') || canApproveGov;

  useEffect(() => {
    setStalenessFilter(initialStalenessFilter);
    if (initialStalenessFilter && initialStalenessFilter !== 'all') {
      setSortBy('review_urgency');
    }
  }, [initialStalenessFilter]);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => documents.some((d) => d.id === id)));
  }, [documents]);

  const categoryById = useMemo(() => {
    const m = new Map<number, HubCategory>();
    for (const c of categories) m.set(c.id, c);
    return m;
  }, [categories]);

  const categoryIdBySlug = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of categories) m.set(c.slug, c.id);
    return m;
  }, [categories]);

  const countForTaxonomy = (slug: string) => {
    const id = categoryIdBySlug.get(slug);
    const tax = ONE_CLOUD_HUB_TAXONOMY.find((t) => t.slug === slug);
    return documents.filter(
      (d) => (id && d.categoryId === id) || (tax && d.folder?.includes(tax.name)),
    ).length;
  };

  const activeTaxDef = ONE_CLOUD_HUB_TAXONOMY.find((t) => t.slug === selectedTaxSlug) ?? null;

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = documents.filter((d) => {
      if (selectedTaxSlug !== 'all') {
        const expectedId = categoryIdBySlug.get(selectedTaxSlug);
        const activeTax = ONE_CLOUD_HUB_TAXONOMY.find((t) => t.slug === selectedTaxSlug);
        const matchesCategory =
          (expectedId && d.categoryId === expectedId) ||
          (activeTax && d.folder?.includes(activeTax.name));
        if (!matchesCategory) return false;
      }
      if (selectedSubcategory !== 'all') {
        if (selectedTaxSlug === 'case-studies') {
          if (caseStudyDimension === 'service_line' && d.serviceLine !== selectedSubcategory) {
            return false;
          }
          if (caseStudyDimension === 'industry' && d.industry !== selectedSubcategory) {
            return false;
          }
        } else if (d.subcategory !== selectedSubcategory) {
          return false;
        }
      }
      if (selectedServiceLine !== 'all' && d.serviceLine !== selectedServiceLine) return false;
      if (selectedIndustry !== 'all' && d.industry !== selectedIndustry) return false;
      if (selectedCountry !== 'all' && d.country !== selectedCountry) return false;
      if (selectedDealStage !== 'all' && d.dealStage !== selectedDealStage) return false;
      if (selectedStatus !== 'all' && d.status !== selectedStatus) return false;
      if (!matchesStalenessFilter(d, stalenessFilter)) return false;
      if (q) {
        const hay = `${d.title} ${d.summary} ${d.subcategory} ${d.serviceLine} ${d.industry} ${d.country} ${d.dealStage} ${d.ownerName} ${d.ownerTeam} ${(d.tags ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'review_urgency') {
      return [...list].sort((a, b) => compareByReviewUrgency(a, b));
    }
    if (sortBy === 'updated') {
      return [...list].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    }
    if (sortBy === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [
    documents,
    searchText,
    selectedTaxSlug,
    selectedSubcategory,
    caseStudyDimension,
    selectedServiceLine,
    selectedIndustry,
    selectedCountry,
    selectedDealStage,
    selectedStatus,
    stalenessFilter,
    sortBy,
    categoryIdBySlug,
  ]);

  const selectedDocs = useMemo(
    () => documents.filter((d) => selectedIds.includes(d.id)),
    [documents, selectedIds],
  );
  const visibleIds = useMemo(() => filtered.map((d) => d.id), [filtered]);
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
    await onBulkAction(payload);
    if (payload.action === 'delete' || payload.action === 'archive') {
      setSelectedIds((prev) => prev.filter((id) => !payload.documentIds.includes(id)));
    }
  };

  const masterTitleMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const d of documents) m.set(d.id, d.title);
    return m;
  }, [documents]);

  const handleSelectTaxonomy = (slug: string) => {
    setSelectedTaxSlug(slug);
    setSelectedSubcategory('all');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono-identia text-[11px] uppercase tracking-wider text-neutral-500">
            Module 1 · 1CloudHub Governed Taxonomy & Repository
          </p>
          <h1 className="text-2xl font-normal tracking-[-0.02em] text-black mt-0.5">
            Knowledge Library
          </h1>
          {!canApproveGov && (
            <p className="text-xs text-emerald-700 mt-1">
              Showing Verified &amp; Approved content only — unverified drafts and pending files are gated for Admin review.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex rounded-xl border border-black/10 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer inline-flex items-center gap-1.5 ${
                viewMode === 'table' ? 'bg-[#2F55FA] text-white' : 'text-neutral-600 hover:text-black'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Library</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer inline-flex items-center gap-1.5 ${
                viewMode === 'grid' ? 'bg-[#2F55FA] text-white' : 'text-neutral-600 hover:text-black'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('country')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer inline-flex items-center gap-1.5 ${
                viewMode === 'country' ? 'bg-[#2F55FA] text-white' : 'text-neutral-600 hover:text-black'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Country View</span>
            </button>
            <button
              type="button"
              data-testid="library-knowledge-graph-tab"
              onClick={() => {
                setGraphFocusDocId(null);
                setViewMode('graph');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer inline-flex items-center gap-1.5 ${
                viewMode === 'graph' ? 'bg-[#2F55FA] text-white' : 'text-neutral-600 hover:text-black'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>Knowledge Graph</span>
            </button>
          </div>

          {canUpload && (
            <button
              type="button"
              onClick={onNavigateUpload}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-[#2F55FA] text-white text-xs font-medium hover:bg-[#2344D8] transition-colors cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Upload Asset</span>
            </button>
          )}
        </div>
      </div>

      {viewMode === 'graph' ? (
        <KnowledgeGraphExplorer
          documents={documents}
          collections={collections}
          dealKits={dealKits}
          initialFocusDocId={graphFocusDocId}
          previewMode={previewMode}
          onOpenDocument={onOpenDocument}
          onAskAi={onAskAi}
        />
      ) : (
      /* Main Split: 1CloudHub Taxonomy Rail + Content */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 1CloudHub A-F Taxonomy Sidebar */}
        <aside className="lg:col-span-3 bg-white rounded-2xl border border-black/10 p-4 space-y-4">
          <div>
            <p className="font-mono-identia text-[11px] uppercase tracking-wider text-neutral-500 px-2 mb-2">
              1CloudHub Taxonomy (A–F)
            </p>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => handleSelectTaxonomy('all')}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                  selectedTaxSlug === 'all'
                    ? 'bg-[#EEF2FF] text-[#2F55FA] font-semibold'
                    : 'text-neutral-700 hover:bg-[#f4f2f1]'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>All Governed Assets</span>
                </span>
                <span className="tabular-nums opacity-75">{documents.length}</span>
              </button>

              {ONE_CLOUD_HUB_TAXONOMY.map((tax) => {
                const isSelected = selectedTaxSlug === tax.slug;
                const count = countForTaxonomy(tax.slug);
                const subItems =
                  tax.slug === 'case-studies'
                    ? caseStudyDimension === 'service_line'
                      ? [...SERVICE_LINES]
                      : INDUSTRIES.filter((i) => i !== 'Cross-Industry')
                    : tax.subcategories;

                return (
                  <div key={tax.slug} className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => handleSelectTaxonomy(tax.slug)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#EEF2FF] text-[#2F55FA] font-semibold'
                          : 'text-neutral-700 hover:bg-[#f4f2f1]'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="font-mono-identia text-[10px] opacity-70">{tax.code}.</span>
                        <span className="truncate">{tax.name}</span>
                      </span>
                      <span className="tabular-nums opacity-75">{count}</span>
                    </button>

                    {isSelected && (
                      <div className="pl-4 pr-1 py-1 space-y-1">
                        {tax.slug === 'case-studies' && (
                          <div className="flex rounded-lg bg-[#f4f2f1] p-0.5 mb-1.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() => {
                                setCaseStudyDimension('service_line');
                                setSelectedSubcategory('all');
                              }}
                              className={`flex-1 py-1 rounded-md font-medium cursor-pointer ${
                                caseStudyDimension === 'service_line'
                                  ? 'bg-white text-black shadow-xs'
                                  : 'text-neutral-500'
                              }`}
                            >
                              By Service Line
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCaseStudyDimension('industry');
                                setSelectedSubcategory('all');
                              }}
                              className={`flex-1 py-1 rounded-md font-medium cursor-pointer ${
                                caseStudyDimension === 'industry'
                                  ? 'bg-white text-black shadow-xs'
                                  : 'text-neutral-500'
                              }`}
                            >
                              By Industry
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => setSelectedSubcategory('all')}
                          className={`w-full text-left px-2 py-1 rounded text-[11px] cursor-pointer ${
                            selectedSubcategory === 'all'
                              ? 'bg-[#f4f2f1] text-black font-medium'
                              : 'text-neutral-500 hover:text-black'
                          }`}
                        >
                          All {tax.name}
                        </button>
                        {subItems.map((sub) => (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => setSelectedSubcategory(sub)}
                            className={`w-full text-left px-2 py-1 rounded text-[11px] truncate cursor-pointer ${
                              selectedSubcategory === sub
                                ? 'bg-[#f4f2f1] text-black font-medium'
                                : 'text-neutral-600 hover:bg-[#f8f6f5]'
                            }`}
                          >
                            {sub}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Ownership Model Quick Reference */}
          <div className="pt-3 border-t border-black/10 px-1 space-y-1.5">
            <p className="font-mono-identia text-[10px] uppercase tracking-wider text-neutral-500">
              Accountable Ownership
            </p>
            <div className="text-[11px] text-neutral-600 space-y-1">
              <p>
                <strong className="text-black font-medium">Decks:</strong> Brand/Marketing
              </p>
              <p>
                <strong className="text-black font-medium">Case Studies:</strong> Brand + Delivery
              </p>
              <p>
                <strong className="text-black font-medium">NDAs:</strong> Legal ·{' '}
                <strong className="text-black font-medium">Quotes:</strong> Finance
              </p>
            </div>
          </div>
        </aside>

        {/* Right Main Content */}
        <div className="lg:col-span-9 space-y-4">
          {activeTaxDef && (
            <div className="bg-white rounded-2xl border border-black/10 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="min-w-0 flex-1">
                <span className="font-mono-identia text-[10px] uppercase tracking-wider text-[#ea7a3c]">
                  Category {activeTaxDef.code}
                </span>
                <h2 className="text-sm font-medium text-black mt-0.5">{activeTaxDef.name}</h2>
                <p className="text-neutral-500 mt-1 leading-relaxed">{activeTaxDef.description}</p>
              </div>
              <div className="text-[11px] text-neutral-500 sm:text-right shrink-0 space-y-0.5">
                <div>Owner: <strong className="text-black">{activeTaxDef.defaultOwnerTeam}</strong></div>
                <div>Reviewer: {activeTaxDef.defaultReviewerTeam}</div>
              </div>
            </div>
          )}

          {viewMode === 'country' ? (
            /* COUNTRY-WISE PUBLISHED CONTENT & LOCALIZATION VIEW */
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-black/10 p-5">
                <h2 className="text-sm font-medium text-black">
                  Country-Wise Published Content &amp; Localization Status
                </h2>
                <p className="text-xs text-neutral-500 mt-1.5 leading-relaxed">
                  Approved country versions maintain a governed link to their global master. Country Heads can request localizations, which require Brand/Marketing review and Content Approver sign-off.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {PRIORITY_COUNTRIES.map((cName) => {
                  const countryDocs = documents.filter(
                    (d) => d.country.toLowerCase() === cName.toLowerCase(),
                  );
                  const officialPublished = countryDocs.filter((d) => d.status === 'published');
                  const pendingLocal = countryDocs.filter(
                    (d) => d.status === 'in_review' || d.status === 'approved',
                  );

                  return (
                    <div
                      key={cName}
                      className="bg-white rounded-2xl border border-black/10 p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-base font-medium text-black">{cName}</h3>
                          <p className="text-[11px] text-neutral-500 mt-0.5">
                            {officialPublished.length} official published · {pendingLocal.length} pending approval
                          </p>
                        </div>
                        <div className="shrink-0">
                          <StatusIndicator
                            status={officialPublished.length > 0 ? 'published' : 'in_review'}
                          />
                        </div>
                      </div>

                      <div className="divide-y divide-black/5">
                        {countryDocs.map((doc) => (
                          <div key={doc.id} className="py-2.5 text-xs space-y-1">
                            <div className="flex items-start justify-between gap-2.5">
                              <button
                                type="button"
                                onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                                className="inline-flex items-start gap-2 font-medium text-black hover:underline text-left min-w-0 flex-1 cursor-pointer"
                              >
                                <DocumentFileIcon doc={doc} className="w-4 h-4 shrink-0 mt-0.5" />
                                <span className="leading-snug break-words min-w-0">{doc.title}</span>
                                <span className="mt-0.5 shrink-0">
                                  <VerificationBadge
                                    status={doc.verificationStatus}
                                    verifiedByName={doc.verifiedByName}
                                    verifiedUntil={doc.verifiedUntil}
                                  />
                                </span>
                              </button>
                              <div className="shrink-0">
                                <StatusIndicator status={doc.status} />
                              </div>
                            </div>
                            <p className="text-[11px] text-neutral-500 leading-relaxed">
                              v{doc.currentVersion} · Owner: {doc.ownerName || 'Unassigned'} · Next review:{' '}
                              {formatShortDate(doc.nextReviewDate)}
                            </p>
                            {doc.masterAssetId && (
                              <p className="text-[11px] text-neutral-600">
                                Linked Global Master:{' '}
                                <button
                                  type="button"
                                  onClick={() => onOpenDocument(doc.masterAssetId!, 'doc-preview')}
                                  className="underline text-black cursor-pointer"
                                >
                                  {masterTitleMap.get(doc.masterAssetId) ?? `Asset #${doc.masterAssetId}`}
                                </button>
                              </p>
                            )}
                          </div>
                        ))}
                        {countryDocs.length === 0 && (
                          <p className="py-3 text-xs text-neutral-500">
                            No country-specific assets indexed yet for {cName}.
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {/* Filter Toolbar */}
              <div className="bg-white rounded-2xl border border-black/10 p-4 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Filter by deck name, service line, industry, country, deal stage, owner, or tag..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#f4f2f1] border border-black/10 text-xs text-black focus:outline-none focus:bg-white focus:border-black"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
                  <select
                    value={selectedServiceLine}
                    onChange={(e) => setSelectedServiceLine(e.target.value)}
                    aria-label="Filter by service line"
                    className="px-2.5 py-2 rounded-lg border border-black/10 bg-white text-black"
                  >
                    <option value="all">All Service Lines</option>
                    {SERVICE_LINES.map((sl) => (
                      <option key={sl} value={sl}>
                        {sl}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedIndustry}
                    onChange={(e) => setSelectedIndustry(e.target.value)}
                    aria-label="Filter by industry"
                    className="px-2.5 py-2 rounded-lg border border-black/10 bg-white text-black"
                  >
                    <option value="all">All Industries</option>
                    {INDUSTRIES.map((ind) => (
                      <option key={ind} value={ind}>
                        {ind}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedCountry}
                    onChange={(e) => setSelectedCountry(e.target.value)}
                    aria-label="Filter by country"
                    className="px-2.5 py-2 rounded-lg border border-black/10 bg-white text-black"
                  >
                    <option value="all">All Countries</option>
                    <option value="Global">Global</option>
                    {PRIORITY_COUNTRIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedDealStage}
                    onChange={(e) => setSelectedDealStage(e.target.value)}
                    aria-label="Filter by deal stage"
                    className="px-2.5 py-2 rounded-lg border border-black/10 bg-white text-black"
                  >
                    <option value="all">All Deal Stages</option>
                    {DEAL_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedStatus}
                    onChange={(e) => setSelectedStatus(e.target.value)}
                    aria-label="Filter by status"
                    className="px-2.5 py-2 rounded-lg border border-black/10 bg-white text-black"
                  >
                    <option value="all">All Statuses</option>
                    <option value="published">Official Published</option>
                    <option value="approved">Approved</option>
                    <option value="in_review">In Review</option>
                    <option value="draft">Draft</option>
                    <option value="archived">Archived</option>
                  </select>

                  <select
                    value={stalenessFilter}
                    onChange={(e) => setStalenessFilter(e.target.value as ReviewStalenessFilter)}
                    aria-label="Filter by review staleness"
                    className="px-2.5 py-2 rounded-lg border border-black/10 bg-white text-black"
                  >
                    <option value="all">All Review States</option>
                    <option value="overdue">Review Overdue</option>
                    <option value="due_soon">Due Soon (≤21d)</option>
                    <option value="needs_review">Needs Review (Overdue + Soon)</option>
                  </select>

                  <select
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(e.target.value as 'default' | 'review_urgency' | 'updated' | 'title')
                    }
                    aria-label="Sort documents"
                    className="px-2.5 py-2 rounded-lg border border-black/10 bg-white text-black sm:col-span-2 lg:col-span-2"
                  >
                    <option value="default">Sort: Default Order</option>
                    <option value="review_urgency">Sort: Review Due (Most Urgent)</option>
                    <option value="updated">Sort: Recently Updated</option>
                    <option value="title">Sort: Title A–Z</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 px-1 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  Showing {filtered.length} of {documents.length} accessible knowledge assets
                </span>
                {selectedTaxSlug === 'case-studies' && (
                  <span className="text-[11px] text-neutral-600">
                    Dual discovery active ({caseStudyDimension === 'service_line' ? 'Service Line' : 'Industry'}) — zero duplicate records
                  </span>
                )}
              </div>

              {canBulk && (
                <BulkActionsBar
                  selectedDocs={selectedDocs}
                  totalVisibleCount={filtered.length}
                  allVisibleSelected={allVisibleSelected}
                  collections={collections}
                  userRole={userRole}
                  busy={bulkBusy}
                  onToggleSelectAll={toggleSelectAllVisible}
                  onClearSelection={() => setSelectedIds([])}
                  onExecuteBulkAction={handleBulkAction}
                />
              )}

              {viewMode === 'table' ? (
                <div className="bg-white rounded-2xl border border-black/10 atlas-table-wrap">
                  <table className="w-full table-fixed text-left border-collapse min-w-[760px]">
                    <thead>
                      <tr className="border-b border-black/10 text-[11px] font-mono-identia uppercase tracking-wider text-neutral-500">
                        {canBulk && (
                          <th className="py-3 px-3 font-normal w-[38px]">
                            <input
                              type="checkbox"
                              checked={allVisibleSelected}
                              onChange={toggleSelectAllVisible}
                              aria-label="Select all visible documents"
                              className="rounded border-slate-300 text-[#5B5BF5] cursor-pointer"
                            />
                          </th>
                        )}
                        <th className="py-3 px-3 font-normal whitespace-nowrap w-[33%]">Asset &amp; Taxonomy</th>
                        <th className="py-3 px-3 font-normal whitespace-nowrap w-[17%]">Dimensions</th>
                        <th className="py-3 px-3 font-normal whitespace-nowrap w-[16%]">Owner · Approver</th>
                        <th className="py-3 px-3 font-normal whitespace-nowrap w-[17%]">Status · Review</th>
                        <th className="py-3 px-3 font-normal text-right whitespace-nowrap w-[17%]">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/10 text-xs">
                      {filtered.map((doc) => {
                        const catObj = categoryById.get(doc.categoryId ?? -1);
                        const source = getSourceMeta(doc.sourceApp);
                        const fileMeta = getDocumentFileTypeDisplay(doc);
                        const checked = canBulk && selectedIds.includes(doc.id);
                        return (
                          <tr
                            key={doc.id}
                            className={`transition-colors ${checked ? 'bg-[#EEF0FF]/45' : 'hover:bg-[#f8f6f5]'}`}
                          >
                            {canBulk && (
                              <td
                                className="py-3.5 px-3 align-middle"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleDocSelection(doc.id)}
                                  aria-label={`Select ${doc.title}`}
                                  className="rounded border-slate-300 text-[#5B5BF5] cursor-pointer"
                                />
                              </td>
                            )}
                            <td className="py-3.5 px-3 align-middle overflow-hidden">
                              <button
                                type="button"
                                onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                                className="flex items-center gap-2.5 w-full min-w-0 text-left group cursor-pointer"
                              >
                                <span
                                  title={`${fileMeta.label} (${source.label})`}
                                  className="w-8 h-8 rounded-lg bg-white border border-slate-200/90 flex items-center justify-center shrink-0"
                                >
                                  <DocumentFileIcon doc={doc} className="w-4.5 h-4.5" showSourceBadge />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium text-black group-hover:underline flex items-center gap-1.5 min-w-0 leading-snug">
                                    <span className="truncate block">{doc.title}</span>
                                    {isPlaceholderDocument(doc) ? (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold whitespace-nowrap shrink-0">
                                        Placeholder
                                      </span>
                                    ) : (
                                      <VerificationBadge
                                        status={doc.verificationStatus}
                                        verifiedByName={doc.verifiedByName}
                                        verifiedUntil={doc.verifiedUntil}
                                      />
                                    )}
                                  </div>
                                  <div className="text-[11px] text-neutral-500 mt-0.5 truncate leading-snug">
                                    {fileMeta.extLabel} · {source.shortLabel} · {catObj?.name ?? doc.docType}
                                    {doc.subcategory ? ` · ${doc.subcategory}` : ''} · v{doc.currentVersion}
                                    {doc.isLocalized ? ' · Localized' : ''}
                                  </div>
                                </div>
                              </button>
                            </td>
                            <td className="py-3.5 px-3 align-middle text-neutral-700 overflow-hidden">
                              <div className="truncate leading-snug">
                                {doc.serviceLine || 'General'} · {doc.industry}
                              </div>
                              <div className="text-[11px] text-neutral-500 truncate mt-0.5 leading-snug">
                                {doc.country} · {doc.dealStage || 'Discovery'}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 align-middle overflow-hidden">
                              <div
                                className={`truncate leading-snug ${
                                  doc.ownerName ? 'text-neutral-900' : 'text-[#ea7a3c] font-medium'
                                }`}
                              >
                                {doc.ownerName || 'Unassigned Owner'}
                              </div>
                              <div className="text-[11px] text-neutral-500 truncate mt-0.5 leading-snug">
                                {doc.ownerTeam || doc.department} · {doc.approverName || 'Pending'}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 align-middle whitespace-nowrap space-y-1">
                              <StatusIndicator status={doc.status} />
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StalenessBadge
                                  compact
                                  nextReviewDate={doc.nextReviewDate}
                                  status={doc.status}
                                />
                                <span className="text-[11px] tabular-nums leading-none text-neutral-400">
                                  {formatShortDate(doc.nextReviewDate)}
                                </span>
                              </div>
                            </td>
                            <td className="py-3.5 px-3 align-middle text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGraphFocusDocId(doc.id);
                                    setViewMode('graph');
                                  }}
                                  title="Explore in Knowledge Graph"
                                  className="p-1 rounded-lg hover:bg-[#EEF2FF] text-neutral-600 hover:text-[#2F55FA] cursor-pointer"
                                >
                                  <Network className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onSummarizeDocument(doc)}
                                  title="Summarize & Ask AI"
                                  className="p-1 rounded-lg hover:bg-[#EEF2FF] text-[#2F55FA] cursor-pointer"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                                  title="Preview"
                                  className="p-1 rounded-lg hover:bg-black/5 text-neutral-700 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDownloadDocument(doc)}
                                  title="Download"
                                  className="p-1 rounded-lg hover:bg-black/5 text-neutral-700 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                {canEditOrApprove && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenDocument(doc.id, 'doc-details')}
                                    className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-medium text-slate-800 hover:bg-[#2F55FA] hover:text-white hover:border-[#2F55FA] transition-colors cursor-pointer"
                                  >
                                    {canApproveGov ? 'Govern' : 'Edit'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filtered.length === 0 && (
                        <tr>
                          <td colSpan={canBulk ? 6 : 5} className="py-12 text-center text-neutral-500">
                            No governed assets match the current filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filtered.map((doc) => {
                    const source = getSourceMeta(doc.sourceApp);
                    const fileMeta = getDocumentFileTypeDisplay(doc);
                    const checked = canBulk && selectedIds.includes(doc.id);
                    return (
                      <div
                        key={doc.id}
                        className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                          checked
                            ? 'bg-[#EEF0FF]/45 border-[#5B5BF5]'
                            : 'bg-white border-black/10 hover:border-black/25'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-2 mb-2.5">
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500 min-w-0">
                              {canBulk && (
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleDocSelection(doc.id)}
                                  aria-label={`Select ${doc.title}`}
                                  className="rounded border-slate-300 text-[#5B5BF5] cursor-pointer shrink-0"
                                />
                              )}
                              <span className="w-6 h-6 rounded bg-white border border-slate-200/80 flex items-center justify-center shrink-0">
                                <DocumentFileIcon doc={doc} className="w-4 h-4" showSourceBadge />
                              </span>
                              <span className="truncate">
                                {fileMeta.extLabel} · {source.shortLabel} · {doc.country}
                              </span>
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <StalenessBadge
                                compact
                                nextReviewDate={doc.nextReviewDate}
                                status={doc.status}
                              />
                              <VerificationBadge
                                status={doc.verificationStatus}
                                verifiedByName={doc.verifiedByName}
                                verifiedUntil={doc.verifiedUntil}
                              />
                              <StatusIndicator status={doc.status} />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                            className="text-left text-sm font-medium text-black hover:underline leading-snug line-clamp-2 break-words cursor-pointer"
                          >
                            {doc.title}
                          </button>
                          <p className="text-xs text-neutral-500 line-clamp-2 mt-1.5 leading-relaxed">
                            {doc.summary}
                          </p>
                        </div>

                        <div className="pt-3 border-t border-black/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                          <span className="min-w-0 truncate">
                            {doc.ownerName || 'Unassigned'} · {doc.dealStage || 'Discovery'} · v{doc.currentVersion}
                          </span>
                          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setGraphFocusDocId(doc.id);
                                setViewMode('graph');
                              }}
                              className="text-neutral-600 font-medium hover:text-[#2F55FA] hover:underline cursor-pointer"
                            >
                              Graph
                            </button>
                            <span>·</span>
                            <button
                              type="button"
                              onClick={() => onSummarizeDocument(doc)}
                              className="text-[#2F55FA] font-medium hover:underline cursor-pointer"
                            >
                              Summarize
                            </button>
                            <span>·</span>
                            <button
                              type="button"
                              onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                              className="text-black font-medium hover:underline cursor-pointer"
                            >
                              Preview
                            </button>
                            {canEditOrApprove && (
                              <>
                                <span>·</span>
                                <button
                                  type="button"
                                  onClick={() => onOpenDocument(doc.id, 'doc-details')}
                                  className="text-black font-medium hover:underline cursor-pointer"
                                >
                                  {canApproveGov ? 'Govern' : 'Edit'}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
