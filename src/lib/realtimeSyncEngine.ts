import crypto from 'node:crypto';
import type express from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  connectorSyncLogs,
  connectors,
  documentFiles,
  documents,
  orgSettings,
} from '../db/schema.ts';
import { checkConnectorEnvConfigured } from '../db/seed.ts';
import { extractFullTextFromBuffer } from '../utils/extractDocumentText.ts';
import { canUserAccessDocument } from '../utils/knowledgeEngine.ts';
import {
  buildExternalAssetKey,
  extractAdfText,
  getRealtimeSyncProfile,
  isSafeExternalApiBaseUrl,
  isScopeGoverned,
  mapSourcePermissionsToAccess,
  recordEventIdIdempotent,
  resolveMicrosoftGraphProvider,
  shouldRenewSubscription,
  stripHtmlToPlainText,
  type RealtimeSyncMode,
  type SourcePermissionDescriptor,
  type SubscriptionStatus,
} from '../utils/realtimeSync.ts';
import { generateEmbedding } from './gemini.ts';

const REALTIME_STATE_KEY = 'connector_realtime_state_v1';
const MAX_INDEXED_CONTENT_CHARS = 120_000;
const MAX_DOWNLOAD_BYTES = 12 * 1024 * 1024; // 12 MB cap per webhook/delta file pull
const GRAPH_API_BASE = 'https://graph.microsoft.com/v1.0';
const SLACK_API_BASE = 'https://slack.com/api';

export interface StoredProviderRealtimeState {
  mode: RealtimeSyncMode;
  subscriptionId: string | null;
  subscriptionResource: string | null;
  subscriptionExpiresAt: string | null;
  subscriptionStatus: SubscriptionStatus;
  clientStateHash: string | null;
  deltaCursors: Record<string, string>; // key -> deltaLink or ISO timestamp
  pendingChanges: number;
  lastWebhookAt: string | null;
  lastDeltaRecoveryAt: string | null;
  needsRecovery: boolean;
  lastError: string | null;
  recentEventIds: string[];
}

export type RealtimeStateMap = Record<string, StoredProviderRealtimeState>;

export interface PublicConnectorRealtimeInfo {
  mode: RealtimeSyncMode;
  mechanism: string;
  supportsWebhooks: boolean;
  supportsDeltaQuery: boolean;
  webhookCallbackPath: string | null;
  webhookSecretEnvVar: string | null;
  webhookSecretConfigured: boolean;
  subscriptionId: string | null;
  subscriptionStatus: SubscriptionStatus;
  subscriptionExpiresAt: string | null;
  pendingChanges: number;
  lastWebhookAt: string | null;
  lastDeltaRecoveryAt: string | null;
  needsRecovery: boolean;
  lastError: string | null;
}

export interface NormalizedSourceItem {
  provider: string;
  externalId: string;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  folder: string;
  sourceUrl: string;
  content: string;
  summary?: string;
  ownerName?: string;
  department?: string;
  tags?: string[];
  permissions: SourcePermissionDescriptor;
  deleted?: boolean;
  movedOrRenamed?: boolean;
  fileBuffer?: Uint8Array;
  updatedAt?: Date;
}

export interface SyncRunResult {
  connectorId: number;
  provider: string;
  triggerType: 'initial' | 'webhook' | 'delta_recovery' | 'manual';
  itemsScanned: number;
  itemsAdded: number;
  itemsUpdated: number;
  itemsDeleted: number;
  itemsSkippedScope: number;
  durationMs: number;
  message: string;
  status: 'success' | 'partial' | 'blocked_unconfigured' | 'error';
  subscriptionStatus?: SubscriptionStatus;
}

// -----------------------------------------------------------------------------
// SSE Live Event Broadcast Hub (server-authoritative, RBAC-filtered per client)
// -----------------------------------------------------------------------------

interface SyncSseClient {
  id: string;
  uid: string;
  role: string;
  department: string;
  res: express.Response;
  heartbeatTimer: NodeJS.Timeout;
}

class SyncEventHub {
  private clients = new Map<string, SyncSseClient>();

  register(params: {
    uid: string;
    role: string;
    department: string;
    req: express.Request;
    res: express.Response;
  }): void {
    const id = crypto.randomUUID();
    const { res, req } = params;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      try {
        if (!res.writableEnded) {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        }
      } catch {
        this.unregister(id);
      }
    };

    const heartbeatTimer = setInterval(() => {
      writeEvent('sync:heartbeat', { ts: new Date().toISOString() });
    }, 25_000);
    heartbeatTimer.unref?.();

    this.clients.set(id, {
      id,
      uid: params.uid,
      role: params.role,
      department: params.department,
      res,
      heartbeatTimer,
    });

    writeEvent('sync:connected', {
      connectedAt: new Date().toISOString(),
      activeClients: this.clients.size,
    });

    req.on('close', () => {
      this.unregister(id);
    });
  }

  private unregister(id: string): void {
    const client = this.clients.get(id);
    if (!client) return;
    clearInterval(client.heartbeatTimer);
    this.clients.delete(id);
  }

  broadcastStatus(payload: {
    provider: string;
    connectorId: number;
    status: string;
    lastSyncAt: string | null;
    indexedItemsCount: number;
    realtime: PublicConnectorRealtimeInfo;
  }): void {
    for (const client of this.clients.values()) {
      try {
        if (!client.res.writableEnded) {
          client.res.write(`event: sync:status\ndata: ${JSON.stringify(payload)}\n\n`);
        }
      } catch {
        this.unregister(client.id);
      }
    }
  }

  broadcastDocumentUpserted(
    doc: Omit<typeof documents.$inferSelect, 'embedding'> & { embedding?: number[] },
  ): void {
    const slimDoc = {
      ...doc,
      content: '',
      embedding: [],
    };
    for (const client of this.clients.values()) {
      const allowed = canUserAccessDocument(
        { uid: client.uid, role: client.role, department: client.department },
        doc,
      );
      if (!allowed) {
        // If a document changed permissions and this user can no longer view it, evict it immediately
        try {
          if (!client.res.writableEnded) {
            client.res.write(
              `event: sync:document_removed\ndata: ${JSON.stringify({
                documentId: doc.id,
                sourceApp: doc.sourceApp,
                reason: 'access_revoked',
                ts: new Date().toISOString(),
              })}\n\n`,
            );
          }
        } catch {
          this.unregister(client.id);
        }
        continue;
      }
      try {
        if (!client.res.writableEnded) {
          client.res.write(
            `event: sync:document_upserted\ndata: ${JSON.stringify({
              document: slimDoc,
              sourceApp: doc.sourceApp,
              ts: new Date().toISOString(),
            })}\n\n`,
          );
        }
      } catch {
        this.unregister(client.id);
      }
    }
  }

  broadcastDocumentRemoved(params: {
    documentId: number;
    sourceApp: string;
    reason: 'deleted' | 'access_revoked' | 'archived';
  }): void {
    const payload = { ...params, ts: new Date().toISOString() };
    for (const client of this.clients.values()) {
      try {
        if (!client.res.writableEnded) {
          client.res.write(`event: sync:document_removed\ndata: ${JSON.stringify(payload)}\n\n`);
        }
      } catch {
        this.unregister(client.id);
      }
    }
  }

  getActiveClientCount(): number {
    return this.clients.size;
  }
}

export const syncEventHub = new SyncEventHub();

// Callback injected from server.ts so engine immediately invalidates server search cache
let onInvalidateCache: () => void = () => {};
export function registerCacheInvalidator(fn: () => void): void {
  onInvalidateCache = fn;
}

// -----------------------------------------------------------------------------
// Durable Real-Time State Store (PostgreSQL org_settings)
// -----------------------------------------------------------------------------

function defaultProviderState(provider: string): StoredProviderRealtimeState {
  const configured = checkConnectorEnvConfigured(provider);
  const profile = getRealtimeSyncProfile(provider);
  return {
    mode: configured
      ? profile.supportsWebhooks
        ? 'webhook_plus_delta'
        : 'delta_fallback'
      : 'not_configured',
    subscriptionId: null,
    subscriptionResource: null,
    subscriptionExpiresAt: null,
    subscriptionStatus: configured ? 'webhook_ready' : 'not_configured',
    clientStateHash: null,
    deltaCursors: {},
    pendingChanges: 0,
    lastWebhookAt: null,
    lastDeltaRecoveryAt: null,
    needsRecovery: false,
    lastError: null,
    recentEventIds: [],
  };
}

export async function readRealtimeStateMap(): Promise<RealtimeStateMap> {
  const [row] = await db
    .select()
    .from(orgSettings)
    .where(eq(orgSettings.key, REALTIME_STATE_KEY))
    .limit(1);
  if (!row || !row.value || typeof row.value !== 'object') return {};
  return row.value as unknown as RealtimeStateMap;
}

async function writeRealtimeStateMap(map: RealtimeStateMap): Promise<void> {
  const value = map as unknown as Record<string, unknown>;
  await db
    .insert(orgSettings)
    .values({ key: REALTIME_STATE_KEY, value })
    .onConflictDoUpdate({
      target: orgSettings.key,
      set: { value, updatedAt: new Date() },
    });
}

export async function getProviderRealtimeState(
  provider: string,
): Promise<StoredProviderRealtimeState> {
  const map = await readRealtimeStateMap();
  return map[provider] ?? defaultProviderState(provider);
}

export async function updateProviderRealtimeState(
  provider: string,
  updater: (curr: StoredProviderRealtimeState) => StoredProviderRealtimeState,
): Promise<StoredProviderRealtimeState> {
  const map = await readRealtimeStateMap();
  const next = updater(map[provider] ?? defaultProviderState(provider));
  map[provider] = next;
  await writeRealtimeStateMap(map);
  return next;
}

