import assert from 'node:assert/strict';
import test from 'node:test';
import { ORG_UIDS, REAL_1CH_ORG_DIRECTORY } from '../data/orgDirectorySeed.ts';
import {
  assertOrgTreeIntegrity,
  buildSafeOrgTree,
  getAncestorUids,
  isExcludedServiceAccount,
  validateOrgDirectoryEntries,
  type OrgPersonRecord,
} from './orgChart.ts';

test('REAL_1CH_ORG_DIRECTORY has exact 70 real people, passes tree integrity, and has zero fictional seed names', () => {
  assert.equal(REAL_1CH_ORG_DIRECTORY.length, 70);

  const summary = assertOrgTreeIntegrity(REAL_1CH_ORG_DIRECTORY);
  assert.equal(summary.nodeCount, 70);
  assert.equal(summary.rootCount, 1);

  const fictional = [
    'Mei Lin Tan',
    'Elena Vance',
    'Marcus Chen',
    'Alex Morgan',
    'Priya Nair',
    'Sarah Patel',
    'Mateo Reyes',
    'Rina Suryani',
    'Lucas Ng',
    'Arjun Mehta',
    'Hannah Lim',
  ];
  const namesLower = new Set(REAL_1CH_ORG_DIRECTORY.map((p) => p.fullName.toLowerCase()));
  for (const name of fictional) {
    assert.equal(namesLower.has(name.toLowerCase()), false, `Fictional name ${name} must not exist`);
  }
});

test('Org chart root is Shankar VJ (CEO) with exact 14 leadership reports and exact team structures', () => {
  const roots = buildSafeOrgTree(REAL_1CH_ORG_DIRECTORY);
  assert.equal(roots.length, 1);
  assert.equal(roots[0].person.fullName, 'Shankar VJ');
  assert.equal(roots[0].person.jobTitle, 'CEO');
  assert.equal(roots[0].person.email, 'vsj@1cloudhub.com');
  assert.equal(roots[0].children.length, 14);

  const reportsOf = (managerUid: string) =>
    REAL_1CH_ORG_DIRECTORY.filter((p) => p.managerUid === managerUid)
      .map((p) => p.fullName)
      .sort();

  // Sales (5) under Ramakrishna Phani Jonnavittula
  assert.deepEqual(reportsOf(ORG_UIDS.RAMAKRISHNA_PHANI), [
    'Benjamin Ong Yoong Liang',
    'July Palafox',
    'Sudha Kannan',
    'Tan Jasmin Gervacio',
    'Vartika Shah',
  ]);

  // Operations (4) under Sridhar Mani Rao
  assert.deepEqual(reportsOf(ORG_UIDS.SRIDHAR_MANI_RAO), [
    'Chaitra N Kharvi',
    'Revathy M',
    'Rohit Sharma',
    'Sathish Babu S',
  ]);

  // Presales (10) under Ajay Samuel A
  assert.deepEqual(reportsOf(ORG_UIDS.AJAY_SAMUEL), [
    'Balajee Chandrasekar',
    'Hameeda Safeeka',
    'Hannah Jacinth J',
    'Harshanraj JR',
    'Jeninzen Rathnadev',
    'Jothikumar J',
    'Narmadha Raghunathan',
    'Nitin V Shankar',
    'Preeth M',
    'Sudarshan',
  ]);

  // Delivery (20) under Magesh Kumar Selvaraj
  assert.equal(reportsOf(ORG_UIDS.MAGESH_KUMAR).length, 20);
  assert.ok(reportsOf(ORG_UIDS.MAGESH_KUMAR).includes('Dhivya B'));

  // CloudMS (12) under Dhivya B
  assert.deepEqual(reportsOf(ORG_UIDS.DHIVYA_B), [
    'Aravindh P',
    'Aswin B',
    'Dakshinamurthy R',
    'Dharsha',
    'Guhan A',
    'Harishvar M',
    'Indhu Priya M K',
    'Janarthanan',
    'Kalaiyarasan R',
    'Madhavan N',
    'Nandha Gopal',
    'Raveenesshan',
  ]);

  // SRE / Service Operations (4 real humans ONLY) under Harishvar M
  assert.deepEqual(reportsOf(ORG_UIDS.HARISHVAR_M), [
    'Antony Balasingam J',
    'Ashvith V',
    'Deepshika S',
    'Durgaprasad Sivaprakasam',
  ]);
});

