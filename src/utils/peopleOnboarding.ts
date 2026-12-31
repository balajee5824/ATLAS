/**
 * Shared validation, team management, bulk-invite parsing, and backfill planning
 * for automatically onboarding users into the People / Organization directory.
 */

import { isExcludedServiceAccount, type OrgPersonRecord } from './orgChart.ts';
import { hasPermission, isValidEmailAddress } from './rbac.ts';

export const ORG_TEAMS_SETTINGS_KEY = 'org_teams_v1';
export const UNASSIGNED_TEAM = 'Unassigned';
export const DEFAULT_INVITE_EXPIRY_DAYS = 30;

export type DirectoryPersonStatus = 'active' | 'invited' | 'deactivated';

export interface OrgTeamRecord {
  name: string;
  leadUid?: string;
  createdByUid?: string;
  createdAt?: string;
}

export interface TeamOptionSummary {
  name: string;
  memberCount: number;
  leadUid: string | null;
  leadName: string | null;
}

export interface OrgDirectoryPersonLike {
  uid: string;
  fullName: string;
  jobTitle?: string | null;
  department?: string | null;
  email: string;
  managerUid?: string | null;
  role?: string | null;
  status?: string | null;
  userUid?: string | null;
  createdByInvite?: boolean | null;
}

export interface ManagerValidationParams {
  actorRole: string;
  targetUid?: string | null;
  targetEmail?: string | null;
  team: string;
  managerUid?: string | null;
  isTopOfOrg?: boolean;
  orgPeople: OrgDirectoryPersonLike[];
  allowUnassigned?: boolean;
}

export type ManagerValidationResult =
  | {
      ok: true;
      normalizedTeam: string;
      normalizedManagerUid: string;
      manager: OrgDirectoryPersonLike | null;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    };

export interface BulkInviteStructuredRow {
  rowNumber: number;
  email: string;
  fullName: string;
  jobTitle: string;
  team: string;
  managerEmail: string;
  isTopOfOrg: boolean;
}

export interface BulkInviteRowError {
  rowNumber: number;
  email?: string;
  raw: string;
  error: string;
}

export interface BulkInviteStructuredResult {
  rows: BulkInviteStructuredRow[];
  errors: BulkInviteRowError[];
  duplicateCount: number;
}

export interface BackfillUserLike {
  uid: string;
  email: string;
  fullName: string;
  jobTitle?: string | null;
  department?: string | null;
  managerUid?: string | null;
  country?: string | null;
  location?: string | null;
  role?: string | null;
  status?: string | null;
}

export interface BackfillPlan {
  toInsert: Array<{
    uid: string;
    userUid: string;
    fullName: string;
    jobTitle: string;
    department: string;
    email: string;
    verified: boolean;
    managerUid: string;
    country: string;
    location: string;
    role: string;
    status: 'active';
    createdByInvite: false;
    photoUrl: null;
  }>;
  toLinkUserUid: Array<{
    orgUid: string;
    userUid: string;
  }>;
  skippedCount: number;
}

export function normalizeEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

export function normalizeTeamName(name?: string | null): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function teamComparisonKey(name?: string | null): string {
  return normalizeTeamName(name).toLowerCase();
}

export function isDuplicateTeamName(candidate: string, existingTeamNames: string[]): boolean {
  const key = teamComparisonKey(candidate);
  if (!key) return false;
  return existingTeamNames.some((existing) => teamComparisonKey(existing) === key);
}

export function normalizeDirectoryStatus(status?: string | null): DirectoryPersonStatus {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'deactivated' || s === 'inactive') return 'deactivated';
  if (s === 'invited') return 'invited';
  return 'active';
}

export function isInviteExpired(
  user: { status?: string | null; inviteExpiresAt?: Date | string | null },
  now: Date = new Date(),
): boolean {
  if (String(user.status || '').trim().toLowerCase() !== 'invited') return false;
  if (!user.inviteExpiresAt) return false;
  const expiryTime =
    user.inviteExpiresAt instanceof Date
      ? user.inviteExpiresAt.getTime()
      : Date.parse(String(user.inviteExpiresAt));
  if (Number.isNaN(expiryTime)) return false;
  return expiryTime <= now.getTime();
}

/**
 * Only active, human directory entries can be assigned as a reporting manager.
 * Excludes deactivated accounts, pending/invited entries, and service/PAM accounts.
 */
