export type HubScreen =
  | 'home'
  | 'library'
  | 'upload'
  | 'search'
  | 'assistant'
  | 'doc-preview'
  | 'doc-details'
  | 'connectors'
  | 'connector-config'
  | 'connector-logs'
  | 'connector-migration'
  | 'governance'
  | 'approvals'
  | 'calendar'
  | 'localization'
  | 'versions'
  | 'verification'
  | 'collections'
  | 'analytics'
  | 'admin'
  | 'admin-users'
  | 'admin-taxonomy'
  | 'admin-rollout'
  | 'directory'
  | 'deck-compiler';

export interface HubUserPermissions {
  answerModerator: boolean;
  collectionsModerator: boolean;
  announcementsModerator: boolean;
  verificationModerator: boolean;
  canAccessInsights: boolean;
}

export interface HubUser {
  id?: number;
  uid: string;
  email: string;
  fullName: string;
  role: 'admin' | 'sales' | 'presales' | 'delivery' | 'pending' | string;
  department: string;
  country: string;
  jobTitle?: string;
  managerUid?: string;
  location?: string;
  permissions?: HubUserPermissions;
  status: 'active' | 'invited' | 'pending' | 'deactivated' | string;
  invitedByUid?: string;
  invitedByName?: string;
  invitedAt?: string | null;
  inviteExpiresAt?: string | null;
  joinedAt?: string | null;
  onboardingCompletedAt?: string | null;
  createdAt?: string | null;
  lastLoginAt?: string | null;
}

export interface HubOrgPerson {
  id?: number;
  uid: string;
  fullName: string;
  jobTitle: string;
  department: string;
  email: string;
  verified: boolean;
  managerUid: string;
  country: string;
  location: string;
  role: string;
  status?: 'active' | 'invited' | 'deactivated' | string;
  userUid?: string;
  createdByInvite?: boolean;
  photoUrl?: string | null;
}

export interface HubOrgTeamSummary {
  name: string;
  memberCount: number;
  leadUid: string | null;
  leadName: string | null;
}

export interface HubCategory {
  id: number;
  name: string;
  slug: string;
  description: string;
  parentId: number | null;
  color: string;
}

export interface HubDocument {
  id: number;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  folder: string;
  categoryId: number | null;
  subcategory: string;
  serviceLine: string;
  dealStage: string;
  sourceApp: string;
  sourceUrl: string;
  country: string;
  industry: string;
  department: string;
  docType: string;
  ownerUid: string;
  ownerName: string;
  ownerTeam: string;
  reviewerName: string | null;
  reviewerTeam: string;
  approverName: string | null;
  status: 'draft' | 'in_review' | 'approved' | 'published' | 'rejected' | 'archived' | string;
  accessLevel: 'public' | 'department' | 'private' | 'restricted' | string;
  allowedDepartments: string[];
  tags: string[];
  summary: string;
  content: string;
  extractedMetadata?: Record<string, unknown>;
  currentVersion: number;
  reviewFrequency: string;
  lastPublishedAt: string | null;
  nextReviewDate: string | null;
  isOutdated: boolean;
  verificationStatus?: 'verified' | 'unverified' | 'deprecated' | string;
  verifiedByUid?: string;
  verifiedByName?: string;
  verifiedAt?: string | null;
  verifiedUntil?: string | null;
  verificationReminder?: string;
  verificationReason?: string;
  verificationRequestedBy?: string;
  hideStickyTab?: boolean;
  duplicateOfId: number | null;
  assetKey: string;
  masterAssetId: number | null;
  isLocalized: boolean;
  isAuthorizedLocalization: boolean;
  migrationStatus: string;
  viewCount: number;
  downloadCount: number;
  createdAt: string;
  updatedAt: string;
  // Search enrichment
  score?: number;
  snippet?: string;
}

export interface HubCollectionItem {
  id: number;
  collectionId: number;
  documentId: number | null;
  childCollectionId: number | null;
  title: string;
  url: string;
  sourceApp: string;
  fileName: string;
  description: string;
  sortOrder: number;
  addedByName: string;
  createdAt: string;
}

export interface HubCollection {
  id: number;
  name: string;
  emoji: string;
  description: string;
  creatorUid: string;
  creatorName: string;
  ownerRole?: string;
  ownerDepartment?: string;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  items: HubCollectionItem[];
}

export interface HubDocumentVersion {
  id: number;
  documentId: number;
  versionNumber: number;
  title: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  content: string;
  summary: string;
  changeNote: string;
  changedByUid: string;
  changedByName: string;
  approvedByName: string;
  publishedAt: string | null;
  isOfficialLatest: boolean;
  status: string;
  createdAt: string;
}