export function buildPublicRealtimeInfo(
  provider: string,
  stored?: StoredProviderRealtimeState | null,
): PublicConnectorRealtimeInfo {
  const profile = getRealtimeSyncProfile(provider);
  const configured = checkConnectorEnvConfigured(provider);
  const state = stored ?? defaultProviderState(provider);
  const secretConfigured = Boolean(
    profile.webhookSecretEnvVar && process.env[profile.webhookSecretEnvVar]?.trim(),
  );

  return {
    mode: configured
      ? profile.supportsWebhooks
        ? 'webhook_plus_delta'
        : 'delta_fallback'
      : 'not_configured',
    mechanism: profile.mechanism,
    supportsWebhooks: profile.supportsWebhooks,
    supportsDeltaQuery: profile.supportsDeltaQuery,
    webhookCallbackPath: profile.webhookPath,
    webhookSecretEnvVar: profile.webhookSecretEnvVar,
    webhookSecretConfigured: secretConfigured,
    subscriptionId: state.subscriptionId,
    subscriptionStatus: configured ? state.subscriptionStatus : 'not_configured',
    subscriptionExpiresAt: state.subscriptionExpiresAt,
    pendingChanges: state.pendingChanges ?? 0,
    lastWebhookAt: state.lastWebhookAt,
    lastDeltaRecoveryAt: state.lastDeltaRecoveryAt,
    needsRecovery: Boolean(state.needsRecovery),
    lastError: state.lastError,
  };
}

// -----------------------------------------------------------------------------
// Microsoft Graph Client-Credentials Auth Cache
// -----------------------------------------------------------------------------

let cachedGraphToken: { token: string; expiresAtMs: number } | null = null;

export function getGraphWebhookClientState(): string | null {
  const fromEnv = process.env.MS_GRAPH_WEBHOOK_CLIENT_STATE?.trim();
  if (fromEnv) return fromEnv;
  const clientSecret = (process.env.MS_GRAPH_CLIENT_SECRET || '').trim();
  if (!clientSecret) return null;
  // Derive deterministic server-only key from configured Graph client secret + session secret
  const seed = `${clientSecret}:${process.env.SESSION_SECRET || ''}`;
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 48);
}

async function getMicrosoftGraphAppToken(): Promise<string> {
  if (cachedGraphToken && cachedGraphToken.expiresAtMs - 60_000 > Date.now()) {
    return cachedGraphToken.token;
  }
  const tenantId = (process.env.MS_GRAPH_TENANT_ID || '').trim();
  const clientId = (process.env.MS_GRAPH_CLIENT_ID || '').trim();
  const clientSecret = (process.env.MS_GRAPH_CLIENT_SECRET || '').trim();
  if (!tenantId || !clientId || !clientSecret) {
    throw new Error('Microsoft Graph credentials are not configured.');
  }
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'client_credentials',
    scope: 'https://graph.microsoft.com/.default',
  });
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`Microsoft Graph token request failed (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) {
    throw new Error('Microsoft Graph token response did not include an access_token.');
  }
  cachedGraphToken = {
    token: json.access_token,
    expiresAtMs: Date.now() + Math.max(300, Number(json.expires_in) || 3600) * 1000,
  };
  return json.access_token;
}

async function graphFetchJson<T>(urlOrPath: string, token: string, init?: RequestInit): Promise<T> {
  const url = urlOrPath.startsWith('https://graph.microsoft.com/')
    ? urlOrPath
    : `${GRAPH_API_BASE}${urlOrPath.startsWith('/') ? '' : '/'}${urlOrPath}`;
  if (!url.startsWith('https://graph.microsoft.com/')) {
    throw new Error('Blocked non-Graph API URL.');
  }
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Microsoft Graph API error (HTTP ${res.status})`);
  }
  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

async function fetchGraphDriveItemPermissions(
  driveId: string,
  itemId: string,
  token: string,
): Promise<SourcePermissionDescriptor> {
  try {
    const data = await graphFetchJson<{
      value?: Array<{
        link?: { scope?: string };
        grantedTo?: { user?: { displayName?: string; email?: string } };
        grantedToV2?: {
          user?: { displayName?: string; email?: string };
          siteGroup?: { displayName?: string };
          group?: { displayName?: string; email?: string };
        };
      }>;
    }>(`/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/permissions`, token);
    const grants = data.value ?? [];
    const principals: string[] = [];
    let isPublicOrgWide = false;
    let isAnonymousLink = false;
    for (const g of grants) {
      if (g.link?.scope === 'anonymous') isAnonymousLink = true;
      if (g.link?.scope === 'organization') isPublicOrgWide = true;
      if (g.grantedToV2?.siteGroup?.displayName) principals.push(g.grantedToV2.siteGroup.displayName);
      if (g.grantedToV2?.group?.displayName) principals.push(g.grantedToV2.group.displayName);
      if (g.grantedToV2?.group?.email) principals.push(g.grantedToV2.group.email);
      if (g.grantedToV2?.user?.email) principals.push(g.grantedToV2.user.email);
      if (g.grantedTo?.user?.email) principals.push(g.grantedTo.user.email);
    }
    return {
      isPublicOrgWide,
      isAnonymousLink,
      isPrivate: grants.length === 0,
      allowedPrincipals: principals,
    };
  } catch {
    // Fail closed if permissions endpoint cannot be verified
    return { isPrivate: true, allowedPrincipals: [] };
  }
}

async function downloadGraphDriveItemContent(
  driveId: string,
  itemId: string,
  fileName: string,
  mimeType: string,
  fileSize: number,
  token: string,
): Promise<{ text: string; buffer?: Uint8Array }> {
  if (fileSize > MAX_DOWNLOAD_BYTES) {
    return { text: '' };
  }
  const url = `${GRAPH_API_BASE}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/content`;
  try {
    let res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(25_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location') || '';
      if (!location || !isSafeExternalApiBaseUrl(location)) {
        return { text: '' };
      }
      // Fetch SharePoint/OneDrive pre-authenticated download URL without forwarding Graph Bearer token
      res = await fetch(location, {
        redirect: 'error',
        signal: AbortSignal.timeout(25_000),
      });
    }
    if (!res.ok) return { text: '' };
    const arr = await res.arrayBuffer();
    if (arr.byteLength > MAX_DOWNLOAD_BYTES) return { text: '' };
    const buf = new Uint8Array(arr);
    const extracted = await extractFullTextFromBuffer(buf, fileName, mimeType);
    const text = (extracted?.text || '').slice(0, MAX_INDEXED_CONTENT_CHARS);
    return { text, buffer: buf };
  } catch {
    return { text: '' };
  }
}

// -----------------------------------------------------------------------------
// Core Incremental Indexing Pipeline (Single-item Upsert / Immediate Removal)
// -----------------------------------------------------------------------------

async function computeQuickEmbedding(text: string): Promise<number[]> {
  if (!process.env.GEMINI_API_KEY?.trim()) return [];
  try {
    return await generateEmbedding(text.slice(0, 4000), 2200);
  } catch {
    return [];
  }
}

function getSourceDisplayName(provider: string): string {
  return getRealtimeSyncProfile(provider).label;
}

