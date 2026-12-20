import type { HubScreen } from '../hub/types';

/**
 * Canonical 1CH ATLAS RBAC Roles — strictly 4 roles.
 */
export type UserRole = 'admin' | 'sales' | 'presales' | 'delivery';

export const VALID_ROLES: readonly UserRole[] = ['admin', 'sales', 'presales', 'delivery'] as const;

/**
 * Granular platform capabilities corresponding 1-to-1 with the RBAC matrix.
 */
export type Capability =
  | 'view_documents'
  | 'download_documents'
  | 'search'
  | 'ai_assistant'
  | 'comment'
  | 'upload_documents'
  | 'edit_documents'
  | 'request_localization'
  | 'approve_governance'
  | 'verify_content'
  | 'manage_users'
  | 'manage_settings'
  | 'bulk_actions'
  | 'bulk_actions_approve';

export type PermissionSet = Readonly<Record<Capability, boolean>>;

/**
 * Shared base permission set for Sales and Delivery.
 * Sales and Delivery intentionally share this exact object reference (zero duplicated logic)
 * and differ only by display label / persona metadata.
 */
const FIELD_MEMBER_PERMISSIONS: PermissionSet = Object.freeze({
  view_documents: true,
  download_documents: true,
  search: true,
  ai_assistant: true,
  comment: true,
  upload_documents: false,
  edit_documents: false,
  request_localization: false,
  approve_governance: false,
  verify_content: false,
  manage_users: false,
  manage_settings: false,
  bulk_actions: false,
  bulk_actions_approve: false,
});

/**
 * Presales = Field Member (Sales/Delivery) capabilities + upload, edit, localization requests,
 * and non-approve bulk actions — explicitly without approval/reject/verify/admin authority.
 */
const PRESALES_PERMISSIONS: PermissionSet = Object.freeze({
  ...FIELD_MEMBER_PERMISSIONS,
  upload_documents: true,
  edit_documents: true,
  request_localization: true,
  bulk_actions: true,
  bulk_actions_approve: false,
});

/**
 * Admin = Full platform permissions across governance, verification, user management, and settings.
 */
const ADMIN_PERMISSIONS: PermissionSet = Object.freeze({
  ...PRESALES_PERMISSIONS,
  approve_governance: true,
  verify_content: true,
  manage_users: true,
  manage_settings: true,
  bulk_actions_approve: true,
});

export const ROLE_PERMISSION_MATRIX: Readonly<Record<UserRole, PermissionSet>> = Object.freeze({
  admin: ADMIN_PERMISSIONS,
  sales: FIELD_MEMBER_PERMISSIONS,
  presales: PRESALES_PERMISSIONS,
  delivery: FIELD_MEMBER_PERMISSIONS,
});

export interface RoleMetadata {
  id: UserRole;
  label: string;
  shortDescription: string;
  badgeClass: string;
}

