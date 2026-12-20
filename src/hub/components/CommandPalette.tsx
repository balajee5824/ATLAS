import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  BookOpen,
  Calendar,
  CheckSquare,
  CornerDownLeft,
  FileText,
  FolderOpen,
  Globe,
  Home,
  Layers,
  MessageSquare,
  Presentation,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  HubCollection,
  HubDocument,
  HubOrgPerson,
  HubScreen,
  HubUser,
} from '../types';
import { canAccessScreen, canAssembleDeck, hasPermission } from '../../utils/rbac';
import {
  filterAndRankCommands,
  type CommandItemCategory,
  type CommandPaletteItem,
} from '../../utils/commandPalette';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  user: HubUser | null;
  documents: HubDocument[];
  collections: HubCollection[];
  orgDirectory: HubOrgPerson[];
  pendingApprovalsCount?: number;
  onNavigate: (screen: HubScreen, mode?: string) => void;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onOpenSearchQuery: (query: string) => void;
  onOpenPersonaModal?: () => void;
  onOpenSummarize?: (doc: HubDocument) => void;
}

interface ActionEntry {
  item: CommandPaletteItem;
  icon: React.ReactNode;
  run: () => void;
}

const CATEGORY_LABELS: Record<CommandItemCategory, string> = {
  action: 'Quick Actions',
  screen: 'Workspace Navigation',
  document: 'Documents & Decks',
  collection: 'Collections',
  person: 'People Directory',
};

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  user,
  documents,
  collections,
  orgDirectory,
  pendingApprovalsCount = 0,
  onNavigate,
  onOpenDocument,
  onOpenSearchQuery,
  onOpenPersonaModal,
  onOpenSummarize,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const role = user?.role ?? 'sales';

  const entries = useMemo<ActionEntry[]>(() => {
    const out: ActionEntry[] = [];

    const closeThen = (fn: () => void) => () => {
      onClose();
      fn();
    };

    // Quick Actions (RBAC-aware)
    if (canAssembleDeck(role) && canAccessScreen(role, 'deck-compiler')) {
      out.push({
        item: {
          id: 'action-assemble-deck',
          category: 'action',
          title: 'Assemble Proposal Deck',
          subtitle: 'Combine verified slides from source decks with diff tracking',
          keywords: ['compile', 'pptx', 'pitch', 'slides', 'proposal', 'presales', 'sales'],
          badge: 'Presales',
          priority: 100,
        },
        icon: <Presentation className="w-4 h-4 text-[#4C4CDE]" />,
        run: closeThen(() => onNavigate('deck-compiler')),
      });
    }

    if (canAccessScreen(role, 'assistant')) {
      out.push({
        item: {
          id: 'action-new-ai-chat',
          category: 'action',
          title: 'Ask ATLAS AI Assistant',
          subtitle: 'Start a grounded Q&A session with inline source citations',
          keywords: ['chat', 'assistant', 'ai', 'summarize', 'draft', 'cite'],
          priority: 95,
        },
        icon: <Sparkles className="w-4 h-4 text-[#4C4CDE]" />,
        run: closeThen(() => onNavigate('assistant', 'chat')),
      });
    }

    if (hasPermission(role, 'upload_documents') && canAccessScreen(role, 'upload')) {
      out.push({
        item: {
          id: 'action-upload-asset',
          category: 'action',
          title: 'Upload Governed Asset',
          subtitle: 'Add a PPTX, DOCX, PDF, or XLSX document to the library',
          keywords: ['new', 'add', 'file', 'deck', 'import'],
          priority: 90,
        },
        icon: <Upload className="w-4 h-4 text-emerald-600" />,
        run: closeThen(() => onNavigate('upload')),
      });
    }

    if (canAccessScreen(role, 'approvals')) {
      out.push({
        item: {
          id: 'action-approvals',
          category: 'action',
          title: 'Open Approvals Queue',
          subtitle:
            pendingApprovalsCount > 0
              ? `${pendingApprovalsCount} document${pendingApprovalsCount === 1 ? '' : 's'} waiting for review`
              : 'Review submissions and publish verified versions',
          keywords: ['review', 'approve', 'governance', 'pending', 'queue'],
          badge: pendingApprovalsCount > 0 ? String(pendingApprovalsCount) : undefined,
          priority: 85,
        },
        icon: <CheckSquare className="w-4 h-4 text-amber-600" />,
        run: closeThen(() => onNavigate('approvals')),
      });
    }

    if (onOpenPersonaModal) {
      out.push({
        item: {
          id: 'action-switch-persona',
          category: 'action',
          title: 'Switch Workspace Persona / Account',
          subtitle: 'Change active role view or sign in with another account',
          keywords: ['login', 'role', 'account', 'user', 'profile'],
          priority: 65,
        },
        icon: <Users className="w-4 h-4 text-slate-500" />,
        run: closeThen(onOpenPersonaModal),
      });
    }

    // Navigation Screens (RBAC-filtered)
    const screens: Array<{
      id: HubScreen;
      title: string;
      subtitle: string;
      keywords: string[];
      icon: React.ReactNode;
      priority: number;
      check?: () => boolean;
    }> = [
      {
        id: 'home',
        title: 'Home Dashboard',
        subtitle: 'Recommended assets, recent activity, and quick launch',
        keywords: ['start', 'overview', 'feed'],
        icon: <Home className="w-4 h-4 text-slate-500" />,
        priority: 80,
      },
      {
        id: 'library',
        title: 'Knowledge Library',
        subtitle: 'Browse all governed assets and deal kits',
        keywords: ['docs', 'files', 'assets', 'catalog', 'repository'],
        icon: <BookOpen className="w-4 h-4 text-slate-500" />,
        priority: 78,
      },
      {
        id: 'collections',
        title: 'Collections',
        subtitle: 'Curated playbooks and topic folders',
        keywords: ['folders', 'curated', 'deal kits', 'playbooks'],
        icon: <FolderOpen className="w-4 h-4 text-slate-500" />,
        priority: 74,
      },
      {
        id: 'directory',
        title: 'People Directory',
        subtitle: 'Org chart, owners, and subject-matter experts',
        keywords: ['team', 'org', 'contacts', 'experts', 'owners'],
        icon: <Users className="w-4 h-4 text-slate-500" />,
        priority: 72,
      },
      {
        id: 'verification',
        title: 'Verification Hub',
        subtitle: 'Verify currency, resolve stale alerts, and renew assets',
        keywords: ['verify', 'stale', 'freshness', 'audit', 'renew'],
        icon: <ShieldCheck className="w-4 h-4 text-slate-500" />,
        priority: 70,
      },
      {
        id: 'calendar',
        title: 'Review Calendar',
        subtitle: 'Upcoming content expiration and governance cycles',
        keywords: ['schedule', 'dates', 'expiring', 'renewal'],
        icon: <Calendar className="w-4 h-4 text-slate-500" />,
        priority: 64,
      },
      {
        id: 'localization',
        title: 'Localization & Regional Decks',
        subtitle: 'Master vs. country-localized asset variants',
        keywords: ['country', 'region', 'global', 'apac', 'translate'],
        icon: <Globe className="w-4 h-4 text-slate-500" />,
        priority: 62,
      },
      {
        id: 'versions',
        title: 'Version History',
        subtitle: 'Compare official versions and restore prior snapshots',
        keywords: ['diff', 'compare', 'history', 'snapshots'],
        icon: <Layers className="w-4 h-4 text-slate-500" />,
        priority: 62,
      },
      {
        id: 'analytics',
        title: 'Insights & Analytics',
        subtitle: 'Search adoption, content gaps, and deck reuse metrics',
        keywords: ['charts', 'metrics', 'kpi', 'dashboard', 'reports'],
        icon: <BarChart3 className="w-4 h-4 text-slate-500" />,
        priority: 68,
        check: () => !user || role === 'admin' || Boolean(user.permissions?.canAccessInsights),
      },
      {
        id: 'governance',
        title: 'Governance Overview',
        subtitle: 'Ownership rules, review policies, and compliance status',
        keywords: ['policy', 'rules', 'compliance', 'audit'],
        icon: <ShieldCheck className="w-4 h-4 text-slate-500" />,
        priority: 60,
      },
      {
        id: 'admin-users',
        title: 'User Management',
        subtitle: 'Manage roles, permissions, and workspace invitations',
        keywords: ['admin', 'rbac', 'invite', 'permissions'],
        icon: <Settings className="w-4 h-4 text-slate-500" />,
        priority: 58,
      },
    ];

    for (const s of screens) {
      if (!canAccessScreen(role, s.id)) continue;
      if (s.check && !s.check()) continue;
      out.push({
        item: {
          id: `screen-${s.id}`,
          category: 'screen',
          title: s.title,
          subtitle: s.subtitle,
          keywords: s.keywords,
          priority: s.priority,
        },
        icon: s.icon,
        run: closeThen(() => onNavigate(s.id)),
      });
    }

    // Documents
    for (const doc of documents.slice(0, 120)) {
      const statusLabel =
        doc.verificationStatus === 'verified'
          ? 'Verified'
          : doc.isOutdated
          ? 'Needs Review'
          : doc.status === 'published'
          ? 'Published'
          : doc.status === 'in_review'
          ? 'In Review'
          : doc.status;

      out.push({
        item: {
          id: `doc-${doc.id}`,
          category: 'document',
          title: doc.title,
          subtitle: `${doc.fileName || doc.docType} · ${doc.ownerName || '1CloudHub'}${doc.country ? ` · ${doc.country}` : ''}`,
          keywords: [
            doc.fileName,
            doc.department,
            doc.serviceLine,
            doc.industry,
            doc.country,
            ...(doc.tags ?? []),
          ].filter(Boolean),
          badge: statusLabel,
          priority: doc.verificationStatus === 'verified' ? 18 : 10,
        },
        icon: <FileText className="w-4 h-4 text-[#4C4CDE]/80" />,
        run: closeThen(() => onOpenDocument(doc.id, 'doc-preview')),
      });

      if (onOpenSummarize && query.trim().length >= 2) {
        out.push({
          item: {
            id: `doc-sum-${doc.id}`,
            category: 'action',
            title: `Summarize: ${doc.title}`,
            subtitle: 'Open viewer with AI Q&A summary drawer',
            keywords: ['summarize', 'summary', 'tldr', doc.fileName, doc.department].filter(Boolean),
            priority: 4,
          },
          icon: <MessageSquare className="w-4 h-4 text-indigo-500" />,
          run: closeThen(() => onOpenSummarize(doc)),
        });
      }
    }

    // Collections
    for (const col of collections) {
      out.push({
        item: {
          id: `col-${col.id}`,
          category: 'collection',
          title: `${col.emoji ? `${col.emoji} ` : ''}${col.name}`,
          subtitle: `${col.items.length} item${col.items.length === 1 ? '' : 's'} · ${col.description || col.creatorName}`,
          keywords: [col.description, col.creatorName, 'collection', 'folder'].filter(Boolean),
          priority: col.isPinned ? 16 : 8,
        },
        icon: <FolderOpen className="w-4 h-4 text-amber-600/90" />,
        run: closeThen(() => onNavigate('collections')),
      });
    }

    // People
    for (const person of orgDirectory.slice(0, 80)) {
      out.push({
        item: {
          id: `person-${person.uid}`,
          category: 'person',
          title: person.fullName,
          subtitle: `${person.jobTitle || person.role} · ${person.department}${person.country ? ` · ${person.country}` : ''}`,
          keywords: [person.email, person.department, person.country, person.location, person.role].filter(Boolean),
          badge: person.verified ? 'Verified' : undefined,
          priority: person.verified ? 12 : 6,
        },
        icon: (
          <div className="w-6 h-6 rounded-full bg-[#EEF0FF] text-[#4C4CDE] text-[10px] font-semibold flex items-center justify-center">
            {person.fullName
              .split(/\s+/)
              .map((p) => p[0])
              .slice(0, 2)
              .join('')
              .toUpperCase()}
          </div>
        ),
        run: closeThen(() => onNavigate('directory')),
      });
    }

    return out;
  }, [
    role,
    user,
    documents,
    collections,
    orgDirectory,
    pendingApprovalsCount,
    onClose,
    onNavigate,
    onOpenDocument,
    onOpenPersonaModal,
    onOpenSummarize,
    query,
  ]);

  const entryMap = useMemo(() => {
    const map = new Map<string, ActionEntry>();
    for (const e of entries) map.set(e.item.id, e);
    return map;
  }, [entries]);

  const rankedEntries = useMemo(() => {
    const rankedItems = filterAndRankCommands(
      entries.map((e) => e.item),
      query,
      { limit: 36, perCategoryLimit: 5 },
    );
    return rankedItems
      .map((item) => entryMap.get(item.id))
      .filter((e): e is ActionEntry => Boolean(e));
  }, [entries, entryMap, query]);

  const showSearchFallback = query.trim().length >= 2;
  const totalSelectable = rankedEntries.length + (showSearchFallback ? 1 : 0);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-cmd-index="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const executeAt = (index: number) => {
    if (index >= 0 && index < rankedEntries.length) {
      rankedEntries[index].run();
      return;
    }
    if (showSearchFallback && index === rankedEntries.length) {
      const q = query.trim();
      onClose();
      onOpenSearchQuery(q);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalSelectable === 0) return;
      setActiveIndex((prev) => (prev + 1) % totalSelectable);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalSelectable === 0) return;
      setActiveIndex((prev) => (prev - 1 + totalSelectable) % totalSelectable);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeAt(activeIndex);
    }
  };

  if (!open) return null;

  // Group displayed entries by category preserving ranked order of first occurrence
  const groups: Array<{ category: CommandItemCategory; items: Array<{ entry: ActionEntry; flatIndex: number }> }> = [];
  const groupIdx = new Map<CommandItemCategory, number>();
  rankedEntries.forEach((entry, flatIndex) => {
    const existing = groupIdx.get(entry.item.category);
    if (existing !== undefined) {
      groups[existing].items.push({ entry, flatIndex });
    } else {
      groupIdx.set(entry.item.category, groups.length);
      groups.push({ category: entry.item.category, items: [{ entry, flatIndex }] });
    }
  });

  const modal = (
    <div
      className="atlas-app-shell fixed inset-0 z-[120] flex items-start justify-center pt-[8vh] sm:pt-[12vh] px-3 sm:px-4 atlas-glass-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="ATLAS Command Palette"
      data-testid="command-palette-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200/80 atlas-glass-modal overflow-hidden flex flex-col max-h-[82dvh]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200/80 bg-white/80">
          <Search className="w-4 h-4 text-[#4C4CDE] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a deck, page, collection, person, or action..."
            data-testid="command-palette-input"
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear query"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 font-mono text-[10px] text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            ESC
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="sm:hidden min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div ref={listRef} className="overflow-y-auto flex-1 py-2 px-2 space-y-3 atlas-modal-scroll">
          {groups.map((group) => (
            <div key={group.category} className="space-y-0.5">
              <p className="px-2.5 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {CATEGORY_LABELS[group.category]}
              </p>
              {group.items.map(({ entry, flatIndex }) => {
                const active = flatIndex === activeIndex;
                return (
                  <button
                    key={entry.item.id}
                    type="button"
                    data-cmd-index={flatIndex}
                    onMouseEnter={() => setActiveIndex(flatIndex)}
                    onClick={() => executeAt(flatIndex)}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer min-h-[44px] ${
                      active
                        ? 'bg-[#EEF0FF] text-slate-950'
                        : 'text-slate-700 hover:bg-slate-100/80'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                          active
                            ? 'bg-white border-[#4C4CDE]/25 shadow-xs'
                            : 'bg-white border-slate-200/80'
                        }`}
                      >
                        {entry.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {entry.item.title}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {entry.item.subtitle}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {entry.item.badge && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${
                            entry.item.badge === 'Verified'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                              : entry.item.badge === 'Needs Review'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
                              : 'bg-[#EEF0FF] text-[#4C4CDE]'
                          }`}
                        >
                          {entry.item.badge}
                        </span>
                      )}
                      {active && <CornerDownLeft className="w-3.5 h-3.5 text-[#4C4CDE]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          ))}

          {showSearchFallback && (
            <div className="pt-1 border-t border-slate-100">
              <button
                type="button"
                data-cmd-index={rankedEntries.length}
                onMouseEnter={() => setActiveIndex(rankedEntries.length)}
                onClick={() => executeAt(rankedEntries.length)}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer min-h-[44px] ${
                  activeIndex === rankedEntries.length
                    ? 'bg-[#EEF0FF] text-slate-950'
                    : 'text-slate-700 hover:bg-slate-100/80'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#4C4CDE] text-white flex items-center justify-center shrink-0">
                    <Search className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      Search enterprise library for &ldquo;{query.trim()}&rdquo;
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Run full ranked search across titles, bodies, and slides
                    </p>
                  </div>
                </div>
                <CornerDownLeft className="w-3.5 h-3.5 text-[#4C4CDE] shrink-0" />
              </button>
            </div>
          )}

          {rankedEntries.length === 0 && !showSearchFallback && (
            <div className="py-10 text-center text-xs text-slate-500">
              No matching commands found.
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="hidden sm:flex items-center justify-between gap-4 px-4 py-2.5 border-t border-slate-200/80 bg-slate-50/80 text-[11px] text-slate-500">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-600">
                ↑↓
              </kbd>
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-600">
                ↵
              </kbd>
              <span>Open</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-600">
                ⌘K
              </kbd>
              <span>Toggle Palette</span>
            </span>
          </div>
          <span className="text-slate-400">1CH ATLAS</span>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};
