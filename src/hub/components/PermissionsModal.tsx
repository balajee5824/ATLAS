import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Info, X } from 'lucide-react';
import type { HubUser, HubUserPermissions } from '../types';
import { ROLE_METADATA, VALID_ROLES, normalizeRole } from '../../utils/rbac';
import { GleanStarfieldModal } from './GleanBrand';

interface PermissionsModalProps {
  user: HubUser | null;
  busy?: boolean;
  onClose: () => void;
  onSave: (user: HubUser, role: string, permissions: HubUserPermissions) => Promise<void> | void;
}

const DEFAULT_PERMS: HubUserPermissions = {
  answerModerator: false,
  collectionsModerator: false,
  announcementsModerator: false,
  verificationModerator: false,
  canAccessInsights: true,
};

const MODERATOR_ITEMS: Array<{
  key: keyof Omit<HubUserPermissions, 'canAccessInsights'>;
  label: string;
  tooltip: string;
}> = [
  {
    key: 'answerModerator',
    label: 'Answer Moderator',
    tooltip: 'Can edit, verify, and publish official team Answers visible in Search.',
  },
  {
    key: 'collectionsModerator',
    label: 'Collections Moderator',
    tooltip: 'Can create, curate, pin, and organize shared Collections across the workspace.',
  },
  {
    key: 'announcementsModerator',
    label: 'Announcements Moderator',
    tooltip: 'Can broadcast official workspace announcements on Home.',
  },
  {
    key: 'verificationModerator',
    label: 'Verification Moderator',
    tooltip: 'Can verify or deprecate documents on behalf of content owners.',
  },
];

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors duration-150 cursor-pointer ${
      checked ? 'bg-[#5B5BF5]' : 'bg-slate-200'
    }`}
  >
    <span
      className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transform transition-transform duration-150 ${
        checked ? 'translate-x-4' : 'translate-x-0'
      }`}
    />
  </button>
);

export const PermissionsModal: React.FC<PermissionsModalProps> = ({
  user,
  busy = false,
  onClose,
  onSave,
}) => {
  const [role, setRole] = useState(() => normalizeRole(user?.role));
  const [perms, setPerms] = useState<HubUserPermissions>(user?.permissions ?? DEFAULT_PERMS);
  const [memberOpen, setMemberOpen] = useState(true);
  const [additionalOpen, setAdditionalOpen] = useState(true);

  useEffect(() => {
    if (user) {
      setRole(normalizeRole(user.role));
      setPerms({
        ...DEFAULT_PERMS,
        ...(user.permissions || {}),
      });
    }
  }, [user]);

  return (
    <GleanStarfieldModal open={Boolean(user)} onClose={onClose} maxWidthClass="max-w-[460px]">
      {user && (
        <div className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="workspace-heading text-lg font-semibold text-slate-900 break-words leading-snug">
                Change {user.fullName}&apos;s permissions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {user.email} · {user.department}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close permissions modal"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Role Select */}
          <div className="space-y-1.5">
            <label
              htmlFor="perm-role-select"
              className="block text-xs font-semibold text-slate-700"
            >
              Role
            </label>
            <select
              id="perm-role-select"
              value={role}
              onChange={(e) => setRole(normalizeRole(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#5B5BF5]"
            >
              {VALID_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_METADATA[r].label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 leading-snug">
              {ROLE_METADATA[role].shortDescription}
            </p>
          </div>

          {/* Member Permissions Accordion */}
          <div className="border-t border-slate-100 pt-3 space-y-3">
            <button
              type="button"
              onClick={() => setMemberOpen((o) => !o)}
              className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <span>Member permissions</span>
              {memberOpen ? (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {memberOpen && (
              <div className="space-y-2.5 pl-0.5">
                {MODERATOR_ITEMS.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 text-xs text-slate-700 min-w-0 flex-1 leading-snug">
                      <span>{item.label}</span>
                      <span title={item.tooltip} className="text-slate-400 cursor-help shrink-0">
                        <Info className="w-3.5 h-3.5" />
                      </span>
                    </div>
                    <ToggleSwitch
                      checked={Boolean(perms[item.key])}
                      ariaLabel={item.label}
                      onChange={(next) => setPerms((p) => ({ ...p, [item.key]: next }))}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Additional Permissions Accordion */}
          <div className="border-t border-slate-100 pt-3 space-y-3">
            <button
              type="button"
              onClick={() => setAdditionalOpen((o) => !o)}
              className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <span>Additional permissions</span>
              {additionalOpen ? (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {additionalOpen && (
              <div className="flex items-center justify-between gap-3 pl-0.5">
                <div className="flex items-center gap-1.5 text-xs text-slate-700 min-w-0 flex-1 leading-snug">
                  <span>Can access the Insights Dashboard</span>
                  <span
                    title="Allows viewing organization-wide search, connector, and verification analytics."
                    className="text-slate-400 cursor-help shrink-0"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </span>
                </div>
                <ToggleSwitch
                  checked={perms.canAccessInsights !== false}
                  ariaLabel="Can access the Insights Dashboard"
                  onChange={(next) => setPerms((p) => ({ ...p, canAccessInsights: next }))}
                />
              </div>
            )}
          </div>

          {/* Footer Buttons */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onSave(user, role, perms)}
              className="px-4 py-2 rounded-lg bg-[#5B5BF5] hover:bg-[#4C4CDE] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      )}
    </GleanStarfieldModal>
  );
};
