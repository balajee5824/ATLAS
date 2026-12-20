import crypto from 'crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { auditLogs, users } from './schema.ts';
import { DEMO_PERSONAS } from '../lib/personaAuth.ts';
import { isPendingRole, isValidRole, normalizeRole } from '../utils/rbac.ts';

const OWNER_ADMIN_EMAIL = 'renulixx@gmail.com';

export type CanonicalUserStatus = 'active' | 'invited' | 'pending' | 'deactivated';

export function normalizeUserStatus(status?: string | null): CanonicalUserStatus {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'deactivated' || s === 'inactive') return 'deactivated';
  if (s === 'invited') return 'invited';
  if (s === 'pending') return 'pending';
  return 'active';
}

export class AccountStatusError extends Error {
  readonly code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED';
  readonly httpStatus: number;
  constructor(
    code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED',
    message: string,
    httpStatus = 403,
  ) {
    super(message);
    this.name = 'AccountStatusError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function deriveDisplayNameFromEmail(email: string): string {
  const local = email.split('@')[0] || 'Enterprise Member';
  return local
    .replace(/[._-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface ResolveSignInResult {
  user: typeof users.$inferSelect;
  transition: 'active' | 'invite_activated' | 'pending_approval' | 'created_pending';
}

/**
 * Unified sign-in & onboarding resolution engine.
 * Used by Phase 2 onboarding sign-in and Phase 3 Microsoft Entra ID login:
 * 1. Deactivated/inactive accounts are immediately rejected.
 * 2. Invited emails automatically activate with their pre-assigned role (and show first-login welcome).
 * 3. Uninvited emails are created in `pending` status with no role until an Admin approves them.
 */
export async function resolveUserSignIn(params: {
  uid?: string;
  email: string;
  fullName?: string;
  department?: string;
  jobTitle?: string;
}): Promise<ResolveSignInResult> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const matchedPersona = DEMO_PERSONAS.find(
    (p) =>
      (params.uid && p.uid === params.uid) ||
      p.email.toLowerCase() === normalizedEmail,
  );

  // Look up by UID first, then case-insensitive email
  let existingRow: typeof users.$inferSelect | undefined;
  if (params.uid) {
    const byUid = await db.select().from(users).where(eq(users.uid, params.uid)).limit(1);
    existingRow = byUid[0];
  }
  if (!existingRow) {
    const byEmail = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);
    existingRow = byEmail[0];
  }

  const now = new Date();

  if (existingRow) {
    const status = normalizeUserStatus(existingRow.status);
    if (status === 'deactivated') {
      throw new AccountStatusError(
        'ACCOUNT_DEACTIVATED',
        'Your account has been deactivated by an administrator. Please contact your 1CH ATLAS Admin to restore access.',
        403,
      );
    }

    if (status === 'invited') {
      const boundUid =
        params.uid && existingRow.uid.startsWith('invite-') ? params.uid : existingRow.uid;
      const preAssignedRole = isValidRole(existingRow.role)
        ? existingRow.role
        : normalizeRole(existingRow.role, existingRow.department);
      const nextName =
        params.fullName?.trim() ||
        existingRow.fullName ||
        deriveDisplayNameFromEmail(normalizedEmail);

      const [activated] = await db
        .update(users)
        .set({
          uid: boundUid,
          email: normalizedEmail,
          fullName: nextName,
          role: preAssignedRole,
          department:
            existingRow.department && existingRow.department !== 'Unassigned'
              ? existingRow.department
              : params.department || 'Operations',
          jobTitle: params.jobTitle || existingRow.jobTitle,
          status: 'active',
          joinedAt: now,
          lastLoginAt: now,
          // Keep onboardingCompletedAt null so first-login welcome screen displays
          onboardingCompletedAt: null,
        })
        .where(eq(users.id, existingRow.id))
        .returning();

      await writeAuditLog({
        actorUid: activated.uid,
        actorName: activated.fullName,
        actorEmail: activated.email,
        action: 'user.invite_accepted',
        resourceType: 'user',
        resourceId: String(activated.id),
        details: { role: activated.role, department: activated.department },
      });

      return { user: activated, transition: 'invite_activated' };
    }

    if (status === 'pending') {
      const [stillPending] = await db
        .update(users)
        .set({
          fullName: params.fullName?.trim() || existingRow.fullName,
          department:
            existingRow.department && existingRow.department !== 'Unassigned'
              ? existingRow.department
              : params.department || 'Unassigned',
          lastLoginAt: now,
        })
        .where(eq(users.id, existingRow.id))
        .returning();
      return { user: stillPending, transition: 'pending_approval' };
    }

    // Active user
    const shouldBeAdmin = normalizedEmail === OWNER_ADMIN_EMAIL;
    const resolvedRole = shouldBeAdmin
      ? 'admin'
      : isValidRole(existingRow.role)
        ? existingRow.role
        : matchedPersona
          ? matchedPersona.role
          : normalizeRole(existingRow.role, existingRow.department);

    const [updated] = await db
      .update(users)
      .set({
        email: normalizedEmail,
        fullName: params.fullName?.trim() || existingRow.fullName,
        role: resolvedRole,
        joinedAt: existingRow.joinedAt ?? existingRow.createdAt ?? now,
        lastLoginAt: now,
      })
      .where(eq(users.id, existingRow.id))
      .returning();

    return { user: updated, transition: 'active' };
  }

  // User does not exist yet
  const totalUsers = await db.select({ id: users.id }).from(users);
  const isBootstrapAdmin = normalizedEmail === OWNER_ADMIN_EMAIL || totalUsers.length === 0;

  if (isBootstrapAdmin || matchedPersona) {
    const defaultRole = isBootstrapAdmin ? 'admin' : matchedPersona!.role;
    const uid =
      params.uid || matchedPersona?.uid || `user-${crypto.randomBytes(6).toString('hex')}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName:
          params.fullName?.trim() ||
          matchedPersona?.fullName ||
          deriveDisplayNameFromEmail(normalizedEmail),
        role: defaultRole,
        department:
          matchedPersona?.department ||
          params.department ||
          (defaultRole === 'admin' ? 'Operations' : 'Sales'),
        country: matchedPersona?.country || 'Singapore',
        jobTitle:
          matchedPersona?.jobTitle ||
          params.jobTitle ||
          (defaultRole === 'admin' ? 'Workspace Administrator' : 'Enterprise Member'),
        managerUid: '',
        location: 'Singapore HQ',
        status: 'active',
        joinedAt: now,
        lastLoginAt: now,
        onboardingCompletedAt: matchedPersona ? now : null,
      })
      .returning();
    return { user: created, transition: 'active' };
  }

  // Uninvited user signing in -> Pending / No Role Assigned
  const pendingUid = params.uid || `pending-${crypto.randomBytes(8).toString('hex')}`;
  const displayName = params.fullName?.trim() || deriveDisplayNameFromEmail(normalizedEmail);
  const [pendingUser] = await db
    .insert(users)
    .values({
      uid: pendingUid,
      email: normalizedEmail,
      fullName: displayName,
      role: 'pending',
      department: params.department || 'Unassigned',
      country: 'Global',
      jobTitle: params.jobTitle || 'Pending Approval',
      managerUid: '',
      location: 'Pending Assignment',
      status: 'pending',
      joinedAt: null,
      lastLoginAt: now,
      onboardingCompletedAt: null,
    })
    .returning();

  await writeAuditLog({
    actorUid: pendingUser.uid,
    actorName: pendingUser.fullName,
    actorEmail: pendingUser.email,
    action: 'user.pending_signup',
    resourceType: 'user',
    resourceId: String(pendingUser.id),
    details: { email: pendingUser.email, status: 'pending' },
  });

  return { user: pendingUser, transition: 'created_pending' };
}

/**
 * Loads the current authenticated user from PostgreSQL.
 * Strictly preserves DB-assigned role and status (never resets a deactivated or pending user to active).
 */
export async function getOrCreateUser(uid: string, email: string, name?: string) {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const row = existing[0];
      const status = normalizeUserStatus(row.status);
      if (status === 'deactivated') {
        throw new AccountStatusError(
          'ACCOUNT_DEACTIVATED',
          'Your account has been deactivated by an administrator.',
          403,
        );
      }
      if (status === 'pending' || isPendingRole(row.role)) {
        return row;
      }

      const shouldBeAdmin = normalizedEmail === OWNER_ADMIN_EMAIL;
      const resolvedRole = shouldBeAdmin
        ? 'admin'
        : isValidRole(row.role)
          ? row.role
          : normalizeRole(row.role, row.department);

      if (resolvedRole !== row.role) {
        const [updated] = await db
          .update(users)
          .set({ role: resolvedRole })
          .where(eq(users.id, row.id))
          .returning();
        return updated;
      }
      return row;
    }

    const result = await resolveUserSignIn({ uid, email: normalizedEmail, fullName: name });
    return result.user;
  } catch (error) {
    if (error instanceof AccountStatusError) throw error;
    console.error('Database user lookup failed:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}

export async function writeAuditLog(entry: {
  actorUid: string;
  actorName: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      actorUid: entry.actorUid,
      actorName: entry.actorName,
      actorEmail: entry.actorEmail,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      details: entry.details ?? {},
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}
