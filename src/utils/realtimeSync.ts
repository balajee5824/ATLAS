import crypto from 'node:crypto';

export type RealtimeSyncMode = 'webhook_plus_delta' | 'delta_fallback' | 'not_configured';

export type SubscriptionStatus =
  | 'active'
  | 'webhook_ready'
  | 'pending_verification'
  | 'expired'
  | 'disconnected'
  | 'error'
  | 'not_configured';

export interface ConnectorSyncProfile {
  provider: string;
  label: string;
  mechanism: string;
  webhookPath: string | null;
  supportsWebhooks: boolean;
  supportsDeltaQuery: boolean;
  requiredEnvVars: string[];
  webhookSecretEnvVar: string | null;
  subscriptionMaxTtlMinutes: number | null;
  recommendedScopes: string[];
}

export const CORE_REALTIME_PROVIDERS = [
  'sharepoint',
  'onedrive',
  'outlook',
  'teams',
  'slack',
  'jira',
  'confluence',
] as const;

export const CONNECTOR_SYNC_PROFILES: Record<string, ConnectorSyncProfile> = {
  sharepoint: {
    provider: 'sharepoint',
    label: 'SharePoint',
    mechanism: 'Microsoft Graph Webhooks + Delta Query',
    webhookPath: '/api/webhooks/microsoft-graph',
    supportsWebhooks: true,
    supportsDeltaQuery: true,
    requiredEnvVars: ['MS_GRAPH_TENANT_ID', 'MS_GRAPH_CLIENT_ID', 'MS_GRAPH_CLIENT_SECRET'],
    webhookSecretEnvVar: 'MS_GRAPH_WEBHOOK_CLIENT_STATE',
    subscriptionMaxTtlMinutes: 4230, // ~2.9 days max for Graph drive resources
    recommendedScopes: ['Sites.Read.All', 'Files.Read.All'],
  },
  onedrive: {
    provider: 'onedrive',
    label: 'OneDrive',
    mechanism: 'Microsoft Graph Webhooks + Delta Query',
    webhookPath: '/api/webhooks/microsoft-graph',
    supportsWebhooks: true,
    supportsDeltaQuery: true,
    requiredEnvVars: ['MS_GRAPH_TENANT_ID', 'MS_GRAPH_CLIENT_ID', 'MS_GRAPH_CLIENT_SECRET'],
    webhookSecretEnvVar: 'MS_GRAPH_WEBHOOK_CLIENT_STATE',
    subscriptionMaxTtlMinutes: 4230,
    recommendedScopes: ['Files.Read.All', 'User.Read.All'],
  },
  outlook: {
    provider: 'outlook',
    label: 'Outlook',
    mechanism: 'Microsoft Graph Webhooks + Mail Delta Query',
    webhookPath: '/api/webhooks/microsoft-graph',
    supportsWebhooks: true,
    supportsDeltaQuery: true,
    requiredEnvVars: ['MS_GRAPH_TENANT_ID', 'MS_GRAPH_CLIENT_ID', 'MS_GRAPH_CLIENT_SECRET'],
    webhookSecretEnvVar: 'MS_GRAPH_WEBHOOK_CLIENT_STATE',
    subscriptionMaxTtlMinutes: 4230,
    recommendedScopes: ['Mail.Read'],
  },
  teams: {
    provider: 'teams',
    label: 'Microsoft Teams',
    mechanism: 'Microsoft Graph Webhooks + Channel Delta Query',
    webhookPath: '/api/webhooks/microsoft-graph',
    supportsWebhooks: true,
    supportsDeltaQuery: true,
    requiredEnvVars: ['MS_GRAPH_TENANT_ID', 'MS_GRAPH_CLIENT_ID', 'MS_GRAPH_CLIENT_SECRET'],
    webhookSecretEnvVar: 'MS_GRAPH_WEBHOOK_CLIENT_STATE',
    subscriptionMaxTtlMinutes: 4230,
    recommendedScopes: ['ChannelMessage.Read.All', 'Files.Read.All', 'Team.ReadBasic.All'],
  },
  slack: {
    provider: 'slack',
    label: 'Slack',
    mechanism: 'Slack Events API + Conversations Delta Recovery',
    webhookPath: '/api/webhooks/slack',
    supportsWebhooks: true,
    supportsDeltaQuery: true,
    requiredEnvVars: ['SLACK_BOT_TOKEN'],
    webhookSecretEnvVar: 'SLACK_SIGNING_SECRET',
    subscriptionMaxTtlMinutes: null,
    recommendedScopes: ['channels:read', 'channels:history', 'groups:read', 'files:read'],
  },
  jira: {
    provider: 'jira',
    label: 'Jira',
    mechanism: 'Jira Webhooks + JQL Updated Delta Recovery',
    webhookPath: '/api/webhooks/jira',
    supportsWebhooks: true,
    supportsDeltaQuery: true,
    requiredEnvVars: ['JIRA_BASE_URL', 'JIRA_API_TOKEN'],
    webhookSecretEnvVar: 'JIRA_WEBHOOK_SECRET',
    subscriptionMaxTtlMinutes: null,
    recommendedScopes: ['read:jira-work', 'read:jira-user'],
  },
  confluence: {
    provider: 'confluence',
    label: 'Confluence',
    mechanism: 'Confluence Webhooks + CQL Updated Delta Recovery',
    webhookPath: '/api/webhooks/confluence',
    supportsWebhooks: true,
    supportsDeltaQuery: true,
    requiredEnvVars: ['CONFLUENCE_BASE_URL', 'CONFLUENCE_EMAIL', 'CONFLUENCE_API_TOKEN'],
    webhookSecretEnvVar: 'CONFLUENCE_WEBHOOK_SECRET',
    subscriptionMaxTtlMinutes: null,
    recommendedScopes: ['read:confluence-content.all', 'read:confluence-space.summary'],
  },
  google_drive: {
    provider: 'google_drive',
    label: 'Google Drive',
    mechanism: 'Google Drive Push Channels + Changes Delta',
    webhookPath: null,
    supportsWebhooks: true,
    supportsDeltaQuery: true,
    requiredEnvVars: ['GOOGLE_WORKSPACE_ACCESS_TOKEN'],
    webhookSecretEnvVar: null,
    subscriptionMaxTtlMinutes: 1440,
    recommendedScopes: ['drive.readonly'],
  },
  gmail: {
    provider: 'gmail',
    label: 'Gmail',
    mechanism: 'Gmail History Delta Recovery',
    webhookPath: null,
    supportsWebhooks: false,
    supportsDeltaQuery: true,
    requiredEnvVars: ['GOOGLE_WORKSPACE_ACCESS_TOKEN'],
    webhookSecretEnvVar: null,
    subscriptionMaxTtlMinutes: null,
    recommendedScopes: ['gmail.readonly'],
  },
  notion: {
    provider: 'notion',
    label: 'Notion',
    mechanism: 'Notion Search API Incremental Delta Sync',
    webhookPath: null,
    supportsWebhooks: false,
    supportsDeltaQuery: true,
    requiredEnvVars: ['NOTION_API_KEY'],
    webhookSecretEnvVar: null,
    subscriptionMaxTtlMinutes: null,
    recommendedScopes: ['read_content'],
  },
  dropbox: {
    provider: 'dropbox',
    label: 'Dropbox',
    mechanism: 'Dropbox list_folder Cursor Delta Sync',
    webhookPath: null,
    supportsWebhooks: false,
    supportsDeltaQuery: true,
    requiredEnvVars: ['DROPBOX_ACCESS_TOKEN'],
    webhookSecretEnvVar: null,
    subscriptionMaxTtlMinutes: null,
    recommendedScopes: ['files.metadata.read', 'files.content.read'],
  },
};

