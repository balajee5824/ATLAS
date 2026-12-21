import type { AccessSubject, SearchableDocument } from './knowledgeEngine';
import {
  canUserAccessDocument,
  extractMeaningfulTokens,
  tokenize,
} from './knowledgeEngine';

export type KnowledgeGraphNodeType =
  | 'document'
  | 'repository'
  | 'entity'
  | 'topic'
  | 'person'
  | 'project';

export type KnowledgeGraphEdgeType =
  | 'belongs_to_repo'
  | 'authored_by'
  | 'reviewed_by'
  | 'approved_by'
  | 'mentions_person'
  | 'about_topic'
  | 'references_entity'
  | 'part_of_project'
  | 'localized_from'
  | 'version_variant'
  | 'cross_repo_related';

export interface KnowledgeGraphNode {
  id: string;
  type: KnowledgeGraphNodeType;
  label: string;
  sublabel?: string;
  description?: string;
  degree: number;
  weight: number;
  documentId?: number;
  sourceApp?: string;
  sourceUrl?: string;
  status?: string;
  verificationStatus?: string;
  country?: string;
  department?: string;
  serviceLine?: string;
  industry?: string;
  dealStage?: string;
  fileName?: string;
  currentVersion?: number;
  ownerName?: string;
  updatedAt?: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface KnowledgeGraphEdge {
  id: string;
  source: string;
  target: string;
  type: KnowledgeGraphEdgeType;
  label: string;
  weight: number;
  crossRepository?: boolean;
  sharedConcepts?: string[];
}

export interface KnowledgeGraphStats {
  totalNodes: number;
  totalEdges: number;
  documentCount: number;
  repositoryCount: number;
  entityCount: number;
  topicCount: number;
  personCount: number;
  projectCount: number;
  crossRepoEdgeCount: number;
  repositories: string[];
}

export interface EnterpriseKnowledgeGraph {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  stats: KnowledgeGraphStats;
  generatedAt: string;
}

export interface KnowledgeGraphCollectionInput {
  id: number;
  name: string;
  description?: string;
  creatorName?: string;
  items: Array<{
    documentId?: number | null;
    title?: string;
  }>;
}

export interface KnowledgeGraphDealKitInput {
  id: number;
  name: string;
  description?: string;
  stage?: string;
  audience?: string;
  documentIds: number[];
}

export type GraphDocumentInput = SearchableDocument & {
  sourceUrl?: string;
  fileName?: string;
  reviewerTeam?: string | null;
  currentVersion?: number;
  duplicateOfId?: number | null;
  masterAssetId?: number | null;
  extractedMetadata?: Record<string, unknown> | null;
};

export interface BuildKnowledgeGraphInput {
  documents: GraphDocumentInput[];
  collections?: KnowledgeGraphCollectionInput[];
  dealKits?: KnowledgeGraphDealKitInput[];
  user?: AccessSubject;
  maxEntitiesPerDoc?: number;
  maxCrossRepoLinksPerDoc?: number;
}

const REPO_LABELS: Record<string, string> = {
  knowledge_library: 'Knowledge Library',
  sharepoint: 'SharePoint',
  google_drive: 'Google Drive',
  onedrive: 'OneDrive',
  slack: 'Slack',
  teams: 'Microsoft Teams',
  gmail: 'Gmail',
  outlook: 'Outlook',
  confluence: 'Confluence',
  jira: 'Jira',
  figma: 'Figma',
};

export function formatRepositoryLabel(sourceApp: string): string {
  const key = (sourceApp || 'knowledge_library').trim().toLowerCase();
  return (
    REPO_LABELS[key] ||
    key
      .split(/[_\s-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  );
}

const KNOWN_ENTERPRISE_ENTITIES: Array<{ canonical: string; pattern: RegExp }> = [
  { canonical: 'AWS', pattern: /\b(aws|amazon web services)\b/i },
  { canonical: 'Amazon Bedrock', pattern: /\b(amazon bedrock|bedrock)\b/i },
  { canonical: 'AWS EKS', pattern: /\b(eks|elastic kubernetes)\b/i },
  { canonical: 'AWS Lambda', pattern: /\baws lambda\b/i },
  { canonical: 'Generative AI', pattern: /\b(genai|generative ai|llm|agentic ai)\b/i },
  { canonical: 'FinOps', pattern: /\bfinops\b/i },
  { canonical: 'Zero Trust', pattern: /\bzero[\s-]trust\b/i },
  { canonical: 'SOC 2', pattern: /\bsoc\s*2(?:\s*type\s*ii)?\b/i },
  { canonical: 'ISO 27001', pattern: /\biso\s*27001\b/i },
  { canonical: 'GDPR', pattern: /\bgdpr\b/i },
  { canonical: 'PDPA', pattern: /\bpdpa\b/i },
  { canonical: 'HIPAA', pattern: /\bhipaa\b/i },
  { canonical: 'PCI-DSS', pattern: /\bpci[\s-]?dss\b/i },
  { canonical: 'MAS TRM', pattern: /\bmas[\s-]?trm\b/i },
  { canonical: 'BNM RMiT', pattern: /\bbnm[\s-]?rmit\b/i },
  { canonical: 'Five Star Banking', pattern: /\bfive\s*star\b/i },
  { canonical: 'Cloud Migration', pattern: /\b(cloud migration|map 2\.0|migration readiness)\b/i },
  { canonical: 'Disaster Recovery', pattern: /\b(disaster recovery|dr drill|failover)\b/i },
  { canonical: 'Data Governance', pattern: /\bdata governance\b/i },
  { canonical: 'Kubernetes', pattern: /\b(kubernetes|k8s)\b/i },
  { canonical: 'Terraform', pattern: /\bterraform\b/i },
  { canonical: 'Snowflake', pattern: /\bsnowflake\b/i },
  { canonical: 'SAP', pattern: /\bsap(?:\s+s\/4hana|\s+erp)?\b/i },
  { canonical: 'Salesforce', pattern: /\bsalesforce\b/i },
  { canonical: 'Datadog', pattern: /\bdatadog\b/i },
  { canonical: '1CH ATLAS', pattern: /\b1ch\s*atlas\b/i },
  { canonical: 'SLA & Escalation', pattern: /\b(sla|p1 incident|escalation)\b/i },
  { canonical: 'Deal Desk & Pricing', pattern: /\b(deal desk|commercial terms|discount matrix|pricing)\b/i },
];

const GENERIC_PERSON_EXCLUSIONS = new Set([
  'unassigned',
  'pending',
  'system',
  'admin',
  'team',
  'unknown',
  'none',
  'n/a',
]);

function normalizeKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function cleanPersonName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 64) return null;
  if (GENERIC_PERSON_EXCLUSIONS.has(trimmed.toLowerCase())) return null;
  if (/^(brand|legal|finance|sales|delivery|security|hr|engineering|operations)\s*(team)?$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function extractStringArray(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) {
    return val
      .map((item) => String(item || '').trim())
      .filter((s) => s.length >= 2 && s.length <= 64);
  }
  if (typeof val === 'string') {
    return val
      .split(/[,;|]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 64);
  }
  return [];
}

function extractDocEntitiesAndProjects(
  doc: GraphDocumentInput,
  maxEntities = 8,
): {
  entities: string[];
  people: string[];
  projects: string[];
  topics: string[];
} {
  const entities = new Map<string, string>();
  const addEntity = (label: string) => {
    const clean = label.trim();
    if (clean.length < 2 || clean.length > 56) return;
    const key = normalizeKey(clean);
    if (!key || entities.has(key)) return;
    entities.set(key, clean);
  };

  const people = new Map<string, string>();
  const addPerson = (raw: string | null | undefined) => {
    const clean = cleanPersonName(raw);
    if (!clean) return;
    const key = normalizeKey(clean);
    if (key && !people.has(key)) people.set(key, clean);
  };

  const projects = new Map<string, string>();
  const addProject = (raw: string | null | undefined) => {
    if (!raw) return;
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (clean.length < 2 || clean.length > 64) return;
    const key = normalizeKey(clean);
    if (key && !projects.has(key)) projects.set(key, clean);
  };

  const topics = new Map<string, string>();
  const addTopic = (raw: string | null | undefined) => {
    if (!raw) return;
    const clean = raw.replace(/\s+/g, ' ').trim();
    const lower = clean.toLowerCase();
    if (
      clean.length < 2 ||
      clean.length > 48 ||
      lower === 'general' ||
      lower === 'all' ||
      lower === 'cross-industry' ||
      lower === 'enterprise'
    ) {
      return;
    }
    const key = normalizeKey(clean);
    if (key && !topics.has(key)) topics.set(key, clean);
  };

  const meta = (doc.extractedMetadata ?? {}) as Record<string, unknown>;
  for (const field of ['frameworks', 'regulations', 'keyEntities', 'hubs', 'corridors', 'systems', 'standards']) {
    for (const val of extractStringArray(meta[field])) {
      addEntity(val);
    }
  }
  if (typeof meta.officialDocumentCode === 'string' && meta.officialDocumentCode.trim()) {
    addEntity(meta.officialDocumentCode.trim());
  }

  for (const pField of ['participants', 'mentions', 'stakeholders']) {
    for (const p of extractStringArray(meta[pField])) {
      addPerson(p);
    }
  }
  for (const singlePerson of ['decisionMaker', 'pendingApprovalBy', 'auditor', 'requester']) {
    if (typeof meta[singlePerson] === 'string') {
      addPerson(meta[singlePerson] as string);
    }
  }

  for (const projField of ['channel', 'warRoomChannel', 'project', 'initiative', 'epic']) {
    if (typeof meta[projField] === 'string') {
      addProject(meta[projField] as string);
    }
  }

  const haystack = `${doc.title}\n${doc.summary}\n${(doc.tags ?? []).join(' ')}\n${doc.content.slice(0, 3500)}`;
  for (const entry of KNOWN_ENTERPRISE_ENTITIES) {
    if (entities.size >= maxEntities) break;
    if (entry.pattern.test(haystack)) {
      addEntity(entry.canonical);
    }
  }

  addTopic(doc.serviceLine);
  addTopic(doc.industry);
  addTopic(doc.subcategory);
  if (doc.country && doc.country.toLowerCase() !== 'global') {
    addTopic(doc.country);
  }
  for (const tag of doc.tags ?? []) {
    if (tag.toLowerCase() === 'demo-upload') continue;
    addTopic(
      tag
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase()),
    );
  }

  return {
    entities: Array.from(entities.values()).slice(0, maxEntities),
    people: Array.from(people.values()),
    projects: Array.from(projects.values()),
    topics: Array.from(topics.values()).slice(0, 7),
  };
}

export function buildEnterpriseKnowledgeGraph(
  input: BuildKnowledgeGraphInput,
): EnterpriseKnowledgeGraph {
  const accessibleDocs = input.user
    ? input.documents.filter((doc) => canUserAccessDocument(input.user!, doc))
    : input.documents;

  const nodeMap = new Map<string, KnowledgeGraphNode>();
  const edgeMap = new Map<string, KnowledgeGraphEdge>();
  const docConcepts = new Map<number, Set<string>>();

  const ensureNode = (node: Omit<KnowledgeGraphNode, 'degree'>): KnowledgeGraphNode => {
    const existing = nodeMap.get(node.id);
    if (existing) {
      existing.weight += 1;
      if (!existing.description && node.description) existing.description = node.description;
      return existing;
    }
    const created: KnowledgeGraphNode = { ...node, degree: 0 };
    nodeMap.set(node.id, created);
    return created;
  };

  const addEdge = (edge: Omit<KnowledgeGraphEdge, 'id'>) => {
    if (edge.source === edge.target) return;
    const isUndirected = edge.type === 'cross_repo_related' || edge.type === 'version_variant';
    const [a, b] =
      isUndirected && edge.source > edge.target
        ? [edge.target, edge.source]
        : [edge.source, edge.target];
    const id = `${a}::${edge.type}::${b}`;
    const existing = edgeMap.get(id);
    if (existing) {
      existing.weight = Math.max(existing.weight, edge.weight);
      if (edge.sharedConcepts?.length) {
        existing.sharedConcepts = Array.from(
          new Set([...(existing.sharedConcepts ?? []), ...edge.sharedConcepts]),
        );
      }
      return;
    }
    edgeMap.set(id, {
      id,
      source: a,
      target: b,
      type: edge.type,
      label: edge.label,
      weight: edge.weight,
      crossRepository: edge.crossRepository,
      sharedConcepts: edge.sharedConcepts,
    });
  };

  const docById = new Map<number, GraphDocumentInput>();
  const assetKeyGroups = new Map<string, number[]>();

  for (const doc of accessibleDocs) {
    docById.set(doc.id, doc);
    const docNodeId = `doc:${doc.id}`;
    const repoKey = (doc.sourceApp || 'knowledge_library').trim().toLowerCase();
    const repoLabel = formatRepositoryLabel(repoKey);

    ensureNode({
      id: docNodeId,
      type: 'document',
      label: doc.title,
      sublabel: `${repoLabel} · ${doc.country || 'Global'} · v${doc.currentVersion ?? 1}`,
      description: doc.summary,
      weight: doc.status === 'published' ? 3 : 2,
      documentId: doc.id,
      sourceApp: repoKey,
      sourceUrl: doc.sourceUrl,
      status: doc.status,
      verificationStatus: doc.verificationStatus ?? undefined,
      country: doc.country,
      department: doc.department,
      serviceLine: doc.serviceLine,
      industry: doc.industry,
      dealStage: doc.dealStage,
      fileName: doc.fileName,
      currentVersion: doc.currentVersion ?? 1,
      ownerName: doc.ownerName,
      updatedAt:
        typeof doc.updatedAt === 'string'
          ? doc.updatedAt
          : doc.updatedAt instanceof Date
            ? doc.updatedAt.toISOString()
            : undefined,
    });

    const repoNodeId = `repo:${repoKey}`;
    ensureNode({
      id: repoNodeId,
      type: 'repository',
      label: repoLabel,
      sublabel: 'Enterprise Source',
      description: `Connected knowledge repository: ${repoLabel}`,
      weight: 2,
      sourceApp: repoKey,
    });
    addEdge({
      source: docNodeId,
      target: repoNodeId,
      type: 'belongs_to_repo',
      label: `Indexed from ${repoLabel}`,
      weight: 1,
    });

    const conceptSet = new Set<string>();
    docConcepts.set(doc.id, conceptSet);

    // Ownership, review, approval
    const owner = cleanPersonName(doc.ownerName);
    if (owner) {
      const personId = `person:${normalizeKey(owner)}`;
      ensureNode({
        id: personId,
        type: 'person',
        label: owner,
        sublabel: doc.ownerTeam || doc.department || 'Owner',
        weight: 1,
      });
      addEdge({
        source: docNodeId,
        target: personId,
        type: 'authored_by',
        label: 'Owned by',
        weight: 1.4,
      });
    }

    const reviewer = cleanPersonName(doc.reviewerName);
    if (reviewer) {
      const personId = `person:${normalizeKey(reviewer)}`;
      ensureNode({
        id: personId,
        type: 'person',
        label: reviewer,
        sublabel: doc.reviewerTeam || 'Reviewer',
        weight: 1,
      });
      addEdge({
        source: docNodeId,
        target: personId,
        type: 'reviewed_by',
        label: 'Reviewed by',
        weight: 1.1,
      });
    }

    const approver = cleanPersonName(doc.approverName);
    if (approver) {
      const personId = `person:${normalizeKey(approver)}`;
      ensureNode({
        id: personId,
        type: 'person',
        label: approver,
        sublabel: 'Approver',
        weight: 1,
      });
      addEdge({
        source: docNodeId,
        target: personId,
        type: 'approved_by',
        label: 'Approved by',
        weight: 1.2,
      });
    }

    const extracted = extractDocEntitiesAndProjects(doc, input.maxEntitiesPerDoc ?? 8);

    for (const participant of extracted.people) {
      const personId = `person:${normalizeKey(participant)}`;
      ensureNode({
        id: personId,
        type: 'person',
        label: participant,
        sublabel: 'Contributor / Mentioned',
        weight: 1,
      });
      addEdge({
        source: docNodeId,
        target: personId,
        type: 'mentions_person',
        label: 'Involves',
        weight: 1,
      });
    }

    for (const entityLabel of extracted.entities) {
      const entityKey = normalizeKey(entityLabel);
      if (!entityKey) continue;
      conceptSet.add(`entity:${entityLabel}`);
      const entityId = `entity:${entityKey}`;
      ensureNode({
        id: entityId,
        type: 'entity',
        label: entityLabel,
        sublabel: 'Entity / System / Standard',
        weight: 1,
      });
      addEdge({
        source: docNodeId,
        target: entityId,
        type: 'references_entity',
        label: 'References',
        weight: 1.6,
      });
    }

    for (const topicLabel of extracted.topics) {
      const topicKey = normalizeKey(topicLabel);
      if (!topicKey) continue;
      conceptSet.add(`topic:${topicLabel}`);
      const topicId = `topic:${topicKey}`;
      ensureNode({
        id: topicId,
        type: 'topic',
        label: topicLabel,
        sublabel: 'Topic / Domain',
        weight: 1,
      });
      addEdge({
        source: docNodeId,
        target: topicId,
        type: 'about_topic',
        label: 'Tagged topic',
        weight: 1.2,
      });
    }

    for (const projectLabel of extracted.projects) {
      const projectKey = normalizeKey(projectLabel);
      if (!projectKey) continue;
      conceptSet.add(`project:${projectLabel}`);
      const projectId = `project:${projectKey}`;
      ensureNode({
        id: projectId,
        type: 'project',
        label: projectLabel,
        sublabel: 'Channel / Initiative',
        weight: 1,
      });
      addEdge({
        source: docNodeId,
        target: projectId,
        type: 'part_of_project',
        label: 'Part of initiative',
        weight: 1.5,
      });
    }

    if (doc.assetKey && doc.assetKey.trim()) {
      const aKey = doc.assetKey.trim().toLowerCase();
      const group = assetKeyGroups.get(aKey) ?? [];
      group.push(doc.id);
      assetKeyGroups.set(aKey, group);
    }
  }

  // Master / localization & duplicate lineage edges (strictly between accessible docs)
  for (const doc of accessibleDocs) {
    if (doc.masterAssetId && docById.has(doc.masterAssetId)) {
      const masterDoc = docById.get(doc.masterAssetId)!;
      addEdge({
        source: `doc:${doc.id}`,
        target: `doc:${masterDoc.id}`,
        type: 'localized_from',
        label: 'Localized from master',
        weight: 2.2,
        crossRepository: doc.sourceApp !== masterDoc.sourceApp,
      });
    }
    if (doc.duplicateOfId && docById.has(doc.duplicateOfId)) {
      const dupDoc = docById.get(doc.duplicateOfId)!;
      addEdge({
        source: `doc:${doc.id}`,
        target: `doc:${dupDoc.id}`,
        type: 'version_variant',
        label: 'Related version / copy',
        weight: 1.8,
        crossRepository: doc.sourceApp !== dupDoc.sourceApp,
      });
    }
  }

  for (const groupIds of assetKeyGroups.values()) {
    if (groupIds.length < 2) continue;
    const anchor = docById.get(groupIds[0])!;
    for (let i = 1; i < groupIds.length; i++) {
      const other = docById.get(groupIds[i])!;
      addEdge({
        source: `doc:${anchor.id}`,
        target: `doc:${other.id}`,
        type: 'version_variant',
        label: 'Same asset lineage',
        weight: 2.0,
        crossRepository: anchor.sourceApp !== other.sourceApp,
      });
    }
  }

  // Curated Collections as Project hubs
  for (const col of input.collections ?? []) {
    const linkedDocIds = col.items
      .map((item) => item.documentId)
      .filter((id): id is number => typeof id === 'number' && docById.has(id));
    if (linkedDocIds.length === 0) continue;

    const colId = `project:collection-${col.id}`;
    ensureNode({
      id: colId,
      type: 'project',
      label: col.name,
      sublabel: `Collection · ${linkedDocIds.length} assets`,
      description: col.description || undefined,
      weight: 2,
    });
    for (const dId of linkedDocIds) {
      addEdge({
        source: `doc:${dId}`,
        target: colId,
        type: 'part_of_project',
        label: 'Curated in collection',
        weight: 1.5,
      });
      docConcepts.get(dId)?.add(`collection:${col.name}`);
    }
  }

  // Deal Kits as Project hubs
  for (const kit of input.dealKits ?? []) {
    const linkedDocIds = (kit.documentIds ?? []).filter((id) => docById.has(id));
    if (linkedDocIds.length === 0) continue;

    const kitId = `project:dealkit-${kit.id}`;
    ensureNode({
      id: kitId,
      type: 'project',
      label: kit.name,
      sublabel: `Deal Kit · ${kit.stage || 'Proposal'}`,
      description: kit.description || undefined,
      weight: 2,
    });
    for (const dId of linkedDocIds) {
      addEdge({
        source: `doc:${dId}`,
        target: kitId,
        type: 'part_of_project',
        label: 'Included in Deal Kit',
        weight: 1.6,
      });
      docConcepts.get(dId)?.add(`dealkit:${kit.name}`);
    }
  }

  // Cross-repository semantic/entity links between documents in DIFFERENT sourceApp repositories
  const maxLinksPerDoc = input.maxCrossRepoLinksPerDoc ?? 3;
  const crossLinksPerDoc = new Map<number, number>();
  const candidatePairs: Array<{
    docA: GraphDocumentInput;
    docB: GraphDocumentInput;
    score: number;
    sharedLabels: string[];
  }> = [];

  for (let i = 0; i < accessibleDocs.length; i++) {
    const docA = accessibleDocs[i];
    const conceptsA = docConcepts.get(docA.id);
    if (!conceptsA || conceptsA.size === 0) continue;

    for (let j = i + 1; j < accessibleDocs.length; j++) {
      const docB = accessibleDocs[j];
      if (
        (docA.sourceApp || 'knowledge_library').toLowerCase() ===
        (docB.sourceApp || 'knowledge_library').toLowerCase()
      ) {
        continue;
      }
      const conceptsB = docConcepts.get(docB.id);
      if (!conceptsB || conceptsB.size === 0) continue;

      let score = 0;
      const sharedLabels: string[] = [];
      for (const item of conceptsA) {
        if (!conceptsB.has(item)) continue;
        const [kind, label] = item.split(/:(.+)/);
        if (kind === 'entity') score += 2.2;
        else if (kind === 'collection' || kind === 'dealkit' || kind === 'project') score += 2.0;
        else score += 1.0;
        if (label) sharedLabels.push(label);
      }

      if (
        score >= 2.2 ||
        sharedLabels.length >= 2 ||
        (docA.serviceLine &&
          docA.serviceLine !== 'General' &&
          docA.serviceLine === docB.serviceLine &&
          docA.industry === docB.industry &&
          docA.industry !== 'Cross-Industry' &&
          sharedLabels.length >= 1)
      ) {
        candidatePairs.push({
          docA,
          docB,
          score,
          sharedLabels: sharedLabels.slice(0, 3),
        });
      }
    }
  }

  candidatePairs.sort((a, b) => b.score - a.score);
  for (const pair of candidatePairs) {
    const countA = crossLinksPerDoc.get(pair.docA.id) ?? 0;
    const countB = crossLinksPerDoc.get(pair.docB.id) ?? 0;
    if (countA >= maxLinksPerDoc || countB >= maxLinksPerDoc) continue;

    addEdge({
      source: `doc:${pair.docA.id}`,
      target: `doc:${pair.docB.id}`,
      type: 'cross_repo_related',
      label:
        pair.sharedLabels.length > 0
          ? `Shared: ${pair.sharedLabels.slice(0, 2).join(', ')}`
          : 'Cross-repository link',
      weight: Number(pair.score.toFixed(2)),
      crossRepository: true,
      sharedConcepts: pair.sharedLabels,
    });
    crossLinksPerDoc.set(pair.docA.id, countA + 1);
    crossLinksPerDoc.set(pair.docB.id, countB + 1);
  }

  // Compute accurate node degrees from finalized edges
  const edges = Array.from(edgeMap.values());
  for (const edge of edges) {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (src) src.degree += 1;
    if (tgt) tgt.degree += 1;
  }

  const nodes = Array.from(nodeMap.values()).sort((a, b) => b.degree - a.degree || b.weight - a.weight);
  const repositories = Array.from(
    new Set(nodes.filter((n) => n.type === 'repository').map((n) => n.sourceApp || n.label)),
  );

  const stats: KnowledgeGraphStats = {
    totalNodes: nodes.length,
    totalEdges: edges.length,
    documentCount: nodes.filter((n) => n.type === 'document').length,
    repositoryCount: nodes.filter((n) => n.type === 'repository').length,
    entityCount: nodes.filter((n) => n.type === 'entity').length,
    topicCount: nodes.filter((n) => n.type === 'topic').length,
    personCount: nodes.filter((n) => n.type === 'person').length,
    projectCount: nodes.filter((n) => n.type === 'project').length,
    crossRepoEdgeCount: edges.filter((e) => e.crossRepository).length,
    repositories,
  };

  return {
    nodes,
    edges,
    stats,
    generatedAt: new Date().toISOString(),
  };
}

export interface NodeNeighborhoodResult {
  centerNode: KnowledgeGraphNode | null;
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  neighborsByType: Record<KnowledgeGraphNodeType, KnowledgeGraphNode[]>;
  neighborEdges: Array<{
    edge: KnowledgeGraphEdge;
    otherNode: KnowledgeGraphNode;
    direction: 'outgoing' | 'incoming';
  }>;
}

export function getNodeNeighborhood(
  graph: EnterpriseKnowledgeGraph,
  nodeId: string,
  hops = 1,
): NodeNeighborhoodResult {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const centerNode = nodeById.get(nodeId) ?? null;

  const emptyResult: NodeNeighborhoodResult = {
    centerNode,
    nodeIds: new Set(),
    edgeIds: new Set(),
    neighborsByType: {
      document: [],
      repository: [],
      entity: [],
      topic: [],
      person: [],
      project: [],
    },
    neighborEdges: [],
  };

  if (!centerNode) return emptyResult;

  const visitedNodes = new Set<string>([nodeId]);
  const visitedEdges = new Set<string>();
  let frontier = new Set<string>([nodeId]);

  const clampedHops = Math.max(1, Math.min(3, hops));
  for (let depth = 0; depth < clampedHops; depth++) {
    const nextFrontier = new Set<string>();
    for (const edge of graph.edges) {
      const srcIn = frontier.has(edge.source);
      const tgtIn = frontier.has(edge.target);
      if (!srcIn && !tgtIn) continue;
      visitedEdges.add(edge.id);
      if (srcIn && !visitedNodes.has(edge.target)) {
        visitedNodes.add(edge.target);
        nextFrontier.add(edge.target);
      }
      if (tgtIn && !visitedNodes.has(edge.source)) {
        visitedNodes.add(edge.source);
        nextFrontier.add(edge.source);
      }
    }
    frontier = nextFrontier;
    if (frontier.size === 0) break;
  }

  const neighborsByType: Record<KnowledgeGraphNodeType, KnowledgeGraphNode[]> = {
    document: [],
    repository: [],
    entity: [],
    topic: [],
    person: [],
    project: [],
  };
  const neighborEdges: NodeNeighborhoodResult['neighborEdges'] = [];
  const seenNeighborIds = new Set<string>();

  for (const edge of graph.edges) {
    if (!visitedEdges.has(edge.id)) continue;
    const isDirect = edge.source === nodeId || edge.target === nodeId;
    if (!isDirect && clampedHops === 1) continue;

    if (edge.source === nodeId) {
      const other = nodeById.get(edge.target);
      if (other) {
        neighborEdges.push({ edge, otherNode: other, direction: 'outgoing' });
        if (!seenNeighborIds.has(other.id)) {
          seenNeighborIds.add(other.id);
          neighborsByType[other.type].push(other);
        }
      }
    } else if (edge.target === nodeId) {
      const other = nodeById.get(edge.source);
      if (other) {
        neighborEdges.push({ edge, otherNode: other, direction: 'incoming' });
        if (!seenNeighborIds.has(other.id)) {
          seenNeighborIds.add(other.id);
          neighborsByType[other.type].push(other);
        }
      }
    } else if (clampedHops > 1) {
      // Include 2-hop documents/entities in neighbor lists for richer exploration
      for (const candidateId of [edge.source, edge.target]) {
        if (candidateId === nodeId || seenNeighborIds.has(candidateId)) continue;
        const other = nodeById.get(candidateId);
        if (other && other.type !== 'repository') {
          seenNeighborIds.add(other.id);
          neighborsByType[other.type].push(other);
        }
      }
    }
  }

  return {
    centerNode,
    nodeIds: visitedNodes,
    edgeIds: visitedEdges,
    neighborsByType,
    neighborEdges,
  };
}

export interface GraphRelatedDocumentHit {
  documentId: number;
  graphScore: number;
  viaEntities: string[];
  connectionReason: string;
  crossRepository: boolean;
}

/**
 * Traverses the Knowledge Graph from top seed documents AND query-matched
 * entity/topic/person/project nodes to surface related documents across repositories
 * even when exact surface keywords do not overlap.
 */
export function findGraphRelatedDocuments(params: {
  graph: EnterpriseKnowledgeGraph;
  seedDocIds: number[];
  query: string;
  excludeDocIds?: Set<number>;
  sourceAppFilter?: string;
  limit?: number;
}): GraphRelatedDocumentHit[] {
  const { graph, seedDocIds, query, excludeDocIds, sourceAppFilter, limit = 5 } = params;
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const docNodesById = new Map<number, KnowledgeGraphNode>();
  for (const n of graph.nodes) {
    if (n.type === 'document' && typeof n.documentId === 'number') {
      docNodesById.set(n.documentId, n);
    }
  }

  const queryLower = query.toLowerCase();
  const queryTokens = new Set(extractMeaningfulTokens(query));
  const rawTokens = new Set(tokenize(query));
  const seedRepos = new Set(
    seedDocIds
      .map((id) => docNodesById.get(id)?.sourceApp)
      .filter((s): s is string => Boolean(s)),
  );

  // Build adjacency map
  const adj = new Map<string, Array<{ otherId: string; edge: KnowledgeGraphEdge }>>();
  for (const edge of graph.edges) {
    const aList = adj.get(edge.source) ?? [];
    aList.push({ otherId: edge.target, edge });
    adj.set(edge.source, aList);

    const bList = adj.get(edge.target) ?? [];
    bList.push({ otherId: edge.source, edge });
    adj.set(edge.target, bList);
  }

  const docScores = new Map<
    number,
    { score: number; via: Set<string>; reasons: Set<string>; crossRepo: boolean }
  >();

  const recordCandidate = (
    docId: number,
    delta: number,
    viaLabel: string,
    reason: string,
    crossRepo: boolean,
  ) => {
    if (excludeDocIds?.has(docId) || seedDocIds.includes(docId)) return;
    const dNode = docNodesById.get(docId);
    if (!dNode) return;
    if (sourceAppFilter && sourceAppFilter !== 'all' && dNode.sourceApp !== sourceAppFilter) return;

    const entry = docScores.get(docId) ?? {
      score: 0,
      via: new Set<string>(),
      reasons: new Set<string>(),
      crossRepo: false,
    };
    entry.score += delta;
    if (viaLabel) entry.via.add(viaLabel);
    if (reason) entry.reasons.add(reason);
    if (crossRepo) entry.crossRepo = true;
    docScores.set(docId, entry);
  };

  // 1. Expand 1-hop and 2-hop neighbors from seed documents
  for (const seedId of seedDocIds.slice(0, 4)) {
    const seedNodeId = `doc:${seedId}`;
    const seedNode = docNodesById.get(seedId);
    for (const hop1 of adj.get(seedNodeId) ?? []) {
      const midNode = nodeById.get(hop1.otherId);
      if (!midNode) continue;

      if (midNode.type === 'document' && typeof midNode.documentId === 'number') {
        const isCrossRepo = Boolean(
          seedNode?.sourceApp && midNode.sourceApp && seedNode.sourceApp !== midNode.sourceApp,
        );
        const weight =
          hop1.edge.type === 'localized_from'
            ? 3.2
            : hop1.edge.type === 'cross_repo_related'
              ? 2.8
              : 2.0;
        recordCandidate(
          midNode.documentId,
          weight,
          hop1.edge.sharedConcepts?.[0] || midNode.label,
          `${hop1.edge.label} (${formatRepositoryLabel(midNode.sourceApp || 'knowledge_library')})`,
          isCrossRepo,
        );
        continue;
      }

      if (midNode.type === 'repository') continue;

      // Traverse 2nd hop through shared entity, topic, project, or person
      const bridgeWeight =
        midNode.type === 'entity'
          ? 2.1
          : midNode.type === 'project'
            ? 1.9
            : midNode.type === 'person'
              ? 1.4
              : 1.1;
      for (const hop2 of adj.get(midNode.id) ?? []) {
        const targetDoc = nodeById.get(hop2.otherId);
        if (!targetDoc || targetDoc.type !== 'document' || typeof targetDoc.documentId !== 'number') {
          continue;
        }
        const isCrossRepo = Boolean(
          seedNode?.sourceApp && targetDoc.sourceApp && seedNode.sourceApp !== targetDoc.sourceApp,
        );
        recordCandidate(
          targetDoc.documentId,
          bridgeWeight + (isCrossRepo ? 0.6 : 0),
          midNode.label,
          `Connected via ${midNode.type} "${midNode.label}"`,
          isCrossRepo,
        );
      }
    }
  }

  // 2. Match query terms directly against Entity, Topic, Person, Project, Repository nodes
  for (const node of graph.nodes) {
    if (node.type === 'document' || node.type === 'repository') continue;
    const labelLower = node.label.toLowerCase();
    const labelTokens = tokenize(labelLower);
    const directSubstring = labelLower.length >= 3 && queryLower.includes(labelLower);
    const tokenOverlap =
      labelTokens.length > 0 &&
      labelTokens.every((t) => queryTokens.has(t) || rawTokens.has(t));

    if (!directSubstring && !tokenOverlap) continue;

    const hitWeight = node.type === 'entity' || node.type === 'project' ? 2.6 : 2.0;
    for (const edgeRef of adj.get(node.id) ?? []) {
      const targetDoc = nodeById.get(edgeRef.otherId);
      if (!targetDoc || targetDoc.type !== 'document' || typeof targetDoc.documentId !== 'number') {
        continue;
      }
      const isCrossRepo =
        seedRepos.size > 0 && targetDoc.sourceApp ? !seedRepos.has(targetDoc.sourceApp) : false;
      recordCandidate(
        targetDoc.documentId,
        hitWeight + (targetDoc.status === 'published' ? 0.4 : 0),
        node.label,
        `Matched graph ${node.type} "${node.label}" in ${formatRepositoryLabel(targetDoc.sourceApp || 'knowledge_library')}`,
        isCrossRepo,
      );
    }
  }

  return Array.from(docScores.entries())
    .map(([documentId, data]) => ({
      documentId,
      graphScore: Number(data.score.toFixed(3)),
      viaEntities: Array.from(data.via).slice(0, 4),
      connectionReason: Array.from(data.reasons).slice(0, 2).join('; '),
      crossRepository: data.crossRepo,
    }))
    .sort((a, b) => b.graphScore - a.graphScore)
    .slice(0, limit);
}
