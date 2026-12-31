import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface UserPermissionsConfig {
  answerModerator: boolean;
  collectionsModerator: boolean;
  announcementsModerator: boolean;
  verificationModerator: boolean;
  canAccessInsights: boolean;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull().default('sales'),
  department: text('department').notNull().default('Operations'),
  country: text('country').notNull().default('Global'),
  jobTitle: text('job_title').notNull().default('Enterprise Member'),
  managerUid: text('manager_uid').notNull().default(''),
  location: text('location').notNull().default('Singapore HQ'),
  permissions: jsonb('permissions')
    .$type<UserPermissionsConfig>()
    .notNull()
    .default({
      answerModerator: false,
      collectionsModerator: false,
      announcementsModerator: false,
      verificationModerator: false,
      canAccessInsights: true,
    }),
  status: text('status').notNull().default('active'),
  invitedByUid: text('invited_by_uid').notNull().default(''),
  invitedByName: text('invited_by_name').notNull().default(''),
  invitedAt: timestamp('invited_at'),
  inviteExpiresAt: timestamp('invite_expires_at'),
  joinedAt: timestamp('joined_at'),
  onboardingCompletedAt: timestamp('onboarding_completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at'),
});

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  parentId: integer('parent_id'),
  description: text('description').notNull().default(''),
  color: text('color').notNull().default('#141212'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documents = pgTable('documents', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull().default('text/markdown'),
  fileSize: integer('file_size').notNull().default(0),
  folder: text('folder').notNull().default('/General'),
  categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
  subcategory: text('subcategory').notNull().default(''),
  serviceLine: text('service_line').notNull().default(''),
  dealStage: text('deal_stage').notNull().default('Discovery'),
  sourceApp: text('source_app').notNull().default('knowledge_library'),
  sourceUrl: text('source_url').notNull().default(''),
  country: text('country').notNull().default('Global'),
  industry: text('industry').notNull().default('Cross-Industry'),
  department: text('department').notNull().default('Brand/Marketing'),
  docType: text('doc_type').notNull().default('pitch_deck'),
  ownerUid: text('owner_uid').notNull().default(''),
  ownerName: text('owner_name').notNull().default(''),
  ownerTeam: text('owner_team').notNull().default('Brand/Marketing'),
  reviewerUid: text('reviewer_uid'),
  reviewerName: text('reviewer_name').notNull().default(''),
  reviewerTeam: text('reviewer_team').notNull().default('Brand/Marketing'),
  approverUid: text('approver_uid'),
  approverName: text('approver_name').notNull().default(''),
  status: text('status').notNull().default('draft'),
  accessLevel: text('access_level').notNull().default('public'),
  allowedDepartments: jsonb('allowed_departments').$type<string[]>().notNull().default([]),
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  summary: text('summary').notNull().default(''),
  content: text('content').notNull(),
  extractedMetadata: jsonb('extracted_metadata').$type<Record<string, unknown>>().notNull().default({}),
  embedding: jsonb('embedding').$type<number[]>().notNull().default([]),
  currentVersion: integer('current_version').notNull().default(1),
  reviewFrequency: text('review_frequency').notNull().default('quarterly'),
  lastPublishedAt: timestamp('last_published_at'),
  nextReviewDate: text('next_review_date'),
  isOutdated: boolean('is_outdated').notNull().default(false),
  verificationStatus: text('verification_status').notNull().default('unverified'),
  verifiedByUid: text('verified_by_uid').notNull().default(''),
  verifiedByName: text('verified_by_name').notNull().default(''),
  verifiedAt: timestamp('verified_at'),
  verifiedUntil: text('verified_until'),
  verificationReminder: text('verification_reminder').notNull().default('3 months'),
  verificationReason: text('verification_reason').notNull().default(''),
  verificationRequestedBy: text('verification_requested_by').notNull().default(''),
  hideStickyTab: boolean('hide_sticky_tab').notNull().default(false),
  duplicateOfId: integer('duplicate_of_id'),
  assetKey: text('asset_key').notNull().default(''),
  masterAssetId: integer('master_asset_id'),
  isLocalized: boolean('is_localized').notNull().default(false),
  isAuthorizedLocalization: boolean('is_authorized_localization').notNull().default(true),
  migrationStatus: text('migration_status').notNull().default('native'),
  viewCount: integer('view_count').notNull().default(0),
  downloadCount: integer('download_count').notNull().default(0),
  storagePath: text('storage_path'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('documents_category_id_idx').on(table.categoryId),
  index('documents_status_idx').on(table.status),
  index('documents_source_app_idx').on(table.sourceApp),
  index('documents_updated_at_idx').on(table.updatedAt),
  index('documents_owner_uid_idx').on(table.ownerUid),
]);

export const documentVersions = pgTable('document_versions', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull(),
  versionNumber: integer('version_number').notNull(),
  title: text('title').notNull(),
  fileName: text('file_name').notNull().default(''),
  mimeType: text('mime_type').notNull().default('text/markdown'),
  fileSize: integer('file_size').notNull().default(0),
  storagePath: text('storage_path'),
  content: text('content').notNull(),
  summary: text('summary').notNull().default(''),
  changeNote: text('change_note').notNull().default(''),
  changedByUid: text('changed_by_uid').notNull(),
  changedByName: text('changed_by_name').notNull(),
  approvedByName: text('approved_by_name').notNull().default(''),
  publishedAt: timestamp('published_at'),
  isOfficialLatest: boolean('is_official_latest').notNull().default(false),
  status: text('status').notNull().default('draft'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('document_versions_doc_id_idx').on(table.documentId),
]);

export const approvalActions = pgTable('approval_actions', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull(),
  action: text('action').notNull(),
  actorUid: text('actor_uid').notNull(),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  comment: text('comment').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('approval_actions_doc_id_idx').on(table.documentId),
]);

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  recipientUid: text('recipient_uid').notNull().default('all'),
  recipientEmail: text('recipient_email').notNull().default('sridhar@1cloudhub.com'),
  eventType: text('event_type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  documentId: integer('document_id').references(() => documents.id, { onDelete: 'set null' }),
  channel: text('channel').notNull().default('in_app_and_email'),
  emailStatus: text('email_status').notNull().default('queued'),
  targetScreen: text('target_screen').notNull().default(''),
  isRead: boolean('is_read').notNull().default(false),
  readByUids: jsonb('read_by_uids').$type<string[]>().notNull().default([]),
  dismissedByUids: jsonb('dismissed_by_uids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('notifications_recipient_uid_idx').on(table.recipientUid),
  index('notifications_doc_id_idx').on(table.documentId),
]);

