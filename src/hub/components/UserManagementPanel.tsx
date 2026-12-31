import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  FileSpreadsheet,
  Loader2,
  MailPlus,
  Search,
  Shield,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ApiRequestError, hubApi } from '../api';
import { isSessionExpiredError } from '../../lib/firebase';
import type { HubOrgPerson, HubOrgTeamSummary, HubUser, HubUserPermissions } from '../types';
import { StatusIndicator, formatDateTime, formatShortDate } from '../sourceMeta';
import {
  CAPABILITY_LABELS,
  ROLE_METADATA,
  ROLE_PERMISSION_MATRIX,
  VALID_ROLES,
  getRoleLabel,
  isPendingRole,
  normalizeRole,
  type UserRole,
} from '../../utils/rbac';
import {
  buildTeamOptions,
  formatInviteConfirmationMessage,
  getActiveDirectReports,
  getSelfAndDescendantUids,
  normalizeEmail,
  parseBulkInviteRows,
  suggestTeamLead,
} from '../../utils/peopleOnboarding';
import {
  DeactivateReassignModal,
  ReportingManagerCombobox,
  TeamCombobox,
} from './OrgAssignmentPickers';

interface UserManagementPanelProps {
  currentUser: HubUser;
  users: HubUser[];
  orgDirectory: HubOrgPerson[];
  departments: string[];
  isAdmin: boolean;
  previewMode: boolean;
  onUsersChange: (nextUsers: HubUser[]) => void;
  onOrgDirectoryChange?: (nextOrgDirectory: HubOrgPerson[]) => void;
  onOpenPermissionsModal: (user: HubUser) => void;
  onShowToast?: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onRequireSignIn: () => void;
}

const DEFAULT_DEPARTMENTS = [
  'Operations',
  'Sales',
  'Presales & Solutions',
  'Delivery',
  'Brand/Marketing',
  'Finance',
  'Legal',
  'HR',
];

function canonicalStatus(status?: string | null): 'active' | 'invited' | 'pending' | 'deactivated' {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'deactivated' || s === 'inactive') return 'deactivated';
  if (s === 'invited') return 'invited';
  if (s === 'pending') return 'pending';
  return 'active';
}