export async function applyIncrementalSourceEvent(params: {
  connector: typeof connectors.$inferSelect;
  item: NormalizedSourceItem;
  triggerType: 'initial' | 'webhook' | 'delta_recovery' | 'manual';
}): Promise<'added' | 'updated' | 'deleted' | 'skipped_scope'> {
  const { connector, item } = params;
  const assetKey = buildExternalAssetKey(connector.provider, item.externalId);
  const [existing] = await db
    .select()
    .from(documents)
    .where(eq(documents.assetKey, assetKey))
    .limit(1);

  // Governance check: only approved/selected scopes are synced
  const scopeTarget = `${item.folder} ${item.title} ${item.fileName} ${item.sourceUrl}`;
  if (
    !item.deleted &&
    !isScopeGoverned({
      itemPathOrScope: scopeTarget,
      selectedScopes: connector.selectedScopes ?? [],
      allowAllWhenEmpty: false,
    })
  ) {
    // If an item was previously indexed and moved OUT of an approved scope, remove it from search
    if (existing) {
      await removeOrRevokeDocument(existing, connector, 'deleted');
      return 'deleted';
    }
    return 'skipped_scope';
  }

  // Handle deleted / trashed items immediately
  if (item.deleted) {
    if (!existing) return 'skipped_scope';
    await removeOrRevokeDocument(existing, connector, 'deleted');
    return 'deleted';
  }

  // Mirror source-system permissions (fails closed to private if revoked/unverified)
  const access = mapSourcePermissionsToAccess(item.permissions, connector.respectSourcePermissions);
  const normalizedContent = (item.content || `${item.title}\n${item.fileName}`).slice(
    0,
    MAX_INDEXED_CONTENT_CHARS,
  );
  const summary =
    (item.summary || normalizedContent.replace(/\s+/g, ' ').trim().slice(0, 320)) ||
    `Synced from ${getSourceDisplayName(connector.provider)}.`;

  // Compute embedding lazily/fast for search freshness without blocking if Gemini unavailable
  const embedding = await computeQuickEmbedding(`${item.title}\n${summary}\n${normalizedContent}`);

  const mergedTags = Array.from(
    new Set([
      connector.provider,
      'realtime-synced',
      ...(item.tags ?? []),
    ]),
  ).slice(0, 20);

  const isRevoked = access.revokedFromSearch;
  const targetStatus = isRevoked ? 'archived' : 'approved';
  const targetVerification = isRevoked ? 'deprecated' : 'verified';

  if (existing) {
    const nextVersion =
      existing.title !== item.title || existing.content !== normalizedContent
        ? existing.currentVersion + 1
        : existing.currentVersion;
    const [updated] = await db
      .update(documents)
      .set({
        title: item.title,
        fileName: item.fileName || existing.fileName,
        mimeType: item.mimeType || existing.mimeType,
        fileSize: item.fileSize || existing.fileSize,
        folder: item.folder || existing.folder,
        sourceUrl: item.sourceUrl || existing.sourceUrl,
        ownerName: item.ownerName || existing.ownerName,
        department: item.department || existing.department,
        accessLevel: access.accessLevel,
        allowedDepartments: access.allowedDepartments,
        status: targetStatus,
        verificationStatus: targetVerification,
        tags: mergedTags,
        summary,
        content: normalizedContent,
        ...(embedding.length > 0 ? { embedding } : {}),
        currentVersion: nextVersion,
        extractedMetadata: {
          ...(existing.extractedMetadata ?? {}),
          externalId: item.externalId,
          syncedVia: params.triggerType,
          lastSyncedAt: new Date().toISOString(),
          sourcePrincipalsCount: access.sourcePrincipals.length,
          movedOrRenamed: Boolean(item.movedOrRenamed),
        },
        updatedAt: item.updatedAt ?? new Date(),
      })
      .where(eq(documents.id, existing.id))
      .returning();

    if (item.fileBuffer && item.fileBuffer.byteLength > 0 && item.fileBuffer.byteLength <= MAX_DOWNLOAD_BYTES) {
      await db.insert(documentFiles).values({
        documentId: updated.id,
        versionNumber: updated.currentVersion,
        fileName: updated.fileName,
        mimeType: updated.mimeType,
        fileSize: item.fileBuffer.byteLength,
        contentBase64: Buffer.from(item.fileBuffer).toString('base64'),
      });
    }

    onInvalidateCache();
    if (isRevoked) {
      syncEventHub.broadcastDocumentRemoved({
        documentId: updated.id,
        sourceApp: connector.provider,
        reason: 'access_revoked',
      });
    } else {
      syncEventHub.broadcastDocumentUpserted(updated);
    }
    return isRevoked ? 'deleted' : 'updated';
  }

  // Do not insert brand-new items that are already private/revoked
  if (isRevoked) {
    return 'skipped_scope';
  }

  const [created] = await db
    .insert(documents)
    .values({
      title: item.title,
      fileName: item.fileName || `${item.title}.txt`,
      mimeType: item.mimeType || 'text/plain',
      fileSize: item.fileSize || Buffer.byteLength(normalizedContent, 'utf8'),
      folder: item.folder || `/${getSourceDisplayName(connector.provider)}`,
      sourceApp: connector.provider,
      sourceUrl: item.sourceUrl,
      country: 'Global',
      industry: 'Cross-Industry',
      department: item.department || access.allowedDepartments[0] || 'Operations',
      docType: inferDocTypeFromFileName(item.fileName),
      ownerUid: `connector:${connector.provider}`,
      ownerName: item.ownerName || `${getSourceDisplayName(connector.provider)} Sync`,
      ownerTeam: item.department || access.allowedDepartments[0] || 'Operations',
      status: 'approved',
      verificationStatus: 'verified',
      accessLevel: access.accessLevel,
      allowedDepartments: access.allowedDepartments,
      tags: mergedTags,
      summary,
      content: normalizedContent,
      embedding,
      assetKey,
      migrationStatus: 'native',
      extractedMetadata: {
        externalId: item.externalId,
        syncedVia: params.triggerType,
        lastSyncedAt: new Date().toISOString(),
        sourcePrincipalsCount: access.sourcePrincipals.length,
      },
      updatedAt: item.updatedAt ?? new Date(),
    })
    .returning();

  if (item.fileBuffer && item.fileBuffer.byteLength > 0 && item.fileBuffer.byteLength <= MAX_DOWNLOAD_BYTES) {
    await db.insert(documentFiles).values({
      documentId: created.id,
      versionNumber: 1,
      fileName: created.fileName,
      mimeType: created.mimeType,
      fileSize: item.fileBuffer.byteLength,
      contentBase64: Buffer.from(item.fileBuffer).toString('base64'),
    });
  }

  onInvalidateCache();
  syncEventHub.broadcastDocumentUpserted(created);
  return 'added';
}

async function removeOrRevokeDocument(
  existing: typeof documents.$inferSelect,
  connector: typeof connectors.$inferSelect,
  reason: 'deleted' | 'access_revoked',
): Promise<void> {
  if (connector.legacyReadOnly) {
    // Under legacy read-only retention mode, keep historical record archived/private so it is
    // immediately removed from search results without destroying audit history.
    await db
      .update(documents)
      .set({
        status: 'archived',
        verificationStatus: 'deprecated',
        accessLevel: 'private',
        allowedDepartments: [],
        updatedAt: new Date(),
      })
      .where(eq(documents.id, existing.id));
  } else {
    await db.delete(documents).where(eq(documents.id, existing.id));
  }
  onInvalidateCache();
  syncEventHub.broadcastDocumentRemoved({
    documentId: existing.id,
    sourceApp: connector.provider,
    reason,
  });
}

function inferDocTypeFromFileName(fileName: string): string {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.pptx') || lower.endsWith('.ppt')) return 'pitch_deck';
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) return 'pricing_sheet';
  if (lower.endsWith('.docx') || lower.endsWith('.doc')) return 'policy';
  if (lower.endsWith('.pdf')) return 'case_study';
  return 'reference';
}

// -----------------------------------------------------------------------------
// Provider Delta & Full Sync Fetchers (Real APIs only — zero mocks)
// -----------------------------------------------------------------------------

interface ProviderFetchResult {
  items: NormalizedSourceItem[];
  nextCursors: Record<string, string>;
  scannedCount: number;
  note: string;
}

async function fetchSharePointDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const token = await getMicrosoftGraphAppToken();
  const explicitSiteId = process.env.MS_GRAPH_SHAREPOINT_SITE_ID?.trim();
  let allSites: Array<{ id: string; displayName?: string; name?: string; webUrl?: string }> = [];

  if (explicitSiteId) {
    const singleSite = await graphFetchJson<{
      id: string;
      displayName?: string;
      name?: string;
      webUrl?: string;
    }>(`/sites/${encodeURIComponent(explicitSiteId)}`, token);
    allSites = [singleSite];
  } else {
    const sitesRes = await graphFetchJson<{
      value?: Array<{ id: string; displayName?: string; name?: string; webUrl?: string }>;
    }>('/sites?search=*', token);
    allSites = sitesRes.value ?? [];
  }

  const nextCursors = { ...cursors };
  const items: NormalizedSourceItem[] = [];
  let scannedCount = 0;
  let matchedSites = 0;
  let siteErrors = 0;
  const MAX_DELTA_PAGES_PER_DRIVE = 25;

  for (const site of allSites.slice(0, 15)) {
    const siteLabel = `${site.displayName || ''} ${site.name || ''} ${site.webUrl || ''}`;
    if (
      !explicitSiteId &&
      !isScopeGoverned({
        itemPathOrScope: siteLabel,
        selectedScopes: connector.selectedScopes ?? [],
      })
    ) {
      continue;
    }
    matchedSites += 1;

    let drives: Array<{ id: string; name?: string; webUrl?: string }> = [];
    try {
      const drivesRes = await graphFetchJson<{
        value?: Array<{ id: string; name?: string; webUrl?: string }>;
      }>(`/sites/${encodeURIComponent(site.id)}/drives`, token);
      drives = drivesRes.value ?? [];
    } catch {
      siteErrors += 1;
      continue;
    }

    for (const drive of drives) {
      const cursorKey = `sp:${drive.id}`;
      let nextUrl: string | null =
        cursors[cursorKey] || `/drives/${encodeURIComponent(drive.id)}/root/delta`;
      let pageCount = 0;

      try {
        type SharePointDeltaPage = {
          value?: Array<{
            id: string;
            name?: string;
            size?: number;
            webUrl?: string;
            lastModifiedDateTime?: string;
            file?: { mimeType?: string };
            folder?: object;
            deleted?: object;
            parentReference?: { path?: string };
            lastModifiedBy?: { user?: { displayName?: string } };
          }>;
          '@odata.nextLink'?: string;
          '@odata.deltaLink'?: string;
        };
        while (nextUrl && pageCount < MAX_DELTA_PAGES_PER_DRIVE) {
          pageCount += 1;
          const delta: SharePointDeltaPage = await graphFetchJson<SharePointDeltaPage>(
            nextUrl,
            token,
          );

          for (const entry of delta.value ?? []) {
            if (entry.folder) continue;
            scannedCount += 1;
            const folderPath = `/SharePoint/${site.displayName || site.name || 'Site'}/${drive.name || 'Documents'}`;
            if (entry.deleted) {
              items.push({
                provider: 'sharepoint',
                externalId: `${drive.id}:${entry.id}`,
                title: entry.name || entry.id,
                fileName: entry.name || entry.id,
                mimeType: entry.file?.mimeType || 'application/octet-stream',
                fileSize: entry.size || 0,
                folder: folderPath,
                sourceUrl: entry.webUrl || '',
                content: '',
                permissions: { isDeletedOrRevoked: true },
                deleted: true,
              });
              continue;
            }
            const permissions = await fetchGraphDriveItemPermissions(drive.id, entry.id, token);
            const downloaded = await downloadGraphDriveItemContent(
              drive.id,
              entry.id,
              entry.name || entry.id,
              entry.file?.mimeType || '',
              entry.size || 0,
              token,
            );
            items.push({
              provider: 'sharepoint',
              externalId: `${drive.id}:${entry.id}`,
              title: (entry.name || entry.id).replace(/\.[^.]+$/, ''),
              fileName: entry.name || entry.id,
              mimeType: entry.file?.mimeType || 'application/octet-stream',
              fileSize: entry.size || 0,
              folder: folderPath,
              sourceUrl: entry.webUrl || '',
              content: downloaded.text,
              fileBuffer: downloaded.buffer,
              ownerName: entry.lastModifiedBy?.user?.displayName,
              permissions,
              updatedAt: entry.lastModifiedDateTime ? new Date(entry.lastModifiedDateTime) : new Date(),
            });
          }

          if (delta['@odata.deltaLink']) {
            nextCursors[cursorKey] = delta['@odata.deltaLink'];
            nextUrl = null;
          } else if (
            delta['@odata.nextLink'] &&
            delta['@odata.nextLink'].startsWith('https://graph.microsoft.com/')
          ) {
            nextUrl = delta['@odata.nextLink'];
          } else {
            nextUrl = null;
          }
        }
      } catch {
        siteErrors += 1;
      }
    }
  }

  if (matchedSites > 0 && siteErrors >= matchedSites && scannedCount === 0) {
    throw new Error(
      'Unable to read SharePoint drives for the selected site(s). Verify Sites.Read.All / Files.Read.All admin consent in Microsoft Entra ID.',
    );
  }

  const scopeHint =
    allSites.length > 0 && matchedSites === 0
      ? ` (0 of ${allSites.length} tenant site(s) matched current Ingestion Scopes — add your SharePoint site name or "*" in Connector Configuration.)`
      : '';

  return {
    items,
    nextCursors,
    scannedCount,
    note: `SharePoint Graph delta scanned ${scannedCount} item(s) across ${matchedSites} approved site(s).${scopeHint}`,
  };
}