export const documentComments = pgTable('document_comments', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull(),
  parentCommentId: integer('parent_comment_id'),
  authorUid: text('author_uid').notNull(),
  authorName: text('author_name').notNull(),
  authorRole: text('author_role').notNull().default('viewer'),
  content: text('content').notNull(),
  mentions: jsonb('mentions')
    .$type<Array<{ uid: string; fullName: string; email: string }>>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('document_comments_doc_id_idx').on(table.documentId),
]);

export const rolloutMilestones = pgTable('rollout_milestones', {
  id: serial('id').primaryKey(),
  phase: text('phase').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  ownerRole: text('owner_role').notNull().default('Administrator'),
  status: text('status').notNull().default('pending'),
  progressPct: integer('progress_pct').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const connectors = pgTable('connectors', {
  id: serial('id').primaryKey(),
  provider: text('provider').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull().default('initial'),
  authType: text('auth_type').notNull().default('OAuth 2.0'),
  status: text('status').notNull().default('not_configured'),
  isConfigured: boolean('is_configured').notNull().default(false),
  requiredEnvVars: jsonb('required_env_vars').$type<string[]>().notNull().default([]),
  selectedScopes: jsonb('selected_scopes').$type<string[]>().notNull().default([]),
  availableScopes: jsonb('available_scopes').$type<string[]>().notNull().default([]),
  syncFrequency: text('sync_frequency').notNull().default('hourly'),
  respectSourcePermissions: boolean('respect_source_permissions').notNull().default(true),
  legacyReadOnly: boolean('legacy_read_only').notNull().default(false),
  indexedItemsCount: integer('indexed_items_count').notNull().default(0),
  lastSyncAt: timestamp('last_sync_at'),
  lastError: text('last_error'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const connectorSyncLogs = pgTable('connector_sync_logs', {
  id: serial('id').primaryKey(),
  connectorId: integer('connector_id')
    .references(() => connectors.id, { onDelete: 'cascade' })
    .notNull(),
  connectorName: text('connector_name').notNull(),
  status: text('status').notNull(),
  triggerType: text('trigger_type').notNull().default('scheduled'),
  itemsScanned: integer('items_scanned').notNull().default(0),
  itemsAdded: integer('items_added').notNull().default(0),
  itemsUpdated: integer('items_updated').notNull().default(0),
  itemsDeleted: integer('items_deleted').notNull().default(0),
  durationMs: integer('duration_ms').notNull().default(0),
  message: text('message').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('connector_sync_logs_connector_id_idx').on(table.connectorId),
]);

export const chatSessions = pgTable('chat_sessions', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull(),
  title: text('title').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('chat_sessions_user_uid_idx').on(table.userUid),
]);

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => chatSessions.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  citations: jsonb('citations')
    .$type<
      Array<{
        documentId: number;
        title: string;
        sourceApp: string;
        sourceUrl: string;
        excerpt: string;
        status: string;
      }>
    >()
    .notNull()
    .default([]),
  confidence: text('confidence').notNull().default('verified'),
  steps: jsonb('steps')
    .$type<Array<{ phase: string; label: string; detail?: string }>>()
    .notNull()
    .default([]),
  knowledgeScope: text('knowledge_scope').notNull().default('company'),
  latencyMs: integer('latency_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('chat_messages_session_id_idx').on(table.sessionId),
]);

export const prompts = pgTable('prompts', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  promptTemplate: text('prompt_template').notNull(),
  goal: text('goal').notNull().default(''),
  steps: jsonb('steps').$type<string[]>().notNull().default([]),
  inputFields: jsonb('input_fields')
    .$type<Array<{ key: string; label: string; placeholder: string }>>()
    .notNull()
    .default([]),
  category: text('category').notNull().default('Workflow'),
  department: text('department').notNull().default('All Teams'),
  creatorName: text('creator_name').notNull().default('1CH ATLAS'),
  creatorUid: text('creator_uid').notNull().default('system'),
  usageCount: integer('usage_count').notNull().default(0),
  isFavorite: boolean('is_favorite').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const customApps = pgTable('custom_apps', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  iconKey: text('icon_key').notNull().default('sparkles'),
  iconColor: text('icon_color').notNull().default('#2F55FA'),
  instructions: text('instructions').notNull(),
  useCompanyKnowledge: boolean('use_company_knowledge').notNull().default(true),
  useWorldKnowledge: boolean('use_world_knowledge').notNull().default(false),
  creatorName: text('creator_name').notNull().default('1CH ATLAS'),
  creatorUid: text('creator_uid').notNull().default('system'),
  starterPrompts: jsonb('starter_prompts').$type<string[]>().notNull().default([]),
  usageCount: integer('usage_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const searchLogs = pgTable('search_logs', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull(),
  query: text('query').notNull(),
  filters: jsonb('filters').$type<Record<string, unknown>>().notNull().default({}),
  resultCount: integer('result_count').notNull().default(0),
  latencyMs: integer('latency_ms').notNull().default(0),
  clickedDocumentId: integer('clicked_document_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('search_logs_user_uid_idx').on(table.userUid),
  index('search_logs_created_at_idx').on(table.createdAt),
]);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorName: text('actor_name').notNull(),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').notNull(),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('audit_logs_created_at_idx').on(table.createdAt),
  index('audit_logs_actor_uid_idx').on(table.actorUid),
]);

export const orgSettings = pgTable('org_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const collections = pgTable('collections', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  emoji: text('emoji').notNull().default('📚'),
  description: text('description').notNull().default(''),
  creatorUid: text('creator_uid').notNull().default(''),
  creatorName: text('creator_name').notNull().default('1CloudHub Team'),
  isPinned: boolean('is_pinned').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const collectionItems = pgTable('collection_items', {
  id: serial('id').primaryKey(),
  collectionId: integer('collection_id')
    .references(() => collections.id, { onDelete: 'cascade' })
    .notNull(),
  documentId: integer('document_id').references(() => documents.id, { onDelete: 'set null' }),
  childCollectionId: integer('child_collection_id'),
  title: text('title').notNull(),
  url: text('url').notNull().default(''),
  sourceApp: text('source_app').notNull().default('knowledge_library'),
  fileName: text('file_name').notNull().default(''),
  description: text('description').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  addedByName: text('added_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('collection_items_collection_id_idx').on(table.collectionId),
  index('collection_items_doc_id_idx').on(table.documentId),
]);

export const documentFiles = pgTable('document_files', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull(),
  versionNumber: integer('version_number').notNull().default(1),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull().default('application/octet-stream'),
  fileSize: integer('file_size').notNull().default(0),
  contentBase64: text('content_base64').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('document_files_doc_id_idx').on(table.documentId),
]);

export const assembledDecks = pgTable('assembled_decks', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type')
    .notNull()
    .default('application/vnd.openxmlformats-officedocument.presentationml.presentation'),
  fileSize: integer('file_size').notNull().default(0),
  contentBase64: text('content_base64').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dealKits = pgTable('deal_kits', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  stage: text('stage').notNull().default('Discovery'),
  audience: text('audience').notNull().default('Sales'),
  documentIds: jsonb('document_ids').$type<number[]>().notNull().default([]),
  creatorUid: text('creator_uid').notNull().default(''),
  creatorName: text('creator_name').notNull().default(''),
  isShared: boolean('is_shared').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Real 1CloudHub organizational directory (separate from RBAC auth/test accounts).
// TODO: Populate `photoUrl` via Microsoft Graph `/users/{id}/photo` once Graph API credentials are configured.
export const orgDirectory = pgTable('org_directory', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  fullName: text('full_name').notNull(),
  jobTitle: text('job_title').notNull().default(''),
  department: text('department').notNull().default('General'),
  email: text('email').notNull(),
  verified: boolean('verified').notNull().default(false),
  managerUid: text('manager_uid').notNull().default(''),
  country: text('country').notNull().default('Global'),
  location: text('location').notNull().default(''),
  role: text('role').notNull().default('delivery'),
  status: text('status').notNull().default('active'),
  userUid: text('user_uid').notNull().default(''),
  createdByInvite: boolean('created_by_invite').notNull().default(false),
  photoUrl: text('photo_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('org_directory_status_idx').on(table.status),
  index('org_directory_user_uid_idx').on(table.userUid),
]);

export const documentsRelations = relations(documents, ({ one, many }) => ({
  category: one(categories, { fields: [documents.categoryId], references: [categories.id] }),
  versions: many(documentVersions),
  files: many(documentFiles),
  approvals: many(approvalActions),
  comments: many(documentComments),
}));

export const collectionsRelations = relations(collections, ({ many }) => ({
  items: many(collectionItems),
}));


