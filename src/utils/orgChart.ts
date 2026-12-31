/**
 * Org Chart validation, Securden PAM / service-account exclusion rules,
 * duplicate & self-reference prevention, and tree integrity assertions.
 */

export interface OrgPersonRecord {
  uid: string;
  fullName: string;
  jobTitle: string;
  department: string;
  email: string;
  /** True for confirmed directory emails; false for best-guess placeholders needing confirmation. */
  verified: boolean;
  managerUid: string;
  country: string;
  location: string;
  role: string;
  status?: 'active' | 'invited' | 'deactivated' | string;
  userUid?: string;
  createdByInvite?: boolean;
  /**
   * TODO: Pull real leadership & employee photos via Microsoft Graph `/users/{id}/photo`
   * once Graph API credentials are configured. Until then, render initials-based avatars.
   */
  photoUrl?: string | null;
}

export interface ValidatedOrgTreeNode<T extends OrgPersonRecord = OrgPersonRecord> {
  person: T;
  children: Array<ValidatedOrgTreeNode<T>>;
}

/**
 * Pattern matching Securden PAM / system / service accounts parked under managers
 * (dotted lowercase codenames such as `aparajitha.l1`, `credila.l2`, `fivestar.datavault.l1`).
 */
const SERVICE_ACCOUNT_NAME_REGEX = /^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)+$/;

/**
 * Returns true if a directory entry represents a non-human service/PAM account
 * that MUST be excluded from the People / Org Chart tree.
 *
 * Rules:
 * 1. Job title contains "Access" (case-insensitive, e.g. "Privileged Access", "L1 Access Account")
 * 2. Name matches a dotted lowercase codename pattern (e.g. `aparajitha.l1`, `credila.l2`, `fivestar.datavault.l1`)
 */
export function isExcludedServiceAccount(entry: {
  fullName?: string | null;
  jobTitle?: string | null;
}): boolean {
  const title = (entry.jobTitle ?? '').trim();
  if (/\baccess\b/i.test(title) || /access/i.test(title)) {
    return true;
  }

  const name = (entry.fullName ?? '').trim();
  if (!name) return true;
  if (SERVICE_ACCOUNT_NAME_REGEX.test(name)) {
    return true;
  }

  return false;
}

/**
 * Validates and filters a list of org people before insert/seed:
 * - Excludes service/PAM accounts via `isExcludedServiceAccount`
 * - Rejects self-referencing manager links (`uid === managerUid`)
 * - Rejects duplicate `uid` entries
 * - Rejects duplicate `(normalizedName, managerUid)` pairs AND duplicate normalized names under different managers
 * - Rejects cycles where any person is their own ancestor
 */
export function validateOrgDirectoryEntries<T extends OrgPersonRecord>(
  rawEntries: T[],
  options: { throwOnViolation?: boolean; excludeDeactivated?: boolean } = {},
): T[] {
  const { throwOnViolation = true, excludeDeactivated = true } = options;
  const filtered: T[] = [];
  const seenUids = new Set<string>();
  const seenNameManagerPairs = new Set<string>();
  const seenNames = new Set<string>();

  for (const entry of rawEntries) {
    if (excludeDeactivated && String(entry.status || 'active').trim().toLowerCase() === 'deactivated') {
      continue;
    }
    if (isExcludedServiceAccount(entry)) {
      continue;
    }

    const uid = entry.uid.trim();
    const normName = entry.fullName.trim().toLowerCase().replace(/\s+/g, ' ');
    const mgrUid = (entry.managerUid ?? '').trim();

    if (mgrUid && mgrUid === uid) {
      const msg = `Self-reference violation: "${entry.fullName}" (${uid}) cannot report to themselves.`;
      if (throwOnViolation) throw new Error(msg);
      continue;
    }

    if (seenUids.has(uid)) {
      const msg = `Duplicate UID violation: "${uid}" ("${entry.fullName}") appears more than once.`;
      if (throwOnViolation) throw new Error(msg);
      continue;
    }

    const pairKey = `${normName}::${mgrUid}`;
    if (seenNameManagerPairs.has(pairKey)) {
      const msg = `Duplicate (name, manager) pair violation: "${entry.fullName}" under manager "${mgrUid}".`;
      if (throwOnViolation) throw new Error(msg);
      continue;
    }

    if (seenNames.has(normName)) {
      const msg = `Duplicate person violation: "${entry.fullName}" appears under more than one manager.`;
      if (throwOnViolation) throw new Error(msg);
      continue;
    }

    seenUids.add(uid);
    seenNameManagerPairs.add(pairKey);
    seenNames.add(normName);
    filtered.push({ ...entry, uid, managerUid: mgrUid });
  }

  // Ancestor / cycle validation: no person may be their own ancestor
  const byUid = new Map<string, T>();
  for (const item of filtered) {
    byUid.set(item.uid, item);
  }

  for (const item of filtered) {
    const visited = new Set<string>([item.uid]);
    let cursor = item.managerUid;
    while (cursor) {
      if (visited.has(cursor)) {
        const msg = `Cycle violation: "${item.fullName}" (${item.uid}) is their own ancestor via "${cursor}".`;
        if (throwOnViolation) throw new Error(msg);
        // Break cycle defensively if non-throwing
        item.managerUid = '';
        break;
      }
      visited.add(cursor);
      const parent = byUid.get(cursor);
      if (!parent) break;
      cursor = parent.managerUid;
    }
  }

  return filtered;
}

