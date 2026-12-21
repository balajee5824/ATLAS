import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrgTree,
  canDirectlyEditContent,
  canPublishAsset,
  canUserAccessDocument,
  compareByReviewUrgency,
  computeManagementKpis,
  computeNextQuarterlyReviewDate,
  cosineSimilarity,
  detectDuplicateDocument,
  getReviewStalenessStatus,
  isDocumentOutdated,
  isReviewApproaching,
  matchesStalenessFilter,
  parseCsvDataset,
  rankSearchResults,
  splitDocumentSections,
  validateGovernanceTransition,
} from './knowledgeEngine.ts';
import { getRequiredOwnershipModel } from './taxonomy.ts';

test('canUserAccessDocument enforces source-system and role permissions', () => {
  const publicDoc = {
    accessLevel: 'public',
    allowedDepartments: ['Engineering'],
    department: 'Engineering',
    ownerUid: 'u1',
  };
  const deptDoc = {
    accessLevel: 'department',
    allowedDepartments: ['Finance'],
    department: 'Finance',
    ownerUid: 'u1',
  };
  const restrictedDoc = {
    accessLevel: 'restricted',
    allowedDepartments: ['Legal'],
    department: 'Legal',
    ownerUid: 'u1',
  };

  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'sales', department: 'Sales' }, publicDoc), true);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'sales', department: 'Sales' }, deptDoc), false);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'sales', department: 'Finance' }, deptDoc), true);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'sales', department: 'Sales' }, restrictedDoc), false);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'presales', department: 'Legal' }, restrictedDoc), true);
  assert.equal(canUserAccessDocument({ uid: 'u3', role: 'admin', department: 'IT' }, restrictedDoc), true);

  const privateDoc = {
    accessLevel: 'private',
    allowedDepartments: [],
    department: 'Finance',
    ownerUid: 'owner-1',
  };
  assert.equal(canUserAccessDocument({ uid: 'owner-1', role: 'presales', department: 'Finance' }, privateDoc), true);
  assert.equal(canUserAccessDocument({ uid: 'other-1', role: 'presales', department: 'Finance' }, privateDoc), false);
  assert.equal(canUserAccessDocument({ uid: 'admin-1', role: 'admin', department: 'IT' }, privateDoc), true);

  const multiTeamDoc = {
    accessLevel: 'department',
    allowedDepartments: ['Legal', 'Finance'],
    department: 'Brand/Marketing',
    ownerUid: 'owner-1',
  };
  assert.equal(canUserAccessDocument({ uid: 'u9', role: 'viewer', department: 'Legal' }, multiTeamDoc), true);
  assert.equal(canUserAccessDocument({ uid: 'u9', role: 'viewer', department: 'Brand/Marketing' }, multiTeamDoc), false);

  // Strict non-Admin verification gate
  const unverifiedPublished = { ...publicDoc, status: 'published', verificationStatus: 'unverified' };
  const verifiedDraft = { ...publicDoc, status: 'draft', verificationStatus: 'verified' };
  const deprecatedDoc = { ...publicDoc, status: 'published', verificationStatus: 'deprecated' };
  const verifiedPublished = { ...publicDoc, status: 'published', verificationStatus: 'verified' };
  const verifiedApproved = { ...publicDoc, status: 'approved', verificationStatus: 'verified' };

  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'sales', department: 'Sales' }, unverifiedPublished), false);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'presales', department: 'Sales' }, unverifiedPublished), false);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'delivery', department: 'Delivery' }, verifiedDraft), false);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'sales', department: 'Sales' }, deprecatedDoc), false);
  assert.equal(canUserAccessDocument({ uid: 'u1', role: 'presales', department: 'Presales' }, unverifiedPublished), true);
  assert.equal(canUserAccessDocument({ uid: 'u1', role: 'presales', department: 'Presales' }, verifiedDraft), true);
  assert.equal(canUserAccessDocument({ uid: 'u1', role: 'presales', department: 'Presales' }, deprecatedDoc), false);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'sales', department: 'Sales' }, verifiedPublished), true);
  assert.equal(canUserAccessDocument({ uid: 'u2', role: 'presales', department: 'Sales' }, verifiedApproved), true);
  assert.equal(canUserAccessDocument({ uid: 'u3', role: 'admin', department: 'IT' }, unverifiedPublished), true);
  assert.equal(canUserAccessDocument({ uid: 'u3', role: 'admin', department: 'IT' }, verifiedDraft), true);
  assert.equal(canUserAccessDocument({ uid: 'u3', role: 'admin', department: 'IT' }, deprecatedDoc), true);
});