async function fetchOneDriveDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const token = await getMicrosoftGraphAppToken();
  const explicitDriveId = process.env.MS_GRAPH_DRIVE_ID?.trim();
  const explicitUserId = process.env.MS_GRAPH_USER_ID?.trim();
  const driveTargets: Array<{ id: string; label: string }> = [];

  if (explicitDriveId) {
    driveTargets.push({ id: explicitDriveId, label: 'Configured OneDrive' });
  } else if (explicitUserId) {
    const drive = await graphFetchJson<{ id: string; name?: string }>(
      `/users/${encodeURIComponent(explicitUserId)}/drive`,
      token,
    );
    driveTargets.push({ id: drive.id, label: drive.name || explicitUserId });
  } else {
    const usersRes = await graphFetchJson<{ value?: Array<{ id: string; displayName?: string }> }>(
      '/users?$top=15&$select=id,displayName',
      token,
    );
    for (const u of usersRes.value ?? []) {
      try {
        const d = await graphFetchJson<{ id: string; name?: string }>(
          `/users/${encodeURIComponent(u.id)}/drive`,
          token,
        );
        driveTargets.push({ id: d.id, label: u.displayName || d.name || u.id });
      } catch {
        // user has no provisioned drive
      }
    }
  }

  const nextCursors = { ...cursors };
  const items: NormalizedSourceItem[] = [];
  let scannedCount = 0;

  for (const target of driveTargets) {
    const cursorKey = `od:${target.id}`;
    const deltaUrl =
      cursors[cursorKey] || `/drives/${encodeURIComponent(target.id)}/root/delta`;
    const delta = await graphFetchJson<{
      value?: Array<{
        id: string;
        name?: string;
        size?: number;
        webUrl?: string;
        lastModifiedDateTime?: string;
        file?: { mimeType?: string };
        folder?: object;
        deleted?: object;
        parentReference?: { path?: string };
        lastModifiedBy?: { user?: { displayName?: string } };
      }>;
      '@odata.deltaLink'?: string;
    }>(deltaUrl, token);

    for (const entry of delta.value ?? []) {
      if (entry.folder) continue;
      scannedCount += 1;
      const folderPath = `/OneDrive/${target.label}${entry.parentReference?.path?.replace(/^\/drives\/[^/]+\/root:?/i, '') || ''}`;
      if (entry.deleted) {
        items.push({
          provider: 'onedrive',
          externalId: `${target.id}:${entry.id}`,
          title: entry.name || entry.id,
          fileName: entry.name || entry.id,
          mimeType: entry.file?.mimeType || 'application/octet-stream',
          fileSize: entry.size || 0,
          folder: folderPath,
          sourceUrl: entry.webUrl || '',
          content: '',
          permissions: { isDeletedOrRevoked: true },
          deleted: true,
        });
        continue;
      }
      const permissions = await fetchGraphDriveItemPermissions(target.id, entry.id, token);
      const downloaded = await downloadGraphDriveItemContent(
        target.id,
        entry.id,
        entry.name || entry.id,
        entry.file?.mimeType || '',
        entry.size || 0,
        token,
      );
      items.push({
        provider: 'onedrive',
        externalId: `${target.id}:${entry.id}`,
        title: (entry.name || entry.id).replace(/\.[^.]+$/, ''),
        fileName: entry.name || entry.id,
        mimeType: entry.file?.mimeType || 'application/octet-stream',
        fileSize: entry.size || 0,
        folder: folderPath,
        sourceUrl: entry.webUrl || '',
        content: downloaded.text,
        fileBuffer: downloaded.buffer,
        ownerName: entry.lastModifiedBy?.user?.displayName || target.label,
        permissions,
        updatedAt: entry.lastModifiedDateTime ? new Date(entry.lastModifiedDateTime) : new Date(),
      });
    }
    if (delta['@odata.deltaLink']) {
      nextCursors[cursorKey] = delta['@odata.deltaLink'];
    }
  }

  return {
    items,
    nextCursors,
    scannedCount,
    note: `OneDrive Graph delta scanned ${scannedCount} item(s) across ${driveTargets.length} drive(s).`,
  };
}

async function fetchOutlookDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const token = await getMicrosoftGraphAppToken();
  const mailbox = process.env.MS_GRAPH_USER_ID?.trim();
  if (!mailbox) {
    return {
      items: [],
      nextCursors: cursors,
      scannedCount: 0,
      note: 'Set MS_GRAPH_USER_ID to specify the governed Outlook mailbox for mail delta sync.',
    };
  }
  const cursorKey = `outlook:${mailbox}`;
  const deltaUrl =
    cursors[cursorKey] ||
    `/users/${encodeURIComponent(mailbox)}/mailFolders('Inbox')/messages/delta?$select=id,subject,bodyPreview,body,webLink,lastModifiedDateTime,from,isRead`;
  const delta = await graphFetchJson<{
    value?: Array<{
      id: string;
      subject?: string;
      bodyPreview?: string;
      body?: { content?: string; contentType?: string };
      webLink?: string;
      lastModifiedDateTime?: string;
      from?: { emailAddress?: { name?: string; address?: string } };
      '@removed'?: { reason?: string };
    }>;
    '@odata.deltaLink'?: string;
  }>(deltaUrl, token);

  const items: NormalizedSourceItem[] = [];
  for (const msg of delta.value ?? []) {
    if (msg['@removed']) {
      items.push({
        provider: 'outlook',
        externalId: `${mailbox}:${msg.id}`,
        title: msg.subject || msg.id,
        fileName: `${msg.id}.eml`,
        mimeType: 'message/rfc822',
        fileSize: 0,
        folder: `/Outlook/${mailbox}`,
        sourceUrl: msg.webLink || '',
        content: '',
        permissions: { isDeletedOrRevoked: true },
        deleted: true,
      });
      continue;
    }
    const text =
      msg.body?.contentType?.toLowerCase() === 'html'
        ? stripHtmlToPlainText(msg.body.content || '')
        : msg.body?.content || msg.bodyPreview || '';
    items.push({
      provider: 'outlook',
      externalId: `${mailbox}:${msg.id}`,
      title: msg.subject || 'Untitled Email',
      fileName: `${(msg.subject || msg.id).replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60)}.txt`,
      mimeType: 'text/plain',
      fileSize: Buffer.byteLength(text, 'utf8'),
      folder: `/Outlook/${mailbox}`,
      sourceUrl: msg.webLink || '',
      content: text,
      summary: msg.bodyPreview || '',
      ownerName: msg.from?.emailAddress?.name || msg.from?.emailAddress?.address || mailbox,
      permissions: {
        allowedPrincipals: [mailbox, msg.from?.emailAddress?.address || ''].filter(Boolean),
        defaultDepartment: 'Operations',
      },
      updatedAt: msg.lastModifiedDateTime ? new Date(msg.lastModifiedDateTime) : new Date(),
    });
  }

  const nextCursors = { ...cursors };
  if (delta['@odata.deltaLink']) nextCursors[cursorKey] = delta['@odata.deltaLink'];
  return {
    items,
    nextCursors,
    scannedCount: (delta.value ?? []).length,
    note: `Outlook mail delta scanned ${(delta.value ?? []).length} message(s).`,
  };
}

