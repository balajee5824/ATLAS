import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { computeUserInitials } from '../../utils/userInitials';
import {
  AlertCircle,
  Building2,
  Check,
  ChevronRight,
  Copy,
  Edit3,
  FileText,
  Globe2,
  Loader2,
  Mail,
  MapPin,
  Minus,
  Plus,
  Search,
  UnfoldHorizontal,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  buildSafeOrgTree,
  getAncestorUids,
  validateOrgDirectoryEntries,
  type ValidatedOrgTreeNode,
} from '../../utils/orgChart';
import {
  buildTeamOptions,
  formatInviteConfirmationMessage,
  getActiveDirectReports,
  getSelfAndDescendantUids,
  isEligibleReportingManager,
  isUnassignedPerson,
  normalizeDirectoryStatus,
  suggestTeamLead,
} from '../../utils/peopleOnboarding';
import { VALID_ROLES, ROLE_METADATA, normalizeRole, type UserRole } from '../../utils/rbac';
import { ApiRequestError, hubApi } from '../api';
import { isSessionExpiredError } from '../../lib/firebase';
import type { HubDocument, HubOrgPerson, HubOrgTeamSummary, HubUser } from '../types';
import { StatusIndicator } from '../sourceMeta';
import {
  DeactivateReassignModal,
  ReportingManagerCombobox,
  TeamCombobox,
} from '../components/OrgAssignmentPickers';

