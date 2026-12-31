import crypto from 'crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { auditLogs, orgDirectory, orgSettings, users } from './schema.ts';
import { DEMO_PERSONAS } from '../lib/personaAuth.ts';
import { isPendingRole, isValidRole, normalizeRole } from '../utils/rbac.ts';
import { validateOrgDirectoryEntries } from '../utils/orgChart.ts';
import {
  DEFAULT_INVITE_EXPIRY_DAYS,
  ORG_TEAMS_SETTINGS_KEY,
  UNASSIGNED_TEAM,
  buildTeamOptions,
  isDuplicateTeamName,
  isEligibleReportingManager,
  isInviteExpired,
  normalizeDirectoryStatus,
  normalizeEmail,
  normalizeTeamName,
  planActiveUsersBackfill,
  type OrgTeamRecord,
  type TeamOptionSummary,
} from '../utils/peopleOnboarding.ts';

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
  readonly code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED' | 'INVITE_EXPIRED';
  readonly httpStatus: number;
  constructor(
    code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED' | 'INVITE_EXPIRED',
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
  orgPerson?: typeof orgDirectory.$inferSelect | null;
  transition: 'active' | 'invite_activated' | 'pending_approval' | 'created_pending';
  needsAdminOrgDetails?: boolean;
}

type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