async function fetchTeamsDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const token = await getMicrosoftGraphAppToken();
  const teamsRes = await graphFetchJson<{ value?: Array<{ id: string; displayName?: string }> }>(
    '/teams?$top=15',
    token,
  );
  const nextCursors = { ...cursors };
  const items: NormalizedSourceItem[] = [];
  let scannedCount = 0;

  for (const team of teamsRes.value ?? []) {
    const chRes = await graphFetchJson<{ value?: Array<{ id: string; displayName?: string; membershipType?: string }> }>(
      `/teams/${encodeURIComponent(team.id)}/channels`,
      token,
    );
    for (const ch of chRes.value ?? []) {
      const scopeLabel = `${team.displayName || ''} ${ch.displayName || ''}`;
      if (
        !isScopeGoverned({
          itemPathOrScope: scopeLabel,
          selectedScopes: connector.selectedScopes ?? [],
        })
      ) {
        continue;
      }
      try {
        const folder = await graphFetchJson<{ parentReference?: { driveId?: string }; id?: string }>(
          `/teams/${encodeURIComponent(team.id)}/channels/${encodeURIComponent(ch.id)}/filesFolder`,
          token,
        );
        const driveId = folder.parentReference?.driveId;
        if (!driveId || !folder.id) continue;
        const cursorKey = `teams:${driveId}:${folder.id}`;
        const deltaUrl =
          cursors[cursorKey] ||
          `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(folder.id)}/delta`;
        const delta = await graphFetchJson<{
          value?: Array<{
            id: string;
            name?: string;
            size?: number;
            webUrl?: string;
            lastModifiedDateTime?: string;
            file?: { mimeType?: string };
            folder?: object;
            deleted?: object;
          }>;
          '@odata.deltaLink'?: string;
        }>(deltaUrl, token);

        for (const entry of delta.value ?? []) {
          if (entry.folder) continue;
          scannedCount += 1;
          if (entry.deleted) {
            items.push({
              provider: 'teams',
              externalId: `${driveId}:${entry.id}`,
              title: entry.name || entry.id,
              fileName: entry.name || entry.id,
              mimeType: entry.file?.mimeType || 'application/octet-stream',
              fileSize: 0,
              folder: `/Teams/${team.displayName || team.id}/${ch.displayName || ch.id}`,
              sourceUrl: entry.webUrl || '',
              content: '',
              permissions: { isDeletedOrRevoked: true },
              deleted: true,
            });
            continue;
          }
          const isPrivate = ch.membershipType === 'private';
          const downloaded = await downloadGraphDriveItemContent(
            driveId,
            entry.id,
            entry.name || entry.id,
            entry.file?.mimeType || '',
            entry.size || 0,
            token,
          );
          items.push({
            provider: 'teams',
            externalId: `${driveId}:${entry.id}`,
            title: (entry.name || entry.id).replace(/\.[^.]+$/, ''),
            fileName: entry.name || entry.id,
            mimeType: entry.file?.mimeType || 'application/octet-stream',
            fileSize: entry.size || 0,
            folder: `/Teams/${team.displayName || team.id}/${ch.displayName || ch.id}`,
            sourceUrl: entry.webUrl || '',
            content: downloaded.text,
            fileBuffer: downloaded.buffer,
            permissions: {
              isPrivate,
              isPublicOrgWide: !isPrivate,
              allowedPrincipals: [team.displayName || '', ch.displayName || ''].filter(Boolean),
            },
            updatedAt: entry.lastModifiedDateTime ? new Date(entry.lastModifiedDateTime) : new Date(),
          });
        }
        if (delta['@odata.deltaLink']) nextCursors[cursorKey] = delta['@odata.deltaLink'];
      } catch {
        // channel may have no files folder provisioned
      }
    }
  }

  return {
    items,
    nextCursors,
    scannedCount,
    note: `Teams channel files delta scanned ${scannedCount} item(s).`,
  };
}

async function fetchSlackDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!token) throw new Error('SLACK_BOT_TOKEN is not configured.');

  const chRes = await fetch(
    `${SLACK_API_BASE}/conversations.list?types=public_channel,private_channel&limit=100`,
    { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) },
  );
  const chData = (await chRes.json()) as {
    ok?: boolean;
    error?: string;
    channels?: Array<{ id: string; name: string; is_private?: boolean }>;
  };
  if (!chData.ok) throw new Error(`Slack API error: ${chData.error || 'unauthorized'}`);

  const nextCursors = { ...cursors };
  const items: NormalizedSourceItem[] = [];
  let scannedCount = 0;

  for (const ch of chData.channels ?? []) {
    if (
      !isScopeGoverned({
        itemPathOrScope: `#${ch.name}`,
        selectedScopes: connector.selectedScopes ?? [],
      })
    ) {
      continue;
    }
    const cursorKey = `slack:files:${ch.id}`;
    const tsFrom = cursors[cursorKey] || '';
    const params = new URLSearchParams({ channel: ch.id, count: '25' });
    if (tsFrom) params.set('ts_from', tsFrom);
    const filesRes = await fetch(`${SLACK_API_BASE}/files.list?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
    const filesData = (await filesRes.json()) as {
      ok?: boolean;
      files?: Array<{
        id: string;
        name?: string;
        title?: string;
        mimetype?: string;
        size?: number;
        permalink?: string;
        timestamp?: number;
        preview?: string;
        plain_text?: string;
      }>;
    };
    if (!filesData.ok) continue;
    let maxTs = Number(tsFrom) || 0;
    for (const f of filesData.files ?? []) {
      scannedCount += 1;
      if (f.timestamp && f.timestamp > maxTs) maxTs = f.timestamp;
      items.push({
        provider: 'slack',
        externalId: f.id,
        title: f.title || f.name || f.id,
        fileName: f.name || `${f.id}.txt`,
        mimeType: f.mimetype || 'text/plain',
        fileSize: f.size || 0,
        folder: `/Slack/#${ch.name}`,
        sourceUrl: f.permalink || '',
        content: f.plain_text || f.preview || `Shared in Slack #${ch.name}`,
        permissions: {
          isPrivate: Boolean(ch.is_private),
          isPublicOrgWide: !ch.is_private,
          allowedPrincipals: [`#${ch.name}`],
        },
        updatedAt: f.timestamp ? new Date(f.timestamp * 1000) : new Date(),
      });
    }
    if (maxTs > 0) nextCursors[cursorKey] = String(maxTs);
  }

  return {
    items,
    nextCursors,
    scannedCount,
    note: `Slack delta scanned ${scannedCount} file(s) across approved channels.`,
  };
}