/**
 * Builds a clean, cycle-free, service-account-filtered Org Tree.
 * Guarantees every valid person appears at most once and never as their own descendant.
 */
export function buildSafeOrgTree<T extends OrgPersonRecord>(
  rawPeople: T[],
): Array<ValidatedOrgTreeNode<T>> {
  const validPeople = validateOrgDirectoryEntries(rawPeople, { throwOnViolation: false });
  if (validPeople.length === 0) return [];

  const byUid = new Map<string, ValidatedOrgTreeNode<T>>();
  for (const p of validPeople) {
    byUid.set(p.uid, { person: p, children: [] });
  }

  const roots: Array<ValidatedOrgTreeNode<T>> = [];
  for (const p of validPeople) {
    const node = byUid.get(p.uid)!;
    const parent = p.managerUid ? byUid.get(p.managerUid) : undefined;
    if (parent && parent !== node) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  // Deterministic alphabetical sort of children under each manager
  const sortChildren = (node: ValidatedOrgTreeNode<T>) => {
    node.children.sort((a, b) => a.person.fullName.localeCompare(b.person.fullName));
    for (const child of node.children) sortChildren(child);
  };
  for (const root of roots) sortChildren(root);

  return roots;
}

/**
 * Post-seed integrity check: asserts that:
 * 1. Every person appears in the tree exactly once
 * 2. No node appears in its own list of descendants (direct or indirect)
 * 3. No service accounts exist in the tree
 */
export function assertOrgTreeIntegrity<T extends OrgPersonRecord>(people: T[]): {
  nodeCount: number;
  rootCount: number;
} {
  const validated = validateOrgDirectoryEntries(people, { throwOnViolation: true });
  const roots = buildSafeOrgTree(validated);
  const globallySeen = new Set<string>();

  const collectDescendants = (node: ValidatedOrgTreeNode<T>, ancestors: Set<string>): Set<string> => {
    const uid = node.person.uid;
    if (isExcludedServiceAccount(node.person)) {
      throw new Error(`Service account leaked into org tree: "${node.person.fullName}"`);
    }
    if (ancestors.has(uid)) {
      throw new Error(`Integrity violation: "${node.person.fullName}" (${uid}) is in its own ancestor chain.`);
    }
    if (globallySeen.has(uid)) {
      throw new Error(`Duplicate node in org tree: "${node.person.fullName}" (${uid})`);
    }
    globallySeen.add(uid);

    const nextAncestors = new Set(ancestors);
    nextAncestors.add(uid);
    const descendants = new Set<string>();

    for (const child of node.children) {
      descendants.add(child.person.uid);
      const childDescendants = collectDescendants(child, nextAncestors);
      for (const d of childDescendants) {
        descendants.add(d);
      }
    }

    if (descendants.has(uid)) {
      throw new Error(
        `Self-descendant violation: "${node.person.fullName}" (${uid}) appears in its own list of descendants.`,
      );
    }
    return descendants;
  };

  for (const root of roots) {
    collectDescendants(root, new Set());
  }

  if (globallySeen.size !== validated.length) {
    throw new Error(
      `Tree node mismatch: expected ${validated.length} unique people in tree, found ${globallySeen.size}.`,
    );
  }

  return { nodeCount: globallySeen.size, rootCount: roots.length };
}

/**
 * Returns the full ancestor UID path (from root down to person's direct manager)
 * so searching for a deep node can auto-expand its exact reporting chain.
 */
export function getAncestorUids<T extends { uid: string; managerUid?: string }>(
  people: T[],
  targetUid: string,
): string[] {
  const byUid = new Map(people.map((p) => [p.uid, p]));
  const chain: string[] = [];
  const visited = new Set<string>([targetUid]);
  let cursor = byUid.get(targetUid)?.managerUid ?? '';
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    chain.unshift(cursor);
    cursor = byUid.get(cursor)?.managerUid ?? '';
  }
  return chain;
}
