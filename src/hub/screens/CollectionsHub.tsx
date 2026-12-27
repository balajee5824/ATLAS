import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  BookOpen,
  ChevronDown,
  ExternalLink,
  FolderPlus,
  Layers,
  Link2,
  Megaphone,
  MessageSquareText,
  MoreVertical,
  Pin,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
  X,
} from 'lucide-react';
import { hubApi } from '../api';
import { filterCollectionsList } from '../../utils/knowledgeEngine';
import { hasPermission } from '../../utils/rbac';
import {
  INDUSTRY_CONFIRMATION_NOTE,
  isPlaceholderDocument,
  normalizeServiceLine,
  SERVICE_LINES,
} from '../../utils/taxonomy';
import type {
  HubCollection,
  HubCollectionItem,
  HubDocument,
  HubOrgPerson,
  HubScreen,
  HubUser,
} from '../types';
import {
  DocumentFileIcon,
  formatRelativeAge,
  getDocumentFileTypeDisplay,
  getSourceMeta,
} from '../sourceMeta';
import { GleanStarfieldModal, VerificationBadge } from '../components/GleanBrand';

interface CollectionsHubProps {
  user: HubUser;
  users: HubUser[];
  orgPeople?: HubOrgPerson[];
  collections: HubCollection[];
  documents: HubDocument[];
  previewMode: boolean;
  onCollectionsChange: (next: HubCollection[]) => void;
  onOpenDocument: (docId: number, mode?: 'doc-preview' | 'doc-details') => void;
  onNavigate: (screen: HubScreen) => void;
  onShowToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

type CollectionsNavSection = 'answers' | 'announcements' | 'collections' | 'go_links';

const EMOJI_CHOICES = ['📚', '🏛️', '🏥', '💻', '🌏', '🚀', '🛡️', '⚡', '📊', '📁', '✨', '🧭'];

const CURATED_ANSWERS = [
  {
    id: 1,
    question: 'What are 1CloudHub’s 6 canonical service lines?',
    answer:
      'All Solution Pitch Decks, Case Studies (Success Stories by Offering), Search filters, and Assemble Deck tags follow the 6 canonical offerings: Cloud Migration, Application Modernization, ERP & CRM Transformation, Data & Analytics, AI & GenAI, and Managed Services & FinOps.',
    author: 'Ajay Samuel A',
    source: '1CloudHub_Success_Stories_by_Offering.pptx (structure)',
  },
  {
    id: 2,
    question: 'Who should confirm the 8 industry tags for Success Stories?',
    answer:
      '1CloudHub_Success_Stories_by_Industry.pptx contains 42 customer stories across 8 industries. Please confirm the final 8-industry list with Geraldine Viji Cruz Xavio or Ajay Samuel A before locking industry tags across Collections and Search.',
    author: 'Geraldine Viji Cruz Xavio',
    source: '1CloudHub_Success_Stories_by_Industry.pptx (governance note)',
  },
  {
    id: 3,
    question: 'Which templates must be paired for a Commercial Proposal?',
    answer:
      'Every budgetary or commercial proposal pairs the narrative Commercial Proposal PPTX with the Finance-stewarded Excel commercials workbook. Accountable Finance owner: Sivakumar Kalyanaraman (CFO).',
    author: 'Ramakrishna Phani Jonnavittula',
    source: 'Commercial Proposals & Deal Templates collection',
  },
];

const ANNOUNCEMENTS_FEED = [
  {
    id: 1,
    title: 'Real 1CloudHub Document Structure Seeded (Awaiting Uploads)',
    body: 'Placeholder records for 1CloudHub_Enterprise_Introduction_v32.pptx, Success Stories (Industry & Offering), Commercial Proposal Template (PPTX + Excel), SOWs, Project Sign-Off, Quarterly Townhall, and Security & Compliance Trust Pack are now organized by real Accountable Owners. Please upload the actual files via Governed Upload to replace each placeholder.',
    author: 'Geraldine Viji Cruz Xavio',
    date: 'Active rollout',
  },
  {
    id: 2,
    title: 'Canonical 6 Offerings Now Live Across Collections & Filters',
    body: 'Legacy service-line names have been replaced with Cloud Migration, Application Modernization, ERP & CRM Transformation, Data & Analytics, AI & GenAI, and Managed Services & FinOps across Library, Search, Collections, and Assemble Deck.',
    author: 'Ajay Samuel A',
    date: 'Updated taxonomy',
  },
  {
    id: 3,
    title: 'Delivery SOW & Deliverable Sign-Off Templates',
    body: 'Per-engagement SOW variants (landing zone deployment, AWS billing setup, GenAI opportunity scoping) and client sign-off templates are stewarded under the Delivery SOWs & Sign-Off Packs collection.',
    author: 'Magesh Kumar Selvaraj',
    date: 'Governance notice',
  },
];

export const CollectionsHub: React.FC<CollectionsHubProps> = ({
  user,
  users,
  orgPeople = [],
  collections,
  documents,
  previewMode,
  onCollectionsChange,
  onOpenDocument,
  onNavigate,
  onShowToast,
}) => {
  const [section, setSection] = useState<CollectionsNavSection>('collections');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');
  const [creatorFilter, setCreatorFilter] = useState('all');
  const [serviceLineFilter, setServiceLineFilter] = useState<string>('all');
  const [onlyAwaitingUpload, setOnlyAwaitingUpload] = useState(false);
  const [sortAsc, setSortAsc] = useState(false);

  // Create Collection Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmoji, setNewEmoji] = useState('📚');
  const [newDesc, setNewDesc] = useState('');
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);

  // Reassign Accountable Owner Modal
  const [reassignTarget, setReassignTarget] = useState<HubCollection | null>(null);
  const [ownerSearch, setOwnerSearch] = useState('');