export function getRealtimeSyncProfile(provider: string): ConnectorSyncProfile {
  const key = provider.trim().toLowerCase();
  return (
    CONNECTOR_SYNC_PROFILES[key] ?? {
      provider: key,
      label: provider,
      mechanism: 'Incremental Delta Recovery',
      webhookPath: null,
      supportsWebhooks: false,
      supportsDeltaQuery: true,
      requiredEnvVars: [],
      webhookSecretEnvVar: null,
      subscriptionMaxTtlMinutes: null,
      recommendedScopes: [],
    }
  );
}

export function safeTimingEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Slack Events API HMAC-SHA256 signature (`v0=<hex>`) with replay protection.
 */
export function verifySlackSignature(params: {
  rawBody: Buffer | string;
  signingSecret: string;
  timestampHeader?: string;
  signatureHeader?: string;
  nowEpochSec?: number;
  maxSkewSec?: number;
}): boolean {
  const {
    rawBody,
    signingSecret,
    timestampHeader,
    signatureHeader,
    nowEpochSec = Math.floor(Date.now() / 1000),
    maxSkewSec = 300,
  } = params;
  if (!signingSecret || !timestampHeader || !signatureHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || Math.abs(nowEpochSec - ts) > maxSkewSec) return false;
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const baseString = `v0:${timestampHeader}:${bodyStr}`;
  const expected = `v0=${crypto.createHmac('sha256', signingSecret).update(baseString, 'utf8').digest('hex')}`;
  return safeTimingEqual(expected, signatureHeader.trim());
}

