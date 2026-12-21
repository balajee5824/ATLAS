import React, { useMemo, useRef, useState } from 'react';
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
import { hubApi } from '../api';
import { isSessionExpiredError } from '../../lib/firebase';
import type { HubUser, HubUserPermissions } from '../types';
import { StatusIndicator, formatDateTime, formatShortDate } from '../sourceMeta';
import {
  CAPABILITY_LABELS,
  ROLE_METADATA,
  ROLE_PERMISSION_MATRIX,
  VALID_ROLES,
  getRoleLabel,
  isPendingRole,
  normalizeRole,
  parseBulkInviteInput,
  type UserRole,
} from '../../utils/rbac';

interface UserManagementPanelProps {
  currentUser: HubUser;
  users: HubUser[];
  departments: string[];
  isAdmin: boolean;
  previewMode: boolean;
  onUsersChange: (nextUsers: HubUser[]) => void;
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
  departments,
  isAdmin,
  previewMode,
  onUsersChange,
  onOpenPermissionsModal,
  onShowToast,
  onRequireSignIn,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Pending-row quick role selection before approving
  const [pendingRoleSelection, setPendingRoleSelection] = useState<Record<number, UserRole>>({});

  // Single Invite Modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('sales');
  const [inviteDept, setInviteDept] = useState('Sales');
  const [inviteCountry, setInviteCountry] = useState('Singapore');

  // Bulk Invite Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkRole, setBulkRole] = useState<UserRole>('sales');
  const [bulkDept, setBulkDept] = useState('Sales');
  const [bulkCountry, setBulkCountry] = useState('Singapore');
  const [bulkReport, setBulkReport] = useState<{
    invitedCount: number;
    skipped: Array<{ email: string; reason: string }>;
    invalid: string[];
  } | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<HubUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('sales');
  const [editDept, setEditDept] = useState('');
  const [editCountry, setEditCountry] = useState('');