export function isEligibleReportingManager(person: OrgDirectoryPersonLike): boolean {
  if (!person || !person.uid) return false;
  if (normalizeDirectoryStatus(person.status) !== 'active') return false;
  if (isExcludedServiceAccount({ fullName: person.fullName, jobTitle: person.jobTitle })) {
    return false;
  }
  return true;
}

const LEAD_TITLE_PATTERN =
  /\b(ceo|cto|cfo|coo|cro|chief|evp|svp|vp|vice president|director|head|lead|manager|founder|partner)\b/i;

function scoreLeadCandidate(
  candidate: OrgDirectoryPersonLike,
  teamKey: string,
  allActiveByUid: Map<string, OrgDirectoryPersonLike>,
  directReportsInTeamCount: Map<string, number>,
): number {
  let score = 0;
  const reportsInTeam = directReportsInTeamCount.get(candidate.uid) ?? 0;
  score += reportsInTeam * 100;

  const manager = candidate.managerUid ? allActiveByUid.get(candidate.managerUid) : undefined;
  const managerInSameTeam = manager ? teamComparisonKey(manager.department) === teamKey : false;
  if (!managerInSameTeam) {
    score += 50;
  }

  const title = String(candidate.jobTitle || '');
  if (/\b(head|vp|evp|svp|director|chief|ceo|cto|cfo|coo|cro)\b/i.test(title)) {
    score += 40;
  } else if (LEAD_TITLE_PATTERN.test(title)) {
    score += 25;
  }
  return score;
}

/**
 * Suggests a team's lead (if one exists) as the default reporting manager when a team is chosen.
 */
export function suggestTeamLead<T extends OrgDirectoryPersonLike>(
  teamName: string,
  orgPeople: T[],
  customTeams: OrgTeamRecord[] = [],
): T | null {
  const key = teamComparisonKey(teamName);
  if (!key || key === teamComparisonKey(UNASSIGNED_TEAM)) return null;

  const eligiblePeople = orgPeople.filter((p) => isEligibleReportingManager(p));
  const eligibleByUid = new Map(eligiblePeople.map((p) => [p.uid, p]));

  // 1. Explicit team lead saved in org_teams_v1
  const explicitTeam = customTeams.find((t) => teamComparisonKey(t.name) === key);
  if (explicitTeam?.leadUid) {
    const explicitLead = eligibleByUid.get(explicitTeam.leadUid);
    if (explicitLead) return explicitLead;
  }

  // 2. Members in that team
  const teamMembers = eligiblePeople.filter((p) => teamComparisonKey(p.department) === key);
  if (teamMembers.length === 0) return null;

  const directReportsInTeamCount = new Map<string, number>();
  for (const m of teamMembers) {
    if (m.managerUid && eligibleByUid.has(m.managerUid)) {
      directReportsInTeamCount.set(
        m.managerUid,
        (directReportsInTeamCount.get(m.managerUid) ?? 0) + 1,
      );
    }
  }

  // Check if all team members report to a single active manager (even if manager's own department differs, e.g., Executive)
  const externalManagerCounts = new Map<string, number>();
  for (const m of teamMembers) {
    if (m.managerUid) {
      const mgr = eligibleByUid.get(m.managerUid);
      if (mgr && teamComparisonKey(mgr.department) !== key) {
        externalManagerCounts.set(mgr.uid, (externalManagerCounts.get(mgr.uid) ?? 0) + 1);
      }
    }
  }

  const rankedMembers = [...teamMembers].sort((a, b) => {
    const diff =
      scoreLeadCandidate(b, key, eligibleByUid, directReportsInTeamCount) -
      scoreLeadCandidate(a, key, eligibleByUid, directReportsInTeamCount);
    if (diff !== 0) return diff;
    return a.fullName.localeCompare(b.fullName);
  });

  const topMember = rankedMembers[0];
  const topReports = directReportsInTeamCount.get(topMember.uid) ?? 0;
  const topHasLeadTitle = LEAD_TITLE_PATTERN.test(String(topMember.jobTitle || ''));

  if (topReports > 0 || topHasLeadTitle) {
    return topMember;
  }

  // Fallback: if no team member has a lead title or reports, see if a shared manager oversees the team
  let bestExternalUid = '';
  let bestExternalCount = 0;
  for (const [uid, count] of externalManagerCounts.entries()) {
    if (count > bestExternalCount) {
      bestExternalUid = uid;
      bestExternalCount = count;
    }
  }
  if (bestExternalUid && bestExternalCount >= Math.max(2, Math.ceil(teamMembers.length / 2))) {
    return eligibleByUid.get(bestExternalUid) ?? topMember;
  }

  return null;
}

