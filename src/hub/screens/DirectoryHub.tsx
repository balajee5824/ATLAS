import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Globe2,
  Mail,
  MapPin,
  Minus,
  Plus,
  Search,
  UnfoldHorizontal,
  Users,
  X,
} from 'lucide-react';
import {
  buildSafeOrgTree,
  getAncestorUids,
  validateOrgDirectoryEntries,
  type ValidatedOrgTreeNode,
} from '../../utils/orgChart';
import type { HubDocument, HubOrgPerson } from '../types';
import { StatusIndicator } from '../sourceMeta';

interface DirectoryHubProps {
  orgPeople: HubOrgPerson[];
  documents: HubDocument[];
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  sales: 'Sales',
  presales: 'Presales',
  delivery: 'Delivery',
};

const PORTRAIT_BANDS = [
  'from-[#EEF2FF] via-sky-50 to-indigo-50',
  'from-amber-50 via-orange-50 to-rose-50',
  'from-emerald-50 via-teal-50 to-sky-50',
  'from-violet-50 via-purple-50 to-indigo-50',
];

/**
 * Initials-based avatar generator.
 * TODO: Pull real leadership & employee photos via Microsoft Graph `/users/{id}/photo`
 * once Graph API credentials are configured; until then, render clean initials avatars
 * with zero broken image icons.
 */
function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '1C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function collectAllManagerUids<T extends HubOrgPerson>(
  nodes: Array<ValidatedOrgTreeNode<T>>,
): string[] {
  const ids: string[] = [];
  const visit = (n: ValidatedOrgTreeNode<T>) => {
    if (n.children.length > 0) {
      ids.push(n.person.uid);
      for (const child of n.children) visit(child);
    }
  };
  for (const root of nodes) visit(root);
  return ids;
}

function countTotalDescendants<T extends HubOrgPerson>(node: ValidatedOrgTreeNode<T>): number {
  let total = node.children.length;
  for (const child of node.children) {
    total += countTotalDescendants(child);
  }
  return total;
}