/**
 * Verifies Atlassian (Jira / Confluence) webhook HMAC-SHA256 signature (`sha256=<hex>` or raw `<hex>`).
 */
export function verifyAtlassianHmacSignature(params: {
  rawBody: Buffer | string;
  secret: string;
  signatureHeader?: string;
}): boolean {
  const { rawBody, secret, signatureHeader } = params;
  if (!secret || !signatureHeader) return false;
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  const digest = crypto.createHmac('sha256', secret).update(bodyBuf).digest('hex');
  const incoming = signatureHeader.trim();
  const normalized = incoming.toLowerCase().startsWith('sha256=')
    ? incoming.slice(7).trim()
    : incoming;
  return safeTimingEqual(digest.toLowerCase(), normalized.toLowerCase());
}

export function verifyGraphClientState(incoming?: string, expected?: string): boolean {
  if (!incoming || !expected) return false;
  return safeTimingEqual(incoming, expected);
}

/**
 * Governance scope gate: ensures only explicitly approved/selected scopes
 * (sites, folders, channels, spaces, projects, mailboxes) are ingested.
 */
export function isScopeGoverned(params: {
  itemPathOrScope: string;
  selectedScopes: string[];
  allowAllWhenEmpty?: boolean;
}): boolean {
  const scopes = (params.selectedScopes ?? []).map((s) => s.trim()).filter(Boolean);
  if (scopes.length === 0) {
    return Boolean(params.allowAllWhenEmpty);
  }
  const haystack = params.itemPathOrScope.toLowerCase().trim();
  if (!haystack) return false;

  return scopes.some((rawScope) => {
    const scope = rawScope.toLowerCase();
    if (scope === '*' || scope === 'all' || scope === 'all approved') return true;
    // Strip prefixes (e.g. "SPACE:", "Project:", "Shared Drive:", "Label:", "#"),
    // trailing parenthetical descriptions (e.g. "(Engineering Wiki)"), and generic suffixes.
    const cleaned = scope
      .replace(/^#/, '')
      .replace(/^(site|drive|shared drive|folder|channel|space|project|mailbox|library|label|workspace):\s*/i, '')
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/\s+(library|site|folder|channel|space|project|mailbox|drive)$/i, '')
      .trim();
    if (!cleaned) return false;
    const slug = cleaned.replace(/\s+/g, '-');
    if (/^[a-z0-9]{2,5}$/.test(cleaned)) {
      const boundary = new RegExp(`(?:^|[^a-z0-9])${cleaned}(?:[^a-z0-9]|$)`, 'i');
      return boundary.test(haystack);
    }
    return (
      haystack.includes(cleaned) ||
      haystack.includes(slug) ||
      haystack.replace(/[-_]/g, ' ').includes(cleaned)
    );
  });
}

export interface SourcePermissionDescriptor {
  isPrivate?: boolean;
  isPublicOrgWide?: boolean;
  isAnonymousLink?: boolean;
  isDeletedOrRevoked?: boolean;
  allowedDepartments?: string[];
  allowedPrincipals?: string[];
  defaultDepartment?: string;
}