export function buildTeamOptions(
  orgPeople: OrgDirectoryPersonLike[],
  customTeams: OrgTeamRecord[] = [],
): TeamOptionSummary[] {
  const byKey = new Map<string, { name: string; memberCount: number }>();

  const register = (rawName: string | null | undefined, incrementMember: boolean) => {
    const clean = normalizeTeamName(rawName);
    if (!clean || clean === '—' || teamComparisonKey(clean) === teamComparisonKey(UNASSIGNED_TEAM)) {
      return;
    }
    const key = teamComparisonKey(clean);
    const existing = byKey.get(key);
    if (existing) {
      if (incrementMember) existing.memberCount += 1;
    } else {
      byKey.set(key, { name: clean, memberCount: incrementMember ? 1 : 0 });
    }
  };

  for (const person of orgPeople) {
    if (normalizeDirectoryStatus(person.status) === 'deactivated') continue;
    if (isExcludedServiceAccount({ fullName: person.fullName, jobTitle: person.jobTitle })) {
      continue;
    }
    register(person.department, true);
  }

  for (const team of customTeams) {
    register(team.name, false);
  }

  return Array.from(byKey.values())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const lead = suggestTeamLead(entry.name, orgPeople, customTeams);
      return {
        name: entry.name,
        memberCount: entry.memberCount,
        leadUid: lead?.uid ?? null,
        leadName: lead?.fullName ?? null,
      };
    });
}

/**
 * Server- and client-usable validation for setting Team and Reporting Manager.
 * Enforces:
 * 1. Only roles with `manage_users` (Admins) may assign team/manager.
 * 2. Team is required (unless `allowUnassigned`).
 * 3. "No manager (top of organization)" is restricted to Admins only.
 * 4. Manager must exist, be active (not deactivated or invited), and not be a service account.
 * 5. No self-reporting and no direct or multi-hop circular reporting chains.
 */
export function validateTeamAndManagerAssignment(
  params: ManagerValidationParams,
): ManagerValidationResult {
  if (!hasPermission(params.actorRole, 'manage_users')) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'Only Admins are permitted to assign team and reporting manager.',
    };
  }

  const normalizedTeam = normalizeTeamName(params.team);
  if (!normalizedTeam) {
    if (!params.allowUnassigned) {
      return {
        ok: false,
        status: 400,
        code: 'TEAM_REQUIRED',
        error: 'Team is required.',
      };
    }
  }
  if (!params.allowUnassigned && teamComparisonKey(normalizedTeam) === teamComparisonKey(UNASSIGNED_TEAM)) {
    return {
      ok: false,
      status: 400,
      code: 'TEAM_REQUIRED',
      error: 'Please select or create a team rather than leaving the user Unassigned.',
    };
  }

  const rawManagerUid = String(params.managerUid || '').trim();
  const wantsTopOfOrg = Boolean(params.isTopOfOrg) || rawManagerUid === '';

  if (wantsTopOfOrg) {
    if (!params.isTopOfOrg && !params.allowUnassigned) {
      return {
        ok: false,
        status: 400,
        code: 'MANAGER_REQUIRED',
        error: 'Reporting manager is required (or choose "No manager (top of organization)").',
      };
    }
    if (String(params.actorRole || '').trim().toLowerCase() !== 'admin') {
      return {
        ok: false,
        status: 403,
        code: 'TOP_OF_ORG_ADMIN_ONLY',
        error: 'Only Admins can place someone at the top of the organization without a manager.',
      };
    }
    return {
      ok: true,
      normalizedTeam: normalizedTeam || UNASSIGNED_TEAM,
      normalizedManagerUid: '',
      manager: null,
    };
  }

  const byUid = new Map<string, OrgDirectoryPersonLike>();
  for (const person of params.orgPeople) {
    byUid.set(person.uid, person);
  }

  const manager = byUid.get(rawManagerUid);
  if (!manager) {
    return {
      ok: false,
      status: 400,
      code: 'MANAGER_NOT_FOUND',
      error: 'Selected reporting manager does not exist in the organization directory.',
    };
  }

  if (isExcludedServiceAccount({ fullName: manager.fullName, jobTitle: manager.jobTitle })) {
    return {
      ok: false,
      status: 400,
      code: 'MANAGER_SERVICE_ACCOUNT',
      error: 'Service accounts cannot be assigned as a reporting manager.',
    };
  }

  const managerStatus = normalizeDirectoryStatus(manager.status);
  if (managerStatus !== 'active') {
    return {
      ok: false,
      status: 400,
      code: 'MANAGER_INACTIVE',
      error:
        managerStatus === 'deactivated'
          ? `${manager.fullName} is deactivated and cannot be assigned as a reporting manager.`
          : `${manager.fullName} has not activated their account yet and cannot be assigned as a reporting manager.`,
    };
  }

  const targetUid = String(params.targetUid || '').trim();
  const targetEmail = normalizeEmail(params.targetEmail);

  if (
    (targetUid && (manager.uid === targetUid || (manager.userUid && manager.userUid === targetUid))) ||
    (targetEmail && normalizeEmail(manager.email) === targetEmail)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'SELF_REPORTING_FORBIDDEN',
      error: 'A person cannot report to themselves.',
    };
  }

  // Multi-hop circular reporting detection: walk manager's ancestor chain
  const visited = new Set<string>();
  if (targetUid) visited.add(targetUid);
  let cursor: OrgDirectoryPersonLike | undefined = manager;
  let guard = 0;

  while (cursor && guard < 200) {
    guard += 1;
    if (
      (targetUid && (cursor.uid === targetUid || (cursor.userUid && cursor.userUid === targetUid))) ||
      (targetEmail && normalizeEmail(cursor.email) === targetEmail)
    ) {
      return {
        ok: false,
        status: 400,
        code: 'CIRCULAR_REPORTING_LINE',
        error: `Circular reporting line detected: ${manager.fullName} reports (directly or indirectly) to this person.`,
      };
    }
    if (visited.has(cursor.uid)) {
      break;
    }
    visited.add(cursor.uid);
    const nextMgrUid = String(cursor.managerUid || '').trim();
    if (!nextMgrUid) break;
    cursor = byUid.get(nextMgrUid);
  }

  return {
    ok: true,
    normalizedTeam: normalizedTeam || UNASSIGNED_TEAM,
    normalizedManagerUid: manager.uid,
    manager,
  };
}