async function fetchJiraDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const baseUrl = process.env.JIRA_BASE_URL?.trim().replace(/\/+$/, '');
  const apiToken = process.env.JIRA_API_TOKEN?.trim();
  const email = process.env.JIRA_EMAIL?.trim() || process.env.CONFLUENCE_EMAIL?.trim() || '';
  if (!baseUrl || !apiToken) throw new Error('Jira credentials are not configured.');
  if (!isSafeExternalApiBaseUrl(baseUrl)) {
    throw new Error('JIRA_BASE_URL must be a valid public HTTPS URL.');
  }

  const cursorKey = 'jira:updated';
  const lastUpdated = cursors[cursorKey];
  const jql = lastUpdated
    ? `updated >= "${lastUpdated.slice(0, 16).replace('T', ' ')}" ORDER BY updated ASC`
    : 'ORDER BY updated DESC';
  const authHeader = email
    ? `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`
    : `Bearer ${apiToken}`;
  const res = await fetch(
    `${baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=50&fields=summary,description,updated,project,assignee,security`,
    {
      headers: { Authorization: authHeader, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!res.ok) throw new Error(`Jira API returned HTTP ${res.status}`);
  const data = (await res.json()) as {
    issues?: Array<{
      id: string;
      key: string;
      fields?: {
        summary?: string;
        description?: unknown;
        updated?: string;
        project?: { key?: string; name?: string };
        assignee?: { displayName?: string };
        security?: { name?: string };
      };
    }>;
  };
  const items: NormalizedSourceItem[] = [];
  let maxUpdated = lastUpdated || '';
  for (const issue of data.issues ?? []) {
    const projectLabel = `${issue.fields?.project?.key || ''} ${issue.fields?.project?.name || ''}`;
    if (
      !isScopeGoverned({
        itemPathOrScope: projectLabel,
        selectedScopes: connector.selectedScopes ?? [],
      })
    ) {
      continue;
    }
    const text = extractAdfText(issue.fields?.description);
    if (issue.fields?.updated && issue.fields.updated > maxUpdated) {
      maxUpdated = issue.fields.updated;
    }
    items.push({
      provider: 'jira',
      externalId: issue.key || issue.id,
      title: `${issue.key}: ${issue.fields?.summary || 'Issue'}`,
      fileName: `${issue.key}.md`,
      mimeType: 'text/markdown',
      fileSize: Buffer.byteLength(text, 'utf8'),
      folder: `/Jira/${issue.fields?.project?.key || 'Project'}`,
      sourceUrl: `${baseUrl}/browse/${encodeURIComponent(issue.key)}`,
      content: `${issue.fields?.summary || ''}\n\n${text}`.trim(),
      ownerName: issue.fields?.assignee?.displayName,
      permissions: {
        isPrivate: Boolean(issue.fields?.security),
        isPublicOrgWide: !issue.fields?.security,
        allowedPrincipals: issue.fields?.security?.name ? [issue.fields.security.name] : [],
      },
      updatedAt: issue.fields?.updated ? new Date(issue.fields.updated) : new Date(),
    });
  }
  const nextCursors = { ...cursors };
  if (maxUpdated) nextCursors[cursorKey] = maxUpdated;
  return {
    items,
    nextCursors,
    scannedCount: (data.issues ?? []).length,
    note: `Jira delta scanned ${(data.issues ?? []).length} issue(s).`,
  };
}

async function fetchConfluenceDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const baseUrl = process.env.CONFLUENCE_BASE_URL?.trim().replace(/\/+$/, '');
  const email = process.env.CONFLUENCE_EMAIL?.trim();
  const apiToken = process.env.CONFLUENCE_API_TOKEN?.trim();
  if (!baseUrl || !email || !apiToken) throw new Error('Confluence credentials are not configured.');
  if (!isSafeExternalApiBaseUrl(baseUrl)) {
    throw new Error('CONFLUENCE_BASE_URL must be a valid public HTTPS URL.');
  }

  const cursorKey = 'confluence:updated';
  const lastUpdated = cursors[cursorKey];
  const authHeader = `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}`;
  const res = await fetch(
    `${baseUrl}/wiki/rest/api/content?limit=50&expand=body.storage,space,version,restrictions.read.restrictions`,
    {
      headers: { Authorization: authHeader, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!res.ok) throw new Error(`Confluence API returned HTTP ${res.status}`);
  const data = (await res.json()) as {
    results?: Array<{
      id: string;
      title?: string;
      status?: string;
      space?: { key?: string; name?: string };
      version?: { when?: string; by?: { displayName?: string } };
      body?: { storage?: { value?: string } };
      restrictions?: {
        read?: {
          restrictions?: {
            user?: { results?: Array<{ displayName?: string }> };
            group?: { results?: Array<{ name?: string }> };
          };
        };
      };
      _links?: { webui?: string };
    }>;
  };
  const items: NormalizedSourceItem[] = [];
  let maxUpdated = lastUpdated || '';
  for (const page of data.results ?? []) {
    const spaceLabel = `${page.space?.key || ''} ${page.space?.name || ''}`;
    if (
      !isScopeGoverned({
        itemPathOrScope: spaceLabel,
        selectedScopes: connector.selectedScopes ?? [],
      })
    ) {
      continue;
    }
    const when = page.version?.when || '';
    if (lastUpdated && when && when < lastUpdated) continue;
    if (when && when > maxUpdated) maxUpdated = when;
    const isDeleted = page.status === 'trashed' || page.status === 'archived';
    const userRes = page.restrictions?.read?.restrictions?.user?.results ?? [];
    const groupRes = page.restrictions?.read?.restrictions?.group?.results ?? [];
    const hasRestrictions = userRes.length > 0 || groupRes.length > 0;
    const text = stripHtmlToPlainText(page.body?.storage?.value || '');
    items.push({
      provider: 'confluence',
      externalId: page.id,
      title: page.title || `Page ${page.id}`,
      fileName: `${(page.title || page.id).replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60)}.html`,
      mimeType: 'text/html',
      fileSize: Buffer.byteLength(text, 'utf8'),
      folder: `/Confluence/${page.space?.key || 'Space'}`,
      sourceUrl: page._links?.webui ? `${baseUrl}/wiki${page._links.webui}` : baseUrl,
      content: text,
      ownerName: page.version?.by?.displayName,
      deleted: isDeleted,
      permissions: {
        isDeletedOrRevoked: isDeleted,
        isPublicOrgWide: !hasRestrictions,
        allowedPrincipals: [
          ...groupRes.map((g) => g.name || ''),
          ...userRes.map((u) => u.displayName || ''),
        ].filter(Boolean),
      },
      updatedAt: when ? new Date(when) : new Date(),
    });
  }
  const nextCursors = { ...cursors };
  if (maxUpdated) nextCursors[cursorKey] = maxUpdated;
  return {
    items,
    nextCursors,
    scannedCount: (data.results ?? []).length,
    note: `Confluence delta scanned ${(data.results ?? []).length} page(s).`,
  };
}

async function fetchNotionDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const apiKey = process.env.NOTION_API_KEY?.trim();
  if (!apiKey) throw new Error('Notion API key (NOTION_API_KEY) is not configured.');

  const cursorKey = 'notion:edited';
  const lastEdited = cursors[cursorKey];
  const res = await fetch('https://api.notion.com/v1/search', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Notion-Version': '2022-06-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      page_size: 50,
      sort: { direction: 'descending', timestamp: 'last_edited_time' },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Notion API returned HTTP ${res.status}`);

  const data = (await res.json()) as {
    results?: Array<{
      id: string;
      object?: string;
      url?: string;
      archived?: boolean;
      in_trash?: boolean;
      last_edited_time?: string;
      title?: Array<{ plain_text?: string }>;
      properties?: Record<
        string,
        { type?: string; title?: Array<{ plain_text?: string }> }
      >;
    }>;
  };

  const items: NormalizedSourceItem[] = [];
  let maxEdited = lastEdited || '';
  for (const entry of data.results ?? []) {
    const editedTime = entry.last_edited_time || '';
    if (lastEdited && editedTime && editedTime <= lastEdited) continue;
    if (editedTime && editedTime > maxEdited) maxEdited = editedTime;

    let title = '';
    if (Array.isArray(entry.title)) {
      title = entry.title.map((t) => t.plain_text || '').join('').trim();
    } else if (entry.properties) {
      for (const prop of Object.values(entry.properties)) {
        if (prop?.type === 'title' && Array.isArray(prop.title)) {
          title = prop.title.map((t) => t.plain_text || '').join('').trim();
          if (title) break;
        }
      }
    }
    const cleanTitle = title || `Notion ${entry.object || 'Page'} ${entry.id.slice(0, 8)}`;
    const scopeLabel = `${entry.object || 'page'} ${cleanTitle}`;
    if (
      !isScopeGoverned({
        itemPathOrScope: scopeLabel,
        selectedScopes: connector.selectedScopes ?? [],
      })
    ) {
      continue;
    }

    const isDeleted = Boolean(entry.archived || entry.in_trash);
    const summaryText = `Notion ${entry.object || 'page'}: ${cleanTitle}\nSource: ${entry.url || 'https://www.notion.so'}`;
    items.push({
      provider: 'notion',
      externalId: entry.id,
      title: cleanTitle,
      fileName: `${cleanTitle.replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60)}.md`,
      mimeType: 'text/markdown',
      fileSize: Buffer.byteLength(summaryText, 'utf8'),
      folder: '/Notion',
      sourceUrl: entry.url || 'https://www.notion.so',
      content: summaryText,
      deleted: isDeleted,
      permissions: {
        isDeletedOrRevoked: isDeleted,
        isPublicOrgWide: !isDeleted,
        allowedPrincipals: [],
      },
      updatedAt: editedTime ? new Date(editedTime) : new Date(),
    });
  }

  const nextCursors = { ...cursors };
  if (maxEdited) nextCursors[cursorKey] = maxEdited;
  return {
    items,
    nextCursors,
    scannedCount: (data.results ?? []).length,
    note: `Notion delta scanned ${(data.results ?? []).length} item(s).`,
  };
}

async function fetchDropboxDelta(
  connector: typeof connectors.$inferSelect,
  cursors: Record<string, string>,
): Promise<ProviderFetchResult> {
  const token = process.env.DROPBOX_ACCESS_TOKEN?.trim();
  if (!token) throw new Error('Dropbox access token (DROPBOX_ACCESS_TOKEN) is not configured.');

  const cursorKey = 'dropbox:cursor';
  const existingCursor = cursors[cursorKey];
  const endpoint = existingCursor
    ? 'https://api.dropboxapi.com/2/files/list_folder/continue'
    : 'https://api.dropboxapi.com/2/files/list_folder';
  const body = existingCursor
    ? { cursor: existingCursor }
    : { path: '', recursive: true, include_deleted: true, limit: 100 };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Dropbox API returned HTTP ${res.status}`);

  const data = (await res.json()) as {
    cursor?: string;
    entries?: Array<{
      '.tag': 'file' | 'folder' | 'deleted';
      id?: string;
      name: string;
      path_display?: string;
      path_lower?: string;
      size?: number;
      server_modified?: string;
    }>;
  };

  const items: NormalizedSourceItem[] = [];
  for (const entry of data.entries ?? []) {
    if (entry['.tag'] === 'folder') continue;
    const displayPath = entry.path_display || `/${entry.name}`;
    if (
      !isScopeGoverned({
        itemPathOrScope: displayPath,
        selectedScopes: connector.selectedScopes ?? [],
      })
    ) {
      continue;
    }
    const isDeleted = entry['.tag'] === 'deleted';
    const extId = entry.id || entry.path_lower || displayPath;
    const folderDir = displayPath.split('/').slice(0, -1).join('/') || '/';
    const content = `Dropbox file: ${entry.name}\nPath: ${displayPath}`;
    items.push({
      provider: 'dropbox',
      externalId: extId,
      title: entry.name.replace(/\.[^.]+$/, '') || entry.name,
      fileName: entry.name,
      mimeType: 'application/octet-stream',
      fileSize: typeof entry.size === 'number' ? entry.size : Buffer.byteLength(content, 'utf8'),
      folder: `/Dropbox${folderDir === '/' ? '' : folderDir}`,
      sourceUrl: `https://www.dropbox.com/home${encodeURI(displayPath)}`,
      content,
      deleted: isDeleted,
      permissions: {
        isDeletedOrRevoked: isDeleted,
        isPublicOrgWide: !isDeleted,
        allowedPrincipals: [],
      },
      updatedAt: entry.server_modified ? new Date(entry.server_modified) : new Date(),
    });
  }

  const nextCursors = { ...cursors };
  if (data.cursor) nextCursors[cursorKey] = data.cursor;
  return {
    items,
    nextCursors,
    scannedCount: (data.entries ?? []).length,
    note: `Dropbox delta scanned ${(data.entries ?? []).length} entry(ies).`,
  };
}

// -----------------------------------------------------------------------------
// Webhook Subscription Registration / Renewal (Microsoft Graph)
// -----------------------------------------------------------------------------

