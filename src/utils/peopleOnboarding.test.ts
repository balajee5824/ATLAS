import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTeamOptions,
  formatInviteConfirmationMessage,
  getActiveDirectReports,
  isDuplicateTeamName,
  isEligibleReportingManager,
  isInviteExpired,
  isUnassignedPerson,
  normalizeEmail,
  normalizeTeamName,
  parseBulkInviteRows,
  planActiveUsersBackfill,
  suggestTeamLead,
  validateDeactivationReassignment,
  validateTeamAndManagerAssignment,
  type BackfillUserLike,
  type OrgDirectoryPersonLike,
} from './peopleOnboarding.ts';
import {
  buildSafeOrgTree,
  validateOrgDirectoryEntries,
  type OrgPersonRecord,
} from './orgChart.ts';

const SAMPLE_ORG: OrgPersonRecord[] = [
  {
    uid: 'org-ceo',
    fullName: 'Shankar V J',
    jobTitle: 'CEO',
    department: 'Executive',
    email: 'shankar.vj@1cloudhub.com',
    verified: true,
    managerUid: '',
    country: 'India',
    location: 'Chennai',
    role: 'admin',
    status: 'active',
    userUid: 'usr-ceo',
    createdByInvite: false,
  },
  {
    uid: 'org-vp-presales',
    fullName: 'Priya Nair',
    jobTitle: 'VP Presales',
    department: 'Presales',
    email: 'priya.nair@1cloudhub.com',
    verified: true,
    managerUid: 'org-ceo',
    country: 'India',
    location: 'Bengaluru',
    role: 'presales',
    status: 'active',
    userUid: 'usr-priya',
    createdByInvite: false,
  },
  {
    uid: 'org-sa-1',
    fullName: 'Karan Mehta',
    jobTitle: 'Solutions Architect',
    department: 'Presales',
    email: 'karan.mehta@1cloudhub.com',
    verified: true,
    managerUid: 'org-vp-presales',
    country: 'India',
    location: 'Chennai',
    role: 'presales',
    status: 'active',
    userUid: 'usr-karan',
    createdByInvite: false,
  },
  {
    uid: 'org-lead-delivery',
    fullName: 'Arjun Rao',
    jobTitle: 'Head of Delivery',
    department: 'Delivery',
    email: 'arjun.rao@1cloudhub.com',
    verified: true,
    managerUid: 'org-ceo',
    country: 'Singapore',
    location: 'Singapore',
    role: 'delivery',
    status: 'active',
    userUid: 'usr-arjun',
    createdByInvite: false,
  },
  {
    uid: 'org-service-pam',
    fullName: 'aparajitha.l1',
    jobTitle: 'Privileged Access Account',
    department: 'IT',
    email: 'aparajitha.l1@1cloudhub.com',
    verified: false,
    managerUid: 'org-ceo',
    country: 'India',
    location: 'Chennai',
    role: 'delivery',
    status: 'active',
    userUid: '',
    createdByInvite: false,
  },
  {
    uid: 'org-deactivated',
    fullName: 'Former Member',
    jobTitle: 'Account Executive',
    department: 'Sales',
    email: 'former.member@1cloudhub.com',
    verified: true,
    managerUid: 'org-ceo',
    country: 'India',
    location: 'Mumbai',
    role: 'sales',
    status: 'deactivated',
    userUid: 'usr-former',
    createdByInvite: false,
  },
  {
    uid: 'org-pending-invite',
    fullName: 'Pending Hire',
    jobTitle: 'Cloud Engineer',
    department: 'Delivery',
    email: 'pending.hire@1cloudhub.com',
    verified: false,
    managerUid: 'org-lead-delivery',
    country: 'India',
    location: 'Chennai',
    role: 'delivery',
    status: 'invited',
    userUid: 'usr-pending',
    createdByInvite: true,
  },
];