export interface AtlasMappedAccess {
  accessLevel: 'public' | 'department' | 'restricted' | 'private';
  allowedDepartments: string[];
  sourcePrincipals: string[];
  revokedFromSearch: boolean;
}

const KNOWN_TEAM_MATCHERS: Array<{ match: RegExp; dept: string }> = [
  { match: /\b(sales|deal[- ]?desk|regional[- ]?sales)\b/i, dept: 'Sales' },
  { match: /\b(presales|solution|architecture)\b/i, dept: 'Presales' },
  { match: /\b(delivery|pmo|implementation|cloud[- ]?ops)\b/i, dept: 'Delivery' },
  { match: /\b(legal|compliance|contract|msa|nda)\b/i, dept: 'Legal' },
  { match: /\b(finance|pricing|rate[- ]?card|billing)\b/i, dept: 'Finance' },
  { match: /\b(marketing|brand|enablement)\b/i, dept: 'Brand/Marketing' },
  { match: /\b(engineering|dev|platform|sec|infra)\b/i, dept: 'Engineering' },
  { match: /\b(operations|ops|hr|people)\b/i, dept: 'Operations' },
];

export function inferDepartmentsFromPrincipals(principals: string[]): string[] {
  const depts = new Set<string>();
  for (const p of principals) {
    for (const matcher of KNOWN_TEAM_MATCHERS) {
      if (matcher.match.test(p)) depts.add(matcher.dept);
    }
  }
  return Array.from(depts);
}

/**
 * Mirrors source-system ACLs into ATLAS accessLevel & allowedDepartments.
 * Fails closed to `private` when ACLs are restricted, private, or unrecognized.
 */
export function mapSourcePermissionsToAccess(
  descriptor: SourcePermissionDescriptor,
  respectSourcePermissions: boolean,
): AtlasMappedAccess {
  if (descriptor.isDeletedOrRevoked) {
    return {
      accessLevel: 'private',
      allowedDepartments: [],
      sourcePrincipals: [],
      revokedFromSearch: true,
    };
  }

  const principals = Array.from(
    new Set((descriptor.allowedPrincipals ?? []).map((p) => p.trim()).filter(Boolean)),
  );
  const explicitDepts = Array.from(
    new Set((descriptor.allowedDepartments ?? []).map((d) => d.trim()).filter(Boolean)),
  );
  const inferredDepts =
    explicitDepts.length > 0 ? explicitDepts : inferDepartmentsFromPrincipals(principals);

  if (descriptor.isPrivate) {
    return {
      accessLevel: 'private',
      allowedDepartments: [],
      sourcePrincipals: principals,
      revokedFromSearch: true,
    };
  }

  if (!respectSourcePermissions) {
    return {
      accessLevel: descriptor.defaultDepartment ? 'department' : 'public',
      allowedDepartments: descriptor.defaultDepartment ? [descriptor.defaultDepartment] : [],
      sourcePrincipals: principals,
      revokedFromSearch: false,
    };
  }

  if (descriptor.isPublicOrgWide || descriptor.isAnonymousLink) {
    return {
      accessLevel: 'public',
      allowedDepartments: [],
      sourcePrincipals: principals,
      revokedFromSearch: false,
    };
  }

  if (inferredDepts.length > 0) {
    return {
      accessLevel: 'department',
      allowedDepartments: inferredDepts,
      sourcePrincipals: principals,
      revokedFromSearch: false,
    };
  }

  if (principals.length > 0) {
    return {
      accessLevel: 'restricted',
      allowedDepartments: descriptor.defaultDepartment ? [descriptor.defaultDepartment] : [],
      sourcePrincipals: principals,
      revokedFromSearch: false,
    };
  }

  // Fail closed when source permissions are enforced and no org-wide/team grant is verified
  return {
    accessLevel: 'private',
    allowedDepartments: [],
    sourcePrincipals: [],
    revokedFromSearch: true,
  };
}

/**
 * Idempotency helper for retried webhook deliveries (bounded ring buffer).
 */