export async function ensureConnectorWebhookSubscription(
  provider: string,
  webhookBaseUrl?: string,
): Promise<{ status: SubscriptionStatus; subscriptionId: string | null; expiresAt: string | null; message: string }> {
  const configured = checkConnectorEnvConfigured(provider);
  if (!configured) {
    return {
      status: 'not_configured',
      subscriptionId: null,
      expiresAt: null,
      message: `${getSourceDisplayName(provider)} credentials are not configured.`,
    };
  }
  const profile = getRealtimeSyncProfile(provider);
  const baseUrl = (webhookBaseUrl || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const isPublicHttps = isSafeExternalApiBaseUrl(baseUrl);

  // Slack, Jira, Confluence register webhooks in their provider consoles pointing to our callback URL
  if (!['sharepoint', 'onedrive', 'outlook', 'teams'].includes(provider)) {
    const status: SubscriptionStatus = profile.webhookPath ? 'webhook_ready' : 'active';
    await updateProviderRealtimeState(provider, (curr) => ({
      ...curr,
      subscriptionStatus: status,
      mode: profile.supportsWebhooks ? 'webhook_plus_delta' : 'delta_fallback',
    }));
    return {
      status,
      subscriptionId: null,
      expiresAt: null,
      message: profile.webhookPath
        ? `Webhook endpoint ready at ${profile.webhookPath}. Register it in ${profile.label} with ${profile.webhookSecretEnvVar}.`
        : `${profile.label} is running in incremental delta recovery mode.`,
    };
  }

  // Microsoft Graph native webhook subscription requires a public HTTPS APP_URL
  if (!isPublicHttps) {
    await updateProviderRealtimeState(provider, (curr) => ({
      ...curr,
      subscriptionStatus: 'pending_verification',
      lastError: 'APP_URL must be a public HTTPS URL to register Microsoft Graph webhook subscriptions.',
    }));
    return {
      status: 'pending_verification',
      subscriptionId: null,
      expiresAt: null,
      message: 'Set APP_URL to your public HTTPS origin to activate Microsoft Graph push webhooks. Delta recovery remains active.',
    };
  }

  const token = await getMicrosoftGraphAppToken();
  const state = await getProviderRealtimeState(provider);
  const notificationUrl = `${baseUrl}/api/webhooks/microsoft-graph`;
  const expiresAtIso = new Date(Date.now() + 4200 * 60 * 1000).toISOString();
  const clientState = getGraphWebhookClientState();
  if (!clientState) {
    throw new Error('Microsoft Graph webhook client state is not configured on the server.');
  }
  const clientStateHash = crypto.createHash('sha256').update(clientState).digest('hex');

  // Renew existing subscription if still valid
  if (state.subscriptionId) {
    try {
      const renewed = await graphFetchJson<{ id: string; expirationDateTime?: string }>(
        `/subscriptions/${encodeURIComponent(state.subscriptionId)}`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ expirationDateTime: expiresAtIso }),
        },
      );
      await updateProviderRealtimeState(provider, (curr) => ({
        ...curr,
        subscriptionId: renewed.id || curr.subscriptionId,
        subscriptionExpiresAt: renewed.expirationDateTime || expiresAtIso,
        subscriptionStatus: 'active',
        clientStateHash,
        lastError: null,
      }));
      return {
        status: 'active',
        subscriptionId: renewed.id || state.subscriptionId,
        expiresAt: renewed.expirationDateTime || expiresAtIso,
        message: `Renewed ${profile.label} Microsoft Graph webhook subscription.`,
      };
    } catch {
      // Fall through to create fresh subscription
    }
  }

  const sharepointSiteId = process.env.MS_GRAPH_SHAREPOINT_SITE_ID?.trim();
  const resource =
    provider === 'sharepoint'
      ? sharepointSiteId
        ? `/sites/${encodeURIComponent(sharepointSiteId)}/drive/root`
        : '/sites/root/drive/root'
      : provider === 'onedrive'
        ? process.env.MS_GRAPH_USER_ID?.trim()
          ? `/users/${encodeURIComponent(process.env.MS_GRAPH_USER_ID.trim())}/drive/root`
          : '/drives'
        : provider === 'outlook'
          ? process.env.MS_GRAPH_USER_ID?.trim()
            ? `/users/${encodeURIComponent(process.env.MS_GRAPH_USER_ID.trim())}/mailFolders('Inbox')/messages`
            : '/users'
          : '/teams/getAllMessages';

  const changeType = provider === 'outlook' || provider === 'teams' ? 'created,updated,deleted' : 'updated';

  const created = await graphFetchJson<{ id: string; expirationDateTime?: string }>(
    '/subscriptions',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        changeType,
        notificationUrl,
        resource,
        expirationDateTime: expiresAtIso,
        clientState,
      }),
    },
  );

  await updateProviderRealtimeState(provider, (curr) => ({
    ...curr,
    subscriptionId: created.id,
    subscriptionResource: resource,
    subscriptionExpiresAt: created.expirationDateTime || expiresAtIso,
    subscriptionStatus: 'active',
    clientStateHash,
    lastError: null,
  }));

  return {
    status: 'active',
    subscriptionId: created.id,
    expiresAt: created.expirationDateTime || expiresAtIso,
    message: `Subscribed ${profile.label} to real-time Microsoft Graph webhooks.`,
  };
}

// -----------------------------------------------------------------------------
// High-Level Sync Orchestration (Initial Full Sync / Delta Recovery / Webhook)
// -----------------------------------------------------------------------------