test('rankSearchResults supports service line, deal stage, country, and industry filters for dual-discovery case studies', () => {
  const docs = [
    {
      id: 1,
      title: 'Regional Bank Core Migration Case Study',
      summary: 'Cloud migration for a tier-1 ASEAN retail bank.',
      content: 'Migrated 45 workloads with zero downtime in Singapore.',
      sourceApp: 'knowledge_library',
      categoryId: 5,
      subcategory: 'Migration',
      serviceLine: 'Migration',
      dealStage: 'Proposal',
      country: 'Singapore',
      industry: 'Banking & Finance',
      department: 'Brand/Marketing',
      docType: 'case_study',
      ownerUid: 'u1',
      ownerName: 'Brand Lead',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['migration', 'banking', 'aws'],
      embedding: [1, 0, 0],
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 2,
      title: 'Healthcare AI Triage Data Lake Case Study',
      summary: 'AI/ML patient triage pipeline.',
      content: 'Deployed clinical data lake and ML diagnostics in Malaysia.',
      sourceApp: 'knowledge_library',
      categoryId: 5,
      subcategory: 'AI/ML',
      serviceLine: 'AI/ML',
      dealStage: 'Solutioning',
      country: 'Malaysia',
      industry: 'Healthcare',
      department: 'Brand/Marketing',
      docType: 'case_study',
      ownerUid: 'u1',
      ownerName: 'Brand Lead',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['ai', 'healthcare'],
      embedding: [0, 1, 0],
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  assert.ok(cosineSimilarity([1, 0, 0], [1, 0, 0]) > 0.99);

  // Discover same case study by Service Line
  const byService = rankSearchResults(
    docs,
    { uid: 'u2', role: 'viewer', department: 'Sales' },
    '',
    { serviceLine: 'Migration' },
  );
  assert.equal(byService.length, 1);
  assert.equal(byService[0].id, 1);

  // Discover same case study by Industry without duplicating records
  const byIndustry = rankSearchResults(
    docs,
    { uid: 'u2', role: 'viewer', department: 'Sales' },
    '',
    { industry: 'Banking & Finance', dealStage: 'Proposal' },
  );
  assert.equal(byIndustry.length, 1);
  assert.equal(byIndustry[0].id, 1);
});

test('governance rules enforce ownership, approval-before-publish, Country Head restrictions, and edit lock on published assets', () => {
  // Mandatory ownership matrix
  assert.equal(getRequiredOwnershipModel('company-pitch-deck').ownerTeam, 'Brand/Marketing');
  assert.equal(getRequiredOwnershipModel('ndas-quote-templates', 'NDA Templates').ownerTeam, 'Legal');
  assert.equal(
    getRequiredOwnershipModel('ndas-quote-templates', 'Commercial & Quotation Templates').ownerTeam,
    'Finance',
  );
  assert.ok(getRequiredOwnershipModel('case-studies').reviewerTeam.includes('Delivery'));

  // Presales cannot independently publish master content
  const chPub = canPublishAsset({
    actorRole: 'presales',
    currentStatus: 'approved',
    ownerName: 'Iyda Mol',
  });
  assert.equal(chPub.allowed, false);

  // Cannot publish without prior approval
  const unapproved = canPublishAsset({
    actorRole: 'admin',
    currentStatus: 'in_review',
    ownerName: 'Iyda Mol',
  });
  assert.equal(unapproved.allowed, false);

  // Cannot publish without accountable owner
  const unowned = canPublishAsset({
    actorRole: 'admin',
    currentStatus: 'approved',
    ownerName: '',
  });
  assert.equal(unowned.allowed, false);

  // Admin CAN publish approved owned asset
  const ok = canPublishAsset({
    actorRole: 'admin',
    currentStatus: 'approved',
    ownerName: 'Iyda Mol',
  });
  assert.equal(ok.allowed, true);

  // Published assets cannot be silently modified directly
  assert.equal(canDirectlyEditContent('published'), false);
  assert.equal(canDirectlyEditContent('draft'), true);

  // Lifecycle transitions
  assert.equal(validateGovernanceTransition('draft', 'published'), false);
  assert.equal(validateGovernanceTransition('approved', 'published'), true);
});

test('quarterly review, duplicate detection, and management KPI computation work accurately', () => {
  const dup = detectDuplicateDocument(
    'Mutual NDA Standard Template 2026',
    'Confidentiality obligation mutual non disclosure agreement governing enterprise cloud engagements in Singapore and ASEAN.',
    [
      {
        id: 7,
        title: 'Mutual NDA Standard Template 2026',
        content:
          'Confidentiality obligation mutual non disclosure agreement governing enterprise cloud engagements in Singapore and ASEAN.',
      },
    ],
  );
  assert.ok(dup !== null && dup.duplicateOfId === 7);

  const now = new Date('2026-12-15T00:00:00Z');
  assert.equal(isDocumentOutdated('2026-11-30', now), true);
  assert.equal(isReviewApproaching('2026-12-28', 21, now), true);
  assert.equal(computeNextQuarterlyReviewDate(now), '2027-03-15');

  const kpis = computeManagementKpis({
    docs: [
      { status: 'published', ownerName: 'Ajay Samuel A', assetKey: 'master-company', country: 'Global', nextReviewDate: '2026-12-28' },
      { status: 'published', ownerName: 'Ajay Samuel A', assetKey: 'solution-migration', country: 'Singapore', isLocalized: true, isAuthorizedLocalization: true, nextReviewDate: '2027-03-01' },
      { status: 'draft', ownerName: '', assetKey: 'draft-1', country: 'Global', nextReviewDate: null },
    ],
    searches: [{ resultCount: 4, latencyMs: 120 }, { resultCount: 2, latencyMs: 180 }],
    blockedUnapprovedEditCount: 0,
    now,
  });

  assert.equal(kpis.maxOfficialVersionsPerAsset, 1);
  assert.equal(kpis.unapprovedEditsQuarter, 0);
  assert.equal(kpis.unauthorizedLocalVersions, 0);
  assert.equal(kpis.assetsWithoutOwner, 1);
  assert.equal(kpis.assetsNearingReview, 1);
  assert.ok(kpis.avgTimeToFindSeconds < 120);
});

test('parseCsvDataset, buildOrgTree, and splitDocumentSections work accurately', () => {
  const csv = `Country,Pipeline_USD,Deals\nSingapore,"$120,000",4\nMalaysia,"$80,000",2`;
  const parsed = parseCsvDataset(csv);
  assert.equal(parsed.totalRows, 2);
  assert.deepEqual(parsed.headers, ['Country', 'Pipeline_USD', 'Deals']);
  assert.equal(parsed.numericSummaries.length, 2);
  assert.equal(parsed.numericSummaries[0].sum, 200000);
  assert.ok(parsed.previewMarkdown.includes('| Singapore |'));

  const tree = buildOrgTree([
    { uid: 'ceo', fullName: 'Geraldine Viji Cruz Xavio', email: 'Geraldine@1cloudhub.com', department: 'Exec', country: 'SG', role: 'approver' },
    { uid: 'vp', fullName: 'Ajay Samuel A', email: 'ajay.samuel@1cloudhub.com', department: 'Brand', country: 'Global', role: 'editor', managerUid: 'ceo' },
    { uid: 'lead', fullName: 'July Palafox', email: 'july.palafox@1cloudhub.com', department: 'Sales', country: 'PH', role: 'country_head', managerUid: 'vp' },
  ]);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].person.uid, 'ceo');
  assert.equal(tree[0].children[0].children[0].person.uid, 'lead');

  const secs = splitDocumentSections('# Intro\nHello world\n## Governance\nRule 1');
  assert.equal(secs.length, 2);
  assert.equal(secs[0].heading, 'Intro');
  assert.equal(secs[1].heading, 'Governance');
});