export const ROLE_METADATA: Readonly<Record<UserRole, RoleMetadata>> = Object.freeze({
  admin: {
    id: 'admin',
    label: 'Admin',
    shortDescription:
      'Full access to documents, governance approvals, content verification, user onboarding, and platform settings.',
    badgeClass: 'bg-slate-900 text-white border-slate-900',
  },
  sales: {
    id: 'sales',
    label: 'Sales',
    shortDescription:
      'Browse, download, search with AI Overview, use AI Assistant, and comment or @mention teammates.',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  presales: {
    id: 'presales',
    label: 'Presales',
    shortDescription:
      'All Sales/Delivery capabilities plus uploading, editing documents, requesting localizations, and non-approval bulk actions.',
    badgeClass: 'bg-[#EEF0FF] text-[#4C4CDE] border-[#5B5BF5]/30',
  },
  delivery: {
    id: 'delivery',
    label: 'Delivery',
    shortDescription:
      'Browse, download, search with AI Overview, use AI Assistant, and comment or @mention teammates.',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
});

export const CAPABILITY_LABELS: ReadonlyArray<{
  key: Capability;
  label: string;
  presalesNote?: string;
}> = [
  { key: 'view_documents', label: 'View / browse documents' },
  { key: 'download_documents', label: 'Download documents' },
  { key: 'search', label: 'Search (keyword + AI Overview)' },
  { key: 'ai_assistant', label: 'AI Assistant (Q&A, Summarize, Compare, Draft)' },
  { key: 'comment', label: 'Comment / @mention' },
  { key: 'upload_documents', label: 'Upload new documents' },
  { key: 'edit_documents', label: 'Edit existing documents / metadata' },
  { key: 'request_localization', label: 'Request localization' },
  { key: 'approve_governance', label: 'Approve / Reject / Request Changes' },
  { key: 'verify_content', label: 'Verify / Deprecate content' },
  { key: 'manage_users', label: 'User onboarding & role management' },
  { key: 'manage_settings', label: 'Platform-wide settings / admin controls' },
  {
    key: 'bulk_actions',
    label: 'Bulk actions (move, tag, status, archive, delete)',
    presalesNote: 'Non-approve only',
  },
];

export function isValidRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (VALID_ROLES as readonly string[]).includes(value);
}

/**
 * Normalizes any role string (including legacy seed roles) into one of the 4 canonical roles.
 * Strictly least-privilege: unknown or legacy non-admin strings NEVER auto-escalate to admin.
 */
export function normalizeRole(
  rawRole?: string | null,
  department?: string | null,
): UserRole {
  const r = String(rawRole || '')
    .trim()
    .toLowerCase();
  if (r === 'admin') return 'admin';
  if (r === 'sales') return 'sales';
  if (r === 'presales') return 'presales';
  if (r === 'delivery') return 'delivery';

  const dept = String(department || '').toLowerCase();
  if (r === 'country_head') return 'sales';
  if (r === 'reviewer') return dept.includes('delivery') ? 'delivery' : 'presales';
  if (r === 'editor') {
    if (dept.includes('delivery')) return 'delivery';
    if (dept.includes('sales')) return 'sales';
    return 'presales';
  }
  if (r === 'approver') return 'presales';
  if (dept.includes('delivery')) return 'delivery';
  if (dept.includes('presales')) return 'presales';
  return 'sales';
}

export function isPendingRole(role?: string | null): boolean {
  const r = String(role || '').trim().toLowerCase();
  return r === 'pending' || r === 'unassigned' || r === 'none';
}

export function getRoleLabel(role?: string | null): string {
  if (isPendingRole(role)) return 'Pending / No Role';
  return ROLE_METADATA[normalizeRole(role)].label;
}

export function getPermissionsForRole(role?: string | null): PermissionSet {
  if (isPendingRole(role)) {
    return Object.freeze({
      view_documents: false,
      download_documents: false,
      search: false,
      ai_assistant: false,
      comment: false,
      upload_documents: false,
      edit_documents: false,
      request_localization: false,
      approve_governance: false,
      verify_content: false,
      manage_users: false,
      manage_settings: false,
      bulk_actions: false,
      bulk_actions_approve: false,
    });
  }
  return ROLE_PERMISSION_MATRIX[normalizeRole(role)];
}

export function hasPermission(role: string | null | undefined, capability: Capability): boolean {
  if (!role || isPendingRole(role)) return false;
  return Boolean(getPermissionsForRole(role)[capability]);
}

/**
 * Assemble Deck is available to all active workspace personas (Admin, Sales, Presales, Delivery)
 * while keeping pending / unassigned accounts blocked until an admin assigns a role.
 */
export function canAssembleDeck(role: string | null | undefined): boolean {
  if (!role || isPendingRole(role)) return false;
  return hasPermission(role, 'view_documents');
}

export function getAllowedCapabilitiesForRole(
  role?: string | null,
): Array<{ key: Capability; label: string; note?: string }> {
  if (!role || isPendingRole(role)) return [];
  const normalized = normalizeRole(role);
  const perms = ROLE_PERMISSION_MATRIX[normalized];
  return CAPABILITY_LABELS.filter((item) => perms[item.key]).map((item) => ({
    key: item.key,
    label: item.label,
    note: normalized === 'presales' ? item.presalesNote : undefined,
  }));
}

/**
 * Generates a one-line role capability blurb directly from the permission matrix
 * (used in onboarding welcome screens and role selectors).
 */
export function getRoleOnboardingSummary(role?: string | null): string {
  if (isPendingRole(role)) {
    return 'Your account is awaiting administrator review and role assignment before workspace access is granted.';
  }
  const normalized = normalizeRole(role);
  const perms = ROLE_PERMISSION_MATRIX[normalized];
  if (perms.manage_settings && perms.approve_governance) {
    return 'As an Admin, you have full access to browse, upload, edit, approve and verify content, manage users, and configure platform settings.';
  }
  if (perms.upload_documents && perms.edit_documents) {
    return 'As Presales, you can browse, search, use AI Assistant, comment, upload and edit documents, request localizations, and run non-approval bulk actions.';
  }
  return `As ${ROLE_METADATA[normalized].label}, you can browse and download documents, search with AI Overview, use AI Assistant, and collaborate with comments and @mentions.`;
}

export interface ParsedBulkInviteEntry {
  email: string;
  fullName?: string;
  department?: string;
}

export interface BulkInviteParseResult {
  entries: ParsedBulkInviteEntry[];
  invalid: string[];
  duplicateCount: number;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

export function isValidEmailAddress(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

/**
 * Parses either a plain email list (newline / comma / semicolon separated)
 * or CSV rows (`email,fullName,department` with optional header row).
 */
export function parseBulkInviteInput(rawText: string): BulkInviteParseResult {
  const entries: ParsedBulkInviteEntry[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let duplicateCount = 0;

  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Skip common CSV header rows
    if (i === 0 && /^"?email"?(\s*[,;\t]|$)/i.test(line) && !line.includes('@')) {
      continue;
    }

    const parts = line
      .split(/[,\t;]+/)
      .map((p) => p.replace(/^"|"$/g, '').trim())
      .filter(Boolean);

    if (parts.length === 0) continue;

    // Check if every token on this line looks like an email (e.g. "a@x.com, b@x.com")
    const multipleEmailsOnLine = parts.length > 1 && parts.every((p) => p.includes('@'));
    if (multipleEmailsOnLine) {
      for (const token of parts) {
        const email = token.toLowerCase();
        if (!isValidEmailAddress(email)) {
          invalid.push(token);
        } else if (seen.has(email)) {
          duplicateCount += 1;
        } else {
          seen.add(email);
          entries.push({ email });
        }
      }
      continue;
    }

    const email = parts[0].toLowerCase();
    if (!isValidEmailAddress(email)) {
      invalid.push(line);
      continue;
    }
    if (seen.has(email)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(email);
    entries.push({
      email,
      fullName: parts[1] || undefined,
      department: parts[2] || undefined,
    });
  }

  return { entries, invalid, duplicateCount };
}

const PRESALES_ALLOWED_BULK_STATUSES = ['draft', 'in_review', 'archived'] as const;
const ADMIN_ALLOWED_BULK_STATUSES = [
  'draft',
  'in_review',
  'approved',
  'published',
  'archived',
] as const;

export function getAllowedBulkStatuses(role?: string | null): readonly string[] {
  if (hasPermission(role, 'bulk_actions_approve')) {
    return ADMIN_ALLOWED_BULK_STATUSES;
  }
  if (hasPermission(role, 'bulk_actions')) {
    return PRESALES_ALLOWED_BULK_STATUSES;
  }
  return [];
}

export function canPerformBulkAction(
  role: string | null | undefined,
  action: string,
  targetStatus?: string,
): { allowed: boolean; reason?: string } {
  if (!hasPermission(role, 'bulk_actions')) {
    return {
      allowed: false,
      reason: `${getRoleLabel(role)} role does not have permission to perform bulk document actions.`,
    };
  }
  if (action === 'change_status') {
    const status = String(targetStatus || '').trim();
    const allowedStatuses = getAllowedBulkStatuses(role);
    if (!allowedStatuses.includes(status)) {
      return {
        allowed: false,
        reason:
          status === 'approved' || status === 'published' || status === 'rejected'
            ? 'Only Admins can apply approval-related status changes in bulk.'
            : 'Invalid or unauthorized bulk status transition.',
      };
    }
  }
  return { allowed: true };
}

export function canPerformGovernanceAction(
  role: string | null | undefined,
  action: string,
): { allowed: boolean; reason?: string } {
  const normalizedAction = String(action || '').trim();
  if (normalizedAction === 'submitted') {
    if (hasPermission(role, 'edit_documents')) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Only Admins and Presales can submit documents for review.',
    };
  }
  if (
    ['approved', 'rejected', 'changes_requested', 'published', 'archived', 'review_scheduled'].includes(
      normalizedAction,
    )
  ) {
    if (hasPermission(role, 'approve_governance')) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Only Admins can approve, reject, request changes, publish, or archive documents.',
    };
  }
  return { allowed: false, reason: 'Unsupported governance action.' };
}

/**
 * Determines whether a role is allowed to open a given workspace screen.
 */
export function canAccessScreen(
  role: string | null | undefined,
  screen: HubScreen,
  permissions?: { canAccessInsights?: boolean } | null,
): boolean {
  switch (screen) {
    case 'analytics':
      return hasPermission(role, 'approve_governance') || permissions?.canAccessInsights !== false;
    case 'upload':
      return hasPermission(role, 'upload_documents');
    case 'doc-details':
      return hasPermission(role, 'edit_documents') || hasPermission(role, 'approve_governance');
    case 'verification':
      return hasPermission(role, 'verify_content');
    case 'governance':
    case 'approvals':
    case 'calendar':
    case 'versions':
      return hasPermission(role, 'approve_governance');
    case 'localization':
      return hasPermission(role, 'request_localization');
    case 'deck-compiler':
      return canAssembleDeck(role);
    case 'admin':
    case 'admin-users':
    case 'admin-taxonomy':
    case 'admin-rollout':
    case 'connectors':
    case 'connector-config':
    case 'connector-logs':
    case 'connector-migration':
      return hasPermission(role, 'manage_settings');
    default:
      return true;
  }
}