export async function runConnectorSync(params: {
  connectorId: number;
  triggerType: 'initial' | 'delta_recovery' | 'manual';
  webhookBaseUrl?: string;
}): Promise<SyncRunResult> {
  const start = Date.now();
  const [conn] = await db
    .select()
    .from(connectors)
    .where(eq(connectors.id, params.connectorId))
    .limit(1);
  if (!conn) {
    throw new Error('Connector not found.');
  }

  const configured = checkConnectorEnvConfigured(conn.provider);
  if (!configured) {
    const message = `${conn.name} is not yet configured. Add ${conn.requiredEnvVars.join(', ')} to server Secrets before synchronizing.`;
    await db.insert(connectorSyncLogs).values({
      connectorId: conn.id,
      connectorName: conn.name,
      status: 'blocked_unconfigured',
      triggerType: params.triggerType,
      itemsScanned: 0,
      itemsAdded: 0,
      itemsUpdated: 0,
      itemsDeleted: 0,
      durationMs: Date.now() - start,
      message,
    });
    await db
      .update(connectors)
      .set({ status: 'not_configured', isConfigured: false, lastError: message, updatedAt: new Date() })
      .where(eq(connectors.id, conn.id));

    return {
      connectorId: conn.id,
      provider: conn.provider,
      triggerType: params.triggerType,
      itemsScanned: 0,
      itemsAdded: 0,
      itemsUpdated: 0,
      itemsDeleted: 0,
      itemsSkippedScope: 0,
      durationMs: Date.now() - start,
      message,
      status: 'blocked_unconfigured',
      subscriptionStatus: 'not_configured',
    };
  }

  const state = await getProviderRealtimeState(conn.provider);
  const cursors = params.triggerType === 'initial' ? {} : state.deltaCursors;

  try {
    let fetchResult: ProviderFetchResult;
    switch (conn.provider) {
      case 'sharepoint':
        fetchResult = await fetchSharePointDelta(conn, cursors);
        break;
      case 'onedrive':
        fetchResult = await fetchOneDriveDelta(conn, cursors);
        break;
      case 'outlook':
        fetchResult = await fetchOutlookDelta(conn, cursors);
        break;
      case 'teams':
        fetchResult = await fetchTeamsDelta(conn, cursors);
        break;
      case 'slack':
        fetchResult = await fetchSlackDelta(conn, cursors);
        break;
      case 'jira':
        fetchResult = await fetchJiraDelta(conn, cursors);
        break;
      case 'confluence':
        fetchResult = await fetchConfluenceDelta(conn, cursors);
        break;
      case 'notion':
        fetchResult = await fetchNotionDelta(conn, cursors);
        break;
      case 'dropbox':
        fetchResult = await fetchDropboxDelta(conn, cursors);
        break;
      default:
        fetchResult = {
          items: [],
          nextCursors: cursors,
          scannedCount: 0,
          note: `${conn.name} credentials verified. Ready for incremental delta sync.`,
        };
    }

    let itemsAdded = 0;
    let itemsUpdated = 0;
    let itemsDeleted = 0;
    let itemsSkippedScope = 0;

    for (const item of fetchResult.items) {
      const outcome = await applyIncrementalSourceEvent({
        connector: conn,
        item,
        triggerType: params.triggerType,
      });
      if (outcome === 'added') itemsAdded += 1;
      else if (outcome === 'updated') itemsUpdated += 1;
      else if (outcome === 'deleted') itemsDeleted += 1;
      else itemsSkippedScope += 1;
    }

    // Ensure webhook subscription is active after initial/recovery sync
    let subStatus: SubscriptionStatus = state.subscriptionStatus;
    let subNote = '';
    if (getRealtimeSyncProfile(conn.provider).supportsWebhooks) {
      try {
        const sub = await ensureConnectorWebhookSubscription(conn.provider, params.webhookBaseUrl);
        subStatus = sub.status;
        subNote = sub.message ? ` ${sub.message}` : '';
      } catch (subErr) {
        subStatus = 'error';
        subNote = ` Webhook subscription warning: ${subErr instanceof Error ? subErr.message : 'failed'}`;
      }
    }

    const now = new Date();
    const updatedState = await updateProviderRealtimeState(conn.provider, (curr) => ({
      ...curr,
      deltaCursors: fetchResult.nextCursors,
      pendingChanges: 0,
      needsRecovery: false,
      lastDeltaRecoveryAt: now.toISOString(),
      lastError: null,
      subscriptionStatus: subStatus,
    }));

    const nextCount = Math.max(0, conn.indexedItemsCount + itemsAdded - itemsDeleted);
    await db
      .update(connectors)
      .set({
        status: 'connected',
        isConfigured: true,
        lastSyncAt: now,
        lastError: null,
        indexedItemsCount: nextCount,
        updatedAt: now,
      })
      .where(eq(connectors.id, conn.id));

    const message = `${fetchResult.note} (+${itemsAdded} added, ~${itemsUpdated} updated, -${itemsDeleted} removed, ${itemsSkippedScope} skipped by governance scope).${subNote}`.trim();
    await db.insert(connectorSyncLogs).values({
      connectorId: conn.id,
      connectorName: conn.name,
      status: 'success',
      triggerType: params.triggerType,
      itemsScanned: fetchResult.scannedCount,
      itemsAdded,
      itemsUpdated,
      itemsDeleted,
      durationMs: Date.now() - start,
      message,
    });

    syncEventHub.broadcastStatus({
      provider: conn.provider,
      connectorId: conn.id,
      status: 'connected',
      lastSyncAt: now.toISOString(),
      indexedItemsCount: nextCount,
      realtime: buildPublicRealtimeInfo(conn.provider, updatedState),
    });

    return {
      connectorId: conn.id,
      provider: conn.provider,
      triggerType: params.triggerType,
      itemsScanned: fetchResult.scannedCount,
      itemsAdded,
      itemsUpdated,
      itemsDeleted,
      itemsSkippedScope,
      durationMs: Date.now() - start,
      message,
      status: 'success',
      subscriptionStatus: subStatus,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Incremental sync failed.';
    const updatedState = await updateProviderRealtimeState(conn.provider, (curr) => ({
      ...curr,
      needsRecovery: true,
      lastError: errMsg,
      subscriptionStatus: curr.subscriptionStatus === 'active' ? 'error' : curr.subscriptionStatus,
    }));

    await db
      .update(connectors)
      .set({ status: 'error', lastError: errMsg, updatedAt: new Date() })
      .where(eq(connectors.id, conn.id));

    await db.insert(connectorSyncLogs).values({
      connectorId: conn.id,
      connectorName: conn.name,
      status: 'error',
      triggerType: params.triggerType,
      itemsScanned: 0,
      itemsAdded: 0,
      itemsUpdated: 0,
      itemsDeleted: 0,
      durationMs: Date.now() - start,
      message: `${errMsg} (flagged for automatic delta recovery on reconnect.)`,
    });

    syncEventHub.broadcastStatus({
      provider: conn.provider,
      connectorId: conn.id,
      status: 'error',
      lastSyncAt: conn.lastSyncAt?.toISOString() ?? null,
      indexedItemsCount: conn.indexedItemsCount,
      realtime: buildPublicRealtimeInfo(conn.provider, updatedState),
    });

    throw err;
  }
}

/**
 * Processes a single incoming webhook event idempotently without re-indexing the whole source.
 */
export async function processSingleWebhookEvent(params: {
  provider: string;
  eventId: string;
  item: NormalizedSourceItem;
  summaryMessage?: string;
}): Promise<{ duplicate: boolean; outcome?: 'added' | 'updated' | 'deleted' | 'skipped_scope' }> {
  const start = Date.now();
  const [conn] = await db
    .select()
    .from(connectors)
    .where(eq(connectors.provider, params.provider))
    .limit(1);
  if (!conn) return { duplicate: false };

  const state = await getProviderRealtimeState(params.provider);
  const dedup = recordEventIdIdempotent(state.recentEventIds, params.eventId);
  if (dedup.duplicate) {
    return { duplicate: true };
  }

  await updateProviderRealtimeState(params.provider, (curr) => ({
    ...curr,
    recentEventIds: dedup.nextIds,
    pendingChanges: (curr.pendingChanges ?? 0) + 1,
    lastWebhookAt: new Date().toISOString(),
  }));

  try {
    const outcome = await applyIncrementalSourceEvent({
      connector: conn,
      item: params.item,
      triggerType: 'webhook',
    });

    const now = new Date();
    const deltaAdded = outcome === 'added' ? 1 : 0;
    const deltaUpdated = outcome === 'updated' ? 1 : 0;
    const deltaDeleted = outcome === 'deleted' ? 1 : 0;
    const nextCount = Math.max(0, conn.indexedItemsCount + deltaAdded - deltaDeleted);

    await db
      .update(connectors)
      .set({
        status: 'connected',
        isConfigured: true,
        lastSyncAt: now,
        lastError: null,
        indexedItemsCount: nextCount,
        updatedAt: now,
      })
      .where(eq(connectors.id, conn.id));

    const nextState = await updateProviderRealtimeState(params.provider, (curr) => ({
      ...curr,
      pendingChanges: Math.max(0, (curr.pendingChanges ?? 1) - 1),
      lastWebhookAt: now.toISOString(),
      subscriptionStatus: curr.subscriptionStatus === 'error' ? 'active' : curr.subscriptionStatus,
      lastError: null,
    }));

    await db.insert(connectorSyncLogs).values({
      connectorId: conn.id,
      connectorName: conn.name,
      status: 'success',
      triggerType: 'webhook',
      itemsScanned: 1,
      itemsAdded: deltaAdded,
      itemsUpdated: deltaUpdated,
      itemsDeleted: deltaDeleted,
      durationMs: Date.now() - start,
      message:
        params.summaryMessage ||
        `Real-time webhook processed "${params.item.title}" (${outcome.replace('_', ' ')}).`,
    });

    syncEventHub.broadcastStatus({
      provider: conn.provider,
      connectorId: conn.id,
      status: 'connected',
      lastSyncAt: now.toISOString(),
      indexedItemsCount: nextCount,
      realtime: buildPublicRealtimeInfo(conn.provider, nextState),
    });

    return { duplicate: false, outcome };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Webhook processing failed.';
    const nextState = await updateProviderRealtimeState(params.provider, (curr) => ({
      ...curr,
      needsRecovery: true,
      lastError: errMsg,
      pendingChanges: Math.max(0, (curr.pendingChanges ?? 1) - 1),
    }));
    await db.insert(connectorSyncLogs).values({
      connectorId: conn.id,
      connectorName: conn.name,
      status: 'error',
      triggerType: 'webhook',
      itemsScanned: 1,
      itemsAdded: 0,
      itemsUpdated: 0,
      itemsDeleted: 0,
      durationMs: Date.now() - start,
      message: `${errMsg} — queued for automatic delta recovery.`,
    });
    syncEventHub.broadcastStatus({
      provider: conn.provider,
      connectorId: conn.id,
      status: 'error',
      lastSyncAt: conn.lastSyncAt?.toISOString() ?? null,
      indexedItemsCount: conn.indexedItemsCount,
      realtime: buildPublicRealtimeInfo(conn.provider, nextState),
    });
    throw err;
  }
}

/**
 * Fetches a single changed Microsoft Graph item triggered by a webhook notification
 * (never scans the whole library!).
 */
export async function handleMicrosoftGraphNotification(notification: {
  subscriptionId?: string;
  clientState?: string;
  changeType?: string;
  resource?: string;
  resourceData?: { id?: string; '@odata.type'?: string };
}): Promise<{ provider: string; processed: boolean }> {
  const stateMap = await readRealtimeStateMap().catch(() => ({} as RealtimeStateMap));
  const subscriptionProviderMap = Object.fromEntries(
    Object.entries(stateMap).map(([prov, st]) => [prov, st?.subscriptionId]),
  );
  const provider = resolveMicrosoftGraphProvider(notification, subscriptionProviderMap);

  const [conn] = await db.select().from(connectors).where(eq(connectors.provider, provider)).limit(1);
  if (!conn || !checkConnectorEnvConfigured(provider)) {
    return { provider, processed: false };
  }

  // Trigger a targeted delta recovery against only the affected provider cursor so moves,
  // renames, deletes, and permission changes are all captured accurately in seconds.
  const eventId = `graph:${notification.subscriptionId || 'sub'}:${notification.resource || ''}:${notification.resourceData?.id || ''}:${notification.changeType || 'updated'}`;
  const state = await getProviderRealtimeState(provider);
  const dedup = recordEventIdIdempotent(state.recentEventIds, eventId);
  if (dedup.duplicate) return { provider, processed: false };

  await updateProviderRealtimeState(provider, (curr) => ({
    ...curr,
    recentEventIds: dedup.nextIds,
    lastWebhookAt: new Date().toISOString(),
  }));

  await runConnectorSync({ connectorId: conn.id, triggerType: 'delta_recovery' });
  return { provider, processed: true };
}

/**
 * Startup & periodic maintenance: ONLY renews expiring Graph webhook subscriptions
 * and recovers connectors flagged with `needsRecovery` (never batch-polls files!).
 */
export async function maintainWebhookSubscriptionsAndRecovery(): Promise<void> {
  try {
    const allConns = await db.select().from(connectors);
    const stateMap = await readRealtimeStateMap();

    for (const conn of allConns) {
      if (!checkConnectorEnvConfigured(conn.provider)) continue;
      const state = stateMap[conn.provider];
      if (!state) continue;

      if (state.needsRecovery) {
        try {
          await runConnectorSync({ connectorId: conn.id, triggerType: 'delta_recovery' });
        } catch {
          // error already recorded for next recovery pass
        }
        continue;
      }

      if (
        ['sharepoint', 'onedrive', 'outlook', 'teams'].includes(conn.provider) &&
        state.subscriptionStatus === 'active' &&
        shouldRenewSubscription(state.subscriptionExpiresAt)
      ) {
        try {
          await ensureConnectorWebhookSubscription(conn.provider);
        } catch {
          await updateProviderRealtimeState(conn.provider, (curr) => ({
            ...curr,
            needsRecovery: true,
            lastError: 'Webhook subscription renewal failed; scheduled delta recovery.',
          }));
        }
      }
    }
  } catch (err) {
    console.warn('Webhook maintenance check skipped:', err instanceof Error ? err.message : err);
  }
}

let maintenanceTimer: NodeJS.Timeout | null = null;
export function startSubscriptionMaintenance(): void {
  if (maintenanceTimer) return;
  // Run once shortly after boot to recover any missed webhooks while offline
  setTimeout(() => {
    void maintainWebhookSubscriptionsAndRecovery();
  }, 15_000).unref?.();
  // Check subscription expiry & recovery queue every 30 minutes (NOT file polling)
  maintenanceTimer = setInterval(() => {
    void maintainWebhookSubscriptionsAndRecovery();
  }, 30 * 60_000);
  maintenanceTimer.unref?.();
}