import {
  computeVerifiedUntilDate,
  extractRelevantExcerpt,
  filterCollectionsList,
  filterVerificationQueue,
  getLiveVerificationTasksCount,
  resolveDocumentFileType,
  selectDistinctTopSources,
} from './knowledgeEngine.ts';

test('extractRelevantExcerpt keeps query-matching passages within maxChars budget', () => {
  const longDoc = [
    '# Executive Overview\nGeneral company background and office locations.',
    ...Array.from({ length: 12 }, (_, i) => `## Section ${i + 1}\n${'Filler operational paragraph text. '.repeat(20)}`),
    '## Approval Workflow Stages\nEvery asset must pass Draft, Peer Review, Formal Approver Sign-off, and Published status with a 90-day quarterly review.',
    '## Appendix\nAdditional notes.',
  ].join('\n\n');

  const excerpt = extractRelevantExcerpt(longDoc, 'approval workflow stages 90-day quarterly review', 900);
  assert.ok(excerpt.length <= 905);
  assert.ok(excerpt.includes('Approval Workflow Stages'));
  assert.ok(excerpt.includes('90-day quarterly review'));
});

test('selectDistinctTopSources deduplicates identical titles before applying limit', () => {
  const picked = selectDistinctTopSources(
    [
      { id: 1, title: 'Management Review' },
      { id: 2, title: '  management   review ' },
      { id: 3, title: 'Governance Policy' },
      { id: 4, title: 'Governance Policy' },
      { id: 5, title: 'AWS Migration Guide' },
    ],
    3,
  );
  assert.deepEqual(
    picked.map((p) => p.id),
    [1, 3, 5],
  );
});