export function getActiveDirectReports<T extends OrgDirectoryPersonLike>(
  targetUid: string,
  orgPeople: T[],
): T[] {
  const uid = String(targetUid || '').trim();
  if (!uid) return [];
  return orgPeople
    .filter(
      (p) =>
        p.uid !== uid &&
        normalizeDirectoryStatus(p.status) !== 'deactivated' &&
        !isExcludedServiceAccount({ fullName: p.fullName, jobTitle: p.jobTitle }) &&
        String(p.managerUid || '').trim() === uid,
    )
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

function collectDescendantUids(rootUid: string, orgPeople: OrgDirectoryPersonLike[]): Set<string> {
  const childrenByMgr = new Map<string, string[]>();
  for (const p of orgPeople) {
    if (normalizeDirectoryStatus(p.status) === 'deactivated') continue;
    const m = String(p.managerUid || '').trim();
    if (!m) continue;
    const list = childrenByMgr.get(m) ?? [];
    list.push(p.uid);
    childrenByMgr.set(m, list);
  }
  const descendants = new Set<string>();
  const queue = [...(childrenByMgr.get(rootUid) ?? [])];
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (descendants.has(next)) continue;
    descendants.add(next);
    for (const child of childrenByMgr.get(next) ?? []) {
      queue.push(child);
    }
  }
  return descendants;
}

export function getSelfAndDescendantUids(
  targetUid: string | null | undefined,
  orgPeople: OrgDirectoryPersonLike[],
): string[] {
  const uid = String(targetUid || '').trim();
  if (!uid) return [];
  const descendants = collectDescendantUids(uid, orgPeople);
  return [uid, ...Array.from(descendants)];
}