export const UserManagementPanel: React.FC<UserManagementPanelProps> = ({
  currentUser,
  users,
  orgDirectory,
  departments,
  isAdmin,
  previewMode,
  onUsersChange,
  onOrgDirectoryChange,
  onOpenPermissionsModal,
  onShowToast,
  onRequireSignIn,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Server-backed teams list (merges org_directory teams + Admin inline custom teams)
  const [serverTeams, setServerTeams] = useState<HubOrgTeamSummary[] | null>(null);

  useEffect(() => {
    if (previewMode) return;
    let active = true;
    hubApi
      .getOrgTeams()
      .then((res) => {
        if (active && Array.isArray(res.teams)) {
          setServerTeams(res.teams);
        }
      })
      .catch(() => {
        // Fallback to derived orgDirectory teams below
      });
    return () => {
      active = false;
    };
  }, [previewMode, orgDirectory]);

  const teamOptions = useMemo<HubOrgTeamSummary[]>(() => {
    if (serverTeams && serverTeams.length > 0) return serverTeams;
    const extraCustom = departments.map((name) => ({ name }));
    return buildTeamOptions(orgDirectory, extraCustom);
  }, [serverTeams, orgDirectory, departments]);

  const orgPersonByEmail = useMemo(() => {
    const map = new Map<string, HubOrgPerson>();
    for (const p of orgDirectory) {
      map.set(normalizeEmail(p.email), p);
    }
    return map;
  }, [orgDirectory]);

  const orgPersonByUid = useMemo(() => {
    const map = new Map<string, HubOrgPerson>();
    for (const p of orgDirectory) {
      map.set(p.uid, p);
    }
    return map;
  }, [orgDirectory]);

  // Pending-row quick role selection before approving
  const [pendingRoleSelection, setPendingRoleSelection] = useState<Record<number, UserRole>>({});

  // Single Invite Modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteJobTitle, setInviteJobTitle] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('sales');
  const [inviteTeam, setInviteTeam] = useState('');
  const [inviteManagerUid, setInviteManagerUid] = useState('');
  const [inviteTopOfOrg, setInviteTopOfOrg] = useState(false);
  const [inviteSuggestedHint, setInviteSuggestedHint] = useState<string | null>(null);
  const [inviteCountry, setInviteCountry] = useState('Singapore');

  // Bulk Invite Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkRole, setBulkRole] = useState<UserRole>('sales');
  const [bulkTeam, setBulkTeam] = useState('');
  const [bulkManagerUid, setBulkManagerUid] = useState('');
  const [bulkTopOfOrg, setBulkTopOfOrg] = useState(false);
  const [bulkCountry, setBulkCountry] = useState('Singapore');
  const [bulkReport, setBulkReport] = useState<{
    invitedCount: number;
    skipped: Array<{ rowNumber?: number; email: string; reason: string }>;
    rowErrors: Array<{ rowNumber: number; email?: string; raw: string; error: string }>;
  } | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<HubUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editJobTitle, setEditJobTitle] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('sales');
  const [editTeam, setEditTeam] = useState('');
  const [editManagerUid, setEditManagerUid] = useState('');
  const [editTopOfOrg, setEditTopOfOrg] = useState(false);
  const [editCountry, setEditCountry] = useState('');

  // Deactivate with Direct Reports Reassignment Modal
  const [reassignDeactivateState, setReassignDeactivateState] = useState<{
    user: HubUser;
    orgUid: string;
    directReports: Array<{ uid: string; fullName: string; jobTitle?: string; department?: string }>;
    error?: string | null;
  } | null>(null);

  // Confirm Remove Modal
  const [removingUser, setRemovingUser] = useState<HubUser | null>(null);

  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const counts = useMemo(() => {
    let active = 0;
    let invited = 0;
    let pending = 0;
    let deactivated = 0;
    for (const u of users) {
      const st = canonicalStatus(u.status);
      if (st === 'active') active += 1;
      else if (st === 'invited') invited += 1;
      else if (st === 'pending') pending += 1;
      else if (st === 'deactivated') deactivated += 1;
    }
    return { total: users.length, active, invited, pending, deactivated };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...users]
      .filter((u) => {
        const st = canonicalStatus(u.status);
        if (statusFilter !== 'all' && st !== statusFilter) return false;
        if (roleFilter !== 'all') {
          if (roleFilter === 'pending') {
            if (!isPendingRole(u.role) && st !== 'pending') return false;
          } else if (normalizeRole(u.role) !== roleFilter || isPendingRole(u.role)) {
            return false;
          }
        }
        if (q) {
          const matchedOrg = orgPersonByEmail.get(normalizeEmail(u.email));
          const mgrName = matchedOrg?.managerUid
            ? orgPersonByUid.get(matchedOrg.managerUid)?.fullName || ''
            : '';
          const hay = `${u.fullName} ${u.email} ${u.jobTitle || ''} ${u.department} ${u.country} ${u.role} ${mgrName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Surface Pending Approval first, then Invited, then Active, then Deactivated
        const rank: Record<string, number> = {
          pending: 0,
          invited: 1,
          active: 2,
          deactivated: 3,
        };
        const ra = rank[canonicalStatus(a.status)] ?? 4;
        const rb = rank[canonicalStatus(b.status)] ?? 4;
        if (ra !== rb) return ra - rb;
        return (a.fullName || a.email).localeCompare(b.fullName || b.email);
      });
  }, [users, searchQuery, roleFilter, statusFilter, orgPersonByEmail, orgPersonByUid]);

  const defaultBulkManagerEmail = useMemo(() => {
    if (!bulkManagerUid) return '';
    return orgPersonByUid.get(bulkManagerUid)?.email || '';
  }, [bulkManagerUid, orgPersonByUid]);

  const bulkPreview = useMemo(
    () =>
      parseBulkInviteRows(bulkText, {
        defaultTeam: bulkTeam,
        defaultManagerEmail: defaultBulkManagerEmail,
        defaultTopOfOrg: bulkTopOfOrg,
      }),
    [bulkText, bulkTeam, defaultBulkManagerEmail, bulkTopOfOrg],
  );

  const handleCreateTeamInline = async (
    name: string,
  ): Promise<{ ok: boolean; error?: string; createdName?: string }> => {
    if (previewMode) {
      onRequireSignIn();
      return { ok: false, error: 'Sign in required.' };
    }
    try {
      const res = await hubApi.createOrgTeam({ name });
      setServerTeams(res.teams);
      onShowToast?.(`Added new team "${res.team.name}".`, 'success');
      return { ok: true, createdName: res.team.name };
    } catch (err) {
      if (isSessionExpiredError(err)) return { ok: false, error: 'Session expired.' };
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to create team.',
      };
    }
  };

  const handleInviteTeamChange = (nextTeam: string) => {
    setInviteTeam(nextTeam);
    const suggested = suggestTeamLead(nextTeam, orgDirectory);
    if (suggested) {
      setInviteManagerUid(suggested.uid);
      setInviteTopOfOrg(false);
      setInviteSuggestedHint(
        `Suggested team lead for ${nextTeam}: ${suggested.fullName} (you can change this).`,
      );
    } else {
      setInviteSuggestedHint(null);
    }
  };

  const handleBulkTeamChange = (nextTeam: string) => {
    setBulkTeam(nextTeam);
    const suggested = suggestTeamLead(nextTeam, orgDirectory);
    if (suggested) {
      setBulkManagerUid(suggested.uid);
      setBulkTopOfOrg(false);
    }
  };

  const handleUpdateUser = async (
    target: HubUser,
    patch: {
      fullName?: string;
      jobTitle?: string;
      role?: string;
      team?: string;
      department?: string;
      managerUid?: string;
      isTopOfOrg?: boolean;
      country?: string;
      status?: string;
      reassignReportsToUid?: string;
      permissions?: HubUserPermissions;
    },
    successLabel?: string,
  ): Promise<boolean> => {
    if (previewMode) {
      onRequireSignIn();
      return false;
    }
    if (!target.id) return false;
    setBusy(true);
    setLocalError(null);
    try {
      const res = await hubApi.updateUser(target.id, patch);
      if (res.users) {
        onUsersChange(res.users);
      } else {
        onUsersChange(users.map((u) => (u.id === target.id ? res.user : u)));
      }
      if (res.orgDirectory && onOrgDirectoryChange) {
        onOrgDirectoryChange(res.orgDirectory);
      }
      const msg =
        successLabel ||
        (res.approved
          ? `Approved ${res.user.fullName} as ${getRoleLabel(res.user.role)}.`
          : `Updated ${res.user.fullName}.`);
      onShowToast?.(msg, 'success');
      return true;
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        err.code === 'DIRECT_REPORTS_REASSIGNMENT_REQUIRED' &&
        err.directReports
      ) {
        const matchedOrg = orgPersonByEmail.get(normalizeEmail(target.email));
        setReassignDeactivateState({
          user: target,
          orgUid: matchedOrg?.uid || target.uid,
          directReports: err.directReports,
          error: null,
        });
        return false;
      }
      if (!isSessionExpiredError(err)) {
        const msg = err instanceof Error ? err.message : 'Unable to update user.';
        setLocalError(msg);
        onShowToast?.(msg, 'error');
      }
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerDeactivateToggle = (target: HubUser) => {
    const status = canonicalStatus(target.status);
    if (status === 'deactivated') {
      void handleUpdateUser(target, { status: 'active' }, `Reactivated ${target.fullName}.`);
      return;
    }
    const matchedOrg = orgPersonByEmail.get(normalizeEmail(target.email));
    if (matchedOrg) {
      const reports = getActiveDirectReports(matchedOrg.uid, orgDirectory);
      if (reports.length > 0) {
        setReassignDeactivateState({
          user: target,
          orgUid: matchedOrg.uid,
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
    }
    void handleUpdateUser(
      target,
      { status: 'deactivated' },
      `Deactivated ${target.fullName}. They are hidden from the Organization view while their history is kept.`,
    );
  };

  const handleConfirmReassignAndDeactivate = async (newManagerUid: string) => {
    if (!reassignDeactivateState) return;
    const { user: target } = reassignDeactivateState;
    const ok = await handleUpdateUser(
      target,
      { status: 'deactivated', reassignReportsToUid: newManagerUid },
      `Reassigned direct reports and deactivated ${target.fullName}.`,
    );
    if (ok) {
      setReassignDeactivateState(null);
    } else {
      setReassignDeactivateState((prev) =>
        prev ? { ...prev, error: localError || 'Could not reassign direct reports.' } : null,
      );
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    if (!inviteName.trim() || !inviteEmail.trim() || !inviteJobTitle.trim() || !inviteTeam.trim()) {
      setLocalError('Full name, work email, job title, and team are required.');
      return;
    }
    if (!inviteTopOfOrg && !inviteManagerUid) {
      setLocalError('Choose a reporting manager or select "No manager (top of organization)".');
      return;
    }
    setBusy(true);
    setLocalError(null);
    try {
      const res = await hubApi.inviteUser({
        email: inviteEmail.trim(),
        fullName: inviteName.trim(),
        jobTitle: inviteJobTitle.trim(),
        role: inviteRole,
        team: inviteTeam.trim(),
        department: inviteTeam.trim(),
        managerUid: inviteTopOfOrg ? '' : inviteManagerUid,
        isTopOfOrg: inviteTopOfOrg,
        country: inviteCountry.trim() || 'Singapore',
      });
      onUsersChange([res.user, ...users]);
      if (res.orgDirectory && onOrgDirectoryChange) {
        onOrgDirectoryChange(res.orgDirectory);
      }
      const managerName = inviteTopOfOrg
        ? null
        : orgPersonByUid.get(inviteManagerUid)?.fullName ?? null;
      const toastMsg =
        res.confirmationMessage ||
        formatInviteConfirmationMessage({
          fullName: res.user.fullName,
          team: inviteTeam.trim(),
          managerName,
        });
      onShowToast?.(toastMsg, 'success');
      setInviteEmail('');
      setInviteName('');
      setInviteJobTitle('');
      setInviteTeam('');
      setInviteManagerUid('');
      setInviteTopOfOrg(false);
      setInviteSuggestedHint(null);
      setInviteOpen(false);
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setLocalError(err instanceof Error ? err.message : 'Unable to invite user.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleBulkCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setBulkText((prev) => (prev.trim() ? `${prev.trim()}\n${content.trim()}` : content.trim()));
      setBulkReport(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setLocalError(null);
    setBulkReport(null);
    try {
      const res = await hubApi.bulkInviteUsers({
        rawInput: bulkText,
        role: bulkRole,
        team: bulkTeam.trim() || undefined,
        department: bulkTeam.trim() || undefined,
        defaultManagerUid: bulkTopOfOrg ? '' : bulkManagerUid || undefined,
        defaultTopOfOrg: bulkTopOfOrg,
        country: bulkCountry.trim() || 'Singapore',
      });
      if (res.invited.length > 0) {
        onUsersChange([...res.invited, ...users]);
      }
      if (res.orgDirectory && onOrgDirectoryChange) {
        onOrgDirectoryChange(res.orgDirectory);
      }
      const rowErrors = res.rowErrors ?? [];
      setBulkReport({
        invitedCount: res.invited.length,
        skipped: res.skipped,
        rowErrors,
      });
      onShowToast?.(
        `Bulk invite complete: ${res.invited.length} invited and added to People${
          res.skipped.length ? `, ${res.skipped.length} skipped` : ''
        }${rowErrors.length ? `, ${rowErrors.length} row error(s)` : ''}.`,
        res.invited.length > 0 ? 'success' : 'info',
      );
      if (res.skipped.length === 0 && rowErrors.length === 0) {
        setBulkText('');
        setBulkOpen(false);
      }
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        setLocalError(err instanceof Error ? err.message : 'Bulk invite failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const openEditModal = (u: HubUser) => {
    const matchedOrg = orgPersonByEmail.get(normalizeEmail(u.email));
    const currentTeam = matchedOrg?.department || u.department || '';
    const currentMgrUid = matchedOrg?.managerUid ?? u.managerUid ?? '';
    setEditingUser(u);
    setEditName(u.fullName || '');
    setEditJobTitle(matchedOrg?.jobTitle || u.jobTitle || '');
    setEditRole(isPendingRole(u.role) ? 'sales' : normalizeRole(u.role));
    setEditTeam(currentTeam === 'Unassigned' ? '' : currentTeam);
    setEditManagerUid(currentMgrUid);
    setEditTopOfOrg(!currentMgrUid);
    setEditCountry(u.country || 'Singapore');
    setLocalError(null);
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (!editTeam.trim()) {
      setLocalError('Team is required.');
      return;
    }
    if (!editTopOfOrg && !editManagerUid) {
      setLocalError('Reporting manager is required (or choose top of organization).');
      return;
    }
    const ok = await handleUpdateUser(
      editingUser,
      {
        fullName: editName.trim(),
        jobTitle: editJobTitle.trim(),
        role: editRole,
        team: editTeam.trim(),
        department: editTeam.trim(),
        managerUid: editTopOfOrg ? '' : editManagerUid,
        isTopOfOrg: editTopOfOrg,
        country: editCountry.trim() || 'Singapore',
      },
      `Saved changes for ${editName.trim() || editingUser.email}.`,
    );
    if (ok) {
      setEditingUser(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removingUser?.id) return;
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setLocalError(null);
    try {
      const res = await hubApi.deleteUser(removingUser.id);
      onUsersChange(users.filter((u) => u.id !== removingUser.id));
      if (res.orgDirectory && onOrgDirectoryChange) {
        onOrgDirectoryChange(res.orgDirectory);
      }
      onShowToast?.(
        canonicalStatus(removingUser.status) === 'invited'
          ? `Revoked invitation for ${removingUser.fullName} (${removingUser.email}).`
          : `Removed ${removingUser.fullName} (${removingUser.email}).`,
        'info',
      );
      setRemovingUser(null);
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        const msg = err instanceof Error ? err.message : 'Unable to remove user.';
        setLocalError(msg);
        onShowToast?.(msg, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            statusFilter === 'all'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white border-black/10 hover:bg-slate-50'
          }`}
        >
          <p className={`text-[11px] font-medium ${statusFilter === 'all' ? 'text-slate-300' : 'text-neutral-500'}`}>
            Total Users
          </p>
          <p className="text-xl font-semibold tabular-nums mt-1">{counts.total}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('active')}
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            statusFilter === 'active'
              ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
              : 'bg-white border-black/10 hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-medium text-emerald-700">Active</p>
          <p className="text-xl font-semibold tabular-nums mt-1 text-slate-900">{counts.active}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('invited')}
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            statusFilter === 'invited'
              ? 'bg-[#EEF0FF] border-[#5B5BF5] text-[#2F2FA8]'
              : 'bg-white border-black/10 hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-medium text-[#4C4CDE]">Invited</p>
          <p className="text-xl font-semibold tabular-nums mt-1 text-slate-900">{counts.invited}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('pending')}
          data-testid="filter-pending-approval-btn"
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            statusFilter === 'pending'
              ? 'bg-amber-50 border-amber-400 text-amber-950'
              : counts.pending > 0
                ? 'bg-amber-50/60 border-amber-300 hover:bg-amber-50'
                : 'bg-white border-black/10 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] font-semibold text-amber-800">Pending Approval</p>
            {counts.pending > 0 && (
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            )}
          </div>
          <p className="text-xl font-semibold tabular-nums mt-1 text-slate-900">{counts.pending}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('deactivated')}
          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
            statusFilter === 'deactivated'
              ? 'bg-red-50 border-red-300 text-red-950'
              : 'bg-white border-black/10 hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-medium text-red-600">Deactivated</p>
          <p className="text-xl font-semibold tabular-nums mt-1 text-slate-900">
            {counts.deactivated}
          </p>
        </button>
      </div>

      {/* Pending Approval Action Banner */}
      {counts.pending > 0 && (
        <div
          data-testid="pending-approval-admin-banner"
          className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>
                {counts.pending} {counts.pending === 1 ? 'user is' : 'users are'} awaiting admin
                approval.
              </strong>{' '}
              Assign a canonical role (Admin, Presales, Sales, or Delivery) below to activate their
              workspace access.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
          >
            {statusFilter === 'pending' ? 'Show All Users' : `Review Pending (${counts.pending})`}
          </button>
        </div>
      )}

      {localError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-800 flex items-center justify-between gap-2">
          <span>{localError}</span>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            className="text-red-500 hover:text-red-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* User Directory Card */}
      <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
        <div className="px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-black" />
            <div>
              <h2 className="text-sm font-semibold text-black">User Management &amp; Onboarding</h2>
              <p className="text-[11px] text-neutral-500">
                Invite users, approve pending sign-ins, edit roles/departments, or deactivate access
                immediately.
              </p>
            </div>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setBulkReport(null);
                  setLocalError(null);
                  setBulkOpen(true);
                }}
                data-testid="open-bulk-invite-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-black/15 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#5B5BF5]" />
                <span>Bulk Invite</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalError(null);
                  setInviteOpen(true);
                }}
                data-testid="open-invite-user-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-semibold cursor-pointer shadow-xs"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Invite User</span>
              </button>
            </div>
          )}
        </div>

        {/* Search & Filter Toolbar */}
        <div className="px-6 py-3 bg-[#FAFAFB] border-b border-black/10 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name, email, or department..."
              aria-label="Search users"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#5B5BF5]"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter by role"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-[#5B5BF5]"
          >
            <option value="all">All Roles</option>
            {VALID_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_METADATA[r].label}
              </option>
            ))}
            <option value="pending">Pending / No Role</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-[#5B5BF5]"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="pending">Pending Approval</option>
            <option value="deactivated">Deactivated</option>
          </select>

          {(searchQuery || roleFilter !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setRoleFilter('all');
                setStatusFilter('all');
              }}
              className="text-xs text-[#4C4CDE] hover:underline font-medium cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>

        {/* Users Table */}
        <div className="atlas-table-wrap">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="border-b border-black/10 text-[11px] font-mono-identia uppercase tracking-wider text-neutral-500">
                <th className="py-3 px-4 font-normal atlas-sticky-col">User</th>
                <th className="py-3 px-3 font-normal">Team &amp; Manager</th>
                <th className="py-3 px-3 font-normal">Role</th>
                <th className="py-3 px-3 font-normal">Status</th>
                <th className="py-3 px-3 font-normal">Date Joined</th>
                <th className="py-3 px-3 font-normal">Last Login</th>
                <th className="py-3 px-4 font-normal text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10 text-xs">
              {filteredUsers.map((u) => {
                const status = canonicalStatus(u.status);
                const isPending = status === 'pending' || isPendingRole(u.role);
                const isSelf = u.uid === currentUser.uid;
                const chosenPendingRole = (u.id ? pendingRoleSelection[u.id] : undefined) || 'sales';
                const matchedOrg = orgPersonByEmail.get(normalizeEmail(u.email));
                const effectiveManagerUid = matchedOrg?.managerUid ?? u.managerUid ?? '';
                const managerPerson = effectiveManagerUid
                  ? orgPersonByUid.get(effectiveManagerUid)
                  : null;

                return (
                  <tr
                    key={u.uid}
                    className={`hover:bg-[#f8f6f5] ${
                      isPending ? 'bg-amber-50/40' : status === 'deactivated' ? 'opacity-70' : ''
                    }`}
                  >
                    <td className="py-3 px-4 align-middle max-w-[230px] atlas-sticky-col">
                      <div className="flex items-center gap-1.5">
                        <p className="font-medium text-black truncate leading-snug">{u.fullName}</p>
                        {isSelf && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium shrink-0">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-500 truncate mt-0.5 leading-snug">
                        {u.email}
                      </p>
                      {(matchedOrg?.jobTitle || u.jobTitle) && (
                        <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                          {matchedOrg?.jobTitle || u.jobTitle}
                        </p>
                      )}
                      {status === 'invited' && u.invitedByName && (
                        <p className="text-[10px] text-[#4C4CDE] mt-0.5 truncate">
                          Invited by {u.invitedByName}
                        </p>
                      )}
                    </td>

                    <td className="py-3 px-3 align-middle text-neutral-700 whitespace-nowrap">
                      <p className="font-medium text-slate-800">
                        {matchedOrg?.department || u.department || 'Unassigned'}
                      </p>
                      <p className="text-[10.5px] text-neutral-500">
                        {managerPerson
                          ? `Reports to ${managerPerson.fullName}`
                          : (matchedOrg?.department || u.department) === 'Unassigned'
                            ? 'Unassigned'
                            : 'Top of organization'}
                      </p>
                    </td>

                    <td className="py-3 px-3 align-middle whitespace-nowrap">
                      {isPending ? (
                        <div className="flex items-center gap-1.5">
                          <select
                            value={chosenPendingRole}
                            disabled={busy || !isAdmin}
                            onChange={(e) => {
                              if (!u.id) return;
                              setPendingRoleSelection((prev) => ({
                                ...prev,
                                [u.id!]: normalizeRole(e.target.value),
                              }));
                            }}
                            aria-label={`Assign role for ${u.fullName}`}
                            className="px-2 py-1 rounded-lg border border-amber-300 bg-white text-xs text-slate-900"
                          >
                            {VALID_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_METADATA[r].label}
                              </option>
                            ))}
                          </select>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleUpdateUser(
                                  u,
                                  {
                                    role: chosenPendingRole,
                                    status: 'active',
                                    department:
                                      u.department === 'Unassigned'
                                        ? chosenPendingRole === 'delivery'
                                          ? 'Delivery'
                                          : chosenPendingRole === 'presales'
                                            ? 'Presales & Solutions'
                                            : chosenPendingRole === 'admin'
                                              ? 'Operations'
                                              : 'Sales'
                                        : u.department,
                                  },
                                  `Approved ${u.fullName} as ${ROLE_METADATA[chosenPendingRole].label}.`,
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Approve</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <select
                          value={normalizeRole(u.role)}
                          disabled={busy || !isAdmin}
                          onChange={(e) =>
                            handleUpdateUser(
                              u,
                              { role: e.target.value },
                              `Updated ${u.fullName}'s role to ${getRoleLabel(e.target.value)}.`,
                            )
                          }
                          aria-label={`Role for ${u.fullName}`}
                          className="px-2.5 py-1.5 rounded-lg border border-black/15 bg-white text-xs text-black disabled:opacity-60"
                        >
                          {VALID_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_METADATA[r].label}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>

                    <td className="py-3 px-3 align-middle whitespace-nowrap">
                      <StatusIndicator status={status} />
                    </td>

                    <td className="py-3 px-3 align-middle text-[11px] text-neutral-600 whitespace-nowrap tabular-nums">
                      {status === 'invited'
                        ? u.invitedAt
                          ? `Invited ${formatShortDate(u.invitedAt)}`
                          : 'Pending invite'
                        : status === 'pending'
                          ? 'Awaiting approval'
                          : formatShortDate(u.joinedAt || u.createdAt)}
                    </td>

                    <td className="py-3 px-3 align-middle text-[11px] text-neutral-600 whitespace-nowrap tabular-nums">
                      {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'}
                    </td>

                    <td className="py-3 px-4 align-middle whitespace-nowrap text-right">
                      {isAdmin && (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!isPending && (
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              title="Edit user details"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          )}
                          {!isPending && (
                            <button
                              type="button"
                              onClick={() => onOpenPermissionsModal(u)}
                              className="inline-flex items-center px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-[#EEF0FF] hover:border-[#5B5BF5]/40 text-[11px] font-medium text-[#4C4CDE] cursor-pointer"
                            >
                              Permissions
                            </button>
                          )}
                          {!isSelf && status !== 'invited' && !isPending && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTriggerDeactivateToggle(u)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                                status === 'deactivated'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100'
                              }`}
                            >
                              <UserMinus className="w-3 h-3" />
                              <span>{status === 'deactivated' ? 'Reactivate' : 'Deactivate'}</span>
                            </button>
                          )}
                          {!isSelf && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setRemovingUser(u)}
                              title={status === 'invited' ? 'Revoke invite' : 'Remove user'}
                              className="p-1.5 rounded-lg border border-transparent hover:border-red-200 hover:bg-red-50 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 px-6 text-center text-xs text-neutral-500">
                    No users match your current search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Canonical 4-Role Permission Matrix Reference */}
      <div className="bg-white rounded-2xl border border-black/10 overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#5B5BF5] shrink-0" />
            <h2 className="text-sm font-medium text-black">
              Enforced 4-Role Permission Matrix (UI &amp; Server API)
            </h2>
          </div>
          <span className="text-xs text-neutral-500">
            Sales &amp; Delivery share one permission set · Presales bulk excludes approvals
          </span>
        </div>
        <div className="atlas-table-wrap">
        <table className="w-full text-left border-collapse min-w-[680px]">
          <thead>
            <tr className="border-b border-black/10 text-[11px] font-mono-identia uppercase tracking-wider text-neutral-500">
              <th className="py-3 px-4 sm:px-5 font-normal atlas-sticky-col">Capability</th>
              {VALID_ROLES.map((r) => (
                <th key={r} className="py-3 px-4 font-normal text-center whitespace-nowrap">
                  {ROLE_METADATA[r].label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-black/10 text-xs">
            {CAPABILITY_LABELS.map((item) => (
              <tr key={item.key} className="hover:bg-[#f8f6f5]">
                <td className="py-2.5 px-4 sm:px-5 font-medium text-slate-800 atlas-sticky-col">{item.label}</td>
                {VALID_ROLES.map((role) => {
                  const allowed = ROLE_PERMISSION_MATRIX[role][item.key];
                  const note = role === 'presales' ? item.presalesNote : undefined;
                  return (
                    <td key={role} className="py-2.5 px-4 text-center whitespace-nowrap">
                      {allowed ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{note || 'Allowed'}</span>
                        </span>
                      ) : (
                        <span className="text-slate-300 font-medium">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* SINGLE INVITE MODAL */}
      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Invite user"
        >
          <form
            onSubmit={handleInviteSubmit}
            className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter max-w-lg w-full my-auto overflow-visible"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MailPlus className="w-4 h-4 text-[#5B5BF5]" />
                <h3 className="text-sm font-semibold text-slate-900">Invite &amp; Onboard User</h3>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite modal"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <p className="text-slate-500 leading-relaxed">
                Invited people are added immediately to <strong>People &gt; Organization</strong>{' '}
                under their chosen team and reporting manager with an <strong>Invited</strong> badge
                until first sign-in.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Priya Subramanian"
                    data-testid="invite-fullname-input"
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
                    data-testid="invite-email-input"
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
                    data-testid="invite-jobtitle-input"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Access Role *</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(normalizeRole(e.target.value))}
                    data-testid="invite-role-select"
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
                id="invite-team-picker"
                label="Team"
                required
                value={inviteTeam}
                teams={teamOptions}
                canAddTeam={isAdmin}
                disabled={busy}
                onChange={handleInviteTeamChange}
                onCreateTeam={handleCreateTeamInline}
              />

              <ReportingManagerCombobox
                id="invite-manager-picker"
                label="Reporting Manager"
                required
                value={inviteManagerUid}
                isTopOfOrg={inviteTopOfOrg}
                orgPeople={orgDirectory}
                allowTopOfOrg={isAdmin}
                disabled={busy}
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

              {localError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-[11px] text-red-700">
                  {localError}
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
                  busy ||
                  !inviteName.trim() ||
                  !inviteEmail.trim() ||
                  !inviteJobTitle.trim() ||
                  !inviteTeam.trim() ||
                  (!inviteTopOfOrg && !inviteManagerUid)
                }
                data-testid="submit-invite-user-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Send Invitation</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BULK INVITE MODAL */}
      {bulkOpen && (
        <div
          className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Bulk invite users"
        >
          <form
            onSubmit={handleBulkSubmit}
            className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter max-w-xl w-full my-auto overflow-visible"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#5B5BF5]" />
                <h3 className="text-sm font-semibold text-slate-900">Bulk Invite Users</h3>
              </div>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                aria-label="Close bulk invite modal"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Role for Batch *</label>
                  <select
                    value={bulkRole}
                    onChange={(e) => setBulkRole(normalizeRole(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#5B5BF5]"
                  >
                    {VALID_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_METADATA[r].label}
                      </option>
                    ))}
                  </select>
                </div>
                <TeamCombobox
                  id="bulk-team-picker"
                  label="Default Team (optional if in CSV)"
                  required={false}
                  value={bulkTeam}
                  teams={teamOptions}
                  canAddTeam={isAdmin}
                  disabled={busy}
                  onChange={handleBulkTeamChange}
                  onCreateTeam={handleCreateTeamInline}
                />
              </div>

              <ReportingManagerCombobox
                id="bulk-manager-picker"
                label="Default Reporting Manager (optional if managerEmail in CSV)"
                required={false}
                value={bulkManagerUid}
                isTopOfOrg={bulkTopOfOrg}
                orgPeople={orgDirectory}
                allowTopOfOrg={isAdmin}
                disabled={busy}
                onChange={({ managerUid, isTopOfOrg }) => {
                  setBulkManagerUid(managerUid);
                  setBulkTopOfOrg(isTopOfOrg);
                }}
              />

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-slate-700">
                    Paste CSV Rows (with Team &amp; Manager Email) or Upload CSV
                  </label>
                  <button
                    type="button"
                    onClick={() => csvInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4C4CDE] hover:underline cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Upload .CSV</span>
                  </button>
                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,.txt,text/csv,text/plain"
                    onChange={handleBulkCsvFile}
                    className="hidden"
                  />
                </div>
                <textarea
                  rows={6}
                  value={bulkText}
                  onChange={(e) => {
                    setBulkText(e.target.value);
                    setBulkReport(null);
                  }}
                  placeholder={
                    'email,fullName,jobTitle,team,managerEmail\nmeera.n@1cloudhub.com,Meera Nair,Cloud Engineer,Presales,ajay.samuel@1cloudhub.com\nkiran.r@1cloudhub.com,Kiran Rao,Account Executive,Sales,phani@1cloudhub.com'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-[11px] focus:outline-none focus:border-[#5B5BF5]"
                />
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span className="font-medium text-emerald-700">
                    {bulkPreview.rows.length} valid{' '}
                    {bulkPreview.rows.length === 1 ? 'row' : 'rows'} ready
                  </span>
                  {bulkPreview.duplicateCount > 0 && (
                    <span>{bulkPreview.duplicateCount} duplicate(s)</span>
                  )}
                  {bulkPreview.errors.length > 0 && (
                    <span className="text-red-600 font-medium">
                      {bulkPreview.errors.length} row error(s)
                    </span>
                  )}
                </div>

                {bulkPreview.errors.length > 0 && (
                  <div className="rounded-lg border border-red-200 bg-red-50/70 p-2.5 space-y-1 text-[11px] text-red-700 max-h-28 overflow-y-auto">
                    {bulkPreview.errors.map((err) => (
                      <p key={`${err.rowNumber}-${err.error}`}>
                        <strong>Row {err.rowNumber}:</strong> {err.error}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              {bulkReport && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-[11px]">
                  <p className="font-semibold text-slate-900">
                    Invited {bulkReport.invitedCount} user(s) and added to People.
                  </p>
                  {bulkReport.skipped.length > 0 && (
                    <div className="text-amber-800 space-y-0.5">
                      <p className="font-semibold">Skipped ({bulkReport.skipped.length}):</p>
                      {bulkReport.skipped.map((s) => (
                        <p key={`${s.rowNumber}-${s.email}`}>
                          {s.rowNumber ? `Row ${s.rowNumber} · ` : ''}
                          {s.email}: {s.reason}
                        </p>
                      ))}
                    </div>
                  )}
                  {bulkReport.rowErrors.length > 0 && (
                    <div className="text-red-700 space-y-0.5">
                      <p className="font-semibold">Errors by row ({bulkReport.rowErrors.length}):</p>
                      {bulkReport.rowErrors.map((err) => (
                        <p key={`${err.rowNumber}-${err.email || err.raw}`}>
                          <strong>Row {err.rowNumber}</strong>
                          {err.email ? ` (${err.email})` : ''}: {err.error}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={busy || bulkPreview.rows.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Invite {bulkPreview.rows.length} User(s)</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT USER MODAL */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Edit user"
        >
          <form
            onSubmit={handleSaveEditModal}
            className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter max-w-lg w-full my-auto overflow-visible"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Edit User &amp; Organization</h3>
                <p className="text-[11px] text-slate-500">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="Close edit user modal"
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
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Job Title</label>
                  <input
                    type="text"
                    value={editJobTitle}
                    onChange={(e) => setEditJobTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
              </div>

              <TeamCombobox
                id="edit-user-team-picker"
                label="Team"
                required
                value={editTeam}
                teams={teamOptions}
                canAddTeam={isAdmin}
                disabled={busy}
                onChange={(nextTeam) => setEditTeam(nextTeam)}
                onCreateTeam={handleCreateTeamInline}
              />

              <ReportingManagerCombobox
                id="edit-user-manager-picker"
                label="Reporting Manager"
                required
                value={editManagerUid}
                isTopOfOrg={editTopOfOrg}
                orgPeople={orgDirectory}
                excludeUids={[
                  editingUser.uid,
                  ...getSelfAndDescendantUids(
                    orgPersonByEmail.get(normalizeEmail(editingUser.email))?.uid,
                    orgDirectory,
                  ),
                ]}
                allowTopOfOrg={isAdmin}
                disabled={busy}
                onChange={({ managerUid, isTopOfOrg }) => {
                  setEditManagerUid(managerUid);
                  setEditTopOfOrg(isTopOfOrg);
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Access Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(normalizeRole(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#5B5BF5]"
                  >
                    {VALID_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_METADATA[r].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Country</label>
                  <input
                    type="text"
                    value={editCountry}
                    onChange={(e) => setEditCountry(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                Changes to Team and Reporting Manager update both User Management and People &gt;
                Organization immediately without affecting access permissions.
              </p>

              {localError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-[11px] text-red-700">
                  {localError}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Changes</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DEACTIVATE WITH DIRECT REPORTS REASSIGNMENT MODAL */}
      {reassignDeactivateState && (
        <DeactivateReassignModal
          targetName={reassignDeactivateState.user.fullName}
          targetOrgUid={reassignDeactivateState.orgUid}
          directReports={reassignDeactivateState.directReports}
          orgPeople={orgDirectory}
          busy={busy}
          error={reassignDeactivateState.error}
          onCancel={() => setReassignDeactivateState(null)}
          onConfirm={(newManagerUid) => void handleConfirmReassignAndDeactivate(newManagerUid)}
        />
      )}

      {/* CONFIRM REMOVE MODAL */}
      {removingUser && (
        <div
          className="fixed inset-0 z-50 atlas-glass-backdrop flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm remove user"
        >
          <div className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter atlas-modal-scroll max-w-sm w-full p-5 sm:p-6 space-y-4 my-auto">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  {canonicalStatus(removingUser.status) === 'invited'
                    ? 'Revoke invitation?'
                    : 'Remove user from 1CH ATLAS?'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {canonicalStatus(removingUser.status) === 'invited'
                    ? `The pending invitation for ${removingUser.email} will be deleted.`
                    : `${removingUser.fullName} (${removingUser.email}) will immediately lose access and be removed from the directory.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRemovingUser(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmRemove}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {canonicalStatus(removingUser.status) === 'invited'
                    ? 'Revoke Invite'
                    : 'Remove User'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