test('resolveDocumentFileType maps PPT, Excel, PDF, Word, Images, and app types accurately', () => {
  assert.equal(resolveDocumentFileType({ fileName: 'Master-Deck.pptx', sourceApp: 'knowledge_library' }), 'ppt');
  assert.equal(resolveDocumentFileType({ fileName: 'Q4-Quote.xlsx', sourceApp: 'sharepoint' }), 'excel');
  assert.equal(resolveDocumentFileType({ fileName: 'Pipeline.csv', sourceApp: 'onedrive' }), 'excel');
  assert.equal(resolveDocumentFileType({ fileName: 'Mutual-NDA.pdf', sourceApp: 'knowledge_library' }), 'pdf');
  assert.equal(resolveDocumentFileType({ fileName: 'Contract.docx', sourceApp: 'sharepoint' }), 'word');
  assert.equal(resolveDocumentFileType({ fileName: 'Architecture-Diagram.png', sourceApp: 'google_drive' }), 'image');
  assert.equal(resolveDocumentFileType({ fileName: 'Goals.docx', sourceApp: 'google_drive' }), 'gdoc');
  assert.equal(resolveDocumentFileType({ fileName: 'thread.txt', sourceApp: 'slack' }), 'slack');
  assert.equal(resolveDocumentFileType({ fileName: 'EN-1181', sourceApp: 'jira' }), 'jira');
});

test('computeVerifiedUntilDate, filterVerificationQueue, and filterCollectionsList behave consistently', () => {
  const base = new Date('2026-01-01T00:00:00Z');
  assert.equal(computeVerifiedUntilDate('1 week', base), '2026-01-08');
  assert.equal(computeVerifiedUntilDate('2 weeks', base), '2026-01-15');
  assert.equal(computeVerifiedUntilDate('1 month', base), '2026-02-01');
  assert.equal(computeVerifiedUntilDate('3 months', base), '2026-04-01');
  assert.equal(computeVerifiedUntilDate('6 months', base), '2026-07-01');
  assert.equal(computeVerifiedUntilDate('1 year', base), '2027-01-01');

  const docs = [
    {
      verificationStatus: 'unverified',
      verificationRequestedBy: 'Alex',
      verificationReason: 'Popular document',
      ownerName: 'Ajay Samuel A',
      sourceApp: 'google_drive',
      viewCount: 120,
    },
    {
      verificationStatus: 'verified',
      ownerName: 'Ajay Samuel A',
      sourceApp: 'confluence',
      viewCount: 40,
    },
  ];
  const tasks = filterVerificationQueue(docs, {
    tab: 'tasks',
    statusFilter: 'unverified',
    sourceFilter: 'all',
  });
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].sourceApp, 'google_drive');

  const cols = [
    { name: 'Pillars', description: 'Strategy', creatorName: 'Sridhar' },
    { name: 'Benefits', description: 'HR', creatorName: 'Iyda' },
  ];
  assert.equal(filterCollectionsList(cols, 'pillar', 'all').length, 1);
  assert.equal(filterCollectionsList(cols, '', 'Iyda').length, 1);
});