export const DirectoryHub: React.FC<DirectoryHubProps> = ({
  orgPeople,
  documents,
  onOpenDocument,
}) => {
  const [subTab, setSubTab] = useState<'people' | 'org_chart' | 'teams'>('people');
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [countryFilter, setCountryFilter] = useState('all');
  const [orgSearchQuery, setOrgSearchQuery] = useState('');
  const [orgDeptFilter, setOrgDeptFilter] = useState('all');
  const [orgFocusFilter, setOrgFocusFilter] = useState<'all' | 'managers' | 'unverified'>('all');
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  // Enforce service-account exclusion, duplicate prevention, and cycle safety in UI too
  const people = useMemo(
    () => validateOrgDirectoryEntries(orgPeople, { throwOnViolation: false }),
    [orgPeople],
  );
  const orgRoots = useMemo(() => buildSafeOrgTree(people), [people]);
  const rootUid = orgRoots[0]?.person.uid ?? people[0]?.uid ?? null;

  const [selectedPersonUid, setSelectedPersonUid] = useState<string | null>(rootUid);
  const [expandedUids, setExpandedUids] = useState<Set<string>>(() =>
    rootUid ? new Set([rootUid]) : new Set(),
  );
  const [zoom, setZoom] = useState(0.8);
  const orgScrollRef = useRef<HTMLDivElement>(null);

  // Sync default selection & root expansion when real org directory hydrates asynchronously
  useEffect(() => {
    if (!rootUid) return;
    setSelectedPersonUid((prev) => {
      if (prev && people.some((p) => p.uid === prev)) return prev;
      return rootUid;
    });
    setExpandedUids((prev) => {
      if (prev.size > 0) return prev;
      return new Set([rootUid]);
    });
  }, [rootUid, people]);

  useEffect(() => {
    if (subTab !== 'org_chart') return;
    const el = orgScrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, Math.floor((el.scrollWidth - el.clientWidth) / 2));
    });
  }, [subTab, zoom]);

  const departments = useMemo(
    () =>
      Array.from(
        new Set(
          people
            .map((u) => u.department)
            .filter((d) => Boolean(d) && d !== '—'),
        ),
      ).sort(),
    [people],
  );

  const countries = useMemo(
    () => Array.from(new Set(people.map((u) => u.country).filter(Boolean))).sort(),
    [people],
  );

  const filteredPeople = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return people.filter((u) => {
      if (departmentFilter !== 'all' && u.department !== departmentFilter) return false;
      if (countryFilter !== 'all' && u.country !== countryFilter) return false;
      if (q) {
        const hay = `${u.fullName} ${u.email} ${u.jobTitle} ${u.department} ${u.country} ${u.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [people, searchQuery, departmentFilter, countryFilter]);

  const personByUid = useMemo(() => {
    const m = new Map<string, HubOrgPerson>();
    for (const u of people) m.set(u.uid, u);
    return m;
  }, [people]);

  const directReportsByManager = useMemo(() => {
    const m = new Map<string, HubOrgPerson[]>();
    for (const p of people) {
      if (p.managerUid && p.managerUid !== p.uid) {
        const list = m.get(p.managerUid) ?? [];
        list.push(p);
        m.set(p.managerUid, list);
      }
    }
    for (const list of m.values()) {
      list.sort((a, b) => a.fullName.localeCompare(b.fullName));
    }
    return m;
  }, [people]);

  const selectedPerson = selectedPersonUid ? personByUid.get(selectedPersonUid) ?? null : null;

  const selectedManager =
    selectedPerson?.managerUid && selectedPerson.managerUid !== selectedPerson.uid
      ? personByUid.get(selectedPerson.managerUid) ?? null
      : null;

  const selectedDirectReports = useMemo(() => {
    if (!selectedPerson) return [];
    return (directReportsByManager.get(selectedPerson.uid) ?? []).filter(
      (u) => u.uid !== selectedPerson.uid,
    );
  }, [directReportsByManager, selectedPerson]);

  const selectedOwnedDocs = useMemo(() => {
    if (!selectedPerson) return [];
    return documents.filter(
      (d) =>
        d.ownerUid === selectedPerson.uid ||
        d.ownerName.toLowerCase() === selectedPerson.fullName.toLowerCase(),
    );
  }, [documents, selectedPerson]);

  const orgNodeByUid = useMemo(() => {
    const m = new Map<string, ValidatedOrgTreeNode<HubOrgPerson>>();
    const visit = (n: ValidatedOrgTreeNode<HubOrgPerson>) => {
      m.set(n.person.uid, n);
      for (const child of n.children) visit(child);
    };
    for (const root of orgRoots) visit(root);
    return m;
  }, [orgRoots]);

  const selectedTotalOrgSize = useMemo(() => {
    if (!selectedPerson) return 0;
    const node = orgNodeByUid.get(selectedPerson.uid);
    return node ? countTotalDescendants(node) : 0;
  }, [orgNodeByUid, selectedPerson]);

  const selectedReportingChain = useMemo(() => {
    if (!selectedPerson) return [];
    const ancestorUids = getAncestorUids(people, selectedPerson.uid).reverse();
    const chain: HubOrgPerson[] = [];
    for (const uid of ancestorUids) {
      const p = personByUid.get(uid);
      if (p) chain.push(p);
    }
    chain.push(selectedPerson);
    return chain;
  }, [people, personByUid, selectedPerson]);

  const departmentCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of people) {
      if (p.department && p.department !== '—') {
        m.set(p.department, (m.get(p.department) ?? 0) + 1);
      }
    }
    return m;
  }, [people]);

  const unverifiedEmailCount = useMemo(
    () => people.filter((p) => !p.verified).length,
    [people],
  );

  const hasActiveOrgFilters =
    orgSearchQuery.trim().length > 0 || orgDeptFilter !== 'all' || orgFocusFilter !== 'all';

  const matchingOrgUids = useMemo(() => {
    if (!hasActiveOrgFilters) return null;
    const q = orgSearchQuery.trim().toLowerCase();
    const matches = new Set<string>();
    for (const p of people) {
      if (orgDeptFilter !== 'all' && p.department !== orgDeptFilter) continue;
      if (orgFocusFilter === 'managers' && (directReportsByManager.get(p.uid)?.length ?? 0) === 0) {
        continue;
      }
      if (orgFocusFilter === 'unverified' && p.verified) continue;
      if (q) {
        const hay = `${p.fullName} ${p.department} ${p.jobTitle} ${p.email} ${p.location}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      matches.add(p.uid);
    }
    return matches;
  }, [
    hasActiveOrgFilters,
    orgSearchQuery,
    orgDeptFilter,
    orgFocusFilter,
    people,
    directReportsByManager,
  ]);

  // Auto-expand ancestor branches so filtered people are immediately visible in the tree
  useEffect(() => {
    if (!matchingOrgUids || matchingOrgUids.size === 0) return;
    setExpandedUids((prev) => {
      const next = new Set(prev);
      for (const uid of matchingOrgUids) {
        for (const anc of getAncestorUids(people, uid)) {
          next.add(anc);
        }
      }
      return next;
    });
  }, [matchingOrgUids, people]);

  const orgSearchMatches = useMemo(() => {
    const q = orgSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return people
      .filter((u) => {
        if (orgDeptFilter !== 'all' && u.department !== orgDeptFilter) return false;
        return `${u.fullName} ${u.department} ${u.jobTitle} ${u.email}`.toLowerCase().includes(q);
      })
      .slice(0, 8);
  }, [people, orgSearchQuery, orgDeptFilter]);

  const focusPersonInOrgChart = (uid: string, expandTargetIfManager = false) => {
    const ancestors = getAncestorUids(people, uid);
    setExpandedUids((prev) => {
      const next = new Set(prev);
      for (const anc of ancestors) next.add(anc);
      if (expandTargetIfManager && (directReportsByManager.get(uid)?.length ?? 0) > 0) {
        next.add(uid);
      }
      return next;
    });
    setSelectedPersonUid(uid);
  };

  const toggleExpandBranch = (uid: string) => {
    setExpandedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
  };

  const handleExpandAll = () => {
    setExpandedUids(new Set(collectAllManagerUids(orgRoots)));
  };

  const handleResetToLeadership = () => {
    setOrgSearchQuery('');
    setOrgDeptFilter('all');
    setOrgFocusFilter('all');
    if (rootUid) {
      setExpandedUids(new Set([rootUid]));
      setSelectedPersonUid(rootUid);
    }
  };

  const handleCopyEmail = (email: string) => {
    navigator.clipboard?.writeText(email).catch(() => {});
    setCopiedEmail(email);
    window.setTimeout(() => {
      setCopiedEmail((curr) => (curr === email ? null : curr));
    }, 1800);
  };

  const renderOrgNode = (
    node: ValidatedOrgTreeNode<HubOrgPerson>,
    depth = 0,
  ): React.ReactNode => {
    const p = node.person;
    const isSelected = selectedPerson?.uid === p.uid;
    const isMatched = matchingOrgUids ? matchingOrgUids.has(p.uid) : false;
    const isDimmed = Boolean(matchingOrgUids) && !isMatched && !isSelected;
    const hasReports = node.children.length > 0;
    const isExpanded = expandedUids.has(p.uid);
    const totalOrgSize = hasReports ? countTotalDescendants(node) : 0;

    return (
      <div key={p.uid} className="flex flex-col items-center">
        <div
          className={`w-44 text-left rounded-xl border p-2.5 transition-all bg-white ${
            isSelected
              ? 'border-[#2F55FA] ring-2 ring-[#2F55FA]/25 shadow-lg'
              : isMatched
                ? 'border-[#2F55FA] ring-2 ring-[#2F55FA]/20 bg-[#EEF2FF]/35 shadow-sm'
                : isDimmed
                  ? 'border-slate-200 opacity-45 hover:opacity-100'
                  : 'border-slate-200 hover:border-slate-300 shadow-xs'
          }`}
        >
          <button
            type="button"
            onClick={() => focusPersonInOrgChart(p.uid, false)}
            className="w-full text-left cursor-pointer"
          >
            <div className="flex items-start gap-2">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-semibold shrink-0 ${
                  depth === 0 ? 'bg-[#2F55FA] text-white' : 'bg-[#EEF2FF] text-[#2F55FA]'
                }`}
              >
                {getInitials(p.fullName)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 truncate" title={p.fullName}>
                  {p.fullName}
                </p>
                <p
                  className="text-[10.5px] text-slate-600 truncate"
                  title={p.jobTitle || ROLE_LABELS[p.role] || p.role}
                >
                  {p.jobTitle || ROLE_LABELS[p.role] || p.role}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                  {p.department === '—' ? 'Executive Office' : p.department}
                </p>
              </div>
            </div>
          </button>

          {hasReports && (
            <button
              type="button"
              onClick={() => {
                setSelectedPersonUid(p.uid);
                toggleExpandBranch(p.uid);
              }}
              aria-expanded={isExpanded}
              className="mt-2 pt-1.5 border-t border-slate-100 w-full flex items-center justify-between text-[10px] text-slate-500 hover:text-[#2F55FA] cursor-pointer"
            >
              <span className="tabular-nums">
                {node.children.length} direct
                {totalOrgSize > node.children.length ? ` · ${totalOrgSize} total` : ''}
              </span>
              <span className="inline-flex items-center gap-0.5 text-[#2F55FA] font-medium">
                {isExpanded ? (
                  <>
                    Hide
                    <ChevronDown className="w-3 h-3" />
                  </>
                ) : (
                  <>
                    Expand
                    <ChevronRight className="w-3 h-3" />
                  </>
                )}
              </span>
            </button>
          )}
        </div>

        {hasReports && isExpanded && (
          <div className="flex flex-col items-center">
            <div className={`w-px h-5 ${isSelected ? 'bg-[#2F55FA]' : 'bg-slate-300'}`} />
            <div className="flex items-start gap-2.5 relative pt-4">
              {node.children.length > 1 && (
                <div
                  className={`absolute top-0 h-px ${isSelected ? 'bg-[#2F55FA]' : 'bg-slate-300'}`}
                  style={{ left: '88px', right: '88px' }}
                />
              )}
              {node.children.map((child) => (
                <div key={child.person.uid} className="flex flex-col items-center relative">
                  <div
                    className={`w-px h-4 -mt-4 ${
                      isSelected || selectedPerson?.uid === child.person.uid
                        ? 'bg-[#2F55FA]'
                        : 'bg-slate-300'
                    }`}
                  />
                  {renderOrgNode(child, depth + 1)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-full bg-white flex flex-col">
      {/* Clean Underline Tabs Header */}
      <div className="px-6 pt-5 border-b border-slate-200 bg-white space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="workspace-heading text-xl font-semibold text-slate-900">
              1CloudHub Directory
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {people.length} people across {departments.length} departments · Microsoft 365
              organizational hierarchy
            </p>
          </div>
        </div>

        <div className="flex items-center gap-6 text-xs">
          {(
            [
              { id: 'people', label: 'People' },
              { id: 'org_chart', label: 'Org Chart' },
              { id: 'teams', label: 'Teams' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`pb-2.5 font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
                subTab === tab.id
                  ? 'border-[#2F55FA] text-[#2F55FA]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: PEOPLE GRID */}
      {subTab === 'people' && (
        <div className="p-6 space-y-5 max-w-[1360px] w-full mx-auto">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by name, title, or email..."
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#F5F6F8] border border-slate-200 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#2F55FA]"
              />
            </div>

            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              aria-label="Filter directory by department"
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium text-slate-700"
            >
              <option value="all">All Departments ({departments.length})</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            {countries.length > 1 && (
              <select
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                aria-label="Filter directory by country"
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white font-medium text-slate-700"
              >
                <option value="all">All Regions</option>
                {countries.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>

          <p className="text-xs font-semibold text-slate-700 tabular-nums">
            Showing {filteredPeople.length} of {people.length} people
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {filteredPeople.map((person, idx) => {
              const directCount = directReportsByManager.get(person.uid)?.length ?? 0;
              const band = PORTRAIT_BANDS[idx % PORTRAIT_BANDS.length];
              return (
                <button
                  key={person.uid}
                  type="button"
                  onClick={() => {
                    focusPersonInOrgChart(person.uid, true);
                    setSubTab('org_chart');
                  }}
                  className="card-3d-tilt text-left bg-white rounded-xl border border-slate-200 overflow-hidden hover:border-[#2F55FA]/50 cursor-pointer flex flex-col"
                >
                  <div
                    className={`h-24 bg-gradient-to-br ${band} flex items-center justify-center relative`}
                  >
                    <div className="atlas-avatar-3d w-16 h-16 rounded-full bg-white border border-white flex items-center justify-center text-lg font-semibold text-[#2F55FA]">
                      {getInitials(person.fullName)}
                    </div>
                  </div>
                  <div className="p-4 space-y-1 flex-1 flex flex-col justify-between">
                    <div>
                      <p className="text-sm font-semibold text-[#2F55FA] truncate">
                        {person.fullName}
                      </p>
                      <p className="text-xs text-slate-700 truncate">
                        {person.jobTitle || ROLE_LABELS[person.role] || person.role}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {person.department === '—' ? 'Executive Office' : person.department}
                      </p>
                    </div>
                    <div className="pt-2.5 mt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 gap-2">
                      <span className="truncate">{person.email}</span>
                      {directCount > 0 && (
                        <span className="font-medium text-slate-700 tabular-nums shrink-0">
                          {directCount} report{directCount === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: FULL-CANVAS COLLAPSIBLE ORG CHART WITH INLINE FILTERS & RIGHT-HAND TEAM DETAIL DRAWER */}
      {subTab === 'org_chart' && (
        <div className="flex-1 relative bg-[#F8F9FA] min-h-[640px] overflow-hidden flex flex-col">
          {/* Org Chart Control & Filter Bar */}
          <div className="px-4 py-3 bg-white border-b border-slate-200 space-y-2.5 relative z-20">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 bg-slate-50 rounded-lg border border-slate-200 p-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(1))))}
                    aria-label="Zoom out org chart"
                    className="p-1.5 rounded-md text-slate-600 hover:bg-white cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums w-10 text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(1.2, Number((z + 0.1).toFixed(1))))}
                    aria-label="Zoom in org chart"
                    className="p-1.5 rounded-md text-slate-600 hover:bg-white cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="inline-flex items-center gap-1 bg-slate-50 rounded-lg border border-slate-200 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={handleResetToLeadership}
                    className="px-2.5 py-1 rounded-md font-medium text-slate-700 hover:bg-white cursor-pointer"
                  >
                    Leadership View
                  </button>
                  <button
                    type="button"
                    onClick={handleExpandAll}
                    className="px-2.5 py-1 rounded-md font-medium text-[#2F55FA] hover:bg-[#EEF2FF] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <UnfoldHorizontal className="w-3.5 h-3.5" />
                    Expand All
                  </button>
                </div>

                {/* Role / Focus Toggle */}
                <div
                  data-testid="org-focus-filter"
                  className="inline-flex items-center gap-0.5 bg-slate-100 rounded-lg p-0.5 text-[11px]"
                >
                  {(
                    [
                      { id: 'all', label: 'All People' },
                      { id: 'managers', label: 'Managers Only' },
                      {
                        id: 'unverified',
                        label: `Unverified Emails (${unverifiedEmailCount})`,
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOrgFocusFilter(opt.id)}
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                        orgFocusFilter === opt.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  data-testid="org-chart-search-input"
                  value={orgSearchQuery}
                  onChange={(e) => setOrgSearchQuery(e.target.value)}
                  placeholder="Search by name, title, or team..."
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#F5F6F8] border border-slate-200 text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-[#2F55FA]"
                />
                {orgSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setOrgSearchQuery('')}
                    aria-label="Clear org chart search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                {orgSearchMatches.length > 0 && (
                  <div className="absolute right-0 mt-1 w-full bg-white rounded-xl border border-slate-200 shadow-xl py-1 z-30">
                    {orgSearchMatches.map((m) => (
                      <button
                        key={m.uid}
                        type="button"
                        onClick={() => {
                          focusPersonInOrgChart(m.uid, true);
                          setOrgSearchQuery('');
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs hover:bg-[#EEF2FF] text-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-slate-900">{m.fullName}</p>
                          <p className="truncate text-[10px] text-slate-500">{m.jobTitle}</p>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0">{m.department}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Department Filter Chips & Active Match Summary */}
            <div className="flex items-center justify-between gap-3">
              <div
                data-testid="org-dept-chips"
                className="flex items-center gap-1.5 overflow-x-auto text-[11px] flex-1"
              >
                <button
                  type="button"
                  onClick={() => setOrgDeptFilter('all')}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    orgDeptFilter === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  All Departments ({people.length})
                </button>
                {departments.map((dept) => {
                  const count = departmentCounts.get(dept) ?? 0;
                  const active = orgDeptFilter === dept;
                  return (
                    <button
                      key={dept}
                      type="button"
                      onClick={() =>
                        setOrgDeptFilter((prev) => (prev === dept ? 'all' : dept))
                      }
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                        active
                          ? 'bg-[#2F55FA] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                      }`}
                    >
                      {dept} ({count})
                    </button>
                  );
                })}
              </div>

              {hasActiveOrgFilters && (
                <div className="flex items-center gap-2 text-[11px] shrink-0">
                  <span className="text-slate-600 font-medium tabular-nums">
                    {matchingOrgUids?.size ?? 0} matching
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOrgSearchQuery('');
                      setOrgDeptFilter('all');
                      setOrgFocusFilter('all');
                    }}
                    className="text-[#2F55FA] hover:underline font-medium cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Canvas + Right-Hand Team Detail Drawer Split */}
          <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden relative">
            {/* Full-Canvas Scrollable Tree */}
            <div ref={orgScrollRef} className="flex-1 p-6 overflow-auto flex items-start">
              <div
                className="flex flex-wrap justify-center items-start gap-8 min-w-max mx-auto origin-top-left transition-transform"
                style={{ transform: `scale(${zoom})` }}
              >
                {orgRoots.map((root) => renderOrgNode(root, 0))}
              </div>
            </div>

            {/* Dedicated Right-Hand Team Detail Slide-Over Drawer */}
            {selectedPerson && (
              <aside
                data-testid="org-team-detail-drawer"
                aria-label="Team detail drawer"
                className="w-full lg:w-[360px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 shadow-lg flex flex-col max-h-[680px] overflow-y-auto z-10"
              >
                {/* Drawer Header */}
                <div className="p-5 border-b border-slate-100 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-11 h-11 rounded-full bg-[#2F55FA] text-white flex items-center justify-center text-sm font-semibold shrink-0">
                        {getInitials(selectedPerson.fullName)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="workspace-heading text-sm font-semibold text-slate-900 break-words leading-snug">
                          {selectedPerson.fullName}
                        </h2>
                        <p className="text-xs text-slate-600 break-words">
                          {selectedPerson.jobTitle || ROLE_LABELS[selectedPerson.role]}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedPersonUid(null)}
                      aria-label="Close team detail drawer"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Clickable Reporting Chain Breadcrumb (CEO -> Selected Person) */}
                  {selectedReportingChain.length > 1 && (
                    <div
                      data-testid="org-reporting-chain"
                      className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500 pt-1"
                    >
                      {selectedReportingChain.map((member, idx) => {
                        const isLast = idx === selectedReportingChain.length - 1;
                        return (
                          <React.Fragment key={member.uid}>
                            {idx > 0 && (
                              <ChevronRight className="w-3 h-3 text-slate-300 shrink-0" />
                            )}
                            {isLast ? (
                              <span className="font-medium text-slate-900 truncate max-w-[140px]">
                                {member.fullName}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => focusPersonInOrgChart(member.uid, true)}
                                className="text-[#2F55FA] hover:underline truncate max-w-[120px] cursor-pointer"
                              >
                                {member.fullName}
                              </button>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  )}

                  {/* Team KPI Strip */}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className="p-2.5 rounded-lg bg-[#F5F6F8] border border-slate-200/70">
                      <p className="text-[10px] font-medium text-slate-500">Direct Reports</p>
                      <p className="text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                        {selectedDirectReports.length}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#F5F6F8] border border-slate-200/70">
                      <p className="text-[10px] font-medium text-slate-500">Total Team</p>
                      <p className="text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                        {selectedTotalOrgSize}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#F5F6F8] border border-slate-200/70">
                      <p className="text-[10px] font-medium text-slate-500">Owned Assets</p>
                      <p className="text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                        {selectedOwnedDocs.length}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Drawer Body */}
                <div className="p-5 space-y-5 flex-1">
                  {/* Contact & Org Metadata */}
                  <div className="space-y-2 text-xs text-slate-600">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{selectedPerson.email}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!selectedPerson.verified && (
                          <span
                            title="Best-guess email placeholder — unverified, needs confirmation"
                            className="text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded"
                          >
                            Unverified
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyEmail(selectedPerson.email)}
                          aria-label="Copy email address"
                          className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          {copiedEmail === selectedPerson.email ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="flex items-start gap-2 min-w-0">
                      <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span className="min-w-0 break-words">
                        {selectedPerson.department === '—'
                          ? 'Executive Office'
                          : selectedPerson.department}{' '}
                        · {ROLE_LABELS[selectedPerson.role] ?? selectedPerson.role}
                      </span>
                    </div>
                    <div className="flex items-start gap-2 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span className="min-w-0 break-words">
                        {selectedPerson.location || `${selectedPerson.country} Office`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <Globe2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">Region: {selectedPerson.country}</span>
                    </div>
                  </div>

                  {selectedManager && (
                    <div className="pt-4 border-t border-slate-100 space-y-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Reports To
                      </p>
                      <button
                        type="button"
                        onClick={() => focusPersonInOrgChart(selectedManager.uid, true)}
                        className="w-full text-left p-2.5 rounded-lg bg-[#F5F6F8] border border-slate-200/80 hover:border-[#2F55FA]/50 text-xs cursor-pointer"
                      >
                        <p className="font-medium text-slate-900">{selectedManager.fullName}</p>
                        <p className="text-[11px] text-slate-500">
                          {selectedManager.jobTitle || selectedManager.department}
                        </p>
                      </button>
                    </div>
                  )}

                  {selectedDirectReports.length > 0 && (
                    <div className="pt-4 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          <span>Direct Reports ({selectedDirectReports.length})</span>
                        </p>
                        <button
                          type="button"
                          onClick={() => toggleExpandBranch(selectedPerson.uid)}
                          className="text-[11px] font-medium text-[#2F55FA] hover:underline cursor-pointer"
                        >
                          {expandedUids.has(selectedPerson.uid) ? 'Collapse branch' : 'Show in tree'}
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {selectedDirectReports.map((rep) => {
                          const subCount = directReportsByManager.get(rep.uid)?.length ?? 0;
                          return (
                            <button
                              key={rep.uid}
                              type="button"
                              onClick={() => focusPersonInOrgChart(rep.uid, true)}
                              className="w-full text-left px-2.5 py-2 rounded-lg bg-[#F5F6F8] hover:bg-[#EEF2FF]/60 text-xs flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-slate-800 truncate">{rep.fullName}</p>
                                <p className="text-[10.5px] text-slate-500 truncate">{rep.jobTitle}</p>
                              </div>
                              {subCount > 0 && (
                                <span className="text-[10px] font-medium text-[#2F55FA] tabular-nums shrink-0">
                                  +{subCount}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {selectedOwnedDocs.length > 0 && (
                    <div className="pt-4 border-t border-slate-100 space-y-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Owned Knowledge Assets ({selectedOwnedDocs.length})
                      </p>
                      <div className="space-y-1.5">
                        {selectedOwnedDocs.map((doc) => (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => onOpenDocument(doc.id, 'doc-preview')}
                            className="w-full text-left p-2.5 rounded-lg border border-slate-200 hover:border-[#2F55FA]/50 text-xs space-y-1 cursor-pointer"
                          >
                            <span className="font-medium text-[#2F55FA] truncate flex items-center gap-1.5">
                              <FileText className="w-3 h-3 shrink-0" />
                              <span className="truncate">{doc.title}</span>
                            </span>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-slate-400">v{doc.currentVersion}</span>
                              <StatusIndicator status={doc.status} />
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </aside>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: TEAMS DIRECTORY */}
      {subTab === 'teams' && (
        <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 max-w-[1360px] w-full mx-auto">
          {departments.map((dept) => {
            const members = people
              .filter((u) => u.department === dept)
              .sort((a, b) => a.fullName.localeCompare(b.fullName));
            const deptDocs = documents.filter(
              (d) =>
                d.department.toLowerCase() === dept.toLowerCase() ||
                d.ownerTeam.toLowerCase() === dept.toLowerCase(),
            );
            return (
              <div
                key={dept}
                className="card-3d-tilt bg-white rounded-xl border border-slate-200 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{dept}</h3>
                    <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                      {members.length} member{members.length === 1 ? '' : 's'}
                      {deptDocs.length > 0
                        ? ` · ${deptDocs.length} governed asset${deptDocs.length === 1 ? '' : 's'}`
                        : ''}
                    </p>
                  </div>
                  <Building2 className="w-4 h-4 text-[#2F55FA] shrink-0" />
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-100 max-h-72 overflow-y-auto">
                  {members.map((m) => (
                    <button
                      key={m.uid}
                      type="button"
                      onClick={() => {
                        focusPersonInOrgChart(m.uid, true);
                        setSubTab('org_chart');
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#F5F6F8] flex items-center justify-between gap-2 text-xs cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-800 truncate">{m.fullName}</p>
                        <p className="text-[10.5px] text-slate-400 truncate">{m.jobTitle}</p>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {directReportsByManager.get(m.uid)?.length
                          ? `${directReportsByManager.get(m.uid)!.length} reports`
                          : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
