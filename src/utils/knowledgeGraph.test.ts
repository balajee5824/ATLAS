import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEnterpriseKnowledgeGraph,
  findGraphRelatedDocuments,
  getNodeNeighborhood,
} from './knowledgeGraph.ts';

const SAMPLE_DOCS = [
  {
    id: 1,
    title: 'SOC 2 Type II & Cloud Security Governance Standard',
    summary: 'Official security controls covering AWS Bedrock and MAS TRM.',
    content: '1CH ATLAS and AWS Bedrock workloads must meet SOC 2 Type II and MAS TRM encryption requirements.',
    sourceApp: 'knowledge_library',
    categoryId: 1,
    country: 'Singapore',
    industry: 'Banking & Finance',
    department: 'Security',
    serviceLine: 'Security & Compliance',
    docType: 'policy',
    ownerUid: 'u1',
    ownerName: 'Iyda Mol',
    reviewerName: 'Magesh Kumar Selvaraj',
    approverName: 'Ajay Samuel A',
    status: 'published',
    verificationStatus: 'verified',
    accessLevel: 'public',
    allowedDepartments: [],
    tags: ['soc2', 'compliance'],
    assetKey: 'sec-gov-master',
    currentVersion: 3,
    embedding: [],
    updatedAt: '2026-12-10T00:00:00Z',
  },
  {
    id: 2,
    title: 'Slack #sec-deals Audit Evidence Thread',
    summary: 'Engineering discussion sharing SOC 2 evidence links for Five Star Banking.',
    content: 'Confirmed Five Star Banking audit package includes MAS TRM and SOC 2 evidence stored in SharePoint.',
    sourceApp: 'slack',
    categoryId: 1,
    country: 'Singapore',
    industry: 'Banking & Finance',
    department: 'Engineering',
    serviceLine: 'AI/ML',
    docType: 'thread',
    ownerUid: 'u2',
    ownerName: 'Dhivya B',
    status: 'published',
    verificationStatus: 'verified',
    accessLevel: 'public',
    allowedDepartments: [],
    tags: ['audit', 'slack'],
    extractedMetadata: {
      frameworks: ['SOC 2'],
      channel: '#sec-deals',
      participants: ['Iyda Mol', 'Dhivya B'],
    },
    currentVersion: 1,
    embedding: [],
    updatedAt: '2026-12-12T00:00:00Z',
  },
  {
    id: 3,
    title: 'Five Star Banking Bedrock Rollout Deck',
    summary: 'Client architecture deck deployed across 500+ branches.',
    content: 'GenAI loan automation on Amazon Bedrock serving Five Star Banking operations.',
    sourceApp: 'google_drive',
    categoryId: 2,
    country: 'India',
    industry: 'Banking & Finance',
    department: 'Presales',
    serviceLine: 'AI/ML',
    docType: 'pitch_deck',
    ownerUid: 'u3',
    ownerName: 'Ajay Samuel A',
    status: 'approved',
    verificationStatus: 'verified',
    accessLevel: 'public',
    allowedDepartments: [],
    tags: ['genai', 'banking'],
    currentVersion: 2,
    embedding: [],
    updatedAt: '2026-12-14T00:00:00Z',
  },
  {
    id: 4,
    title: 'Unverified Draft Executive Compensation Memo',
    summary: 'Internal draft compensation review.',
    content: 'Private restricted executive draft.',
    sourceApp: 'sharepoint',
    categoryId: 3,
    country: 'Global',
    industry: 'Cross-Industry',
    department: 'Finance',
    docType: 'memo',
    ownerUid: 'u9',
    ownerName: 'CFO Office',
    status: 'draft',
    verificationStatus: 'unverified',
    accessLevel: 'private',
    allowedDepartments: ['Finance'],
    tags: ['compensation'],
    currentVersion: 1,
    embedding: [],
    updatedAt: '2026-12-15T00:00:00Z',
  },
];

test('buildEnterpriseKnowledgeGraph builds rich multi-node graph and enforces user RBAC', () => {
  const salesUser = { uid: 'sales-1', role: 'sales', department: 'Sales' };
  const adminUser = { uid: 'admin-1', role: 'admin', department: 'IT' };

  const salesGraph = buildEnterpriseKnowledgeGraph({
    documents: SAMPLE_DOCS,
    collections: [
      {
        id: 10,
        name: 'ASEAN Banking Readiness',
        description: 'Deal collateral',
        items: [{ documentId: 1 }, { documentId: 3 }, { documentId: 4 }],
      },
    ],
    dealKits: [
      {
        id: 20,
        name: 'Enterprise BFSI Deal Kit',
        stage: 'Proposal',
        audience: 'CIO',
        documentIds: [1, 2],
      },
    ],
    user: salesUser,
  });

  // Sales user cannot see private draft document #4
  const salesDocIds = salesGraph.nodes
    .filter((n) => n.type === 'document')
    .map((n) => n.documentId);
  assert.deepEqual(salesDocIds.sort(), [1, 2, 3]);
  assert.equal(salesGraph.stats.repositoryCount, 3);
  assert.ok(salesGraph.stats.entityCount >= 3);
  assert.ok(salesGraph.stats.personCount >= 3);
  assert.ok(salesGraph.stats.projectCount >= 2);
  assert.ok(
    salesGraph.edges.some((e) => e.type === 'cross_repo_related' && e.crossRepository),
    'Expected cross-repository relationships across Knowledge Library, Slack, and Google Drive',
  );

  const adminGraph = buildEnterpriseKnowledgeGraph({
    documents: SAMPLE_DOCS,
    user: adminUser,
  });
  const adminDocIds = adminGraph.nodes
    .filter((n) => n.type === 'document')
    .map((n) => n.documentId);
  assert.ok(adminDocIds.includes(4), 'Admin graph includes private/draft docs');
});

test('getNodeNeighborhood and findGraphRelatedDocuments traverse 1-hop and 2-hop cross-repo connections', () => {
  const graph = buildEnterpriseKnowledgeGraph({
    documents: SAMPLE_DOCS.slice(0, 3),
    collections: [
      {
        id: 10,
        name: 'BFSI Security Pack',
        items: [{ documentId: 1 }, { documentId: 2 }],
      },
    ],
  });

  const hop1 = getNodeNeighborhood(graph, 'doc:1', 1);
  assert.ok(hop1);
  assert.ok(hop1!.neighborsByType.entity.some((e) => e.label === 'SOC 2'));
  assert.ok(hop1!.neighborsByType.person.some((p) => p.label === 'Iyda Mol'));

  const hop2 = getNodeNeighborhood(graph, 'doc:1', 2);
  assert.ok(hop2);
  assert.ok(
    hop2!.neighborsByType.document.some((d) => d.documentId === 2),
    'Expected Slack audit thread #2 reachable within 2 hops of Governance Standard #1',
  );

  // Query mentioning "Five Star Banking" or seeded from Doc #1 discovers Google Drive deck #3 / Slack thread #2
  const related = findGraphRelatedDocuments({
    graph,
    seedDocIds: [1],
    query: 'audit evidence for Five Star Banking',
    limit: 5,
  });
  const relatedIds = related.map((r) => r.documentId);
  assert.ok(relatedIds.includes(2), 'Expected Slack doc #2 via shared entity/project/person');
  assert.ok(relatedIds.includes(3), 'Expected Drive deck #3 via Five Star Banking graph entity');
  assert.ok(related.some((r) => r.crossRepository && r.viaEntities.length > 0));
});
