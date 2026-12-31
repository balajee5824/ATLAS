import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  Crown,
  Loader2,
  Plus,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { HubOrgPerson, HubOrgTeamSummary } from '../types';
import {
  isDuplicateTeamName,
  isEligibleReportingManager,
  normalizeTeamName,
} from '../../utils/peopleOnboarding';

interface TeamComboboxProps {
  id?: string;
  label?: string;
  required?: boolean;
  value: string;
  teams: HubOrgTeamSummary[];
  canAddTeam: boolean;
  disabled?: boolean;
  placeholder?: string;
  onChange: (teamName: string) => void;
  onCreateTeam?: (teamName: string) => Promise<{ ok: boolean; error?: string; createdName?: string }>;
}

export const TeamCombobox: React.FC<TeamComboboxProps> = ({
  id,
  label = 'Team',
  required = true,
  value,
  teams,
  canAddTeam,
  disabled = false,
  placeholder = 'Search or select a team...',
  onChange,
  onCreateTeam,
}) => {
  const autoId = useId();
  const listId = `${id || autoId}-listbox`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      setCreateError(null);
      setHighlightedIndex(0);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open]);

  const filteredTeams = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.leadName && t.leadName.toLowerCase().includes(q)),
    );
  }, [teams, query]);

  const trimmedQuery = normalizeTeamName(query);
  const existingTeamNames = useMemo(() => teams.map((t) => t.name), [teams]);
  const isDuplicateQuery = trimmedQuery ? isDuplicateTeamName(trimmedQuery, existingTeamNames) : false;
  const showAddInline =
    canAddTeam && Boolean(trimmedQuery) && trimmedQuery.length >= 2 && trimmedQuery.toLowerCase() !== 'unassigned';

  const handleSelectTeam = (name: string) => {
    onChange(name);
    setQuery('');
    setCreateError(null);
    setOpen(false);
  };

  const handleAddNewTeam = async () => {
    if (!trimmedQuery || !onCreateTeam) return;
    if (isDuplicateQuery) {
      setCreateError(
        `Team "${trimmedQuery}" already exists (duplicates differing only by case or spacing are not allowed).`,
      );
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await onCreateTeam(trimmedQuery);
      if (res.ok) {
        handleSelectTeam(res.createdName || trimmedQuery);
      } else {
        setCreateError(res.error || 'Could not create team.');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((i) => Math.min(Math.max(filteredTeams.length - 1, 0), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredTeams[highlightedIndex]) {
        handleSelectTeam(filteredTeams[highlightedIndex].name);
      } else if (showAddInline && !isDuplicateQuery) {
        void handleAddNewTeam();
      }
    }
  };

  return (
    <div ref={containerRef} className="space-y-1.5 relative">
      {label && (
        <label htmlFor={id || autoId} className="block font-semibold text-slate-700 text-xs">
          {label} {required && '*'}
        </label>
      )}
      <button
        id={id || autoId}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-left text-xs flex items-center justify-between gap-2 focus:outline-none focus:border-[#5B5BF5] disabled:opacity-60 cursor-pointer"
      >
        <span className={`truncate flex items-center gap-1.5 ${value ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="truncate">{value || placeholder}</span>
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 mt-1 bg-white rounded-xl border border-slate-200 shadow-xl z-40 overflow-hidden"
        >
          <div className="p-2 border-b border-slate-100">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCreateError(null);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={canAddTeam ? 'Search teams or type a new team name...' : 'Search teams...'}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#F5F6F8] border border-slate-200 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#5B5BF5]"
              />
            </div>
            {createError && (
              <p className="mt-1.5 text-[11px] text-red-600 leading-snug">{createError}</p>
            )}
          </div>

          <div className="max-h-52 overflow-y-auto py-1">
            {filteredTeams.map((team, idx) => {
              const selected = value.trim().toLowerCase() === team.name.toLowerCase();
              const highlighted = idx === highlightedIndex;
              return (
                <button
                  key={team.name}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handleSelectTeam(team.name)}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer ${
                    highlighted ? 'bg-[#EEF0FF]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900 truncate">{team.name}</p>
                    <p className="text-[10.5px] text-slate-500 truncate">
                      {team.memberCount} {team.memberCount === 1 ? 'person' : 'people'}
                      {team.leadName ? ` · Lead: ${team.leadName}` : ''}
                    </p>
                  </div>
                  {selected && <Check className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />}
                </button>
              );
            })}

            {filteredTeams.length === 0 && !showAddInline && (
              <p className="px-3 py-4 text-center text-[11px] text-slate-400">
                No matching teams found.
              </p>
            )}
          </div>

          {showAddInline && (
            <div className="p-2 border-t border-slate-100 bg-slate-50">
              {isDuplicateQuery ? (
                <p className="text-[11px] text-amber-700 px-1">
                  A team matching "{trimmedQuery}" already exists. Select it above.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void handleAddNewTeam()}
                  data-testid="add-new-team-inline-btn"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {creating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>Add new team "{trimmedQuery}"</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface ReportingManagerComboboxProps {
  id?: string;
  label?: string;
  required?: boolean;
  value: string;
  isTopOfOrg: boolean;
  orgPeople: HubOrgPerson[];
  excludeUids?: string[];
  allowTopOfOrg: boolean;
  disabled?: boolean;
  suggestedHint?: string | null;
  placeholder?: string;
  onChange: (next: { managerUid: string; isTopOfOrg: boolean }) => void;
}

export const ReportingManagerCombobox: React.FC<ReportingManagerComboboxProps> = ({
  id,
  label = 'Reporting Manager',
  required = true,
  value,
  isTopOfOrg,
  orgPeople,
  excludeUids = [],
  allowTopOfOrg,
  disabled = false,
  suggestedHint,
  placeholder = 'Search active people by name, title, or team...',
  onChange,
}) => {
  const autoId = useId();
  const listId = `${id || autoId}-listbox`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      setHighlightedIndex(0);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open]);

  const excludeSet = useMemo(() => new Set(excludeUids.filter(Boolean)), [excludeUids]);

  const eligibleManagers = useMemo(() => {
    return orgPeople
      .filter((p) => !excludeSet.has(p.uid) && isEligibleReportingManager(p))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [orgPeople, excludeSet]);

  const filteredManagers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return eligibleManagers;
    return eligibleManagers.filter((p) =>
      `${p.fullName} ${p.jobTitle} ${p.department} ${p.email}`.toLowerCase().includes(q),
    );
  }, [eligibleManagers, query]);

  const selectedManager = useMemo(
    () => (value ? orgPeople.find((p) => p.uid === value) ?? null : null),
    [orgPeople, value],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((i) => Math.min(Math.max(filteredManagers.length - 1, 0), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredManagers[highlightedIndex]) {
        onChange({ managerUid: filteredManagers[highlightedIndex].uid, isTopOfOrg: false });
        setQuery('');
        setOpen(false);
      }
    }
  };

  return (
    <div ref={containerRef} className="space-y-1.5 relative">
      {label && (
        <label htmlFor={id || autoId} className="block font-semibold text-slate-700 text-xs">
          {label} {required && '*'}
        </label>
      )}
      <button
        id={id || autoId}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-left text-xs flex items-center justify-between gap-2 focus:outline-none focus:border-[#5B5BF5] disabled:opacity-60 cursor-pointer"
      >
        <span className="truncate flex items-center gap-1.5 min-w-0">
          {isTopOfOrg ? (
            <>
              <Crown className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="text-slate-900 font-medium truncate">
                No manager (top of organization)
              </span>
            </>
          ) : selectedManager ? (
            <>
              <UserCheck className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />
              <span className="text-slate-900 font-medium truncate">
                {selectedManager.fullName}
              </span>
              <span className="text-slate-400 truncate hidden sm:inline">
                · {selectedManager.jobTitle || selectedManager.department}
              </span>
            </>
          ) : (
            <span className="text-slate-400 truncate">{placeholder}</span>
          )}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {suggestedHint && (
        <p className="text-[11px] text-[#4C4CDE]">{suggestedHint}</p>
      )}

      {open && (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 mt-1 bg-white rounded-xl border border-slate-200 shadow-xl z-40 overflow-hidden"
        >
          <div className="p-2 border-b border-slate-100">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Search active people by name, title, or team..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#F5F6F8] border border-slate-200 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#5B5BF5]"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto py-1">
            {allowTopOfOrg && (
              <button
                type="button"
                role="option"
                aria-selected={isTopOfOrg}
                data-testid="manager-option-top-of-org"
                onClick={() => {
                  onChange({ managerUid: '', isTopOfOrg: true });
                  setQuery('');
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 border-b border-slate-100 cursor-pointer ${
                  isTopOfOrg ? 'bg-amber-50/70' : 'hover:bg-amber-50/40'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Crown className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">
                      No manager (top of organization)
                    </p>
                    <p className="text-[10.5px] text-slate-500">
                      Admin only · places person as a top-level root node
                    </p>
                  </div>
                </div>
                {isTopOfOrg && <Check className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
              </button>
            )}

            {filteredManagers.map((person, idx) => {
              const selected = !isTopOfOrg && value === person.uid;
              const highlighted = idx === highlightedIndex;
              return (
                <button
                  key={person.uid}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => {
                    onChange({ managerUid: person.uid, isTopOfOrg: false });
                    setQuery('');
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer ${
                    highlighted ? 'bg-[#EEF0FF]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900 truncate">{person.fullName}</p>
                    <p className="text-[10.5px] text-slate-500 truncate">
                      {person.jobTitle || 'Team Member'} · {person.department || 'Unassigned'}
                    </p>
                  </div>
                  {selected && <Check className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />}
                </button>
              );
            })}

            {filteredManagers.length === 0 && (
              <p className="px-3 py-4 text-center text-[11px] text-slate-400">
                No eligible active people match "{query}".
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface DeactivateReassignModalProps {
  targetName: string;
  targetOrgUid: string;
  directReports: Array<{ uid: string; fullName: string; jobTitle?: string; department?: string }>;
  orgPeople: HubOrgPerson[];
  busy: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (newManagerUid: string) => void;
}

export const DeactivateReassignModal: React.FC<DeactivateReassignModalProps> = ({
  targetName,
  targetOrgUid,
  directReports,
  orgPeople,
  busy,
  error,
  onCancel,
  onConfirm,
}) => {
  const [replacementUid, setReplacementUid] = useState('');

  // Exclude the deactivated person AND their entire subtree so reassignment cannot create a cycle
  const excludedUids = useMemo(() => {
    const blocked = new Set<string>([targetOrgUid]);
    const queue = [targetOrgUid];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const p of orgPeople) {
        if (p.managerUid === curr && !blocked.has(p.uid)) {
          blocked.add(p.uid);
          queue.push(p.uid);
        }
      }
    }
    return Array.from(blocked);
  }, [targetOrgUid, orgPeople]);

  return (
    <div
      className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Reassign direct reports before deactivation"
    >
      <div className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter max-w-md w-full my-auto overflow-visible">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Reassign Direct Reports First
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close reassignment modal"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs">
          <p className="text-slate-600 leading-relaxed">
            <strong className="text-slate-900">{targetName}</strong> currently manages{' '}
            <strong className="text-slate-900">
              {directReports.length} direct {directReports.length === 1 ? 'report' : 'reports'}
            </strong>
            . Choose a new reporting manager before deactivating them. Their historical record will
            be preserved while hiding them from the Organization view.
          </p>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 max-h-36 overflow-y-auto">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
              <Users className="w-3 h-3" />
              <span>Affected Direct Reports</span>
            </p>
            {directReports.map((rep) => (
              <div key={rep.uid} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-slate-800 truncate">{rep.fullName}</span>
                <span className="text-slate-500 truncate">{rep.jobTitle || rep.department}</span>
              </div>
            ))}
          </div>

          <ReportingManagerCombobox
            label="New Reporting Manager for Direct Reports"
            required
            value={replacementUid}
            isTopOfOrg={false}
            orgPeople={orgPeople}
            excludeUids={excludedUids}
            allowTopOfOrg={false}
            disabled={busy}
            onChange={({ managerUid }) => setReplacementUid(managerUid)}
          />

          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-[11px] text-red-700">
              {error}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2 rounded-b-2xl">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !replacementUid}
            onClick={() => onConfirm(replacementUid)}
            data-testid="confirm-reassign-deactivate-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Reassign &amp; Deactivate</span>
          </button>
        </div>
      </div>
    </div>
  );
};