async function generateUniqueOrgUid(tx: DbExecutor, fullName: string): Promise<string> {
  const slugBase =
    fullName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'member';
  const existingRows = await tx.select({ uid: orgDirectory.uid }).from(orgDirectory);
  const used = new Set(existingRows.map((r) => r.uid));
  let candidate = `org-${slugBase}`;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `org-${slugBase}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export async function findOrgDirectoryPersonByEmailOrUserUid(
  tx: DbExecutor,
  params: { email?: string | null; userUid?: string | null; orgUid?: string | null },
): Promise<typeof orgDirectory.$inferSelect | null> {
  if (params.orgUid) {
    const byOrgUid = await tx
      .select()
      .from(orgDirectory)
      .where(eq(orgDirectory.uid, params.orgUid))
      .limit(1);
    if (byOrgUid[0]) return byOrgUid[0];
  }
  if (params.userUid) {
    const byUserUid = await tx
      .select()
      .from(orgDirectory)
      .where(eq(orgDirectory.userUid, params.userUid))
      .limit(1);
    if (byUserUid[0]) return byUserUid[0];
  }
  const email = normalizeEmail(params.email);
  if (email) {
    const byEmail = await tx
      .select()
      .from(orgDirectory)
      .where(sql`lower(trim(${orgDirectory.email})) = ${email}`)
      .limit(1);
    if (byEmail[0]) return byEmail[0];
  }
  return null;
}

/**
 * Reconciles expired invites so their invite-created directory entries are removed
 * from the Organization view while pre-existing directory entries remain intact.
 */
export async function reconcileExpiredInvites(now: Date = new Date()): Promise<number> {
  const invitedUsers = await db.select().from(users).where(eq(users.status, 'invited'));
  let processed = 0;

  for (const invited of invitedUsers) {
    if (!isInviteExpired(invited, now)) continue;
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ status: 'deactivated' })
        .where(eq(users.id, invited.id));

      const matchedOrg = await findOrgDirectoryPersonByEmailOrUserUid(tx, {
        email: invited.email,
        userUid: invited.uid,
      });

      if (matchedOrg) {
        if (matchedOrg.createdByInvite) {
          await tx.delete(orgDirectory).where(eq(orgDirectory.id, matchedOrg.id));
        } else {
          await tx
            .update(orgDirectory)
            .set({
              status: 'active',
              userUid: '',
              updatedAt: now,
            })
            .where(eq(orgDirectory.id, matchedOrg.id));
        }
      }
    });

    await writeAuditLog({
      actorUid: 'system',
      actorName: 'ATLAS System',
      actorEmail: 'system@1cloudhub.com',
      action: 'user.invite_expired',
      resourceType: 'user',
      resourceId: String(invited.id),
      details: {
        email: invited.email,
        oldValue: { status: 'invited', department: invited.department, managerUid: invited.managerUid },
        newValue: { status: 'deactivated' },
      },
    });
    processed += 1;
  }

  return processed;
}

/**
 * Loads active/invited org directory entries for People & Organization views
 * (hiding deactivated entries while retaining their rows in PostgreSQL).
 */
export async function loadVisibleOrgDirectory(): Promise<
  Array<
    Omit<typeof orgDirectory.$inferSelect, 'createdAt' | 'updatedAt'>
  >
> {
  await reconcileExpiredInvites().catch((err) => {
    console.warn('Expired invite reconciliation skipped:', err);
  });
  const rows = await db.select().from(orgDirectory).orderBy(orgDirectory.fullName);
  return validateOrgDirectoryEntries(
    rows.map((r) => ({
      id: r.id,
      uid: r.uid,
      fullName: r.fullName,
      jobTitle: r.jobTitle,
      department: r.department,
      email: r.email,
      verified: r.verified,
      managerUid: r.managerUid,
      country: r.country,
      location: r.location,
      role: r.role,
      status: r.status,
      userUid: r.userUid,
      createdByInvite: r.createdByInvite,
      photoUrl: r.photoUrl,
    })),
    { throwOnViolation: false, excludeDeactivated: true },
  );
}

/**
 * Loads Admin-created custom teams stored in org_settings['org_teams_v1'].
 */
export async function loadCustomOrgTeams(): Promise<OrgTeamRecord[]> {
  const rows = await db
    .select()
    .from(orgSettings)
    .where(eq(orgSettings.key, ORG_TEAMS_SETTINGS_KEY))
    .limit(1);
  const value = rows[0]?.value as { teams?: unknown } | undefined;
  if (!value || !Array.isArray(value.teams)) return [];
  return value.teams
    .filter((t): t is OrgTeamRecord => Boolean(t && typeof t === 'object' && typeof (t as OrgTeamRecord).name === 'string'))
    .map((t) => ({
      name: normalizeTeamName(t.name),
      leadUid: typeof t.leadUid === 'string' ? t.leadUid.trim() : undefined,
      createdByUid: typeof t.createdByUid === 'string' ? t.createdByUid : undefined,
      createdAt: typeof t.createdAt === 'string' ? t.createdAt : undefined,
    }))
    .filter((t) => Boolean(t.name));
}

export async function listOrgTeams(): Promise<{
  teams: TeamOptionSummary[];
  customTeams: OrgTeamRecord[];
}> {
  const [allOrg, customTeams] = await Promise.all([
    db.select().from(orgDirectory).orderBy(orgDirectory.fullName),
    loadCustomOrgTeams(),
  ]);
  return {
    teams: buildTeamOptions(allOrg, customTeams),
    customTeams,
  };
}

export async function createCustomOrgTeam(params: {
  name: string;
  leadUid?: string;
  actor: { uid: string; fullName: string; email: string };
}): Promise<
  | { ok: true; team: OrgTeamRecord; teams: TeamOptionSummary[] }
  | { ok: false; status: number; error: string }
> {
  const cleanName = normalizeTeamName(params.name);
  if (!cleanName || cleanName.length < 2 || cleanName.length > 80) {
    return { ok: false, status: 400, error: 'Team name must be between 2 and 80 characters.' };
  }
  if (cleanName.toLowerCase() === UNASSIGNED_TEAM.toLowerCase()) {
    return { ok: false, status: 400, error: '"Unassigned" is reserved for people without a team.' };
  }

  const [allOrg, customTeams] = await Promise.all([
    db.select().from(orgDirectory),
    loadCustomOrgTeams(),
  ]);

  const existingNames = [
    ...allOrg
      .filter((p) => normalizeDirectoryStatus(p.status) !== 'deactivated')
      .map((p) => p.department),
    ...customTeams.map((t) => t.name),
  ];

  if (isDuplicateTeamName(cleanName, existingNames)) {
    return {
      ok: false,
      status: 409,
      error: `A team named "${cleanName}" already exists (names differing only by case or spacing are blocked).`,
    };
  }

  const newTeam: OrgTeamRecord = {
    name: cleanName,
    leadUid: params.leadUid?.trim() || undefined,
    createdByUid: params.actor.uid,
    createdAt: new Date().toISOString(),
  };
  const nextCustomTeams = [...customTeams, newTeam];

  await db
    .insert(orgSettings)
    .values({
      key: ORG_TEAMS_SETTINGS_KEY,
      value: { teams: nextCustomTeams },
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: orgSettings.key,
      set: {
        value: { teams: nextCustomTeams },
        updatedAt: new Date(),
      },
    });

  await writeAuditLog({
    actorUid: params.actor.uid,
    actorName: params.actor.fullName,
    actorEmail: params.actor.email,
    action: 'org_team.created',
    resourceType: 'org_team',
    resourceId: cleanName,
    details: {
      oldValue: null,
      newValue: { team: cleanName, leadUid: newTeam.leadUid || '' },
    },
  });

  return {
    ok: true,
    team: newTeam,
    teams: buildTeamOptions(allOrg, nextCustomTeams),
  };
}

/**
 * Atomically creates an invited user AND creates/links their `org_directory` entry
 * in a single PostgreSQL transaction. If either fails, neither is saved.
 */
export async function createInvitedUserWithDirectory(params: {
  email: string;
  fullName: string;
  jobTitle: string;
  role: string;
  team: string;
  managerUid: string;
  country: string;
  actor: { uid: string; fullName: string; email: string };
  inviteExpiryDays?: number;
}): Promise<{
  user: typeof users.$inferSelect;
  orgPerson: typeof orgDirectory.$inferSelect;
  linkedExistingDirectoryEntry: boolean;
}> {
  const email = normalizeEmail(params.email);
  const fullName = params.fullName.trim() || deriveDisplayNameFromEmail(email);
  const jobTitle = params.jobTitle.trim() || 'Team Member';
  const team = normalizeTeamName(params.team);
  const managerUid = params.managerUid.trim();
  const country = params.country.trim() || 'Singapore';
  const location = country === 'Global' ? 'Global' : `${country} Office`;
  const now = new Date();
  const inviteExpiresAt = new Date(
    now.getTime() + (params.inviteExpiryDays ?? DEFAULT_INVITE_EXPIRY_DAYS) * 24 * 60 * 60 * 1000,
  );
  const inviteUid = `invite-${crypto.randomBytes(8).toString('hex')}`;

  return db.transaction(async (tx) => {
    const [createdUser] = await tx
      .insert(users)
      .values({
        uid: inviteUid,
        email,
        fullName,
        role: params.role,
        department: team,
        country,
        jobTitle,
        managerUid,
        location,
        status: 'invited',
        invitedByUid: params.actor.uid,
        invitedByName: params.actor.fullName,
        invitedAt: now,
        inviteExpiresAt,
        joinedAt: null,
        lastLoginAt: null,
        onboardingCompletedAt: null,
      })
      .returning();

    // Match by lowercase, trimmed email so we never create a duplicate directory person
    const existingOrg = await findOrgDirectoryPersonByEmailOrUserUid(tx, { email });

    if (existingOrg) {
      const [updatedOrg] = await tx
        .update(orgDirectory)
        .set({
          fullName,
          jobTitle,
          department: team,
          email,
          managerUid,
          country: existingOrg.country || country,
          location: existingOrg.location || location,
          role: params.role,
          status: 'invited',
          userUid: createdUser.uid,
          verified: true,
          // Preserve createdByInvite (false for pre-existing directory entries!)
          createdByInvite: existingOrg.createdByInvite,
          updatedAt: now,
        })
        .where(eq(orgDirectory.id, existingOrg.id))
        .returning();

      return {
        user: createdUser,
        orgPerson: updatedOrg,
        linkedExistingDirectoryEntry: true,
      };
    }

    const orgUid = await generateUniqueOrgUid(tx, fullName);
    const [createdOrg] = await tx
      .insert(orgDirectory)
      .values({
        uid: orgUid,
        fullName,
        jobTitle,
        department: team,
        email,
        verified: true,
        managerUid,
        country,
        location,
        role: params.role,
        status: 'invited',
        userUid: createdUser.uid,
        createdByInvite: true,
        photoUrl: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return {
      user: createdUser,
      orgPerson: createdOrg,
      linkedExistingDirectoryEntry: false,
    };
  });
}

/**
 * Repeatable, additive-only backfill that adds active users missing from `org_directory`
 * without overwriting any existing values or deleting any rows.
 */
export async function runActiveUsersDirectoryBackfill(): Promise<{
  insertedCount: number;
  linkedCount: number;
  skippedCount: number;
}> {
  const [allUsers, allOrg] = await Promise.all([
    db.select().from(users),
    db.select().from(orgDirectory),
  ]);

  const plan = planActiveUsersBackfill(allUsers, allOrg);
  let insertedCount = 0;
  let linkedCount = 0;
  const now = new Date();

  for (const link of plan.toLinkUserUid) {
    await db
      .update(orgDirectory)
      .set({ userUid: link.userUid, updatedAt: now })
      .where(eq(orgDirectory.uid, link.orgUid));
    linkedCount += 1;
  }

  for (const row of plan.toInsert) {
    const inserted = await db
      .insert(orgDirectory)
      .values({
        ...row,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: orgDirectory.uid })
      .returning({ id: orgDirectory.id });
    if (inserted.length > 0) insertedCount += 1;
  }

  return {
    insertedCount,
    linkedCount,
    skippedCount: plan.skippedCount,
  };
}

/**
 * Unified sign-in & onboarding resolution engine.
 * Used by Phase 2 onboarding sign-in and Phase 3 Microsoft Entra ID login:
 * 1. Deactivated/inactive accounts are immediately rejected.
 * 2. Invited emails automatically activate with their pre-assigned role, and their
 *    `org_directory` entry flips from `invited` to `active` (removing the "Invited" badge).
 * 3. Uninvited Microsoft sign-ins are added/linked in `org_directory` using Microsoft
 *    department and manager if available, or placed in "Unassigned" with Admin notification flag.
 */
export async function resolveUserSignIn(params: {
  uid?: string;
  email: string;
  fullName?: string;
  department?: string;
  jobTitle?: string;
  managerEmail?: string;
  officeLocation?: string;
}): Promise<ResolveSignInResult> {
  const normalizedEmail = normalizeEmail(params.email);
  const matchedPersona = DEMO_PERSONAS.find(
    (p) =>
      (params.uid && p.uid === params.uid) ||
      p.email.toLowerCase() === normalizedEmail,
  );

  // Look up by UID first, then case-insensitive trimmed email
  let existingRow: typeof users.$inferSelect | undefined;
  if (params.uid) {
    const byUid = await db.select().from(users).where(eq(users.uid, params.uid)).limit(1);
    existingRow = byUid[0];
  }
  if (!existingRow) {
    const byEmail = await db
      .select()
      .from(users)
      .where(sql`lower(trim(${users.email})) = ${normalizedEmail}`)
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
      if (isInviteExpired(existingRow, now)) {
        await reconcileExpiredInvites(now);
        throw new AccountStatusError(
          'INVITE_EXPIRED',
          'Your workspace invitation has expired. Please ask an administrator to send a new invitation.',
          403,
        );
      }

      const boundUid =
        params.uid && existingRow.uid.startsWith('invite-') ? params.uid : existingRow.uid;
      const preAssignedRole = isValidRole(existingRow.role)
        ? existingRow.role
        : normalizeRole(existingRow.role, existingRow.department);
      const nextName =
        params.fullName?.trim() ||
        existingRow.fullName ||
        deriveDisplayNameFromEmail(normalizedEmail);
      const resolvedDepartment =
        existingRow.department && existingRow.department !== UNASSIGNED_TEAM
          ? existingRow.department
          : normalizeTeamName(params.department) || UNASSIGNED_TEAM;
      const resolvedJobTitle = existingRow.jobTitle || params.jobTitle?.trim() || 'Team Member';

      const { activated, syncedOrg } = await db.transaction(async (tx) => {
        const [updatedUser] = await tx
          .update(users)
          .set({
            uid: boundUid,
            email: normalizedEmail,
            fullName: nextName,
            role: preAssignedRole,
            department: resolvedDepartment,
            jobTitle: resolvedJobTitle,
            status: 'active',
            joinedAt: now,
            lastLoginAt: now,
            // Keep onboardingCompletedAt null so first-login welcome screen displays
            onboardingCompletedAt: null,
          })
          .where(eq(users.id, existingRow.id))
          .returning();

        const matchedOrg = await findOrgDirectoryPersonByEmailOrUserUid(tx, {
          email: normalizedEmail,
          userUid: existingRow.uid,
        });

        let nextOrg: typeof orgDirectory.$inferSelect;
        if (matchedOrg) {
          const [updatedOrg] = await tx
            .update(orgDirectory)
            .set({
              status: 'active',
              userUid: boundUid,
              verified: true,
              fullName: matchedOrg.fullName || nextName,
              jobTitle: matchedOrg.jobTitle || resolvedJobTitle,
              updatedAt: now,
            })
            .where(eq(orgDirectory.id, matchedOrg.id))
            .returning();
          nextOrg = updatedOrg;
        } else {
          const orgUid = await generateUniqueOrgUid(tx, nextName);
          const [insertedOrg] = await tx
            .insert(orgDirectory)
            .values({
              uid: orgUid,
              fullName: nextName,
              jobTitle: resolvedJobTitle,
              department: resolvedDepartment,
              email: normalizedEmail,
              verified: true,
              managerUid: existingRow.managerUid || '',
              country: existingRow.country || 'Global',
              location: existingRow.location || '1CloudHub',
              role: preAssignedRole,
              status: 'active',
              userUid: boundUid,
              createdByInvite: false,
              photoUrl: null,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          nextOrg = insertedOrg;
        }

        return { activated: updatedUser, syncedOrg: nextOrg };
      });

      await writeAuditLog({
        actorUid: activated.uid,
        actorName: activated.fullName,
        actorEmail: activated.email,
        action: 'user.invite_accepted',
        resourceType: 'user',
        resourceId: String(activated.id),
        details: {
          oldValue: { status: 'invited' },
          newValue: {
            status: 'active',
            role: activated.role,
            department: activated.department,
            managerUid: syncedOrg.managerUid,
          },
        },
      });

      return { user: activated, orgPerson: syncedOrg, transition: 'invite_activated' };
    }

    if (status === 'pending') {
      const [stillPending] = await db
        .update(users)
        .set({
          fullName: params.fullName?.trim() || existingRow.fullName,
          department:
            existingRow.department && existingRow.department !== UNASSIGNED_TEAM
              ? existingRow.department
              : normalizeTeamName(params.department) || UNASSIGNED_TEAM,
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

    // Ensure directory link exists if already in org_directory
    const existingOrg = await findOrgDirectoryPersonByEmailOrUserUid(db, {
      email: normalizedEmail,
      userUid: updated.uid,
    });
    if (existingOrg && (!existingOrg.userUid || normalizeDirectoryStatus(existingOrg.status) === 'invited')) {
      await db
        .update(orgDirectory)
        .set({
          userUid: updated.uid,
          status: normalizeDirectoryStatus(existingOrg.status) === 'invited' ? 'active' : existingOrg.status,
          updatedAt: now,
        })
        .where(eq(orgDirectory.id, existingOrg.id));
    }

    return { user: updated, orgPerson: existingOrg, transition: 'active' };
  }

  // User does not exist yet
  const totalUsers = await db.select({ id: users.id }).from(users);
  const isBootstrapAdmin = normalizedEmail === OWNER_ADMIN_EMAIL || totalUsers.length === 0;

  // Try matching Microsoft Graph manager email to an active org_directory person
  let resolvedManagerUid = '';
  const msManagerEmail = normalizeEmail(params.managerEmail);
  if (msManagerEmail) {
    const matchedManager = await findOrgDirectoryPersonByEmailOrUserUid(db, {
      email: msManagerEmail,
    });
    if (matchedManager && isEligibleReportingManager(matchedManager)) {
      resolvedManagerUid = matchedManager.uid;
    }
  }

  if (isBootstrapAdmin || matchedPersona) {
    const defaultRole = isBootstrapAdmin ? 'admin' : matchedPersona!.role;
    const uid =
      params.uid || matchedPersona?.uid || `user-${crypto.randomBytes(6).toString('hex')}`;
    const fullName =
      params.fullName?.trim() ||
      matchedPersona?.fullName ||
      deriveDisplayNameFromEmail(normalizedEmail);
    const department =
      matchedPersona?.department ||
      normalizeTeamName(params.department) ||
      (defaultRole === 'admin' ? 'Operations' : 'Sales');
    const jobTitle =
      matchedPersona?.jobTitle ||
      params.jobTitle?.trim() ||
      (defaultRole === 'admin' ? 'Workspace Administrator' : 'Enterprise Member');

    const { created, orgPerson } = await db.transaction(async (tx) => {
      const [createdUser] = await tx
        .insert(users)
        .values({
          uid,
          email: normalizedEmail,
          fullName,
          role: defaultRole,
          department,
          country: matchedPersona?.country || 'Singapore',
          jobTitle,
          managerUid: resolvedManagerUid,
          location: params.officeLocation?.trim() || 'Singapore HQ',
          status: 'active',
          joinedAt: now,
          lastLoginAt: now,
          onboardingCompletedAt: matchedPersona ? now : null,
        })
        .returning();

      let syncedOrg = await findOrgDirectoryPersonByEmailOrUserUid(tx, {
        email: normalizedEmail,
        userUid: uid,
      });

      if (syncedOrg) {
        const [linked] = await tx
          .update(orgDirectory)
          .set({ userUid: uid, status: 'active', updatedAt: now })
          .where(eq(orgDirectory.id, syncedOrg.id))
          .returning();
        syncedOrg = linked;
      } else if (uid !== 'demo-test-admin') {
        const orgUid = await generateUniqueOrgUid(tx, fullName);
        const [insertedOrg] = await tx
          .insert(orgDirectory)
          .values({
            uid: orgUid,
            fullName,
            jobTitle,
            department: resolvedManagerUid ? department : UNASSIGNED_TEAM,
            email: normalizedEmail,
            verified: true,
            managerUid: resolvedManagerUid,
            country: matchedPersona?.country || 'Singapore',
            location: params.officeLocation?.trim() || 'Singapore HQ',
            role: defaultRole,
            status: 'active',
            userUid: uid,
            createdByInvite: false,
            photoUrl: null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        syncedOrg = insertedOrg;
      }

      return { created: createdUser, orgPerson: syncedOrg };
    });

    return {
      user: created,
      orgPerson,
      transition: 'active',
      needsAdminOrgDetails: Boolean(orgPerson && orgPerson.department === UNASSIGNED_TEAM),
    };
  }

  // Uninvited user signing in (e.g. first-time Microsoft SSO) -> Pending / No Role Assigned
  // Also add/link them in org_directory using Microsoft department & manager if available,
  // or place them in "Unassigned" and flag Admins to complete their details.
  const pendingUid = params.uid || `pending-${crypto.randomBytes(8).toString('hex')}`;
  const displayName = params.fullName?.trim() || deriveDisplayNameFromEmail(normalizedEmail);
  const msDepartment = normalizeTeamName(params.department);
  const hasCompleteMsOrg = Boolean(msDepartment && msDepartment !== UNASSIGNED_TEAM && resolvedManagerUid);
  const assignedTeam = hasCompleteMsOrg ? msDepartment : UNASSIGNED_TEAM;
  const assignedJobTitle = params.jobTitle?.trim() || 'Pending Approval';

  const { pendingUser, syncedOrg, needsAdminOrgDetails } = await db.transaction(async (tx) => {
    const existingOrg = await findOrgDirectoryPersonByEmailOrUserUid(tx, {
      email: normalizedEmail,
    });

    const finalTeam =
      existingOrg && existingOrg.department && existingOrg.department !== UNASSIGNED_TEAM
        ? existingOrg.department
        : assignedTeam;
    const finalManagerUid = existingOrg?.managerUid || resolvedManagerUid;

    const [createdPending] = await tx
      .insert(users)
      .values({
        uid: pendingUid,
        email: normalizedEmail,
        fullName: displayName,
        role: 'pending',
        department: finalTeam,
        country: existingOrg?.country || 'Global',
        jobTitle: existingOrg?.jobTitle || assignedJobTitle,
        managerUid: finalManagerUid,
        location: params.officeLocation?.trim() || existingOrg?.location || 'Pending Assignment',
        status: 'pending',
        joinedAt: null,
        lastLoginAt: now,
        onboardingCompletedAt: null,
      })
      .returning();

    let orgEntry: typeof orgDirectory.$inferSelect;
    let needsDetails = false;

    if (existingOrg) {
      const [updatedOrg] = await tx
        .update(orgDirectory)
        .set({
          userUid: createdPending.uid,
          status: normalizeDirectoryStatus(existingOrg.status) === 'deactivated' ? 'active' : existingOrg.status,
          verified: true,
          updatedAt: now,
        })
        .where(eq(orgDirectory.id, existingOrg.id))
        .returning();
      orgEntry = updatedOrg;
      needsDetails =
        updatedOrg.department === UNASSIGNED_TEAM || (!updatedOrg.managerUid && updatedOrg.department === UNASSIGNED_TEAM);
    } else {
      const orgUid = await generateUniqueOrgUid(tx, displayName);
      const [insertedOrg] = await tx
        .insert(orgDirectory)
        .values({
          uid: orgUid,
          fullName: displayName,
          jobTitle: params.jobTitle?.trim() || 'Team Member',
          department: finalTeam,
          email: normalizedEmail,
          verified: true,
          managerUid: finalManagerUid,
          country: 'Global',
          location: params.officeLocation?.trim() || '1CloudHub',
          role: 'delivery',
          status: 'active',
          userUid: createdPending.uid,
          createdByInvite: false,
          photoUrl: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      orgEntry = insertedOrg;
      needsDetails = !hasCompleteMsOrg;
    }

    return {
      pendingUser: createdPending,
      syncedOrg: orgEntry,
      needsAdminOrgDetails: needsDetails,
    };
  });

  await writeAuditLog({
    actorUid: pendingUser.uid,
    actorName: pendingUser.fullName,
    actorEmail: pendingUser.email,
    action: 'user.pending_signup',
    resourceType: 'user',
    resourceId: String(pendingUser.id),
    details: {
      email: pendingUser.email,
      oldValue: null,
      newValue: {
        status: 'pending',
        department: syncedOrg.department,
        managerUid: syncedOrg.managerUid,
        needsAdminOrgDetails,
      },
    },
  });

  return {
    user: pendingUser,
    orgPerson: syncedOrg,
    transition: 'created_pending',
    needsAdminOrgDetails,
  };
}

/**
 * Loads the current authenticated user from PostgreSQL.
 * Strictly preserves DB-assigned role and status (never resets a deactivated or pending user to active).
 */
export async function getOrCreateUser(uid: string, email: string, name?: string) {
  try {
    const normalizedEmail = normalizeEmail(email);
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