  // Confirm Remove Modal
  const [removingUser, setRemovingUser] = useState<HubUser | null>(null);

  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const deptOptions = useMemo(() => {
    const merged = new Set<string>([...DEFAULT_DEPARTMENTS, ...departments]);
    for (const u of users) {
      if (u.department && u.department !== 'Unassigned') merged.add(u.department);
    }
    return Array.from(merged).sort();
  }, [departments, users]);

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
          const hay = `${u.fullName} ${u.email} ${u.department} ${u.country} ${u.role}`.toLowerCase();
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
  }, [users, searchQuery, roleFilter, statusFilter]);

  const bulkPreview = useMemo(() => parseBulkInviteInput(bulkText), [bulkText]);

  const handleUpdateUser = async (
    target: HubUser,
    patch: {
      fullName?: string;
      role?: string;
      department?: string;
      country?: string;
      status?: string;
      permissions?: HubUserPermissions;
    },
    successLabel?: string,
  ) => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    if (!target.id) return;
    setBusy(true);
    setLocalError(null);
    try {
      const res = await hubApi.updateUser(target.id, patch);
      onUsersChange(users.map((u) => (u.id === target.id ? res.user : u)));
      const msg =
        successLabel ||
        (res.approved
          ? `Approved ${res.user.fullName} as ${getRoleLabel(res.user.role)}.`
          : `Updated ${res.user.fullName}.`);
      onShowToast?.(msg, 'success');
    } catch (err) {
      if (!isSessionExpiredError(err)) {
        const msg = err instanceof Error ? err.message : 'Unable to update user.';
        setLocalError(msg);
        onShowToast?.(msg, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    setLocalError(null);
    try {
      const res = await hubApi.inviteUser({
        email: inviteEmail.trim(),
        fullName: inviteName.trim() || undefined,
        role: inviteRole,
        department: inviteDept.trim() || 'Operations',
        country: inviteCountry.trim() || 'Singapore',
      });
      onUsersChange([res.user, ...users]);
      onShowToast?.(
        `Invited ${res.user.email} as ${getRoleLabel(res.user.role)}.`,
        'success',
      );
      setInviteEmail('');
      setInviteName('');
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
        department: bulkDept.trim() || 'Operations',
        country: bulkCountry.trim() || 'Singapore',
      });
      if (res.invited.length > 0) {
        onUsersChange([...res.invited, ...users]);
      }
      setBulkReport({
        invitedCount: res.invited.length,
        skipped: res.skipped,
        invalid: res.invalid,
      });
      onShowToast?.(
        `Bulk invite complete: ${res.invited.length} invited${
          res.skipped.length ? `, ${res.skipped.length} skipped` : ''
        }.`,
        res.invited.length > 0 ? 'success' : 'info',
      );
      if (res.skipped.length === 0 && res.invalid.length === 0) {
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
    setEditingUser(u);
    setEditName(u.fullName || '');
    setEditRole(isPendingRole(u.role) ? 'sales' : normalizeRole(u.role));
    setEditDept(u.department === 'Unassigned' ? 'Sales' : u.department || 'Operations');
    setEditCountry(u.country || 'Singapore');
    setLocalError(null);
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    await handleUpdateUser(
      editingUser,
      {
        fullName: editName.trim(),
        role: editRole,
        department: editDept.trim() || 'Operations',
        country: editCountry.trim() || 'Singapore',
      },
      `Saved changes for ${editName.trim() || editingUser.email}.`,
    );
    setEditingUser(null);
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
      await hubApi.deleteUser(removingUser.id);
      onUsersChange(users.filter((u) => u.id !== removingUser.id));
      onShowToast?.(`Removed ${removingUser.fullName} (${removingUser.email}).`, 'info');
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
                <th className="py-3 px-3 font-normal">Department</th>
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
                      {status === 'invited' && u.invitedByName && (
                        <p className="text-[10px] text-[#4C4CDE] mt-0.5 truncate">
                          Invited by {u.invitedByName}
                        </p>
                      )}
                    </td>

                    <td className="py-3 px-3 align-middle text-neutral-700 whitespace-nowrap">
                      <span>{u.department || 'Unassigned'}</span>
                      {u.country && u.country !== 'Global' && (
                        <span className="text-[11px] text-neutral-400"> · {u.country}</span>
                      )}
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
                              onClick={() =>
                                handleUpdateUser(
                                  u,
                                  { status: status === 'deactivated' ? 'active' : 'deactivated' },
                                  status === 'deactivated'
                                    ? `Reactivated ${u.fullName}.`
                                    : `Deactivated ${u.fullName}. Their access has been revoked immediately.`,
                                )
                              }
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
            className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter atlas-modal-scroll max-w-md w-full my-auto"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MailPlus className="w-4 h-4 text-[#5B5BF5]" />
                <h3 className="text-sm font-semibold text-slate-900">Invite New User</h3>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <p className="text-slate-500 leading-relaxed">
                Pre-assign a role to an email address. When this user signs in with the same email,
                their account will automatically activate with that role.
              </p>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700">Work Email *</label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="balajee.chandrasekar@1cloudhub.com"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700">Assigned Role *</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(normalizeRole(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-[#5B5BF5]"
                >
                  {VALID_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_METADATA[r].label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">
                  {ROLE_METADATA[inviteRole].shortDescription}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Full Name (optional)</label>
                  <input
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Auto-filled from email"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Department (optional)</label>
                  <input
                    type="text"
                    list="dept-suggestions"
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    placeholder="Sales, Delivery, Presales..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                  <datalist id="dept-suggestions">
                    {deptOptions.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
              </div>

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
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !inviteEmail.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Create Invitation</span>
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
            className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter atlas-modal-scroll max-w-lg w-full my-auto"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#5B5BF5]" />
                <h3 className="text-sm font-semibold text-slate-900">Bulk Invite Users</h3>
              </div>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Role for All Invited *</label>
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
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Default Department</label>
                  <input
                    type="text"
                    list="dept-suggestions"
                    value={bulkDept}
                    onChange={(e) => setBulkDept(e.target.value)}
                    placeholder="Sales"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-slate-700">
                    Paste Emails or Upload CSV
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
                    'Paste one email per line, comma-separated emails, or CSV rows:\nemail,name,department\najay.samuel@1cloudhub.com,Ajay Samuel A,Presales\ndevika@1cloudhub.com,Devika Varghese,Sales'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-[11px] focus:outline-none focus:border-[#5B5BF5]"
                />
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span className="font-medium text-emerald-700">
                    {bulkPreview.entries.length} valid{' '}
                    {bulkPreview.entries.length === 1 ? 'email' : 'emails'} ready
                  </span>
                  {bulkPreview.duplicateCount > 0 && (
                    <span>{bulkPreview.duplicateCount} duplicate(s) deduplicated</span>
                  )}
                  {bulkPreview.invalid.length > 0 && (
                    <span className="text-red-600">{bulkPreview.invalid.length} invalid line(s)</span>
                  )}
                </div>
              </div>

              {bulkReport && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-[11px]">
                  <p className="font-semibold text-slate-900">
                    Invited {bulkReport.invitedCount} user(s).
                  </p>
                  {bulkReport.skipped.length > 0 && (
                    <p className="text-amber-800">
                      Skipped {bulkReport.skipped.length}:{' '}
                      {bulkReport.skipped.map((s) => `${s.email} (${s.reason})`).join(', ')}
                    </p>
                  )}
                  {bulkReport.invalid.length > 0 && (
                    <p className="text-red-700">
                      Invalid: {bulkReport.invalid.slice(0, 5).join(', ')}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={busy || bulkPreview.entries.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B5BF5] hover:bg-[#4C4CDE] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Invite {bulkPreview.entries.length} User(s)</span>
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
            className="atlas-glass-modal rounded-2xl border border-slate-200/80 glean-modal-enter atlas-modal-scroll max-w-md w-full my-auto"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Edit User</h3>
                <p className="text-[11px] text-slate-500">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700">Role</label>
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
                <p className="text-[11px] text-slate-500">
                  {ROLE_METADATA[editRole].shortDescription}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Department</label>
                  <input
                    type="text"
                    list="dept-suggestions"
                    value={editDept}
                    onChange={(e) => setEditDept(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-[#5B5BF5]"
                  />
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
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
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