interface DirectoryHubProps {
  orgPeople: HubOrgPerson[];
  documents: HubDocument[];
  currentUser?: HubUser;
  isAdmin?: boolean;
  previewMode?: boolean;
  onOpenDocument: (docId: number, mode: 'doc-preview' | 'doc-details') => void;
  onOrgDirectoryChange?: (nextOrgPeople: HubOrgPerson[], nextUsers?: HubUser[]) => void;
  onUserInvited?: (user: HubUser) => void;
  onShowToast?: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn?: () => void;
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
  return computeUserInitials(name, '1C');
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
  currentUser,
  isAdmin = false,
  previewMode = false,
  onOpenDocument,
  onOrgDirectoryChange,
  onUserInvited,
  onShowToast,
  onRequireSignIn,
}) => {
  const [subTab, setSubTab] = useState<'people' | 'org_chart' | 'teams'>('people');
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [countryFilter, setCountryFilter] = useState('all');
  const [orgSearchQuery, setOrgSearchQuery] = useState('');
  const [orgDeptFilter, setOrgDeptFilter] = useState('all');
  const [orgFocusFilter, setOrgFocusFilter] = useState<'all' | 'managers' | 'unverified'>('all');
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  // Admin Invite Person Modal state (directly under People)
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteFullName, setInviteFullName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteJobTitle, setInviteJobTitle] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('delivery');
  const [inviteTeam, setInviteTeam] = useState('');
  const [inviteManagerUid, setInviteManagerUid] = useState('');
  const [inviteTopOfOrg, setInviteTopOfOrg] = useState(false);
  const [inviteCountry, setInviteCountry] = useState('Singapore');
  const [inviteSuggestedHint, setInviteSuggestedHint] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Admin Edit Team & Manager Modal state
  const [serverTeams, setServerTeams] = useState<HubOrgTeamSummary[] | null>(null);
  const [editingPerson, setEditingPerson] = useState<HubOrgPerson | null>(null);
  const [editTeam, setEditTeam] = useState('');
  const [editManagerUid, setEditManagerUid] = useState('');
  const [editTopOfOrg, setEditTopOfOrg] = useState(false);
  const [editJobTitle, setEditJobTitle] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Admin Deactivate + Reassign Direct Reports state
  const [deactivateTarget, setDeactivateTarget] = useState<{
    person: HubOrgPerson;
    directReports: Array<{ uid: string; fullName: string; jobTitle?: string; department?: string }>;
    error?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!isAdmin || previewMode) return;
    let active = true;
    hubApi
      .getOrgTeams()
      .then((res) => {
        if (active && Array.isArray(res.teams)) setServerTeams(res.teams);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAdmin, previewMode, orgPeople]);

  // Enforce service-account exclusion, deactivated hiding, duplicate prevention, and cycle safety
  const people = useMemo(
    () =>
      validateOrgDirectoryEntries(orgPeople, {
        throwOnViolation: false,
        excludeDeactivated: true,
      }),
    [orgPeople],
  );

  const unassignedPeople = useMemo(
    () => people.filter((p) => isUnassignedPerson(p)),
    [people],
  );

  const assignedPeople = useMemo(
    () => people.filter((p) => !isUnassignedPerson(p)),
    [people],
  );

  const orgRoots = useMemo(() => buildSafeOrgTree(assignedPeople), [assignedPeople]);
  const rootUid = orgRoots[0]?.person.uid ?? people[0]?.uid ?? null;

  const teamOptions = useMemo<HubOrgTeamSummary[]>(() => {
    if (serverTeams && serverTeams.length > 0) return serverTeams;
    return buildTeamOptions(people);
  }, [serverTeams, people]);

  const prefersReducedMotion = useReducedMotion();
  const [selectedPersonUid, setSelectedPersonUid] = useState<string | null>(rootUid);
  const [expandedUids, setExpandedUids] = useState<Set<string>>(() =>
    rootUid ? new Set([rootUid]) : new Set(),
  );
  const [zoom, setZoom] = useState(0.8);
  const orgScrollRef = useRef<HTMLDivElement>(null);
  const orgNodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const pendingScrollUidRef = useRef<string | null>(null);

  const scrollNodeIntoView = useCallback(
    (uid: string) => {
      const container = orgScrollRef.current;
      const nodeEl = orgNodeRefs.current.get(uid);
      if (!container || !nodeEl) return;
      const containerRect = container.getBoundingClientRect();
      const nodeRect = nodeEl.getBoundingClientRect();
      const targetLeft =
        container.scrollLeft +
        (nodeRect.left - containerRect.left) -
        (containerRect.width - nodeRect.width) / 2;
      const targetTop =
        container.scrollTop +
        (nodeRect.top - containerRect.top) -
        Math.min(120, containerRect.height * 0.24);
      container.scrollTo({
        left: Math.max(0, targetLeft),
        top: Math.max(0, targetTop),
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    },
    [prefersReducedMotion],
  );

  const openInvitePersonModal = (prefillManager?: HubOrgPerson | null) => {
    if (previewMode) {
      onRequireSignIn?.();
      return;
    }
    setInviteFullName('');
    setInviteEmail('');
    setInviteJobTitle('');
    setInviteRole('delivery');
    const prefillTeam =
      prefillManager && prefillManager.department && prefillManager.department !== 'Unassigned' && prefillManager.department !== '—'
        ? prefillManager.department
        : '';
    setInviteTeam(prefillTeam);
    setInviteManagerUid(
      prefillManager && isEligibleReportingManager(prefillManager) ? prefillManager.uid : '',
    );
    setInviteTopOfOrg(false);
    setInviteCountry(prefillManager?.country || 'Singapore');
    setInviteSuggestedHint(
      prefillManager && isEligibleReportingManager(prefillManager)
        ? `Pre-selected ${prefillManager.fullName} as reporting manager (you can change it).`
        : null,
    );
    setInviteError(null);
    setInviteOpen(true);
  };

  const handlePeopleInviteTeamChange = (nextTeam: string) => {
    setInviteTeam(nextTeam);
    if (!inviteManagerUid && !inviteTopOfOrg) {
      const lead = suggestTeamLead(nextTeam, people);
      if (lead) {
        setInviteManagerUid(lead.uid);
        setInviteSuggestedHint(
          `Suggested team lead for ${nextTeam}: ${lead.fullName} (you can change this).`,
        );
      } else {
        setInviteSuggestedHint(null);
      }
    }
  };

  const handleSubmitPeopleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteFullName.trim()) {
      setInviteError('Full name is required.');
      return;
    }
    if (!inviteEmail.trim()) {
      setInviteError('Work email is required.');
      return;
    }
    if (!inviteJobTitle.trim()) {
      setInviteError('Job title is required.');
      return;
    }
    if (!inviteTeam.trim()) {
      setInviteError('Team is required.');
      return;
    }
    if (!inviteTopOfOrg && !inviteManagerUid) {
      setInviteError('Choose a reporting manager or select "No manager (top of organization)".');
      return;
    }
    setInviteBusy(true);
    setInviteError(null);
    try {
      const res = await hubApi.inviteUser({
        fullName: inviteFullName.trim(),
        email: inviteEmail.trim(),
        jobTitle: inviteJobTitle.trim(),
        role: inviteRole,
        team: inviteTeam.trim(),
        department: inviteTeam.trim(),
        managerUid: inviteTopOfOrg ? '' : inviteManagerUid,
        isTopOfOrg: inviteTopOfOrg,
        country: inviteCountry.trim() || 'Singapore',
      });
      if (res.orgDirectory) {
        onOrgDirectoryChange?.(res.orgDirectory);
      }
      if (res.user) {
        onUserInvited?.(res.user);
      }
      const chosenManager = people.find((p) => p.uid === inviteManagerUid) ?? null;
      const msg =
        res.confirmationMessage ||
        formatInviteConfirmationMessage({
          fullName: inviteFullName.trim(),
          team: inviteTeam.trim(),
          managerName: inviteTopOfOrg ? null : chosenManager?.fullName,
        });
      onShowToast?.(msg, 'success');
      setInviteOpen(false);
      // Reveal newly invited person right under their manager in the animated Organization chart
      if (res.orgPerson?.uid) {
        const nextPeopleList = res.orgDirectory ?? people;
        const ancestors = getAncestorUids(nextPeopleList, res.orgPerson.uid);
        pendingScrollUidRef.current = res.orgPerson.uid;
        setExpandedUids((prev) => {
          const next = new Set(prev);
          for (const anc of ancestors) next.add(anc);
          if (!inviteTopOfOrg && inviteManagerUid) next.add(inviteManagerUid);
          return next;
        });
        setSelectedPersonUid(res.orgPerson.uid);
        setSubTab('org_chart');
      }
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setInviteError(err instanceof Error ? err.message : 'Unable to send invitation.');
      }
    } finally {
      setInviteBusy(false);
    }
  };

  const openEditPersonModal = (person: HubOrgPerson) => {
    if (previewMode) {
      onRequireSignIn?.();
      return;
    }
    setEditingPerson(person);
    setEditTeam(person.department === 'Unassigned' ? '' : person.department || '');
    setEditManagerUid(person.managerUid || '');
    setEditTopOfOrg(!person.managerUid && person.department !== 'Unassigned');
    setEditJobTitle(person.jobTitle || '');
    setEditError(null);
  };

  const handleCreateTeamInline = async (
    name: string,
  ): Promise<{ ok: boolean; error?: string; createdName?: string }> => {
    if (previewMode) {
      onRequireSignIn?.();
      return { ok: false, error: 'Sign in required.' };
    }
    try {
      const res = await hubApi.createOrgTeam({ name });
      setServerTeams(res.teams);
      onShowToast?.(`Added new team "${res.team.name}".`, 'success');
      return { ok: true, createdName: res.team.name };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to create team.' };
    }
  };

  const handleSavePersonOrgEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPerson) return;
    if (!editTeam.trim()) {
      setEditError('Team is required.');
      return;
    }
    if (!editTopOfOrg && !editManagerUid) {
      setEditError('Choose a reporting manager or select "No manager (top of organization)".');
      return;
    }
    setEditBusy(true);
    setEditError(null);
    try {
      const res = await hubApi.updateOrgPerson(editingPerson.uid, {
        team: editTeam.trim(),
        department: editTeam.trim(),
        managerUid: editTopOfOrg ? '' : editManagerUid,
        isTopOfOrg: editTopOfOrg,
        jobTitle: editJobTitle.trim() || editingPerson.jobTitle,
      });
      onOrgDirectoryChange?.(res.orgDirectory, res.users);
      onShowToast?.(
        `Updated ${editingPerson.fullName}'s team and reporting line in People and User Management.`,
        'success',
      );
      setEditingPerson(null);
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setEditError(err instanceof Error ? err.message : 'Unable to update person.');
      }
    } finally {
      setEditBusy(false);
    }
  };

  const handleInitiateDeactivate = async (person: HubOrgPerson) => {
    if (previewMode) {
      onRequireSignIn?.();
      return;
    }
    const reports = getActiveDirectReports(person.uid, people);
    if (reports.length > 0) {
      setDeactivateTarget({
        person,
        directReports: reports.map((r) => ({
          uid: r.uid,
          fullName: r.fullName,
          jobTitle: r.jobTitle,
          department: r.department,
        })),
        error: null,
      });
      return;
    }
    setEditBusy(true);
    try {
      const res = await hubApi.updateOrgPerson(person.uid, { status: 'deactivated' });
      onOrgDirectoryChange?.(res.orgDirectory, res.users);
      onShowToast?.(
        `Deactivated ${person.fullName}. They are now hidden from the Organization view while keeping their history.`,
        'info',
      );
      setSelectedPersonUid(null);
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        err.code === 'DIRECT_REPORTS_REASSIGNMENT_REQUIRED' &&
        err.directReports
      ) {
        setDeactivateTarget({
          person,
          directReports: err.directReports,
          error: null,
        });
      } else if (!isSessionExpiredError(err)) {
        onShowToast?.(err instanceof Error ? err.message : 'Unable to deactivate person.', 'error');
      }
    } finally {
      setEditBusy(false);
    }
  };

  const handleConfirmReassignDeactivate = async (newManagerUid: string) => {
    if (!deactivateTarget) return;
    setEditBusy(true);
    try {
      const res = await hubApi.updateOrgPerson(deactivateTarget.person.uid, {
        status: 'deactivated',
        reassignReportsToUid: newManagerUid,
      });
      onOrgDirectoryChange?.(res.orgDirectory, res.users);
      onShowToast?.(
        `Reassigned direct reports and deactivated ${deactivateTarget.person.fullName}.`,
        'success',
      );
      setDeactivateTarget(null);
      setSelectedPersonUid(null);
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        const msg = err instanceof Error ? err.message : 'Unable to reassign and deactivate.';
        setDeactivateTarget((prev) => (prev ? { ...prev, error: msg } : null));
      }
    } finally {
      setEditBusy(false);
    }
  };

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
    if (subTab !== 'org_chart' || pendingScrollUidRef.current) return;
    const el = orgScrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, Math.floor((el.scrollWidth - el.clientWidth) / 2));
    });
  }, [subTab, zoom]);

  useEffect(() => {
    if (subTab !== 'org_chart') return;
    const targetUid = pendingScrollUidRef.current;
    if (!targetUid) return;
    const timer = window.setTimeout(() => {
      scrollNodeIntoView(targetUid);
      if (pendingScrollUidRef.current === targetUid) {
        pendingScrollUidRef.current = null;
      }
    }, prefersReducedMotion ? 16 : 180);
    return () => window.clearTimeout(timer);
  }, [subTab, expandedUids, selectedPersonUid, scrollNodeIntoView, prefersReducedMotion]);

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
    pendingScrollUidRef.current = uid;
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
        pendingScrollUidRef.current = uid;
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
      pendingScrollUidRef.current = rootUid;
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

  const treeEase = [0.16, 1, 0.3, 1] as const;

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
          ref={(el) => {
            if (el) {
              orgNodeRefs.current.set(p.uid, el);
            } else {
              orgNodeRefs.current.delete(p.uid);
            }
          }}
          data-testid={`org-node-card-${p.uid}`}
          className={`w-44 text-left rounded-xl border p-2.5 transition-[border-color,box-shadow,opacity,background-color] duration-200 bg-white ${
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
                className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-semibold shrink-0 transition-colors duration-200 ${
                  depth === 0 ? 'bg-[#2F55FA] text-white' : 'bg-[#EEF2FF] text-[#2F55FA]'
                }`}
              >
                {getInitials(p.fullName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="text-xs font-semibold text-slate-900 truncate" title={p.fullName}>
                    {p.fullName}
                  </p>
                  {normalizeDirectoryStatus(p.status) === 'invited' && (
                    <span
                      data-testid={`org-node-invited-badge-${p.uid}`}
                      className="text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] border border-[#5B5BF5]/30 shrink-0"
                    >
                      Invited
                    </span>
                  )}
                </div>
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
              data-testid={`org-node-toggle-${p.uid}`}
              className="mt-2 pt-1.5 border-t border-slate-100 w-full flex items-center justify-between text-[10px] text-slate-500 hover:text-[#2F55FA] transition-colors cursor-pointer"
            >
              <span className="tabular-nums">
                {node.children.length} direct
                {totalOrgSize > node.children.length ? ` · ${totalOrgSize} total` : ''}
              </span>
              <span className="inline-flex items-center gap-0.5 text-[#2F55FA] font-medium">
                <span>{isExpanded ? 'Hide' : 'Expand'}</span>
                <ChevronRight
                  className={`w-3 h-3 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    isExpanded ? 'rotate-90' : 'rotate-0'
                  }`}
                />
              </span>
            </button>
          )}
        </div>

        <AnimatePresence initial={false}>
          {hasReports && isExpanded && (
            <motion.div
              key={`branch-${p.uid}`}
              data-testid={`org-branch-${p.uid}`}
              initial={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 0, height: 0, y: -6 }
              }
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, height: 0, y: -6 }
              }
              transition={{
                height: {
                  duration: prefersReducedMotion ? 0.01 : 0.26,
                  ease: treeEase,
                },
                opacity: {
                  duration: prefersReducedMotion ? 0.01 : 0.2,
                  ease: treeEase,
                },
                y: {
                  duration: prefersReducedMotion ? 0.01 : 0.24,
                  ease: treeEase,
                },
              }}
              className="flex flex-col items-center overflow-hidden px-2 pb-2 -mx-2"
            >
              {/* Parent vertical connector stem */}
              <motion.div
                initial={prefersReducedMotion ? false : { scaleY: 0, opacity: 0.4 }}
                animate={{ scaleY: 1, opacity: 1 }}
                exit={prefersReducedMotion ? undefined : { scaleY: 0, opacity: 0 }}
                transition={{
                  duration: prefersReducedMotion ? 0.01 : 0.2,
                  ease: treeEase,
                }}
                className={`w-px h-5 origin-top transition-colors duration-200 ${
                  isSelected ? 'bg-[#2F55FA]' : 'bg-slate-300'
                }`}
              />

              {/* Direct reports horizontal row with pixel-aligned per-child connector bars */}
              <div className="flex items-start justify-center relative">
                {node.children.map((child, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === node.children.length - 1;
                  const hasSiblings = node.children.length > 1;
                  const isBranchHighlighted =
                    isSelected || selectedPerson?.uid === child.person.uid;
                  const staggerDelay = prefersReducedMotion
                    ? 0
                    : Math.min(idx * 0.025, 0.14);

                  return (
                    <motion.div
                      key={child.person.uid}
                      initial={
                        prefersReducedMotion
                          ? false
                          : { opacity: 0, y: -10, scale: 0.97 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={
                        prefersReducedMotion
                          ? undefined
                          : { opacity: 0, y: -6, scale: 0.98 }
                      }
                      transition={{
                        duration: prefersReducedMotion ? 0.01 : 0.22,
                        delay: staggerDelay,
                        ease: treeEase,
                      }}
                      className="flex flex-col items-center relative px-1.5 pt-4"
                    >
                      {/* Horizontal connector segment seamlessly bridging sibling subtrees */}
                      {hasSiblings && (
                        <motion.div
                          initial={prefersReducedMotion ? false : { scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          exit={prefersReducedMotion ? undefined : { scaleX: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0.01 : 0.2,
                            delay: prefersReducedMotion ? 0 : 0.03,
                            ease: treeEase,
                          }}
                          className={`absolute top-0 h-px transition-colors duration-200 ${
                            isSelected ? 'bg-[#2F55FA]' : 'bg-slate-300'
                          } ${
                            isFirst
                              ? 'left-1/2 right-0 origin-right'
                              : isLast
                                ? 'left-0 right-1/2 origin-left'
                                : 'left-0 right-0 origin-center'
                          }`}
                        />
                      )}

                      {/* Child vertical drop connector */}
                      <div
                        className={`absolute top-0 left-1/2 -translate-x-1/2 w-px h-4 transition-colors duration-200 ${
                          isBranchHighlighted ? 'bg-[#2F55FA]' : 'bg-slate-300'
                        }`}
                      />

                      {renderOrgNode(child, depth + 1)}
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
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
          {isAdmin && (
            <button
              type="button"
              onClick={() => openInvitePersonModal(null)}
              data-testid="people-invite-person-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Invite Person</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-6 text-xs">
          {(
            [
              { id: 'people', label: 'People' },
              { id: 'org_chart', label: 'Organization' },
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
                      <div className="flex items-center justify-between gap-1.5">
                        <p className="text-sm font-semibold text-[#2F55FA] truncate">
                          {person.fullName}
                        </p>
                        {normalizeDirectoryStatus(person.status) === 'invited' && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] border border-[#5B5BF5]/30 shrink-0">
                            Invited
                          </span>
                        )}
                      </div>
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
            {/* Full-Canvas Scrollable Tree + Unassigned Group */}
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {unassignedPeople.length > 0 && (
                <div
                  data-testid="org-unassigned-group"
                  className="mx-4 mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="font-semibold text-amber-950">
                        Unassigned ({unassignedPeople.length})
                      </span>
                      <span className="text-amber-800">
                        People awaiting Team &amp; Reporting Manager assignment
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {unassignedPeople.map((person) => (
                      <div
                        key={person.uid}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-amber-200/80 text-xs shadow-2xs"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedPersonUid(person.uid)}
                          className="text-left hover:text-[#2F55FA] cursor-pointer"
                        >
                          <span className="font-semibold text-slate-900">{person.fullName}</span>
                          <span className="text-[11px] text-slate-500 ml-1.5">
                            {person.email}
                          </span>
                        </button>
                        {normalizeDirectoryStatus(person.status) === 'invited' && (
                          <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE]">
                            Invited
                          </span>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => openEditPersonModal(person)}
                            className="px-2 py-0.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[10.5px] font-semibold cursor-pointer"
                          >
                            Assign
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div ref={orgScrollRef} className="flex-1 p-6 overflow-auto flex items-start">
                <div
                  className="flex flex-wrap justify-center items-start gap-8 min-w-max mx-auto origin-top-left transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
                  style={{ transform: `scale(${zoom})` }}
                >
                  {orgRoots.map((root) => renderOrgNode(root, 0))}
                </div>
              </div>
            </div>

            {/* Dedicated Right-Hand Team Detail Slide-Over Drawer */}
            <AnimatePresence initial={false}>
              {selectedPerson && (
                <motion.aside
                  key="org-team-detail-drawer"
                  data-testid="org-team-detail-drawer"
                  aria-label="Team detail drawer"
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: 18 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 18 }}
                  transition={{
                    duration: prefersReducedMotion ? 0.01 : 0.2,
                    ease: treeEase,
                  }}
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
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h2 className="workspace-heading text-sm font-semibold text-slate-900 break-words leading-snug">
                            {selectedPerson.fullName}
                          </h2>
                          {normalizeDirectoryStatus(selectedPerson.status) === 'invited' && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] border border-[#5B5BF5]/30">
                              Invited
                            </span>
                          )}
                        </div>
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

                  {isAdmin && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {isEligibleReportingManager(selectedPerson) && !isUnassignedPerson(selectedPerson) && (
                        <button
                          type="button"
                          onClick={() => openInvitePersonModal(selectedPerson)}
                          data-testid="people-add-direct-report-btn"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EEF0FF] hover:bg-[#E2E5FF] border border-[#5B5BF5]/30 text-[11px] font-semibold text-[#4C4CDE] cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Add Direct Report</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditPersonModal(selectedPerson)}
                        data-testid="people-edit-team-manager-btn"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-[#EEF0FF] hover:border-[#5B5BF5]/40 text-[11px] font-semibold text-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3 text-[#5B5BF5]" />
                        <span>Edit Team &amp; Manager</span>
                      </button>
                      {selectedPerson.email.toLowerCase() !==
                        (currentUser?.email || '').toLowerCase() && (
                        <button
                          type="button"
                          disabled={editBusy}
                          onClick={() => void handleInitiateDeactivate(selectedPerson)}
                          data-testid="people-deactivate-btn"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-[11px] font-semibold text-amber-800 cursor-pointer disabled:opacity-50"
                        >
                          <UserMinus className="w-3 h-3" />
                          <span>Deactivate</span>
                        </button>
                      )}
                    </div>
                  )}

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
                </motion.aside>
              )}
            </AnimatePresence>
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
                        <div className="flex items-center gap-1.5">
                          <p className="font-medium text-slate-800 truncate">{m.fullName}</p>
                          {normalizeDirectoryStatus(m.status) === 'invited' && (
                            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#EEF0FF] text-[#4C4CDE] shrink-0">
                              Invited
                            </span>
                          )}
                        </div>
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

      {/* ADMIN EDIT TEAM & MANAGER MODAL (People page) */}
      {editingPerson && (
        <div
          className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Edit team and reporting manager"
        >
          <form
            onSubmit={handleSavePersonOrgEdit}
            className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter max-w-md w-full my-auto overflow-visible"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Edit Team &amp; Manager</h3>
                <p className="text-[11px] text-slate-500">
                  {editingPerson.fullName} · {editingPerson.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPerson(null)}
                aria-label="Close edit modal"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700">Job Title</label>
                <input
                  type="text"
                  value={editJobTitle}
                  onChange={(e) => setEditJobTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                />
              </div>

              <TeamCombobox
                id="people-edit-team-picker"
                label="Team"
                required
                value={editTeam}
                teams={teamOptions}
                canAddTeam={isAdmin}
                disabled={editBusy}
                onChange={(nextTeam) => setEditTeam(nextTeam)}
                onCreateTeam={handleCreateTeamInline}
              />

              <ReportingManagerCombobox
                id="people-edit-manager-picker"
                label="Reporting Manager"
                required
                value={editManagerUid}
                isTopOfOrg={editTopOfOrg}
                orgPeople={people}
                excludeUids={getSelfAndDescendantUids(editingPerson.uid, people)}
                allowTopOfOrg={isAdmin}
                disabled={editBusy}
                onChange={({ managerUid, isTopOfOrg }) => {
                  setEditManagerUid(managerUid);
                  setEditTopOfOrg(isTopOfOrg);
                }}
              />

              <p className="text-[11px] text-slate-500">
                Updating Team or Reporting Manager syncs both People &gt; Organization and User
                Management immediately without changing this person&apos;s access role.
              </p>

              {editError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-[11px] text-red-700">
                  {editError}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setEditingPerson(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editBusy}
                data-testid="save-people-team-manager-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {editBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Changes</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADMIN INVITE PERSON MODAL (directly under People) */}
      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Invite person to People directory"
        >
          <form
            onSubmit={handleSubmitPeopleInvite}
            className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter max-w-lg w-full my-auto overflow-visible"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#5B5BF5]" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Invite Person</h3>
                  <p className="text-[11px] text-slate-500">
                    Adds the user and places them immediately under their Team &amp; Manager in People
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite person modal"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs overflow-visible">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={inviteFullName}
                    onChange={(e) => setInviteFullName(e.target.value)}
                    placeholder="Priya Subramanian"
                    data-testid="people-invite-name-input"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Work Email *</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="priya.s@1cloudhub.com"
                    data-testid="people-invite-email-input"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Job Title *</label>
                  <input
                    type="text"
                    required
                    value={inviteJobTitle}
                    onChange={(e) => setInviteJobTitle(e.target.value)}
                    placeholder="Solutions Architect"
                    data-testid="people-invite-jobtitle-input"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Access Role *</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(normalizeRole(e.target.value))}
                    data-testid="people-invite-role-select"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#5B5BF5]"
                  >
                    {VALID_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_METADATA[r].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <TeamCombobox
                id="people-invite-team-picker"
                label="Team"
                required
                value={inviteTeam}
                teams={teamOptions}
                canAddTeam={isAdmin}
                disabled={inviteBusy}
                onChange={handlePeopleInviteTeamChange}
                onCreateTeam={handleCreateTeamInline}
              />

              <ReportingManagerCombobox
                id="people-invite-manager-picker"
                label="Reporting Manager"
                required
                value={inviteManagerUid}
                isTopOfOrg={inviteTopOfOrg}
                orgPeople={people}
                allowTopOfOrg={isAdmin}
                disabled={inviteBusy}
                suggestedHint={inviteSuggestedHint}
                onChange={({ managerUid, isTopOfOrg }) => {
                  setInviteManagerUid(managerUid);
                  setInviteTopOfOrg(isTopOfOrg);
                  setInviteSuggestedHint(null);
                }}
              />

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700">Country / Office</label>
                <input
                  type="text"
                  value={inviteCountry}
                  onChange={(e) => setInviteCountry(e.target.value)}
                  placeholder="Singapore"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                />
              </div>

              {inviteError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-[11px] text-red-700">
                  {inviteError}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  inviteBusy ||
                  !inviteFullName.trim() ||
                  !inviteEmail.trim() ||
                  !inviteJobTitle.trim() ||
                  !inviteTeam.trim() ||
                  (!inviteTopOfOrg && !inviteManagerUid)
                }
                data-testid="people-submit-invite-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {inviteBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Send Invitation</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADMIN DEACTIVATE WITH DIRECT REPORTS REASSIGNMENT MODAL (People page) */}
      {deactivateTarget && (
        <DeactivateReassignModal
          targetName={deactivateTarget.person.fullName}
          targetOrgUid={deactivateTarget.person.uid}
          directReports={deactivateTarget.directReports}
          orgPeople={people}
          busy={editBusy}
          error={deactivateTarget.error}
          onCancel={() => setDeactivateTarget(null)}
          onConfirm={(newManagerUid) => void handleConfirmReassignDeactivate(newManagerUid)}
        />
      )}
    </div>
  );
};