export interface HubApprovalAction {
  id: number;
  documentId: number;
  action: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  comment: string;
  createdAt: string;
}

export interface HubNotification {
  id: number;
  recipientUid: string;
  recipientEmail: string;
  eventType: string;
  title: string;
  message: string;
  documentId: number | null;
  channel: string;
  emailStatus: string;
  targetScreen?: string;
  isRead: boolean;
  createdAt: string;
}

export interface HubCommentMention {
  uid: string;
  fullName: string;
  email: string;
}

export interface HubDocumentComment {
  id: number;
  documentId: number;
  parentCommentId: number | null;
  authorUid: string;
  authorName: string;
  authorRole: string;
  content: string;
  mentions: HubCommentMention[];
  pageNumber?: number | null;
  pageLabel?: string | null;
  quoteText?: string | null;
  resolved?: boolean;
  resolvedByUid?: string | null;
  resolvedByName?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HubRolloutMilestone {
  id: number;
  phase: 'foundation' | 'migration' | 'governance_activation' | 'ongoing_operations' | string;
  title: string;
  description: string;
  ownerRole: string;
  status: 'completed' | 'in_progress' | 'pending' | string;
  progressPct: number;
  sortOrder: number;
  updatedAt: string;
}

export interface ConnectorRealtimeInfo {
  mode: 'webhook_plus_delta' | 'delta_fallback' | 'not_configured' | string;
  mechanism: string;
  supportsWebhooks: boolean;
  supportsDeltaQuery: boolean;
  webhookCallbackPath: string | null;
  webhookSecretEnvVar: string | null;
  webhookSecretConfigured: boolean;
  subscriptionId: string | null;
  subscriptionStatus:
    | 'active'
    | 'webhook_ready'
    | 'pending_verification'
    | 'expired'
    | 'disconnected'
    | 'error'
    | 'not_configured'
    | string;
  subscriptionExpiresAt: string | null;
  pendingChanges: number;
  lastWebhookAt: string | null;
  lastDeltaRecoveryAt: string | null;
  needsRecovery: boolean;
  lastError: string | null;
}

export interface SourceFreshnessItem {
  provider: string;
  name: string;
  status: string;
  isConfigured: boolean;
  lastSyncAt: string | null;
  indexedItemsCount: number;
  mode: string;
  subscriptionStatus: string;
  pendingChanges: number;
  lastWebhookAt: string | null;
  hasError: boolean;
}

export interface HubConnector {
  id: number;
  provider: string;
  name: string;
  category: string;
  tier: 'initial' | 'future' | string;
  description: string;
  status: 'not_configured' | 'configured' | 'connected' | 'paused' | 'error' | string;
  isConfigured: boolean;
  requiredEnvVars: string[];
  availableScopes: string[];
  selectedScopes: string[];
  syncFrequency: string;
  respectSourcePermissions: boolean;
  legacyReadOnly: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  indexedItemsCount: number;
  realtime?: ConnectorRealtimeInfo;
  updatedAt?: string;
}

export interface HubSyncLog {
  id: number;
  connectorId: number;
  connectorName: string;
  status: string;
  triggerType: string;
  itemsScanned: number;
  itemsAdded: number;
  itemsUpdated: number;
  itemsDeleted: number;
  durationMs: number;
  message: string;
  createdAt: string;
}

export interface HubChatSession {
  id: number;
  userUid: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface HubCitation {
  documentId: number;
  title: string;
  sourceApp: string;
  sourceUrl: string;
  excerpt: string;
  status: string;
}

export interface HubChatStep {
  phase: string;
  label: string;
  detail?: string;
}

export type {
  EnterpriseKnowledgeGraph,
  KnowledgeGraphEdge,
  KnowledgeGraphEdgeType,
  KnowledgeGraphNode,
  KnowledgeGraphNodeType,
  KnowledgeGraphStats,
} from '../utils/knowledgeGraph';

export interface HubChatMessage {
  id: number;
  sessionId: number;
  role: 'user' | 'assistant' | string;
  content: string;
  citations: HubCitation[];
  confidence: 'verified' | 'partial' | 'insufficient_evidence' | string;
  steps?: HubChatStep[];
  knowledgeScope?: string;
  followUpSuggestions?: string[];
  graphEntities?: string[];
  conflictSummary?: string;
  needsClarification?: boolean;
  latencyMs: number;
  createdAt: string;
}

export interface HubPromptInputField {
  key: string;
  label: string;
  placeholder: string;
}

export interface HubPrompt {
  id: number;
  title: string;
  description: string;
  promptTemplate: string;
  goal: string;
  steps: string[];
  inputFields: HubPromptInputField[];
  category: string;
  department: string;
  creatorName: string;
  creatorUid: string;
  usageCount: number;
  isFavorite: boolean;
  isShared?: boolean;
  createdAt: string;
}

export interface HubCustomApp {
  id: number;
  name: string;
  description: string;
  iconKey: string;
  iconColor: string;
  instructions: string;
  useCompanyKnowledge: boolean;
  useWorldKnowledge: boolean;
  creatorName: string;
  creatorUid: string;
  starterPrompts: string[];
  usageCount: number;
  createdAt: string;
}

export interface HubAuditLog {
  id: number;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface HubOrgSettings {
  organizationName?: string;
  defaultReviewCycleDays?: number;
  departments?: string[];
  countries?: string[];
  enforceApprovalBeforePublish?: boolean;
  aiCitationStrictMode?: boolean;
  [key: string]: unknown;
}

export interface HubManagementKpis {
  avgTimeToFindSeconds: number;
  maxOfficialVersionsPerAsset: number;
  ownerCoveragePct: number;
  unapprovedEditsQuarter: number;
  unauthorizedLocalVersions: number;
  hubSearchAdoptionPct: number;
  assetsWithoutOwner: number;
  assetsNearingReview: number;
}

export interface HubAnalytics {
  totals: {
    documents: number;
    publishedDocuments: number;
    inReviewDocuments: number;
    outdatedDocuments: number;
    totalSearches: number;
    successfulSearches: number;
    failedSearches: number;
    searchSuccessRate: number;
    avgSearchLatencyMs: number;
    assistantResponses: number;
    verifiedCitationRate: number;
    avgAssistantLatencyMs: number;
    configuredConnectors: number;
    totalConnectors: number;
    approvalEvents: number;
  };
  managementKpis: HubManagementKpis;
  documentsByCategory: Array<{ category: string; count: number }>;
  documentsBySource: Array<{ source: string; count: number }>;
  documentsByStatus: Array<{ status: string; count: number }>;
  documentsByDepartment: Array<{ department: string; count: number }>;
  countryAvailability: Array<{
    country: string;
    publishedCount: number;
    inReviewCount: number;
    hasOfficialDeck: boolean;
  }>;
  searchActivityByDepartment: Array<{ department: string; count: number }>;
  failedQueries: Array<{ query: string; count: number }>;
  mostUsedDocuments: Array<{
    id: number;
    title: string;
    sourceApp: string;
    department: string;
    status: string;
    viewCount: number;
    downloadCount: number;
  }>;
  topQueries: Array<{ query: string; count: number; avgLatencyMs: number }>;
  recentSyncLogs: HubSyncLog[];
  searchTrendWeekly?: Array<{
    week: string;
    quarter: string;
    hubSearches: number;
    legacySearches: number;
    adoptionPct: number;
  }>;
  adoptionByCountry?: Array<{
    country: string;
    adoptionPct: number;
    searches: number;
    verifiedAssets: number;
  }>;
  deckAssembly?: {
    totalDecksAssembled: number;
    totalDrafts: number;
    sharedTemplates: number;
    totalBookmarks: number;
    topReusedDecks: Array<{ documentId: number; fileName: string; count: number }>;
    topReusedSlides: Array<{
      candidateId: string;
      title: string;
      fileName: string;
      slideType: string;
      count: number;
    }>;
    topContentGaps: Array<{
      topic: string;
      count: number;
      reason: string;
      lastRequestedAt: string;
    }>;
  };
}

export interface HubDealKit {
  id: number;
  name: string;
  description: string;
  stage: string;
  audience: string;
  documentIds: number[];
  creatorUid: string;
  creatorName: string;
  isShared: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PreviewSnapshot {
  mode: 'preview';
  user: HubUser;
  categories: HubCategory[];
  documents: HubDocument[];
  documentVersions: HubDocumentVersion[];
  collections?: HubCollection[];
  dealKits?: HubDealKit[];
  connectors: HubConnector[];
  syncLogs: HubSyncLog[];
  approvalActions: HubApprovalAction[];
  notifications: HubNotification[];
  rolloutMilestones: HubRolloutMilestone[];
  users: HubUser[];
  orgDirectory?: HubOrgPerson[];
  prompts: HubPrompt[];
  customApps: HubCustomApp[];
  auditLogs: HubAuditLog[];
  settings: HubOrgSettings;
  analytics: HubAnalytics;
}