test('Service-account exclusion rule rejects Securden PAM & Access entries while keeping all 70 real people', () => {
  assert.equal(isExcludedServiceAccount({ fullName: 'aparajitha.l1', jobTitle: 'Engineer' }), true);
  assert.equal(isExcludedServiceAccount({ fullName: 'credila.l2', jobTitle: '' }), true);
  assert.equal(isExcludedServiceAccount({ fullName: 'fivestar.datavault.l1', jobTitle: 'PAM' }), true);
  assert.equal(
    isExcludedServiceAccount({ fullName: 'Vault Admin', jobTitle: 'Privileged Access Account' }),
    true,
  );
  assert.equal(
    isExcludedServiceAccount({ fullName: 'Securden Bot', jobTitle: 'L1 Access' }),
    true,
  );

  for (const person of REAL_1CH_ORG_DIRECTORY) {
    assert.equal(
      isExcludedServiceAccount(person),
      false,
      `Real employee "${person.fullName}" must not be excluded`,
    );
  }
});

test('validateOrgDirectoryEntries blocks self-references, multi-hop cycles, and duplicate entries', () => {
  const base = (overrides: Partial<OrgPersonRecord>): OrgPersonRecord => ({
    uid: 'u-1',
    fullName: 'Alice Example',
    jobTitle: 'Engineer',
    department: 'Delivery',
    email: 'alice@1cloudhub.com',
    verified: true,
    managerUid: '',
    country: 'Global',
    location: '1CloudHub',
    role: 'delivery',
    photoUrl: null,
    ...overrides,
  });

  // Self-reference
  assert.throws(
    () => validateOrgDirectoryEntries([base({ uid: 'u-self', managerUid: 'u-self' })]),
    /Self-reference violation/i,
  );

  // 2-node cycle
  assert.throws(
    () =>
      validateOrgDirectoryEntries([
        base({ uid: 'u-a', fullName: 'Person A', managerUid: 'u-b' }),
        base({ uid: 'u-b', fullName: 'Person B', managerUid: 'u-a' }),
      ]),
    /Cycle violation/i,
  );

  // Duplicate (name, manager) pair
  assert.throws(
    () =>
      validateOrgDirectoryEntries([
        base({ uid: 'u-mgr', fullName: 'Manager One', managerUid: '' }),
        base({ uid: 'u-dup-1', fullName: 'Duplicate Person', managerUid: 'u-mgr' }),
        base({ uid: 'u-dup-2', fullName: 'Duplicate Person', managerUid: 'u-mgr' }),
      ]),
    /Duplicate \(name, manager\) pair violation/i,
  );

  // Same person under two different managers
  assert.throws(
    () =>
      validateOrgDirectoryEntries([
        base({ uid: 'u-m1', fullName: 'Manager One', managerUid: '' }),
        base({ uid: 'u-m2', fullName: 'Manager Two', managerUid: '' }),
        base({ uid: 'u-p1', fullName: 'Shared Person', managerUid: 'u-m1' }),
        base({ uid: 'u-p2', fullName: 'Shared Person', managerUid: 'u-m2' }),
      ]),
    /more than one manager/i,
  );
});

test('Email verification flags, @1cloudhub.com domain, departments, and deep ancestor paths are accurate', () => {
  const verifiedPeople = REAL_1CH_ORG_DIRECTORY.filter((p) => p.verified);
  const unverifiedPeople = REAL_1CH_ORG_DIRECTORY.filter((p) => !p.verified);
  assert.equal(verifiedPeople.length, 15, 'All 15 leadership emails must be marked verified: true');
  assert.equal(unverifiedPeople.length, 55, 'Placeholder emails must be marked verified: false');

  for (const person of REAL_1CH_ORG_DIRECTORY) {
    assert.ok(
      person.email.toLowerCase().endsWith('@1cloudhub.com'),
      `Email ${person.email} must use @1cloudhub.com domain`,
    );
    assert.equal(person.photoUrl, null, 'Seed photos should stay null so initials avatars render cleanly');
  }

  const depts = new Set(REAL_1CH_ORG_DIRECTORY.map((p) => p.department));
  for (const expectedDept of [
    'Executive',
    'Presales',
    'Sales',
    'Operations',
    'Delivery',
    'GTM',
    'Strategy',
    'Global',
    'Management',
    'Technology',
    'Finance',
    'CEO Office',
  ]) {
    assert.ok(depts.has(expectedDept), `Expected department "${expectedDept}" in directory`);
  }

  const harishvarChain = getAncestorUids(REAL_1CH_ORG_DIRECTORY, ORG_UIDS.HARISHVAR_M);
  assert.deepEqual(harishvarChain, [
    ORG_UIDS.SHANKAR_VJ,
    ORG_UIDS.MAGESH_KUMAR,
    ORG_UIDS.DHIVYA_B,
  ]);
});