export function validateDeactivationReassignment(params: {
  actorRole: string;
  targetUid: string;
  reassignReportsToUid?: string | null;
  orgPeople: OrgDirectoryPersonLike[];
}):
  | {
      ok: true;
      directReports: OrgDirectoryPersonLike[];
      newManager: OrgDirectoryPersonLike | null;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
      directReports: Array<{ uid: string; fullName: string; jobTitle: string; department: string }>;
    } {
  if (!hasPermission(params.actorRole, 'manage_users')) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'Only Admins can deactivate people and reassign direct reports.',
      directReports: [],
    };
  }

  const directReports = getActiveDirectReports(params.targetUid, params.orgPeople);
  const directReportSummaries = directReports.map((r) => ({
    uid: r.uid,
    fullName: r.fullName,
    jobTitle: String(r.jobTitle || ''),
    department: String(r.department || ''),
  }));

  if (directReports.length === 0) {
    return { ok: true, directReports: [], newManager: null };
  }

  const nextManagerUid = String(params.reassignReportsToUid || '').trim();
  if (!nextManagerUid) {
    return {
      ok: false,
      status: 409,
      code: 'DIRECT_REPORTS_REASSIGNMENT_REQUIRED',
      error: `Choose a new reporting manager for ${directReports.length} direct report${
        directReports.length === 1 ? '' : 's'
      } before deactivating this person.`,
      directReports: directReportSummaries,
    };
  }

  if (nextManagerUid === params.targetUid) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_REASSIGNMENT_MANAGER',
      error: 'Direct reports cannot be reassigned to the person being deactivated.',
      directReports: directReportSummaries,
    };
  }

  const newManager = params.orgPeople.find((p) => p.uid === nextManagerUid);
  if (!newManager || !isEligibleReportingManager(newManager)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_REASSIGNMENT_MANAGER',
      error: 'Replacement manager must be an active person in the organization directory.',
      directReports: directReportSummaries,
    };
  }

  const descendants = collectDescendantUids(params.targetUid, params.orgPeople);
  if (descendants.has(newManager.uid)) {
    return {
      ok: false,
      status: 400,
      code: 'CIRCULAR_REASSIGNMENT',
      error: `${newManager.fullName} currently reports under this person. Choose a manager outside their reporting chain.`,
      directReports: directReportSummaries,
    };
  }

  return { ok: true, directReports, newManager };
}

function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

/**
 * Parses bulk-invite rows with per-row Team and Manager Email support and 1-based row numbers.
 * Supported column layouts:
 * - Header-driven CSV (columns matching email, fullName/name, jobTitle/title, team/department, managerEmail/manager)
 * - Positional 5-col: email, fullName, jobTitle, team, managerEmail
 * - Positional 4-col: email, fullName, team, managerEmail
 * - Positional 3-col: email, fullName, team
 * - Positional 1-col / comma-separated emails (uses defaultTeam & defaultManagerEmail)
 */