// 1. Invite flow validation, confirmation message, and immediate appearance in Organization view with Invited status
test('1. Admin invite validates team & manager, formats exact confirmation message, and places invited user in org tree', () => {
  const validation = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    targetEmail: '  Meera.Subramanian@1CloudHub.com  ',
    team: '  Presales  ',
    managerUid: 'org-vp-presales',
    orgPeople: SAMPLE_ORG,
  });

  assert.equal(validation.ok, true);
  if (!validation.ok) return;
  assert.equal(validation.normalizedTeam, 'Presales');
  assert.equal(validation.normalizedManagerUid, 'org-vp-presales');
  assert.equal(validation.manager?.fullName, 'Priya Nair');

  const confirmation = formatInviteConfirmationMessage({
    fullName: 'Meera Subramanian',
    team: validation.normalizedTeam,
    managerName: validation.manager?.fullName,
  });
  assert.equal(
    confirmation,
    'Meera Subramanian was invited and added to Presales, reporting to Priya Nair.',
  );

  // Immediately visible in People > Organization under Priya Nair with status === 'invited'
  const withInvited: OrgPersonRecord[] = [
    ...SAMPLE_ORG,
    {
      uid: 'org-meera',
      fullName: 'Meera Subramanian',
      jobTitle: 'Solutions Architect',
      department: validation.normalizedTeam,
      email: normalizeEmail('  Meera.Subramanian@1CloudHub.com  '),
      verified: false,
      managerUid: validation.normalizedManagerUid,
      country: 'India',
      location: 'Chennai',
      role: 'presales',
      status: 'invited',
      userUid: 'usr-meera',
      createdByInvite: true,
    },
  ];

  const tree = buildSafeOrgTree(withInvited);
  const vpNode = tree[0].children.find((c) => c.person.uid === 'org-vp-presales');
  assert.ok(vpNode);
  const meeraNode = vpNode.children.find((c) => c.person.uid === 'org-meera');
  assert.ok(meeraNode);
  assert.equal(meeraNode.person.status, 'invited');
  assert.equal(meeraNode.person.department, 'Presales');

  // After first sign-in, status transitions to active (Invited badge removed)
  const afterSignIn = withInvited.map((p) =>
    p.uid === 'org-meera' ? { ...p, status: 'active' as const, verified: true } : p,
  );
  const postSignInTree = buildSafeOrgTree(afterSignIn);
  const postVp = postSignInTree[0].children.find((c) => c.person.uid === 'org-vp-presales');
  const postMeera = postVp?.children.find((c) => c.person.uid === 'org-meera');
  assert.equal(postMeera?.person.status, 'active');
});

// 2. Email normalization & invite expiry detection
test('2. Email matching normalizes case & whitespace, and invite expiry detects expired vs active invites', () => {
  assert.equal(normalizeEmail('  Priya.Nair@1CloudHub.COM  '), 'priya.nair@1cloudhub.com');

  const now = new Date('2026-06-15T12:00:00Z');
  assert.equal(
    isInviteExpired({ status: 'invited', inviteExpiresAt: '2026-06-14T23:59:59Z' }, now),
    true,
  );
  assert.equal(
    isInviteExpired({ status: 'invited', inviteExpiresAt: '2026-06-16T00:00:00Z' }, now),
    false,
  );
  // Active users are never treated as expired invites even if an old inviteExpiresAt exists
  assert.equal(
    isInviteExpired({ status: 'active', inviteExpiresAt: '2026-01-01T00:00:00Z' }, now),
    false,
  );
});

// 3. Team deduplication (case/spacing) and auto-suggesting team lead
test('3. Team creation blocks case/spacing duplicates and picking a team auto-suggests its lead', () => {
  const existingTeams = ['Presales', 'Delivery', 'Brand & Marketing'];

  assert.equal(normalizeTeamName('  Brand   &   Marketing  '), 'Brand & Marketing');
  assert.equal(isDuplicateTeamName('presales', existingTeams), true);
  assert.equal(isDuplicateTeamName('  PRESALES  ', existingTeams), true);
  assert.equal(isDuplicateTeamName('brand   &   marketing', existingTeams), true);
  assert.equal(isDuplicateTeamName('Cloud Security', existingTeams), false);

  const presalesLead = suggestTeamLead('Presales', SAMPLE_ORG);
  assert.equal(presalesLead?.uid, 'org-vp-presales');

  const deliveryLead = suggestTeamLead('Delivery', SAMPLE_ORG);
  assert.equal(deliveryLead?.uid, 'org-lead-delivery');

  // Explicit custom team lead override works when active
  const customLead = suggestTeamLead('Cloud Security', SAMPLE_ORG, [
    { name: 'Cloud Security', leadUid: 'org-sa-1' },
  ]);
  assert.equal(customLead?.uid, 'org-sa-1');

  // buildTeamOptions excludes Unassigned, deactivated people, and service accounts
  const options = buildTeamOptions(
    [
      ...SAMPLE_ORG,
      {
        uid: 'org-unassigned',
        fullName: 'New SSO User',
        jobTitle: 'Analyst',
        department: 'Unassigned',
        email: 'sso@1cloudhub.com',
        managerUid: '',
        status: 'active',
      },
    ],
    [{ name: 'Cloud Security', leadUid: 'org-sa-1' }],
  );
  const names = options.map((o) => o.name);
  assert.ok(names.includes('Presales'));
  assert.ok(names.includes('Delivery'));
  assert.ok(names.includes('Cloud Security'));
  assert.ok(!names.includes('Unassigned'));
  assert.ok(!names.includes('IT')); // service account's team excluded
  assert.ok(!names.includes('Sales')); // only deactivated user in Sales
});