test('filterVerificationQueue and getLiveVerificationTasksCount strictly exclude unpublished workflow statuses', () => {
  const docs = [
    { id: 1, status: 'draft', verificationStatus: 'unverified', sourceApp: 'knowledge_library' },
    { id: 2, status: 'in_review', verificationStatus: 'unverified', sourceApp: 'knowledge_library' },
    { id: 3, status: 'approved', verificationStatus: 'unverified', sourceApp: 'knowledge_library' },
    { id: 4, status: 'rejected', verificationStatus: 'unverified', sourceApp: 'knowledge_library' },
    { id: 5, status: 'archived', verificationStatus: 'unverified', sourceApp: 'knowledge_library' },
    {
      id: 6,
      status: 'published',
      verificationStatus: 'unverified',
      sourceApp: 'sharepoint',
      viewCount: 50,
    },
    {
      id: 7,
      status: 'published',
      verificationStatus: 'verified',
      isOutdated: true,
      nextReviewDate: '2025-01-01',
      sourceApp: 'knowledge_library',
      viewCount: 25,
    },
    {
      id: 8,
      status: 'published',
      verificationStatus: 'verified',
      isOutdated: false,
      nextReviewDate: '2099-01-01',
      sourceApp: 'knowledge_library',
      viewCount: 80,
    },
  ];

  assert.equal(getLiveVerificationTasksCount(docs), 2);

  const actionNeeded = filterVerificationQueue(docs, {
    tab: 'tasks',
    statusFilter: 'all',
    sourceFilter: 'all',
  });
  assert.deepEqual(
    actionNeeded.map((d) => d.id),
    [6, 7],
  );

  const allLive = filterVerificationQueue(docs, {
    tab: 'all_live',
    statusFilter: 'all',
    sourceFilter: 'all',
  });
  assert.deepEqual(
    allLive.map((d) => d.id),
    [8, 6, 7],
  );
});

test('getReviewStalenessStatus, matchesStalenessFilter, and compareByReviewUrgency flag overdue and approaching reviews cleanly', () => {
  const now = new Date('2026-12-17T10:00:00Z');
  const overdue17 = getReviewStalenessStatus('2026-11-30', now);
  assert.equal(overdue17.state, 'overdue');
  assert.equal(overdue17.daysOverdue, 17);
  assert.equal(overdue17.label, 'Review overdue by 17 days');

  const overdue1 = getReviewStalenessStatus('2026-12-16', now);
  assert.equal(overdue1.state, 'overdue');
  assert.equal(overdue1.label, 'Review overdue by 1 day');

  const dueSoon = getReviewStalenessStatus('2026-12-22', now);
  assert.equal(dueSoon.state, 'due_soon');
  assert.equal(dueSoon.daysUntil, 5);
  assert.equal(dueSoon.label, 'Review due in 5 days');

  const dueToday = getReviewStalenessStatus('2026-12-17', now);
  assert.equal(dueToday.state, 'due_soon');
  assert.equal(dueToday.label, 'Review due today');

  const archived = getReviewStalenessStatus('2026-10-01', now, 21, 'archived');
  assert.equal(archived.state, 'none');

  const docs = [
    { id: 1, nextReviewDate: '2027-03-01', status: 'published', updatedAt: '2026-12-10' },
    { id: 2, nextReviewDate: '2026-12-22', status: 'published', updatedAt: '2026-12-11' },
    { id: 3, nextReviewDate: '2026-11-30', status: 'published', updatedAt: '2026-12-01' },
    { id: 4, nextReviewDate: '2026-10-01', status: 'published', updatedAt: '2026-12-01' },
    { id: 5, nextReviewDate: null, status: 'draft', updatedAt: '2026-12-15' },
  ];

  const sorted = [...docs].sort((a, b) => compareByReviewUrgency(a, b, now));
  assert.deepEqual(
    sorted.map((d) => d.id),
    [4, 3, 2, 1, 5],
  );
  assert.equal(matchesStalenessFilter(docs[3], 'overdue', now), true);
  assert.equal(matchesStalenessFilter(docs[1], 'due_soon', now), true);
  assert.equal(matchesStalenessFilter(docs[0], 'needs_review', now), false);
});

import {
  buildConversationalRetrievalQuery,
  evaluateRetrievalRelevance,
} from './knowledgeEngine.ts';