export function parseBulkInviteRows(
  rawInput: string,
  options: {
    defaultTeam?: string;
    defaultManagerEmail?: string;
    defaultTopOfOrg?: boolean;
  } = {},
): BulkInviteStructuredResult {
  const rows: BulkInviteStructuredRow[] = [];
  const errors: BulkInviteRowError[] = [];
  const seenEmails = new Set<string>();
  let duplicateCount = 0;

  const defaultTeam = normalizeTeamName(options.defaultTeam);
  const defaultManagerEmail = normalizeEmail(options.defaultManagerEmail);
  const defaultTopOfOrg = Boolean(options.defaultTopOfOrg);

  const rawLines = String(rawInput || '').split(/\r?\n/);

  let colMap: {
    email: number;
    fullName: number;
    jobTitle: number;
    team: number;
    managerEmail: number;
  } | null = null;

  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const rowNumber = idx + 1;
    const trimmed = rawLines[idx].trim();
    if (!trimmed) continue;

    const cols = splitCsvLine(trimmed);
    const lowerCols = cols.map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, ''));

    // Detect header row on first non-empty line if none of the cells is an email
    if (
      colMap === null &&
      rows.length === 0 &&
      errors.length === 0 &&
      !cols.some((c) => isValidEmailAddress(c)) &&
      lowerCols.some((c) => c.includes('email'))
    ) {
      const findCol = (preds: string[]) =>
        lowerCols.findIndex((c) => preds.some((p) => c === p || c.includes(p)));
      colMap = {
        email: findCol(['workemail', 'email']),
        fullName: findCol(['fullname', 'name']),
        jobTitle: findCol(['jobtitle', 'title', 'position']),
        team: findCol(['team', 'department', 'dept']),
        managerEmail: findCol(['manageremail', 'reportingmanager', 'manager']),
      };
      continue;
    }

    // Check if the line is a flat list of multiple bare emails on one line
    if (colMap === null && cols.length > 1 && cols.every((c) => isValidEmailAddress(c))) {
      for (const bareEmail of cols) {
        const email = normalizeEmail(bareEmail);
        if (seenEmails.has(email)) {
          duplicateCount += 1;
          errors.push({
            rowNumber,
            email,
            raw: trimmed,
            error: `Duplicate email "${email}" in this batch.`,
          });
          continue;
        }
        seenEmails.add(email);
        rows.push({
          rowNumber,
          email,
          fullName: '',
          jobTitle: '',
          team: defaultTeam,
          managerEmail: defaultManagerEmail,
          isTopOfOrg: defaultTopOfOrg && !defaultManagerEmail,
        });
      }
      continue;
    }

    let email = '';
    let fullName = '';
    let jobTitle = '';
    let team = '';
    let managerEmailRaw = '';

    if (colMap) {
      email = colMap.email >= 0 ? normalizeEmail(cols[colMap.email]) : '';
      fullName = colMap.fullName >= 0 ? (cols[colMap.fullName] || '').trim() : '';
      jobTitle = colMap.jobTitle >= 0 ? (cols[colMap.jobTitle] || '').trim() : '';
      team = colMap.team >= 0 ? normalizeTeamName(cols[colMap.team]) : '';
      managerEmailRaw = colMap.managerEmail >= 0 ? (cols[colMap.managerEmail] || '').trim() : '';
    } else if (cols.length >= 5) {
      email = normalizeEmail(cols[0]);
      fullName = (cols[1] || '').trim();
      jobTitle = (cols[2] || '').trim();
      team = normalizeTeamName(cols[3]);
      managerEmailRaw = (cols[4] || '').trim();
    } else if (cols.length === 4) {
      email = normalizeEmail(cols[0]);
      fullName = (cols[1] || '').trim();
      // If col[3] looks like an email or TOP/NONE keyword, treat as email, fullName, team, managerEmail
      if (
        isValidEmailAddress(cols[3]) ||
        /^(none|top|no\s*manager)$/i.test(cols[3].trim())
      ) {
        team = normalizeTeamName(cols[2]);
        managerEmailRaw = cols[3].trim();
      } else {
        jobTitle = (cols[2] || '').trim();
        team = normalizeTeamName(cols[3]);
      }
    } else if (cols.length === 3) {
      email = normalizeEmail(cols[0]);
      fullName = (cols[1] || '').trim();
      team = normalizeTeamName(cols[2]);
    } else if (cols.length === 2) {
      email = normalizeEmail(cols[0]);
      fullName = (cols[1] || '').trim();
    } else {
      email = normalizeEmail(cols[0]);
    }

    if (!email || !isValidEmailAddress(email)) {
      errors.push({
        rowNumber,
        raw: trimmed,
        error: `Invalid work email "${cols[0] || trimmed}".`,
      });
      continue;
    }

    if (seenEmails.has(email)) {
      duplicateCount += 1;
      errors.push({
        rowNumber,
        email,
        raw: trimmed,
        error: `Duplicate email "${email}" in this batch.`,
      });
      continue;
    }

    const explicitTop = /^(none|top|no\s*manager|top of organization)$/i.test(managerEmailRaw);
    const resolvedTeam = team || defaultTeam;
    const resolvedManagerEmail = explicitTop
      ? ''
      : normalizeEmail(managerEmailRaw) || defaultManagerEmail;
    const isTopOfOrg = explicitTop || (!resolvedManagerEmail && defaultTopOfOrg);

    if (!resolvedTeam) {
      errors.push({
        rowNumber,
        email,
        raw: trimmed,
        error: 'Team is required.',
      });
      continue;
    }

    if (!isTopOfOrg && !resolvedManagerEmail) {
      errors.push({
        rowNumber,
        email,
        raw: trimmed,
        error: 'Reporting manager email is required (or set a default reporting manager).',
      });
      continue;
    }

    if (!isTopOfOrg && resolvedManagerEmail && !isValidEmailAddress(resolvedManagerEmail)) {
      errors.push({
        rowNumber,
        email,
        raw: trimmed,
        error: `Invalid reporting manager email "${managerEmailRaw}".`,
      });
      continue;
    }

    seenEmails.add(email);
    rows.push({
      rowNumber,
      email,
      fullName,
      jobTitle,
      team: resolvedTeam,
      managerEmail: resolvedManagerEmail,
      isTopOfOrg,
    });
  }

  return { rows, errors, duplicateCount };
}