// 4. Manager eligibility & RBAC enforcement
test('4. Manager eligibility excludes service accounts, deactivated, and invited users; non-Admin roles are rejected', () => {
  const eligible = SAMPLE_ORG.filter((p) => isEligibleReportingManager(p)).map((p) => p.uid);
  assert.deepEqual(eligible, ['org-ceo', 'org-vp-presales', 'org-sa-1', 'org-lead-delivery']);

  // Non-Admin roles cannot assign team & manager
  for (const role of ['sales', 'presales', 'delivery', 'viewer']) {
    const res = validateTeamAndManagerAssignment({
      actorRole: role,
      team: 'Presales',
      managerUid: 'org-vp-presales',
      orgPeople: SAMPLE_ORG,
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.status, 403);
  }

  // Service account rejected as manager
  const serviceMgr = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    team: 'Delivery',
    managerUid: 'org-service-pam',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(serviceMgr.ok, false);
  if (!serviceMgr.ok) assert.equal(serviceMgr.code, 'MANAGER_SERVICE_ACCOUNT');

  // Deactivated user rejected as manager
  const deactivatedMgr = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    team: 'Delivery',
    managerUid: 'org-deactivated',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(deactivatedMgr.ok, false);
  if (!deactivatedMgr.ok) assert.equal(deactivatedMgr.code, 'MANAGER_INACTIVE');

  // Pending invited user rejected as manager until activated
  const invitedMgr = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    team: 'Delivery',
    managerUid: 'org-pending-invite',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(invitedMgr.ok, false);
  if (!invitedMgr.ok) assert.equal(invitedMgr.code, 'MANAGER_INACTIVE');

  // Admin can explicitly choose "No manager (top of organization)"
  const topOfOrg = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    team: 'Executive',
    managerUid: '',
    isTopOfOrg: true,
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(topOfOrg.ok, true);
  if (topOfOrg.ok) {
    assert.equal(topOfOrg.normalizedManagerUid, '');
    assert.equal(topOfOrg.manager, null);
  }
});

// 5. Reject self-reporting and direct / multi-hop circular reporting lines
test('5. Server validation rejects self-reporting, direct 2-hop cycles, and multi-hop 3-hop cycles', () => {
  // Self-reporting by UID
  const selfByUid = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    targetUid: 'org-vp-presales',
    team: 'Presales',
    managerUid: 'org-vp-presales',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(selfByUid.ok, false);
  if (!selfByUid.ok) assert.equal(selfByUid.code, 'SELF_REPORTING_FORBIDDEN');

  // Self-reporting by Email (even before UID matches)
  const selfByEmail = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    targetEmail: 'PRIYA.NAIR@1cloudhub.com',
    team: 'Presales',
    managerUid: 'org-vp-presales',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(selfByEmail.ok, false);
  if (!selfByEmail.ok) assert.equal(selfByEmail.code, 'SELF_REPORTING_FORBIDDEN');

  // Direct 2-node cycle: Priya (VP) reporting to Karan (who reports to Priya)
  const twoHop = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    targetUid: 'org-vp-presales',
    team: 'Presales',
    managerUid: 'org-sa-1',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(twoHop.ok, false);
  if (!twoHop.ok) assert.equal(twoHop.code, 'CIRCULAR_REPORTING_LINE');

  // Multi-hop 3-node cycle: CEO reporting to Karan (Karan -> Priya -> CEO)
  const threeHop = validateTeamAndManagerAssignment({
    actorRole: 'admin',
    targetUid: 'org-ceo',
    team: 'Executive',
    managerUid: 'org-sa-1',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(threeHop.ok, false);
  if (!threeHop.ok) assert.equal(threeHop.code, 'CIRCULAR_REPORTING_LINE');
});

// 6. Deactivation requires direct-report reassignment and hides deactivated people from Organization view
test('6. Deactivation with direct reports requires a valid non-descendant manager and hides deactivated users from org view', () => {
  const reports = getActiveDirectReports('org-vp-presales', SAMPLE_ORG);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].uid, 'org-sa-1');

  // Attempting to deactivate Priya without reassigning Karan returns 409
  const missingReassign = validateDeactivationReassignment({
    actorRole: 'admin',
    targetUid: 'org-vp-presales',
    reassignReportsToUid: '',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(missingReassign.ok, false);
  if (!missingReassign.ok) {
    assert.equal(missingReassign.status, 409);
    assert.equal(missingReassign.code, 'DIRECT_REPORTS_REASSIGNMENT_REQUIRED');
    assert.equal(missingReassign.directReports.length, 1);
  }

  // Reassigning to a descendant (Karan) is blocked as circular
  const circularReassign = validateDeactivationReassignment({
    actorRole: 'admin',
    targetUid: 'org-vp-presales',
    reassignReportsToUid: 'org-sa-1',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(circularReassign.ok, false);
  if (!circularReassign.ok) assert.equal(circularReassign.code, 'CIRCULAR_REASSIGNMENT');

  // Reassigning to an active manager outside the subtree succeeds
  const validReassign = validateDeactivationReassignment({
    actorRole: 'admin',
    targetUid: 'org-vp-presales',
    reassignReportsToUid: 'org-lead-delivery',
    orgPeople: SAMPLE_ORG,
  });
  assert.equal(validReassign.ok, true);
  if (validReassign.ok) {
    assert.equal(validReassign.newManager?.uid, 'org-lead-delivery');
  }

  // Deactivated people are hidden from Organization view by default, while history stays in DB
  const visible = validateOrgDirectoryEntries(SAMPLE_ORG);
  assert.ok(!visible.some((p) => p.uid === 'org-deactivated'));
  assert.ok(!visible.some((p) => p.uid === 'org-service-pam'));
  assert.ok(visible.some((p) => p.uid === 'org-pending-invite'));
});

// 7. Bulk invite parsing with per-row team and manager email + row-indexed errors
test('7. Bulk invite supports per-row team and manager email and reports errors by 1-based row number', () => {
  const csv = [
    'email, fullName, jobTitle, team, managerEmail',
    'alice@1cloudhub.com, Alice Kumar, Cloud Architect, Presales, priya.nair@1cloudhub.com',
    'not-an-email, Bad Row, Engineer, Delivery, arjun.rao@1cloudhub.com',
    'bob@1cloudhub.com, Bob Chen, Delivery Lead, Delivery, ',
    'alice@1cloudhub.com, Duplicate Alice, Cloud Architect, Presales, priya.nair@1cloudhub.com',
    'exec@1cloudhub.com, Dana Founder, Advisor, Executive, TOP',
  ].join('\n');

  const parsed = parseBulkInviteRows(csv);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].rowNumber, 2);
  assert.equal(parsed.rows[0].email, 'alice@1cloudhub.com');
  assert.equal(parsed.rows[0].team, 'Presales');
  assert.equal(parsed.rows[0].managerEmail, 'priya.nair@1cloudhub.com');
  assert.equal(parsed.rows[0].isTopOfOrg, false);

  assert.equal(parsed.rows[1].rowNumber, 6);
  assert.equal(parsed.rows[1].email, 'exec@1cloudhub.com');
  assert.equal(parsed.rows[1].isTopOfOrg, true);

  assert.equal(parsed.errors.length, 3);
  assert.equal(parsed.errors[0].rowNumber, 3); // invalid email
  assert.equal(parsed.errors[1].rowNumber, 4); // missing manager email
  assert.equal(parsed.errors[2].rowNumber, 5); // duplicate email
  assert.equal(parsed.duplicateCount, 1);
});

// 8. Safe, repeatable (idempotent) additive backfill for active users missing from org_directory
test('8. Active users backfill is additive, places incomplete users in Unassigned, preserves existing entries, and is idempotent', () => {
  const usersList: BackfillUserLike[] = [
    // Already in org_directory with userUid linked -> skipped untouched
    {
      uid: 'usr-priya',
      email: 'priya.nair@1cloudhub.com',
      fullName: 'Priya Nair',
      jobTitle: 'VP Presales',
      department: 'Presales',
      managerUid: 'org-ceo',
      status: 'active',
    },
    // Existing org_directory entry missing userUid link (matched by case/whitespace email) -> link only, never overwrite
    {
      uid: 'usr-existing-unlinked',
      email: '  Existing.Member@1CloudHub.com ',
      fullName: 'Different Name Should Not Overwrite',
      jobTitle: 'Different Title',
      department: 'Wrong Team',
      managerUid: '',
      status: 'active',
    },
    // Active user missing from org_directory with valid team & active manager -> inserted with team & manager
    {
      uid: 'usr-missing-valid',
      email: 'ravi.sharma@1cloudhub.com',
      fullName: 'Ravi Sharma',
      jobTitle: 'Delivery Engineer',
      department: 'Delivery',
      managerUid: 'org-lead-delivery',
      status: 'active',
    },
    // Active user missing from org_directory with orphaned managerUid -> inserted into Unassigned
    {
      uid: 'usr-missing-unassigned',
      email: 'renulixx@gmail.com',
      fullName: 'Ram Lix',
      jobTitle: 'Platform Administrator',
      department: 'Operations',
      managerUid: 'seed-nonexistent-manager',
      status: 'active',
    },
    // Deactivated or invited users -> skipped by active backfill
    {
      uid: 'usr-inactive',
      email: 'inactive@1cloudhub.com',
      fullName: 'Inactive User',
      status: 'deactivated',
    },
    // Demo persona admin -> skipped
    {
      uid: 'demo-test-admin',
      email: 'demo-admin@1cloudhub.com',
      fullName: 'Demo Admin',
      status: 'active',
    },
  ];

  const existingOrg: OrgDirectoryPersonLike[] = [
    ...SAMPLE_ORG,
    {
      uid: 'org-existing-unlinked',
      fullName: 'Existing Member',
      jobTitle: 'Staff Engineer',
      department: 'Delivery',
      email: 'existing.member@1cloudhub.com',
      managerUid: 'org-lead-delivery',
      status: 'active',
      userUid: '',
      createdByInvite: false,
    },
  ];

  // First run
  const plan1 = planActiveUsersBackfill(usersList, existingOrg);
  assert.equal(plan1.toLinkUserUid.length, 1);
  assert.deepEqual(plan1.toLinkUserUid[0], {
    orgUid: 'org-existing-unlinked',
    userUid: 'usr-existing-unlinked',
  });

  assert.equal(plan1.toInsert.length, 2);
  const insertedValid = plan1.toInsert.find((p) => p.email === 'ravi.sharma@1cloudhub.com');
  assert.ok(insertedValid);
  assert.equal(insertedValid.department, 'Delivery');
  assert.equal(insertedValid.managerUid, 'org-lead-delivery');
  assert.equal(insertedValid.createdByInvite, false);

  const insertedUnassigned = plan1.toInsert.find((p) => p.email === 'renulixx@gmail.com');
  assert.ok(insertedUnassigned);
  assert.equal(insertedUnassigned.department, 'Unassigned');
  assert.equal(insertedUnassigned.managerUid, '');
  assert.equal(isUnassignedPerson(insertedUnassigned), true);

  // Apply plan1 in memory and run again -> strictly idempotent (0 inserts, 0 links)
  const afterBackfill: OrgDirectoryPersonLike[] = [
    ...existingOrg.map((p) =>
      p.uid === 'org-existing-unlinked' ? { ...p, userUid: 'usr-existing-unlinked' } : p,
    ),
    ...plan1.toInsert,
  ];
  const plan2 = planActiveUsersBackfill(usersList, afterBackfill);
  assert.equal(plan2.toInsert.length, 0);
  assert.equal(plan2.toLinkUserUid.length, 0);
});