  // Detail Add Link Menus & Modals
  const [addDropdownOpen, setAddDropdownOpen] = useState(false);
  const [moreDropdownOpen, setMoreDropdownOpen] = useState(false);
  const [addSearchOpen, setAddSearchOpen] = useState(false);
  const [addUrlOpen, setAddUrlOpen] = useState(false);
  const [searchAddQuery, setSearchAddQuery] = useState('');
  const [urlValue, setUrlValue] = useState('');
  const [urlName, setUrlName] = useState('');
  const [urlDesc, setUrlDesc] = useState('');
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  // Answers / Announcements local state
  const [answers, setAnswers] = useState(CURATED_ANSWERS);
  const [newAnswerQ, setNewAnswerQ] = useState('');
  const [newAnswerA, setNewAnswerA] = useState('');
  const [showNewAnswer, setShowNewAnswer] = useState(false);

  const isAdmin = user.role === 'admin';
  const canCreateCollection = hasPermission(user.role, 'edit_documents');
  const canManageCollection = (col: HubCollection) =>
    isAdmin || (canCreateCollection && col.creatorUid === user.uid);

  const docById = useMemo(() => {
    const m = new Map<number, HubDocument>();
    for (const d of documents) m.set(d.id, d);
    return m;
  }, [documents]);

  const ownerDirectory = useMemo<Array<HubOrgPerson | HubUser>>(() => {
    if (orgPeople.length > 0) return orgPeople;
    return users;
  }, [orgPeople, users]);

  const orgByUid = useMemo(() => {
    const m = new Map<string, HubOrgPerson>();
    for (const p of orgPeople) m.set(p.uid, p);
    return m;
  }, [orgPeople]);

  const orgByName = useMemo(() => {
    const m = new Map<string, HubOrgPerson>();
    for (const p of orgPeople) m.set(p.fullName.toLowerCase(), p);
    return m;
  }, [orgPeople]);

  const userByUid = useMemo(() => {
    const m = new Map<string, HubUser>();
    for (const u of users) m.set(u.uid, u);
    return m;
  }, [users]);

  const userByName = useMemo(() => {
    const m = new Map<string, HubUser>();
    for (const u of users) m.set(u.fullName.toLowerCase(), u);
    return m;
  }, [users]);

  const resolveOwnerMeta = (col: HubCollection) => {
    const orgMatch =
      orgByUid.get(col.creatorUid) ?? orgByName.get((col.creatorName || '').toLowerCase());
    const userMatch =
      userByUid.get(col.creatorUid) ?? userByName.get((col.creatorName || '').toLowerCase());
    return {
      name: orgMatch?.fullName || col.creatorName || userMatch?.fullName || '1CloudHub Owner',
      team: orgMatch?.department || col.ownerDepartment || userMatch?.department || '1CloudHub',
      title: orgMatch?.jobTitle || col.ownerRole || userMatch?.jobTitle || 'Accountable Owner',
      email: orgMatch?.email || userMatch?.email || '',
    };
  };

  const filteredOwners = useMemo(() => {
    const q = ownerSearch.trim().toLowerCase();
    if (!q) return ownerDirectory;
    return ownerDirectory.filter((u) =>
      `${u.fullName} ${u.jobTitle || ''} ${u.department} ${u.country}`.toLowerCase().includes(q),
    );
  }, [ownerDirectory, ownerSearch]);

  const selectedCollection = useMemo(
    () => collections.find((c) => c.id === selectedId) ?? null,
    [collections, selectedId],
  );

  const creators = useMemo(
    () => Array.from(new Set(collections.map((c) => c.creatorName).filter(Boolean))).sort(),
    [collections],
  );

  const stewardshipStats = useMemo(() => {
    const uniqueOwners = new Set(collections.map((c) => resolveOwnerMeta(c).name).filter(Boolean));
    const placeholderDocsCount = documents.filter((d) => isPlaceholderDocument(d)).length;
    const verifiedDocsCount = documents.filter((d) => d.verificationStatus === 'verified').length;
    return {
      uniqueOwnersCount: uniqueOwners.size,
      placeholderDocsCount,
      verifiedDocsCount,
    };
  }, [collections, documents, orgByUid, orgByName, userByUid, userByName]);