export function formatInviteConfirmationMessage(params: {
  fullName: string;
  team: string;
  managerName?: string | null;
}): string {
  const name = params.fullName.trim();
  const team = normalizeTeamName(params.team) || UNASSIGNED_TEAM;
  const manager = params.managerName?.trim();
  if (manager) {
    return `${name} was invited and added to ${team}, reporting to ${manager}.`;
  }
  return `${name} was invited and added to ${team} (top of organization).`;
}

/**
 * Computes a safe, repeatable (idempotent) additive backfill plan for active users
 * missing from `org_directory`:
 * - Never overwrites existing `org_directory` fields (only links missing `userUid`).
 * - Never deletes any rows.
 * - Places active users without a valid team/manager in "Unassigned".
 */
export function planActiveUsersBackfill(
  usersList: BackfillUserLike[],
  orgPeople: OrgDirectoryPersonLike[],
): BackfillPlan {
  const orgByEmail = new Map<string, OrgDirectoryPersonLike>();
  const orgByUid = new Map<string, OrgDirectoryPersonLike>();
  const orgByUserUid = new Map<string, OrgDirectoryPersonLike>();
  const activeManagerUids = new Set<string>();

  for (const person of orgPeople) {
    const emailKey = normalizeEmail(person.email);
    if (emailKey) orgByEmail.set(emailKey, person);
    orgByUid.set(person.uid, person);
    if (person.userUid) orgByUserUid.set(person.userUid, person);
    if (isEligibleReportingManager(person)) {
      activeManagerUids.add(person.uid);
    }
  }

  const toInsert: BackfillPlan['toInsert'] = [];
  const toLinkUserUid: BackfillPlan['toLinkUserUid'] = [];
  const plannedEmails = new Set<string>();
  const usedUids = new Set<string>(orgByUid.keys());
  let skippedCount = 0;

  for (const user of usersList) {
    const status = String(user.status || '').trim().toLowerCase();
    if (status !== 'active') {
      skippedCount += 1;
      continue;
    }
    if (user.uid === 'demo-test-admin') {
      skippedCount += 1;
      continue;
    }
    if (isExcludedServiceAccount({ fullName: user.fullName, jobTitle: user.jobTitle })) {
      skippedCount += 1;
      continue;
    }

    const emailKey = normalizeEmail(user.email);
    if (!emailKey) {
      skippedCount += 1;
      continue;
    }

    const existing =
      orgByUserUid.get(user.uid) || orgByEmail.get(emailKey) || orgByUid.get(user.uid);
    if (existing) {
      if (!existing.userUid) {
        toLinkUserUid.push({ orgUid: existing.uid, userUid: user.uid });
      }
      skippedCount += 1;
      continue;
    }

    if (plannedEmails.has(emailKey)) {
      skippedCount += 1;
      continue;
    }
    plannedEmails.add(emailKey);

    const rawMgr = String(user.managerUid || '').trim();
    const validManagerUid = rawMgr && activeManagerUids.has(rawMgr) ? rawMgr : '';
    const rawTeam = normalizeTeamName(user.department);
    const hasTeamAndManager = Boolean(rawTeam && rawTeam !== UNASSIGNED_TEAM && validManagerUid);

    const slugBase =
      user.fullName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'member';
    let candidateUid = `org-${slugBase}`;
    let suffix = 2;
    while (usedUids.has(candidateUid)) {
      candidateUid = `org-${slugBase}-${suffix}`;
      suffix += 1;
    }
    usedUids.add(candidateUid);

    toInsert.push({
      uid: candidateUid,
      userUid: user.uid,
      fullName: user.fullName.trim() || emailKey,
      jobTitle: String(user.jobTitle || '').trim() || 'Team Member',
      department: hasTeamAndManager ? rawTeam : UNASSIGNED_TEAM,
      email: emailKey,
      verified: true,
      managerUid: validManagerUid,
      country: String(user.country || '').trim() || 'Global',
      location: String(user.location || '').trim() || '1CloudHub',
      role: String(user.role || '').trim() || 'delivery',
      status: 'active',
      createdByInvite: false,
      photoUrl: null,
    });
  }

  return { toInsert, toLinkUserUid, skippedCount };
}

export function isUnassignedPerson(person: Pick<OrgPersonRecord, 'department' | 'managerUid'>): boolean {
  return teamComparisonKey(person.department) === teamComparisonKey(UNASSIGNED_TEAM);
}