export function recordEventIdIdempotent(
  recentEventIds: string[],
  eventId: string,
  maxSize = 250,
): { duplicate: boolean; nextIds: string[] } {
  const id = eventId.trim();
  if (!id) return { duplicate: false, nextIds: recentEventIds };
  if (recentEventIds.includes(id)) {
    return { duplicate: true, nextIds: recentEventIds };
  }
  const nextIds = [...recentEventIds, id];
  if (nextIds.length > maxSize) {
    nextIds.splice(0, nextIds.length - maxSize);
  }
  return { duplicate: false, nextIds };
}

export function buildExternalAssetKey(provider: string, externalId: string): string {
  return `ext:${provider.trim().toLowerCase()}:${externalId.trim()}`;
}

export function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Extracts plain text from Atlassian Document Format (ADF) JSON used by Jira Cloud v3.
 */
export function extractAdfText(node: unknown): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(extractAdfText).filter(Boolean).join(' ');
  if (typeof node === 'object') {
    const rec = node as { type?: string; text?: string; content?: unknown[] };
    const own = typeof rec.text === 'string' ? rec.text : '';
    const children = Array.isArray(rec.content)
      ? rec.content.map(extractAdfText).filter(Boolean).join(rec.type === 'paragraph' ? ' ' : '\n')
      : '';
    return [own, children].filter(Boolean).join(' ').trim();
  }
  return '';
}

export function formatLastSyncedRelative(isoString: string | null | undefined, nowMs = Date.now()): string {
  if (!isoString) return 'Not synced yet';
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return 'Not synced yet';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 5) return 'Synced just now';
  if (diffSec < 60) return `Synced ${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Synced ${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `Synced ${diffDays}d ago`;
}

/**
 * Validates that an outbound base URL (Jira/Confluence) uses HTTPS and is not pointing at
 * loopback, link-local, or private network metadata endpoints.
 */
export function isSafeExternalApiBaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function shouldRenewSubscription(
  expiresAtIso: string | null | undefined,
  leadWindowMs = 60 * 60 * 1000,
  nowMs = Date.now(),
): boolean {
  if (!expiresAtIso) return true;
  const ts = Date.parse(expiresAtIso);
  if (!Number.isFinite(ts)) return true;
  return ts - nowMs <= leadWindowMs;
}

/**
 * Resolves a Microsoft Graph change notification to the matching ATLAS connector provider.
 * Checks active subscription IDs first, then normalizes resource paths (Graph omits leading `/`).
 */
export function resolveMicrosoftGraphProvider(
  notification: { subscriptionId?: string; resource?: string },
  subscriptionProviderMap?: Record<string, string | null | undefined>,
): 'sharepoint' | 'teams' | 'outlook' | 'onedrive' {
  const subId = (notification.subscriptionId || '').trim();
  if (subId && subscriptionProviderMap) {
    for (const [provider, storedSubId] of Object.entries(subscriptionProviderMap)) {
      if (
        storedSubId &&
        storedSubId === subId &&
        (provider === 'sharepoint' ||
          provider === 'teams' ||
          provider === 'outlook' ||
          provider === 'onedrive')
      ) {
        return provider;
      }
    }
  }
  const rawResource = (notification.resource || '').trim().toLowerCase();
  const normalized = rawResource ? `/${rawResource.replace(/^\/+/, '')}` : '';
  if (normalized.includes('/sites/')) return 'sharepoint';
  if (normalized.includes('/teams/') || normalized.includes('/channels/')) return 'teams';
  if (normalized.includes('/messages') || normalized.includes('/mailfolders')) return 'outlook';
  return 'onedrive';
}

export function normalizeSyncFrequency(raw?: string | null): string {
  const value = (raw || '').trim().toLowerCase();
  switch (value) {
    case '15m':
    case 'every_15m':
      return 'every_15m';
    case '1h':
    case 'hourly':
      return 'hourly';
    case '6h':
    case 'every_6h':
      return 'every_6h';
    case '24h':
    case 'daily':
      return 'daily';
    case 'manual':
      return 'manual';
    default:
      return 'hourly';
  }
}