  const visibleCollections = useMemo(() => {
    const base = filterCollectionsList(collections, filterText, creatorFilter).filter((col) => {
      const linkedDocs = col.items
        .map((it) => (it.documentId ? docById.get(it.documentId) : undefined))
        .filter((d): d is HubDocument => Boolean(d));
      if (onlyAwaitingUpload && !linkedDocs.some((d) => isPlaceholderDocument(d))) {
        return false;
      }
      if (serviceLineFilter !== 'all') {
        const matchesMeta = `${col.name} ${col.description}`
          .toLowerCase()
          .includes(serviceLineFilter.toLowerCase());
        const matchesItem = linkedDocs.some(
          (d) => normalizeServiceLine(d.serviceLine) === serviceLineFilter,
        );
        if (!matchesMeta && !matchesItem) return false;
      }
      return true;
    });
    return [...base].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      const ta = new Date(a.updatedAt).getTime();
      const tb = new Date(b.updatedAt).getTime();
      return sortAsc ? ta - tb : tb - ta;
    });
  }, [collections, filterText, creatorFilter, serviceLineFilter, onlyAwaitingUpload, sortAsc, docById]);

  const collectionById = useMemo(() => {
    const m = new Map<number, HubCollection>();
    for (const c of collections) m.set(c.id, c);
    return m;
  }, [collections]);

  const searchMatches = useMemo(() => {
    const q = searchAddQuery.trim().toLowerCase();
    if (!q) return documents.slice(0, 7);
    return documents
      .filter((d) =>
        `${d.title} ${d.fileName} ${d.summary} ${d.ownerName}`.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [documents, searchAddQuery]);

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      if (previewMode) {
        const created: HubCollection = {
          id: Date.now(),
          name: trimmed,
          emoji: newEmoji,
          description: newDesc.trim(),
          creatorUid: user.uid,
          creatorName: user.fullName,
          isPinned: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          items: [],
        };
        onCollectionsChange([created, ...collections]);
        setSelectedId(created.id);
        onShowToast(`Created Collection "${created.name}"`, 'success');
      } else {
        const res = await hubApi.createCollection({
          name: trimmed,
          emoji: newEmoji,
          description: newDesc.trim(),
        });
        onCollectionsChange([res.collection, ...collections]);
        setSelectedId(res.collection.id);
        onShowToast(`Created Collection "${res.collection.name}"`, 'success');
      }
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to create collection.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCollection = async (col: HubCollection) => {
    setBusy(true);
    try {
      if (!previewMode) {
        await hubApi.deleteCollection(col.id);
      }
      onCollectionsChange(collections.filter((c) => c.id !== col.id));
      if (selectedId === col.id) setSelectedId(null);
      setMoreDropdownOpen(false);
      setOpenMenuId(null);
      onShowToast(`Deleted "${col.name}"`, 'info');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to delete collection.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePin = async (col: HubCollection) => {
    const nextPinned = !col.isPinned;
    try {
      if (!previewMode) {
        await hubApi.updateCollection(col.id, { isPinned: nextPinned });
      }
      onCollectionsChange(
        collections.map((c) => (c.id === col.id ? { ...c, isPinned: nextPinned } : c)),
      );
      setOpenMenuId(null);
      onShowToast(nextPinned ? `Pinned "${col.name}"` : `Unpinned "${col.name}"`, 'info');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to update pin state.', 'error');
    }
  };

  const handleReassignOwner = async (col: HubCollection, newOwner: HubOrgPerson | HubUser) => {
    setBusy(true);
    try {
      if (previewMode) {
        onCollectionsChange(
          collections.map((c) =>
            c.id === col.id
              ? {
                  ...c,
                  creatorUid: newOwner.uid,
                  creatorName: newOwner.fullName,
                  ownerRole: newOwner.jobTitle || newOwner.role,
                  ownerDepartment: newOwner.department,
                  updatedAt: new Date().toISOString(),
                }
              : c,
          ),
        );
      } else {
        const res = await hubApi.updateCollection(col.id, {
          creatorUid: newOwner.uid,
          creatorName: newOwner.fullName,
        });
        onCollectionsChange(
          collections.map((c) => (c.id === col.id ? res.collection : c)),
        );
      }
      setReassignTarget(null);
      setOwnerSearch('');
      setOpenMenuId(null);
      onShowToast(
        `Assigned ${newOwner.fullName} (${newOwner.department}) as Accountable Owner of "${col.name}"`,
        'success',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to reassign owner.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddDocumentToCollection = async (doc: HubDocument) => {
    if (!selectedCollection) return;
    setBusy(true);
    try {
      if (previewMode) {
        const item: HubCollectionItem = {
          id: Date.now(),
          collectionId: selectedCollection.id,
          documentId: doc.id,
          childCollectionId: null,
          title: doc.title,
          url: doc.sourceUrl || `https://hub.1cloudhub.com/docs/${doc.id}`,
          sourceApp: doc.sourceApp,
          fileName: doc.fileName,
          description: doc.summary.slice(0, 120),
          sortOrder: selectedCollection.items.length,
          addedByName: user.fullName,
          createdAt: new Date().toISOString(),
        };
        onCollectionsChange(
          collections.map((c) =>
            c.id === selectedCollection.id
              ? { ...c, updatedAt: new Date().toISOString(), items: [...c.items, item] }
              : c,
          ),
        );
      } else {
        const res = await hubApi.addCollectionItem(selectedCollection.id, {
          documentId: doc.id,
          title: doc.title,
          url: doc.sourceUrl || `https://hub.1cloudhub.com/docs/${doc.id}`,
          sourceApp: doc.sourceApp,
          fileName: doc.fileName,
          description: doc.summary.slice(0, 120),
        });
        onCollectionsChange(
          collections.map((c) =>
            c.id === selectedCollection.id
              ? { ...c, updatedAt: new Date().toISOString(), items: [...c.items, res.item] }
              : c,
          ),
        );
      }
      setAddSearchOpen(false);
      setSearchAddQuery('');
      onShowToast(`Added "${doc.title}" to ${selectedCollection.name}`, 'success');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to add document.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddUrlItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCollection || !urlName.trim() || !urlValue.trim()) return;
    setBusy(true);
    try {
      if (previewMode) {
        const item: HubCollectionItem = {
          id: Date.now(),
          collectionId: selectedCollection.id,
          documentId: null,
          childCollectionId: null,
          title: urlName.trim(),
          url: urlValue.trim(),
          sourceApp: 'knowledge_library',
          fileName: '',
          description: urlDesc.trim(),
          sortOrder: selectedCollection.items.length,
          addedByName: user.fullName,
          createdAt: new Date().toISOString(),
        };
        onCollectionsChange(
          collections.map((c) =>
            c.id === selectedCollection.id
              ? { ...c, updatedAt: new Date().toISOString(), items: [...c.items, item] }
              : c,
          ),
        );
      } else {
        const res = await hubApi.addCollectionItem(selectedCollection.id, {
          title: urlName.trim(),
          url: urlValue.trim(),
          description: urlDesc.trim(),
        });
        onCollectionsChange(
          collections.map((c) =>
            c.id === selectedCollection.id
              ? { ...c, updatedAt: new Date().toISOString(), items: [...c.items, res.item] }
              : c,
          ),
        );
      }
      onShowToast(`Added link "${urlName.trim()}"`, 'success');
      setAddUrlOpen(false);
      setUrlValue('');
      setUrlName('');
      setUrlDesc('');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to add link.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReorderItem = async (itemId: number, direction: 'up' | 'down') => {
    if (!selectedCollection) return;
    const items = [...selectedCollection.items];
    const idx = items.findIndex((i) => i.id === itemId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || swapIdx < 0 || swapIdx >= items.length) return;
    [items[idx], items[swapIdx]] = [items[swapIdx], items[idx]];

    try {
      if (!previewMode) {
        await hubApi.updateCollectionItem(selectedCollection.id, itemId, { direction });
      }
      onCollectionsChange(
        collections.map((c) => (c.id === selectedCollection.id ? { ...c, items } : c)),
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to reorder item.', 'error');
    }
  };

  const handleRemoveItem = async (itemId: number) => {
    if (!selectedCollection) return;
    try {
      if (!previewMode) {
        await hubApi.deleteCollectionItem(selectedCollection.id, itemId);
      }
      onCollectionsChange(
        collections.map((c) =>
          c.id === selectedCollection.id
            ? { ...c, items: c.items.filter((i) => i.id !== itemId) }
            : c,
        ),
      );
      onShowToast('Removed link from collection', 'info');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to remove link from collection.', 'error');
    }
  };

  const handleOpenAllLinks = () => {
    if (!selectedCollection) return;
    const firstDoc = selectedCollection.items.find((i) => i.documentId);
    if (firstDoc?.documentId) {
      onOpenDocument(firstDoc.documentId, 'doc-preview');
    } else {
      onShowToast(`Prepared ${selectedCollection.items.length} curated links`, 'info');
    }
  };

  return (
    <div className="min-h-full bg-[#F8F9FA]">
      <div className="max-w-[1320px] mx-auto px-5 md:px-8 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Knowledge / Collections Sub-Nav (Video 3 00:08) */}
          <aside className="lg:col-span-3 bg-white rounded-[14px] border border-slate-200 p-4 space-y-4">
            <div className="px-2 pt-1">
              <h1 className="workspace-heading text-base font-semibold text-slate-900">
                Curated Knowledge
              </h1>
              <p className="text-[11px] text-slate-500">Organized sets &amp; team answers</p>
            </div>

            <nav className="space-y-1" aria-label="Knowledge curation navigation">
              {(
                [
                  { id: 'answers', label: 'Answers', icon: MessageSquareText },
                  { id: 'announcements', label: 'Announcements', icon: Megaphone },
                  { id: 'collections', label: 'Collections', icon: Layers },
                  { id: 'go_links', label: 'Go Links', icon: Link2 },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      if (item.id !== 'collections') setSelectedId(null);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#EEF0FF] text-[#4C4CDE]'
                        : 'text-slate-700 hover:bg-[#F5F6FA]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'collections' && (
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {collections.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="pt-3 border-t border-slate-100 space-y-1">
              <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                1CH Governed Modules
              </p>
              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-slate-600 hover:bg-[#F5F6FA] hover:text-slate-900 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#5B5BF5]" />
                <span>Knowledge Library (A–F)</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('governance')}
                className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-slate-600 hover:bg-[#F5F6FA] hover:text-slate-900 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#1E9E5A]" />
                <span>Governance &amp; Approvals</span>
              </button>
            </div>
          </aside>

          {/* Main Right Content */}
          <div className="lg:col-span-9 space-y-4">
            {/* ANSWERS TAB */}
            {section === 'answers' && (
              <div className="space-y-4">
                <div className="bg-white rounded-[14px] border border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="workspace-heading text-lg font-semibold text-slate-900">
                      Answers ({answers.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                      Authoritative Q&amp;A surfaced directly at the top of search results
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewAnswer((s) => !s)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>New Answer</span>
                  </button>
                </div>

                {showNewAnswer && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newAnswerQ.trim() || !newAnswerA.trim()) return;
                      setAnswers((prev) => [
                        {
                          id: Date.now(),
                          question: newAnswerQ.trim(),
                          answer: newAnswerA.trim(),
                          author: user.fullName,
                          source: 'Created in Workspace',
                        },
                        ...prev,
                      ]);
                      setNewAnswerQ('');
                      setNewAnswerA('');
                      setShowNewAnswer(false);
                      onShowToast('Published official Answer', 'success');
                    }}
                    className="bg-white rounded-[14px] border border-slate-200 p-5 space-y-3 text-xs"
                  >
                    <input
                      type="text"
                      required
                      value={newAnswerQ}
                      onChange={(e) => setNewAnswerQ(e.target.value)}
                      placeholder="Question (e.g. Where do I find the ASEAN NDA template?)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                    />
                    <textarea
                      rows={3}
                      required
                      value={newAnswerA}
                      onChange={(e) => setNewAnswerA(e.target.value)}
                      placeholder="Verified answer..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowNewAnswer(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 rounded-lg bg-[#5B5BF5] text-white font-medium cursor-pointer"
                      >
                        Save Answer
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-3">
                  {answers.map((ans) => (
                    <div
                      key={ans.id}
                      className="bg-white rounded-[14px] border border-slate-200 p-5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">{ans.question}</h3>
                        <VerificationBadge status="verified" verifiedByName={ans.author} />
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{ans.answer}</p>
                      <p className="text-[11px] text-slate-400">
                        Source: {ans.source} · Verified by {ans.author}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ANNOUNCEMENTS TAB */}
            {section === 'announcements' && (
              <div className="space-y-4">
                <div className="bg-white rounded-[14px] border border-slate-200 px-5 py-4">
                  <h2 className="workspace-heading text-lg font-semibold text-slate-900">
                    Announcements ({ANNOUNCEMENTS_FEED.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Company-wide operational notices highlighted across 1CH ATLAS
                  </p>
                </div>
                <div className="space-y-3">
                  {ANNOUNCEMENTS_FEED.map((ann) => (
                    <div
                      key={ann.id}
                      className="bg-white rounded-[14px] border border-slate-200 p-5 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-semibold text-slate-900 leading-snug min-w-0 flex-1">
                          {ann.title}
                        </h3>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0 mt-0.5">
                          {ann.date}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{ann.body}</p>
                      <p className="text-[11px] text-slate-400 pt-1">Posted by {ann.author}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* GO LINKS TAB */}
            {section === 'go_links' && (
              <div className="bg-white rounded-[14px] border border-slate-200 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="workspace-heading text-lg font-semibold text-slate-900">
                    Go Links ({documents.slice(0, 10).length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Memorable shortlinks resolving directly to verified workspace documents
                  </p>
                </div>
                <div className="divide-y divide-slate-100">
                  {documents.slice(0, 10).map((doc) => {
                    const slug = `go/${doc.title
                      .toLowerCase()
                      .replace(/[^a-z0-9\s]+/g, '')
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .join('-')}`;
                    return (
                      <div
                        key={doc.id}
                        className="px-5 py-3 flex items-center justify-between gap-4 text-xs hover:bg-[#F8F9FC]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="px-2 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] font-mono text-[11px] font-medium shrink-0">
                            {slug}
                          </span>
                          <DocumentFileIcon doc={doc} className="w-4.5 h-4.5 shrink-0" />
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                            className="font-medium text-slate-800 hover:text-[#4C4CDE] truncate text-left cursor-pointer"
                          >
                            {doc.title}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(slug).catch(() => null);
                            onShowToast(`Copied "${slug}" to clipboard`, 'info');
                          }}
                          className="text-[11px] font-medium text-[#4C4CDE] hover:underline shrink-0 cursor-pointer"
                        >
                          Copy link
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* COLLECTIONS TAB: LIST OR DETAIL */}
            {section === 'collections' && !selectedCollection && (
              <div className="space-y-4">
                <div className="bg-white rounded-[14px] border border-slate-200/80 atlas-surface-raised px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="workspace-heading text-lg font-semibold text-slate-900">
                      1CloudHub Collections ({visibleCollections.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Organized around 1CloudHub’s 6 offerings, templates, and accountable owners
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        onShowToast(
                          INDUSTRY_CONFIRMATION_NOTE,
                          'info',
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
                    >
                      Taxonomy Note
                    </button>
                    {canCreateCollection && (
                      <button
                        type="button"
                        onClick={() => setCreateOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white font-medium cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Collection</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 1CloudHub Stewardship Summary Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 atlas-card-lift">
                    <p className="text-[11px] text-slate-500">Collections</p>
                    <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                      {collections.length}
                    </p>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 atlas-card-lift">
                    <p className="text-[11px] text-slate-500">Accountable Owners</p>
                    <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                      {stewardshipStats.uniqueOwnersCount}
                    </p>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 atlas-card-lift">
                    <p className="text-[11px] text-slate-500">Canonical Service Lines</p>
                    <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                      {SERVICE_LINES.length}
                    </p>
                  </div>
                  <div className="bg-amber-50/75 rounded-xl border border-amber-200/90 px-4 py-3 atlas-card-lift">
                    <p className="text-[11px] text-amber-800">Awaiting Real Upload</p>
                    <p className="text-lg font-semibold text-amber-950 tabular-nums mt-0.5">
                      {stewardshipStats.placeholderDocsCount}
                    </p>
                  </div>
                </div>

                {/* Filter & Accountable Owner Row */}
                <div className="space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={filterText}
                        onChange={(e) => setFilterText(e.target.value)}
                        placeholder="Filter by collection name, offering, or description..."
                        className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
                      />
                    </div>
                    <select
                      value={creatorFilter}
                      onChange={(e) => setCreatorFilter(e.target.value)}
                      aria-label="Filter by accountable owner"
                      className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 cursor-pointer"
                    >
                      <option value="all">Owner: Anyone</option>
                      {creators.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setOnlyAwaitingUpload((v) => !v)}
                      className={`px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                        onlyAwaitingUpload
                          ? 'bg-amber-100 border-amber-300 text-amber-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Awaiting upload only
                    </button>
                  </div>

                  {/* Canonical 6 Service Line Quick Filter Strip */}
                  <div
                    data-testid="collections-service-line-filters"
                    className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => setServiceLineFilter('all')}
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                        serviceLineFilter === 'all'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      All Offerings
                    </button>
                    {SERVICE_LINES.map((sl) => (
                      <button
                        key={sl}
                        type="button"
                        onClick={() =>
                          setServiceLineFilter((prev) => (prev === sl ? 'all' : sl))
                        }
                        className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          serviceLineFilter === sl
                            ? 'bg-[#4C4CDE] text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {sl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Collections Table */}
                <div className="bg-white rounded-[14px] border border-slate-200 shadow-[0_6px_20px_rgba(15,23,42,0.04)] atlas-table-wrap">
                  <table className="w-full table-fixed text-left border-collapse min-w-[740px]">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        <th className="py-3 px-4 whitespace-nowrap w-[40%] atlas-sticky-col">Name</th>
                        <th className="py-3 px-3 whitespace-nowrap w-[8%]">Links</th>
                        <th className="py-3 px-3 whitespace-nowrap w-[30%]">Accountable Owner</th>
                        <th className="py-3 px-3 whitespace-nowrap w-[16%]">
                          <button
                            type="button"
                            onClick={() => setSortAsc((s) => !s)}
                            className="inline-flex items-center gap-1 hover:text-slate-700 cursor-pointer whitespace-nowrap"
                          >
                            <span>Last updated</span>
                            <ChevronDown
                              className={`w-3 h-3 transition-transform ${sortAsc ? 'rotate-180' : ''}`}
                            />
                          </button>
                        </th>
                        <th className="py-3 px-3 w-[6%]" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {visibleCollections.map((col) => {
                        const ownerMeta = resolveOwnerMeta(col);
                        const initials = ownerMeta.name
                          .split(/\s+/)
                          .map((p) => p[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase();
                        return (
                          <tr
                            key={col.id}
                            className="hover:bg-[#F8F9FC] transition-colors group"
                          >
                            <td className="py-3.5 px-4 align-middle overflow-hidden atlas-sticky-col">
                              <button
                                type="button"
                                onClick={() => setSelectedId(col.id)}
                                className="flex items-center gap-3 text-left w-full min-w-0 cursor-pointer"
                              >
                                <span className="w-9 h-9 rounded-xl atlas-icon-well flex items-center justify-center text-lg shrink-0">
                                  {col.emoji}
                                </span>
                                <div className="min-w-0 flex-1 overflow-hidden">
                                  <div className="flex items-center gap-1.5 min-w-0 leading-snug">
                                    <span className="font-semibold text-[#4C4CDE] group-hover:underline truncate">
                                      {col.name}
                                    </span>
                                    {col.isPinned && (
                                      <Pin className="w-3 h-3 text-[#5B5BF5] shrink-0" />
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500 truncate mt-0.5 leading-snug">
                                    {col.description || 'Curated workspace resources'}
                                  </p>
                                </div>
                              </button>
                            </td>

                            <td className="py-3.5 px-3 align-middle text-slate-700 tabular-nums whitespace-nowrap">
                              {col.items.length}
                            </td>

                            <td className="py-3.5 px-3 align-middle overflow-hidden">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-7 h-7 rounded-full bg-[#EEF0FF] text-[#4C4CDE] text-[10px] font-semibold flex items-center justify-center shrink-0 border border-[#5B5BF5]/15 atlas-avatar-3d">
                                  {initials || '1C'}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0 leading-snug">
                                    <span className="font-medium text-slate-800 truncate">
                                      {ownerMeta.name}
                                    </span>
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 text-[#0284C7] border border-sky-200/80 text-[9px] leading-none font-semibold uppercase tracking-wide whitespace-nowrap shrink-0 atlas-badge-raised">
                                      Owner
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 truncate mt-0.5 leading-snug">
                                    {ownerMeta.title} · {ownerMeta.team}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-3 align-middle text-slate-500 tabular-nums whitespace-nowrap">
                              {formatRelativeAge(col.updatedAt)}
                            </td>

                            <td className="py-3.5 px-3 align-middle text-right relative">
                              {canManageCollection(col) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenMenuId(openMenuId === col.id ? null : col.id)
                                    }
                                    aria-label={`Actions for ${col.name}`}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                                  >
                                    <MoreVertical className="w-4 h-4" />
                                  </button>
                                  {openMenuId === col.id && (
                                    <div className="absolute right-4 mt-1 w-44 bg-white rounded-xl border border-slate-200 shadow-xl py-1 z-20 text-left">
                                      {isAdmin && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenMenuId(null);
                                            setOwnerSearch('');
                                            setReassignTarget(col);
                                          }}
                                          className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-[#F5F6FA] flex items-center gap-2 cursor-pointer"
                                        >
                                          <UserCog className="w-3.5 h-3.5 text-[#0284C7]" />
                                          <span>Reassign owner</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleTogglePin(col)}
                                        className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-[#F5F6FA] flex items-center gap-2 cursor-pointer"
                                      >
                                        <Pin className="w-3.5 h-3.5" />
                                        <span>{col.isPinned ? 'Unpin' : 'Pin'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteCollection(col)}
                                        className="w-full px-3 py-1.5 text-xs text-[#E0483E] hover:bg-red-50 flex items-center gap-2 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>Delete</span>
                                      </button>
                                    </div>
                                  )}
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* COLLECTION DETAIL VIEW (Video 3 00:34 - 01:02) */}
            {section === 'collections' && selectedCollection && (
              <div className="space-y-4">
                <div className="bg-white rounded-[14px] border border-slate-200 p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#4C4CDE] cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Collections</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-2 text-xs relative">
                      <button
                        type="button"
                        onClick={handleOpenAllLinks}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open all links</span>
                      </button>

                      {canManageCollection(selectedCollection) && (
                        <>
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => {
                                setMoreDropdownOpen((m) => !m);
                                setAddDropdownOpen(false);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
                            >
                              <span>More</span>
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                            {moreDropdownOpen && (
                              <div className="absolute right-0 mt-1.5 w-40 bg-white rounded-xl border border-slate-200 shadow-xl py-1 z-20">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMoreDropdownOpen(false);
                                    handleTogglePin(selectedCollection);
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-[#F5F6FA] cursor-pointer"
                                >
                                  {selectedCollection.isPinned ? 'Unpin Collection' : 'Pin Collection'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCollection(selectedCollection)}
                                  className="w-full px-3 py-1.5 text-left text-xs text-[#E0483E] hover:bg-red-50 cursor-pointer"
                                >
                                  Delete Collection
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => {
                                setAddDropdownOpen((a) => !a);
                                setMoreDropdownOpen(false);
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white font-medium cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add links</span>
                            </button>
                            {addDropdownOpen && (
                              <div className="absolute right-0 mt-1.5 w-44 bg-white rounded-xl border border-slate-200 shadow-xl py-1.5 z-20">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddDropdownOpen(false);
                                    setAddSearchOpen(true);
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-[#EEF0FF] hover:text-[#4C4CDE] flex items-center gap-2 cursor-pointer"
                                >
                                  <Search className="w-3.5 h-3.5" />
                                  <span>From 1CH ATLAS Search</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddDropdownOpen(false);
                                    setAddUrlOpen(true);
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-[#EEF0FF] hover:text-[#4C4CDE] flex items-center gap-2 cursor-pointer"
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                  <span>From a URL</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onShowToast(`Share link copied for "${selectedCollection.name}"`, 'info');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share</span>
                      </button>
                    </div>
                  </div>

                  {/* Collection Header Block */}
                  {(() => {
                    const detailOwner = resolveOwnerMeta(selectedCollection);
                    const detailInitials = detailOwner.name
                      .split(/\s+/)
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase();
                    return (
                      <div className="space-y-4">
                        <div className="flex items-start gap-4">
                          <div className="w-12 h-12 rounded-2xl bg-[#EEF0FF] flex items-center justify-center text-2xl shrink-0">
                            {selectedCollection.emoji}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h2 className="workspace-heading text-xl font-semibold text-slate-900">
                                {selectedCollection.name}
                              </h2>
                              {selectedCollection.isPinned && (
                                <span className="px-2 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] text-[10px] font-semibold">
                                  Pinned
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500">
                              Last updated {formatRelativeAge(selectedCollection.updatedAt)} ·{' '}
                              {selectedCollection.items.length} curated links
                            </p>
                            {selectedCollection.description && (
                              <p className="text-xs text-slate-600 pt-1 leading-relaxed">
                                {selectedCollection.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Accountable Owner Governance Strip */}
                        <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-8 h-8 rounded-full bg-[#EEF0FF] text-[#4C4CDE] text-xs font-semibold flex items-center justify-center shrink-0 border border-[#5B5BF5]/20">
                              {detailInitials || '1C'}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-1.5 py-0.5 rounded bg-sky-50 text-[#0284C7] border border-sky-200 text-[10px] font-semibold uppercase tracking-wide">
                                  Accountable Owner
                                </span>
                                <span className="text-xs font-semibold text-slate-900">
                                  {detailOwner.name}
                                </span>
                                <span className="text-xs text-slate-400">·</span>
                                <span className="text-xs text-slate-600">{detailOwner.team}</span>
                              </div>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {detailOwner.title} · Responsible for quarterly verification &amp; governance
                              </p>
                            </div>
                          </div>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setOwnerSearch('');
                                setReassignTarget(selectedCollection);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#0284C7] hover:text-[#0284C7] text-xs font-medium text-slate-700 transition-colors cursor-pointer shrink-0"
                            >
                              <UserCog className="w-3.5 h-3.5" />
                              <span>Reassign owner</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Items List or Empty State */}
                {selectedCollection.items.length === 0 ? (
                  <div className="bg-white rounded-[14px] border border-slate-200 p-12 text-center space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-[#EEF0FF] text-[#5B5BF5] flex items-center justify-center mx-auto">
                      <FolderPlus className="w-7 h-7" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        This Collection has no links yet
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                        Add documents from across Slack, Google Drive, SharePoint, Jira, or paste any external URL.
                      </p>
                    </div>
                    {canManageCollection(selectedCollection) && (
                      <button
                        type="button"
                        onClick={() => setAddSearchOpen(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-medium cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add to this Collection</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="bg-white rounded-[14px] border border-slate-200 divide-y divide-slate-100">
                    {selectedCollection.items.map((item, idx) => {
                      const doc = item.documentId ? docById.get(item.documentId) : undefined;
                      const childCol = item.childCollectionId
                        ? collectionById.get(item.childCollectionId)
                        : undefined;
                      const fileDisplay = getDocumentFileTypeDisplay(
                        doc || {
                          fileName: item.fileName,
                          sourceApp: item.sourceApp,
                        },
                      );

                      if (childCol) {
                        return (
                          <div
                            key={item.id}
                            className="p-4 flex items-center justify-between gap-4 hover:bg-[#F8F9FC]"
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedId(childCol.id)}
                              className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
                            >
                              <span className="w-9 h-9 rounded-xl bg-[#EEF0FF] flex items-center justify-center text-lg shrink-0">
                                {childCol.emoji}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-[#4C4CDE] hover:underline truncate">
                                  {childCol.name} (Sub-collection)
                                </p>
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {childCol.items.length} documents · Curated by {childCol.creatorName}
                                </p>
                              </div>
                            </button>
                            {canManageCollection(selectedCollection) && (
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.id)}
                                aria-label="Remove sub-collection"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-[#E0483E] shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={item.id}
                          className="p-4 flex items-start justify-between gap-4 hover:bg-[#F8F9FC] transition-colors"
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <span className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                              <DocumentFileIcon
                                doc={
                                  doc || {
                                    fileName: item.fileName,
                                    sourceApp: item.sourceApp,
                                  }
                                }
                                className="w-5 h-5"
                                showSourceBadge
                              />
                            </span>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (doc) onOpenDocument(doc.id, 'doc-preview');
                                    else onShowToast(`Opening ${item.url}`, 'info');
                                  }}
                                  className="text-sm font-semibold text-[#4C4CDE] hover:underline text-left leading-snug break-words cursor-pointer"
                                >
                                  {item.title}
                                </button>
                                {doc && isPlaceholderDocument(doc) && (
                                  <span
                                    data-testid={`placeholder-badge-${doc.id}`}
                                    className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold shrink-0"
                                  >
                                    Placeholder · Awaiting upload
                                  </span>
                                )}
                                {doc && !isPlaceholderDocument(doc) && (
                                  <VerificationBadge
                                    status={doc.verificationStatus}
                                    verifiedByName={doc.verifiedByName}
                                    verifiedUntil={doc.verifiedUntil}
                                  />
                                )}
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-medium shrink-0">
                                  {fileDisplay.extLabel}
                                </span>
                              </div>
                              {item.description && (
                                <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                                  {item.description}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-400 truncate">
                                {item.url || '1CH ATLAS'} · Added by {item.addedByName}
                              </p>
                            </div>
                          </div>

                          {/* Reorder & Remove Actions */}
                          {canManageCollection(selectedCollection) && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0 || busy}
                                onClick={() => handleReorderItem(item.id, 'up')}
                                title="Move up"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === selectedCollection.items.length - 1 || busy}
                                onClick={() => handleReorderItem(item.id, 'down')}
                                title="Move down"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRemoveItem(item.id)}
                                title="Remove link"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-[#E0483E] hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* NEW COLLECTION MODAL (Centered on Starfield Backdrop - Video 3) */}
      <GleanStarfieldModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        maxWidthClass="max-w-[460px]"
      >
        <form onSubmit={handleCreateCollection} className="p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="workspace-heading text-lg font-semibold text-slate-900">
                Create a Collection
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Collections curate knowledge from any app into one organized workspace hub.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              aria-label="Close create collection dialog"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Collection name</label>
              <div className="flex items-center gap-2 relative">
                <button
                  type="button"
                  onClick={() => setEmojiPickerOpen((e) => !e)}
                  title="Pick collection icon"
                  className="w-10 h-10 rounded-lg border border-slate-200 bg-[#FAFBFD] hover:bg-[#EEF0FF] text-lg flex items-center justify-center shrink-0 cursor-pointer"
                >
                  {newEmoji}
                </button>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. ASEAN Engineering Onboarding"
                  className="flex-1 px-3 py-2.5 rounded-lg border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
                />
                {emojiPickerOpen && (
                  <div className="absolute left-0 top-12 bg-white rounded-xl border border-slate-200 shadow-xl p-2 grid grid-cols-6 gap-1 z-30">
                    {EMOJI_CHOICES.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          setNewEmoji(em);
                          setEmojiPickerOpen(false);
                        }}
                        className="w-8 h-8 rounded-lg hover:bg-[#EEF0FF] text-base flex items-center justify-center cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Description (optional)
              </label>
              <textarea
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="What should teammates find inside this Collection?"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !newName.trim()}
              className="px-4 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Creating...' : 'Save'}
            </button>
          </div>
        </form>
      </GleanStarfieldModal>

      {/* ADD FROM SEARCH MODAL (Starfield Backdrop - Video 3) */}
      <GleanStarfieldModal
        open={addSearchOpen}
        onClose={() => setAddSearchOpen(false)}
        maxWidthClass="max-w-[540px]"
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="workspace-heading text-base font-semibold text-slate-900">
              Add from 1CH ATLAS Search
            </h2>
            <button
              type="button"
              onClick={() => setAddSearchOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchAddQuery}
              onChange={(e) => setSearchAddQuery(e.target.value)}
              placeholder="Search documents, pitch decks, runbooks..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#F3F4F6] border border-transparent focus:bg-white focus:border-[#5B5BF5] text-sm text-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
              {searchAddQuery.trim() ? 'Matching documents' : 'Recently viewed'}
            </p>
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {searchMatches.map((doc) => (
                <div
                  key={doc.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <DocumentFileIcon doc={doc} className="w-5 h-5 shrink-0" showSourceBadge />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{doc.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {getSourceMeta(doc.sourceApp).shortLabel} · {doc.ownerName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAddDocumentToCollection(doc)}
                    className="px-3 py-1.5 rounded-lg bg-[#EEF0FF] hover:bg-[#5B5BF5] text-[#4C4CDE] hover:text-white font-medium transition-colors shrink-0 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </GleanStarfieldModal>

      {/* ADD FROM URL MODAL (Starfield Backdrop - Video 3) */}
      <GleanStarfieldModal
        open={addUrlOpen}
        onClose={() => setAddUrlOpen(false)}
        maxWidthClass="max-w-[460px]"
      >
        <form onSubmit={handleAddUrlItem} className="p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="workspace-heading text-base font-semibold text-slate-900">
              Add from a URL
            </h2>
            <button
              type="button"
              onClick={() => setAddUrlOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Destination URL</label>
              <input
                type="url"
                required
                value={urlValue}
                onChange={(e) => setUrlValue(e.target.value)}
                placeholder="https://1cloudhub.sharepoint.com/..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Name</label>
              <input
                type="text"
                required
                value={urlName}
                onChange={(e) => setUrlName(e.target.value)}
                placeholder="Resource display title"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={urlDesc}
                onChange={(e) => setUrlDesc(e.target.value)}
                placeholder="Brief context for teammates..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
              />
            </div>
          </div>
          <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddUrlOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-200 font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !urlName.trim() || !urlValue.trim()}
              className="px-4 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white font-semibold cursor-pointer"
            >
              Add
            </button>
          </div>
        </form>
      </GleanStarfieldModal>

      {/* REASSIGN ACCOUNTABLE OWNER MODAL */}
      <GleanStarfieldModal
        open={Boolean(reassignTarget)}
        onClose={() => setReassignTarget(null)}
        maxWidthClass="max-w-[500px]"
      >
        {reassignTarget && (
          <div className="p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="workspace-heading text-base font-semibold text-slate-900">
                  Reassign Accountable Owner
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose the accountable owner for{' '}
                  <strong className="text-slate-800">{reassignTarget.name}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReassignTarget(null)}
                aria-label="Close reassign owner modal"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ownerSearch}
                onChange={(e) => setOwnerSearch(e.target.value)}
                placeholder="Search by name, role, or team..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F3F4F6] border border-transparent focus:bg-white focus:border-[#5B5BF5] text-xs text-slate-900 focus:outline-none"
              />
            </div>

            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {filteredOwners.map((candidate) => {
                const isCurrent =
                  candidate.uid === reassignTarget.creatorUid ||
                  candidate.fullName.toLowerCase() === reassignTarget.creatorName.toLowerCase();
                const candInitials = candidate.fullName
                  .split(/\s+/)
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase();
                return (
                  <div
                    key={candidate.uid}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-full bg-[#EEF0FF] text-[#4C4CDE] text-[11px] font-semibold flex items-center justify-center shrink-0">
                        {candInitials || '1C'}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {candidate.fullName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {candidate.jobTitle || candidate.role} · {candidate.department}
                        </p>
                      </div>
                    </div>
                    {isCurrent ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-medium shrink-0">
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Current</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReassignOwner(reassignTarget, candidate)}
                        className="px-3 py-1.5 rounded-lg bg-[#EEF0FF] hover:bg-[#5B5BF5] text-[#4C4CDE] hover:text-white font-medium transition-colors shrink-0 cursor-pointer"
                      >
                        Assign
                      </button>
                    )}
                  </div>
                );
              })}
              {filteredOwners.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-500">
                  No team members match &ldquo;{ownerSearch}&rdquo;.
                </p>
              )}
            </div>
          </div>
        )}
      </GleanStarfieldModal>
    </div>
  );
};