test('rankSearchResults combines keyword search with fileFormat, department, uploaded/modified date range, and owner filters', () => {
  const docs = [
    {
      id: 101,
      title: 'FY26 Cloud Migration Pitch Deck',
      summary: 'Executive AWS migration narrative.',
      content: 'Comprehensive cloud migration roadmap for APAC enterprise accounts.',
      sourceApp: 'knowledge_library',
      categoryId: 1,
      country: 'Singapore',
      industry: 'Cross-Industry',
      department: 'Brand/Marketing',
      docType: 'pitch_deck',
      fileName: 'FY26-Cloud-Migration.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ownerUid: 'u1',
      ownerName: 'Ajay Samuel A',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['migration', 'pitch'],
      embedding: [],
      createdAt: '2026-09-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    },
    {
      id: 102,
      title: 'Cloud Migration Commercial Pricing Model',
      summary: 'Pricing sheet for migration deals.',
      content: 'Cloud migration unit economics and approval margins.',
      sourceApp: 'sharepoint',
      categoryId: 2,
      country: 'Singapore',
      industry: 'Cross-Industry',
      department: 'Finance',
      docType: 'template',
      fileName: 'Migration-Pricing.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ownerUid: 'u2',
      ownerName: 'Magesh Kumar Selvaraj',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['migration', 'pricing'],
      embedding: [],
      createdAt: '2026-11-20T00:00:00Z',
      updatedAt: '2026-11-25T00:00:00Z',
    },
    {
      id: 103,
      title: 'APAC Data Residency Policy',
      summary: 'Regional data residency compliance PDF.',
      content: 'Data residency controls for Singapore, Malaysia, and Indonesia workloads.',
      sourceApp: 'knowledge_library',
      categoryId: 3,
      country: 'Singapore',
      industry: 'Cross-Industry',
      department: 'Legal',
      docType: 'policy',
      fileName: 'APAC-Data-Residency.pdf',
      mimeType: 'application/pdf',
      ownerUid: 'u3',
      ownerName: 'Iyda Mol',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: ['Legal', 'Security'],
      tags: ['residency', 'compliance'],
      embedding: [],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-14T00:00:00Z',
    },
  ];
  const viewer = { uid: 'u9', role: 'viewer', department: 'Sales' };

  // Keyword + File Type (PPTX)
  const pptxOnly = rankSearchResults(docs, viewer, 'cloud migration', { fileFormat: 'pptx' });
  assert.deepEqual(pptxOnly.map((d) => d.id), [101]);

  // Keyword + Department + Owner
  const financeMagesh = rankSearchResults(docs, viewer, 'migration', {
    department: 'Finance',
    ownerName: 'Magesh',
  });
  assert.deepEqual(financeMagesh.map((d) => d.id), [102]);

  // Uploaded Date (createdAt) vs Last Modified (updatedAt)
  const uploadedNov = rankSearchResults(docs, viewer, '', {
    dateRangeType: 'created',
    dateFrom: '2026-11-01',
    dateTo: '2026-11-30',
  });
  assert.deepEqual(uploadedNov.map((d) => d.id), [102]);

  const modifiedDec = rankSearchResults(docs, viewer, '', {
    dateRangeType: 'updated',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
  });
  assert.deepEqual(modifiedDec.map((d) => d.id).sort(), [101, 103]);
});

test('buildConversationalRetrievalQuery carries forward prior topic for follow-up questions', () => {
  const history = [
    { role: 'user', content: 'What is our APAC data residency policy for banking clients?' },
    { role: 'assistant', content: 'APAC banking workloads must stay in Singapore.' },
  ];

  const followUp = buildConversationalRetrievalQuery('What about for the EU region?', history);
  assert.equal(followUp.isFollowUp, true);
  assert.ok(followUp.retrievalQuery.toLowerCase().includes('residency'));
  assert.ok(followUp.retrievalQuery.toLowerCase().includes('eu'));

  const freshUnrelated = buildConversationalRetrievalQuery(
    'Summarize our Q4 healthcare sales pipeline and top enterprise opportunities across Malaysia',
    history,
  );
  assert.equal(freshUnrelated.isFollowUp, false);
  assert.equal(
    freshUnrelated.retrievalQuery,
    'Summarize our Q4 healthcare sales pipeline and top enterprise opportunities across Malaysia',
  );
});

test('evaluateRetrievalRelevance blocks unrelated queries below threshold and passes strong company matches', () => {
  const docs = [
    {
      id: 1,
      title: 'APAC Data Residency Policy',
      summary: 'Data sovereignty rules for Singapore and Malaysia.',
      content: 'Customer PII must remain within approved APAC regions with KMS encryption.',
      sourceApp: 'knowledge_library',
      categoryId: 1,
      country: 'Singapore',
      industry: 'Cross-Industry',
      department: 'Legal',
      docType: 'policy',
      ownerUid: 'u1',
      ownerName: 'Iyda Mol',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['residency', 'pii', 'apac'],
      embedding: [],
      updatedAt: '2026-12-10T00:00:00Z',
    },
  ];
  const viewer = { uid: 'u2', role: 'viewer', department: 'Sales' };

  const relevantRanked = rankSearchResults(docs, viewer, 'APAC data residency policy');
  const relevantEval = evaluateRetrievalRelevance({
    query: 'APAC data residency policy',
    ranked: relevantRanked,
  });
  assert.equal(relevantEval.sufficient, true);
  assert.equal(relevantEval.matchedSources.length, 1);

  const unrelatedRanked = rankSearchResults(docs, viewer, 'quantum submarine recipe on Mars');
  const unrelatedEval = evaluateRetrievalRelevance({
    query: 'quantum submarine recipe on Mars',
    ranked: unrelatedRanked,
  });
  assert.equal(unrelatedEval.sufficient, false);
  assert.equal(unrelatedEval.matchedSources.length, 0);
});

test('rankSearchResults and evaluateRetrievalRelevance prioritize real financial case studies over internal governance decks', () => {
  const docs = [
    {
      id: 80,
      title: 'MANAGEMENT REVIEW  ·  DECEMBER 2026',
      summary: 'Internal rollout plan to organize pitch decks, case studies, and financial controls.',
      content: 'Content governance rollout plan for pitch decks, case studies, and templates.',
      sourceApp: 'knowledge_library',
      categoryId: 1,
      country: 'Global',
      industry: 'Cross-Industry',
      department: 'Operations',
      docType: 'pitch_deck',
      ownerUid: 'u1',
      ownerName: 'Sridhar Mani Rao',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['governance', 'rollout'],
      embedding: [],
      updatedAt: '2026-12-10T00:00:00Z',
    },
    {
      id: 88,
      title: 'Data Lake Case Studies',
      summary: 'Proposal for implementing a retail data lake for Lynk.',
      content: 'Retail analytics data lake proposal and pricing for Lynk.',
      sourceApp: 'knowledge_library',
      categoryId: 1,
      country: 'Singapore',
      industry: 'Banking & Finance',
      department: 'Sales',
      docType: 'case_study',
      ownerUid: 'u1',
      ownerName: 'Ajay Samuel A',
      status: 'approved',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['data lake', 'analytics'],
      embedding: [],
      updatedAt: '2026-12-10T00:00:00Z',
    },
    {
      id: 19,
      title: 'Case Study: Tier-1 ASEAN Bank Core Cloud Migration',
      summary: 'Delivery fact-checked case study migrating 48 banking workloads with 34% savings.',
      content: '# Case Study: Tier-1 ASEAN Bank Core Cloud Migration\n48 banking workloads migrated with zero downtime.',
      sourceApp: 'knowledge_library',
      categoryId: 1,
      country: 'Singapore',
      industry: 'Banking & Finance',
      department: 'Delivery',
      docType: 'case_study',
      ownerUid: 'u1',
      ownerName: 'Magesh Kumar Selvaraj',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['bank', 'migration'],
      embedding: [],
      updatedAt: '2026-12-10T00:00:00Z',
    },
    {
      id: 112,
      title: '1CloudHub Five Star GenAI Success Stories',
      summary: 'GenAI across the loan lifecycle at Five Star Business Finance across 250+ branches.',
      content: 'Five Star Business Finance NBFC loan lifecycle GenAI automation on Amazon Bedrock.',
      sourceApp: 'knowledge_library',
      categoryId: 1,
      country: 'India',
      industry: 'Banking & Finance',
      department: 'Presales',
      docType: 'pitch_deck',
      ownerUid: 'u1',
      ownerName: 'Ajay Samuel A',
      status: 'approved',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['genai', 'nbfc', 'loan'],
      embedding: [],
      updatedAt: '2026-12-10T00:00:00Z',
    },
  ];
  const viewer = { uid: 'u2', role: 'sales', department: 'Sales' };

  for (const query of ['financial case studies', 'give me financial case studies', 'finance case studies']) {
    const ranked = rankSearchResults(docs, viewer, query);
    const relevance = evaluateRetrievalRelevance({ query, ranked });
    assert.equal(relevance.sufficient, true, `Expected sufficient relevance for "${query}"`);
    const topIds = relevance.matchedSources.map((d) => d.id);
    assert.ok(topIds.includes(19), `Expected bank case study #19 in matched sources for "${query}", got ${topIds}`);
    assert.ok(topIds.includes(112), `Expected Five Star #112 in matched sources for "${query}", got ${topIds}`);
    assert.ok(!topIds.includes(80), `Expected internal management review #80 excluded for "${query}"`);
    assert.ok(!topIds.includes(88), `Expected non-financial #88 excluded for "${query}"`);
  }
});

test('extractRelevantExcerpt extracts financial slide sections from large multi-industry decks', () => {
  const multiIndustryDeck = [
    '[Slide 1]\nSuccess stories by industry\n42 customer stories across 8 industries.',
    '[Slide 2]\nTable of Contents\n01 Financial services\n02 Healthcare\n03 Manufacturing',
    '[Slide 3]\n01 Financial services and insurance\nFive Star Business Finance, AXS, CreditMantri, Fincare Small Finance Bank.',
    '[Slide 4]\nFinancial services and insurance · Five Star Business Finance\nRBI-regulated NBFC across 547 branches exiting owned data centres onto AWS.',
    '[Slide 16]\n03 Manufacturing and automotive\nPlant modernization and ERP telemetry workloads.',
    '[Slide 27]\n05 Transport and logistics\nFleet and port routing dashboards.',
  ].join('\n\n');

  const excerpt = extractRelevantExcerpt(multiIndustryDeck, 'financial case studies', 320);
  assert.match(excerpt, /Five Star Business Finance/);
  assert.doesNotMatch(excerpt, /Manufacturing and automotive/);
});

import {
  broadenRetrievalSearch,
  classifyConversationTurn,
  detectSourceConflictsAndVersions,
} from './knowledgeEngine.ts';

test('classifyConversationTurn distinguishes greetings, clarifying prompts, follow-ups, and specific queries', () => {
  const greeting = classifyConversationTurn('Hi there! What can you help me with?');
  assert.equal(greeting.kind, 'greeting_or_chitchat');

  const vagueSingle = classifyConversationTurn('policy', []);
  assert.equal(vagueSingle.kind, 'clarification_needed');
  assert.ok(vagueSingle.clarifyingQuestions.length >= 1);

  const danglingRef = classifyConversationTurn('summarize that', []);
  assert.equal(danglingRef.kind, 'clarification_needed');

  const followUpWithContext = classifyConversationTurn('summarize that', [
    { role: 'user', content: 'Find the APAC data residency policy' },
    { role: 'assistant', content: 'Here is the APAC data residency policy...' },
  ]);
  assert.equal(followUpWithContext.kind, 'specific_query');

  const domainQuery = classifyConversationTurn('What financial case studies do we have?');
  assert.equal(domainQuery.kind, 'specific_query');
});

test('broadenRetrievalSearch discovers relevant docs via broadened sub-terms while excluding unrelated noise', () => {
  const docs = [
    {
      id: 201,
      title: 'Enterprise Disaster Recovery & Failover Standard',
      summary: 'Multi-region RPO/RTO targets and annual DR drill checklist.',
      content: 'Tier-1 banking workloads require 15 minutes RTO and automated failover testing across AZs.',
      sourceApp: 'confluence',
      categoryId: 1,
      country: 'Singapore',
      industry: 'Banking & Finance',
      department: 'Engineering',
      docType: 'policy',
      ownerUid: 'u1',
      ownerName: 'Magesh Kumar Selvaraj',
      status: 'published',
      verificationStatus: 'verified',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['dr', 'rto', 'failover'],
      embedding: [],
      updatedAt: '2026-12-10T00:00:00Z',
    },
  ];
  const viewer = { uid: 'u2', role: 'viewer', department: 'Sales' };

  const hits = broadenRetrievalSearch({
    docs,
    user: viewer,
    query: 'business continuity recovery procedures failover drills',
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, 201);

  const nonsense = broadenRetrievalSearch({
    docs,
    user: viewer,
    query: 'quantum submarine recipe on Mars',
  });
  assert.equal(nonsense.length, 0);
});

test('detectSourceConflictsAndVersions flags conflicting metrics and draft vs published differences', () => {
  const report = detectSourceConflictsAndVersions([
    {
      id: 301,
      title: 'Incident Escalation & P1 SLA Policy',
      status: 'published',
      country: 'Global',
      currentVersion: 3,
      assetKey: 'sla-policy',
      summary: 'Published master SLA policy.',
      content: 'Priority P1 incidents require response within 15 minutes and escalation in 30 minutes.',
    },
    {
      id: 302,
      title: 'Incident Escalation & P1 SLA Policy — APAC Draft',
      status: 'in_review',
      country: 'Singapore',
      currentVersion: 4,
      assetKey: 'sla-policy',
      summary: 'Proposed regional update.',
      content: 'Priority P1 incidents require response within 30 minutes and escalation in 60 minutes.',
    },
  ]);

  assert.equal(report.hasConflicts, true);
  assert.ok(report.conflictNotes.length >= 1);
  assert.ok(report.recencyNotes.length >= 1);
  assert.match(report.summaryText, /SOURCE #301/);
  assert.match(report.summaryText, /SOURCE #302/);
});
