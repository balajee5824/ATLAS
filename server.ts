import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import jwt from 'jsonwebtoken';
import { createServer as createViteServer } from 'vite';
import { and, desc, eq, ilike, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { db, isTransientPgConnectionError } from './src/db/index.ts';
import {
  approvalActions,
  assembledDecks,
  auditLogs,
  categories,
  chatMessages,
  chatSessions,
  collectionItems,
  collections,
  connectorSyncLogs,
  connectors,
  customApps,
  dealKits,
  documentComments,
  documentFiles,
  documentVersions,
  documents,
  notifications,
  orgDirectory,
  orgSettings,
  prompts,
  rolloutMilestones,
  searchLogs,
  users,
} from './src/db/schema.ts';
import {
  isExcludedServiceAccount,
  validateOrgDirectoryEntries,
} from './src/utils/orgChart.ts';
import {
  CONNECTOR_DESCRIPTIONS,
  checkConnectorEnvConfigured,
  ensureDatabaseSeeded,
} from './src/db/seed.ts';
import {
  buildPublicRealtimeInfo,
  ensureConnectorWebhookSubscription,
  getGraphWebhookClientState,
  handleMicrosoftGraphNotification,
  processSingleWebhookEvent,
  readRealtimeStateMap,
  registerCacheInvalidator,
  runConnectorSync,
  startSubscriptionMaintenance,
  syncEventHub,
  type RealtimeStateMap,
} from './src/lib/realtimeSyncEngine.ts';
import { registerGoogleDriveRoutes } from './src/lib/googleDriveRoutes.ts';
import { registerGmailRoutes } from './src/lib/gmailRoutes.ts';
import {
  CORE_REALTIME_PROVIDERS,
  extractAdfText,
  stripHtmlToPlainText,
  verifyAtlassianHmacSignature,
  verifyGraphClientState,
  verifySlackSignature,
} from './src/utils/realtimeSync.ts';
import {
  AccountStatusError,
  createCustomOrgTeam,
  createInvitedUserWithDirectory,
  deriveDisplayNameFromEmail,
  findOrgDirectoryPersonByEmailOrUserUid,
  getOrCreateUser,
  listOrgTeams,
  loadVisibleOrgDirectory,
  normalizeUserStatus,
  reconcileExpiredInvites,
  resolveUserSignIn,
  runActiveUsersDirectoryBackfill,
  writeAuditLog,
} from './src/db/repository.ts';
import {
  formatInviteConfirmationMessage,
  normalizeDirectoryStatus,
  normalizeEmail,
  normalizeTeamName,
  parseBulkInviteRows,
  validateDeactivationReassignment,
  validateTeamAndManagerAssignment,
} from './src/utils/peopleOnboarding.ts';
import {
  requireAuth,
  requireAuthenticatedIdentity,
  verifyBearerToken,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  DEMO_ADMIN_ACCOUNT,
  DEMO_PERSONAS,
  REFRESH_TOKEN_TTL_MS,
  ensureSessionSigningSecret,
  findDemoPersona,
  inspectPersonaToken,
  isDemoAdminLoginEnabled,
  registerSessionSecretResolver,
  signPersonaRefreshToken,
  signPersonaTokenWithExpiry,
  verifyDemoAdminCredentials,
  verifyDummyPasscode,
  verifyPersonaRefreshToken,
} from './src/lib/personaAuth.ts';
import {
  MICROSOFT_SCOPES,
  OAUTH_STATE_COOKIE_NAME,
  buildMicrosoftAuthorizeUrl,
  consumeMicrosoftOAuthState,
  createMicrosoftOAuthState,
  decodeIdTokenClaims,
  extractMicrosoftProfile,
  getExpectedOrigin,
  getMicrosoftOAuthConfig,
  getMicrosoftTokenEndpoint,
  renderOAuthCallbackHtml,
} from './src/lib/microsoftOAuth.ts';

import crypto from 'crypto';
import {
  classifyAndExtractDocument,
  generateConversationalReply,
  generateEmbedding,
  generateGroundedAnswer,
  generatePlatformAboutAnswer,
  getCachedQueryEmbedding,
  parseGeminiError,
  streamConversationalReply,
  streamGroundedAnswer,
  streamPlatformAboutAnswer,
  streamSummarizeWholeDocument,
  summarizeWholeDocument,
  type AiGenerationTimings,
} from './src/lib/gemini.ts';
import { isPlatformIdentityQuestion } from './src/utils/platformIntent.ts';
import {
  extractFullTextFromBuffer,
  isPlaceholderExtractedContent,
} from './src/utils/extractDocumentText.ts';
import { extractPdfFullTextServer } from './src/utils/serverPdfExtractor.ts';
import {
  VALID_ROLES,
  canAssembleDeck,
  canPerformBulkAction,
  canPerformGovernanceAction,
  getAllowedCapabilitiesForRole,
  getRoleLabel,
  getRoleOnboardingSummary,
  hasPermission,
  isPendingRole,
  isValidEmailAddress,
  isValidRole,
  parseBulkInviteInput,
} from './src/utils/rbac.ts';
import {
  analyzeDeckRequest,
  classifySlideType,
  composeMultiDeckPitchPlan,
  detectRequestGaps,
  evaluateGovernanceEligibility,
  extractVerbatimDocumentSections,
  orderCandidatesForAssembly,
  type DeckCandidateSlide,
  type DeckGovernanceDocInput,
} from './src/utils/deckAssembly.ts';
import {
  assembleVerbatimPptx,
  inspectPptxSlides,
  type AssemblySlideInput,
} from './src/lib/pptxCompiler.ts';
import {
  NO_ANSWER_COMPANY_SOURCE_MESSAGE,
  broadenRetrievalSearch,
  buildConversationalRetrievalQuery,
  canDirectlyEditContent,
  canPublishAsset,
  canUserAccessDocument,
  classifyConversationTurn,
  computeManagementKpis,
  computeNextQuarterlyReviewDate,
  computeVerifiedUntilDate,
  detectDuplicateDocument,
  detectSourceConflictsAndVersions,
  evaluateRetrievalRelevance,
  isDocumentOutdated,
  isReviewApproaching,
  matchesQueryDomainScope,
  parseCsvDataset,
  rankSearchResults,
  selectDistinctTopSources,
  validateGovernanceTransition,
  type SearchFilters,
} from './src/utils/knowledgeEngine.ts';
import {
  buildEnterpriseKnowledgeGraph,
  findGraphRelatedDocuments,
  formatRepositoryLabel,
  getNodeNeighborhood,
} from './src/utils/knowledgeGraph.ts';
import {
  PRIORITY_COUNTRIES,
  getRequiredOwnershipModel,
} from './src/utils/taxonomy.ts';
import { validateUploadFile } from './src/utils/uploadQueue.ts';

// Use APP_PORT (default 3000) instead of PORT so reverse-proxy environments (where PORT=8080
// belongs to nginx) do not cause EADDRINUSE or break the port-3000 dev server proxy.
const parsedPort = Number(process.env.APP_PORT);
const PORT =
  Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;
const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
const SAMPLE_DOCS_DIR = path.resolve(process.cwd(), 'public', 'assets', 'sample-docs');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
    fieldSize: 10 * 1024 * 1024,
    fields: 50,
  },
});

const handleSingleFileUpload: express.RequestHandler = (req, res, next) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    const sendUploadError = () => {
      if (res.headersSent) return;
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'Uploaded file exceeds the 25 MB maximum size limit.' });
          return;
        }
        if (err.code === 'LIMIT_FIELD_VALUE') {
          res.status(413).json({ error: 'Uploaded form text exceeds the allowed size limit.' });
          return;
        }
        res.status(400).json({ error: `Upload error: ${err.message}` });
        return;
      }
      res.status(400).json({ error: 'Unable to parse uploaded file payload. Please retry.' });
    };
    // Drain any unread request stream bytes before responding so the proxy/browser
    // receives the structured JSON error instead of an abrupt TCP connection reset.
    if (!req.readableEnded) {
      req.resume();
      const timer = setTimeout(sendUploadError, 1500);
      req.once('end', () => {
        clearTimeout(timer);
        sendUploadError();
      });
      req.once('close', () => {
        clearTimeout(timer);
        sendUploadError();
      });
    } else {
      sendUploadError();
    }
  });
};

function sanitizeFileName(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'document.txt';
}

const PG_INT32_MAX = 2147483647;
function isPgInt32Id(value: number): boolean {
  return Number.isInteger(value) && value > 0 && value <= PG_INT32_MAX;
}

function resolveSafeUploadPath(fileName: string): string {
  const uniqueSuffix = crypto.randomBytes(4).toString('hex');
  const safeName = `${Date.now()}-${uniqueSuffix}-${sanitizeFileName(fileName)}`;
  const resolved = path.resolve(UPLOAD_DIR, safeName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  return resolved;
}

function hasNonEmptyDiskFile(resolvedPath: string): boolean {
  try {
    if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      return false;
    }
    return fs.statSync(resolvedPath).size > 0;
  } catch {
    return false;
  }
}

function unlinkSafeUploadFile(filePath: string | null | undefined): void {
  if (!filePath) return;
  try {
    const resolved = path.resolve(filePath);
    if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // ignore cleanup errors
  }
}

function streamDiskFileSafely(
  resolvedPath: string,
  mimeType: string,
  dispositionHeader: string,
  res: any,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', dispositionHeader);
  const stream = fs.createReadStream(resolvedPath);
  stream.on('error', (streamErr) => {
    console.error('Stream read error:', resolvedPath, streamErr);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to read stored document binary.' });
    } else {
      res.destroy(streamErr);
    }
  });
  stream.pipe(res);
}

async function extractServerDocumentText(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<{ text: string; needsVisionBase64: boolean }> {
  const lowerName = (fileName || '').toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  const isPdf = lowerMime === 'application/pdf' || lowerName.endsWith('.pdf');
  const isImage = lowerMime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(lowerName);

  const withExtractionTimeout = async <T,>(promise: Promise<T>, timeoutMs = 25_000): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Document text extraction timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    if (isPdf) {
      const pdfParsed = await withExtractionTimeout(extractPdfFullTextServer(buffer));
      const clean = (pdfParsed?.text || '').trim();
      return { text: clean, needsVisionBase64: clean.length < 40 };
    }
    const extracted = await withExtractionTimeout(extractFullTextFromBuffer(buffer, fileName, mimeType));
    const clean = (extracted?.text || '').trim();
    if (clean.length > 0) {
      return { text: clean, needsVisionBase64: false };
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.log(`Server extraction using fallback for "${fileName}" (${mimeType}): ${reason}`);
  }

  if (
    lowerMime.startsWith('text/') ||
    lowerMime === 'application/json' ||
    /\.(txt|md|markdown|csv|json|eml|xml|html|log)$/i.test(lowerName)
  ) {
    return { text: buffer.toString('utf8').trim(), needsVisionBase64: false };
  }

  return { text: '', needsVisionBase64: isPdf || isImage };
}

const ALLOWED_ACCESS_LEVELS = new Set(['public', 'department', 'private', 'restricted']);

function parseAllowedDepartments(raw: unknown, fallbackDepartment = 'Operations'): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map((item) => String(item || '').trim()).filter(Boolean);
  } else if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          list = parsed.map((item) => String(item || '').trim()).filter(Boolean);
        }
      } catch {
        list = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
      }
    } else {
      list = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  const deduped = Array.from(new Set(list));
  return deduped.length > 0 ? deduped : [fallbackDepartment];
}

function canViewDocumentActivity(
  user: { uid: string; role: string } | null | undefined,
  doc: { ownerUid: string } | null | undefined,
): boolean {
  if (!user || !doc) return false;
  return user.role === 'admin' || doc.ownerUid === user.uid;
}

// In-memory company knowledge document cache (eliminates ~780ms full-table DB scan per search/ask)
const DOC_CACHE_TTL_MS = 60_000;
type CachedDocRow = typeof documents.$inferSelect;
let cachedDocuments: CachedDocRow[] | null = null;
let cachedDocumentsAt = 0;
let pendingDocumentsFetch: Promise<CachedDocRow[]> | null = null;

function invalidateDocumentCache(): void {
  cachedDocuments = null;
  cachedDocumentsAt = 0;
}

async function getCachedDocuments(): Promise<CachedDocRow[]> {
  const now = Date.now();
  if (cachedDocuments && now - cachedDocumentsAt < DOC_CACHE_TTL_MS) {
    return cachedDocuments;
  }
  if (pendingDocumentsFetch) {
    return pendingDocumentsFetch;
  }
  pendingDocumentsFetch = db
    .select()
    .from(documents)
    .orderBy(desc(documents.updatedAt))
    .then((rows) => {
      cachedDocuments = rows;
      cachedDocumentsAt = Date.now();
      pendingDocumentsFetch = null;
      return rows;
    })
    .catch((err) => {
      pendingDocumentsFetch = null;
      throw err;
    });
  return pendingDocumentsFetch;
}

async function getDocumentByIdFast(docId: number): Promise<CachedDocRow | undefined> {
  if (!isPgInt32Id(docId)) return undefined;
  const now = Date.now();
  if (cachedDocuments && now - cachedDocumentsAt < DOC_CACHE_TTL_MS) {
    const hit = cachedDocuments.find((d) => d.id === docId);
    if (hit) return hit;
  }
  const [row] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
  return row;
}

function shouldComputeQueryEmbedding(docs: CachedDocRow[] | null, sourceFilter = 'all'): boolean {
  if (!docs || docs.length === 0) return true;
  for (const d of docs) {
    if (sourceFilter !== 'all' && d.sourceApp !== sourceFilter) continue;
    if (Array.isArray(d.embedding) && d.embedding.length > 0) return true;
  }
  return false;
}

function initSseStream(req: express.Request, res: express.Response) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const abortController = new AbortController();
  let closed = false;
  res.on('close', () => {
    closed = true;
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const send = (event: string, data: unknown) => {
    if (closed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    (res as unknown as { flush?: () => void }).flush?.();
  };

  const end = () => {
    if (!closed && !res.writableEnded) {
      res.end();
    }
  };

  return { send, end, signal: abortController.signal, isClosed: () => closed || res.writableEnded };
}

function logAiStageTimings(
  route: string,
  timings: {
    retrievalMs: number;
    contextAssemblyMs: number;
    ttftMs: number;
    generationMs: number;
    totalMs: number;
    model: string;
    contextChars: number;
  },
) {
  console.log(
    `[AI TIMING] route=${route} model=${timings.model} retrievalMs=${timings.retrievalMs} contextAssemblyMs=${timings.contextAssemblyMs} ttftMs=${timings.ttftMs} generationMs=${timings.generationMs} totalMs=${timings.totalMs} contextChars=${timings.contextChars}`,
  );
}

function decorateConnector<T extends { provider: string; status: string }>(
  c: T,
  realtimeMap?: RealtimeStateMap,
) {
  const envConfigured = checkConnectorEnvConfigured(c.provider);
  const oauthConnected =
    (c.provider === 'google_drive' || c.provider === 'gmail') && c.status === 'connected';
  const effectiveConfigured = envConfigured || oauthConnected;
  const preservedStatus =
    c.status === 'paused' || c.status === 'connected' || c.status === 'error'
      ? c.status
      : 'configured';
  return {
    ...c,
    description: CONNECTOR_DESCRIPTIONS[c.provider] ?? 'Enterprise knowledge connector.',
    isConfigured: effectiveConfigured,
    status: effectiveConfigured ? preservedStatus : 'not_configured',
    realtime: buildPublicRealtimeInfo(c.provider, realtimeMap?.[c.provider] ?? null),
  };
}

async function createHubNotification(params: {
  recipientUid?: string;
  recipientEmail?: string;
  eventType: string;
  title: string;
  message: string;
  documentId?: number | null;
  targetScreen?: string;
}) {
  const [created] = await db
    .insert(notifications)
    .values({
      recipientUid: params.recipientUid || 'all',
      recipientEmail: params.recipientEmail || 'sridhar@1cloudhub.com',
      eventType: params.eventType,
      title: params.title,
      message: params.message,
      documentId: params.documentId ?? null,
      channel: 'in_app_and_email',
      emailStatus: 'logged',
      targetScreen: params.targetScreen || '',
      isRead: false,
      readByUids: [],
      dismissedByUids: [],
    })
    .returning();
  return created;
}

function formatNotificationForUser(
  n: typeof notifications.$inferSelect,
  user: { uid: string; email: string },
) {
  const readBy = Array.isArray(n.readByUids) ? n.readByUids : [];
  return {
    id: n.id,
    recipientUid: n.recipientUid,
    recipientEmail: n.recipientEmail,
    eventType: n.eventType,
    title: n.title,
    message: n.message,
    documentId: n.documentId,
    channel: n.channel,
    emailStatus: n.emailStatus,
    targetScreen: n.targetScreen || '',
    isRead: n.isRead || readBy.includes(user.uid),
    createdAt: n.createdAt,
  };
}

function isNotificationVisibleToUser(
  n: typeof notifications.$inferSelect,
  user: { uid: string; email: string },
): boolean {
  const dismissedBy = Array.isArray(n.dismissedByUids) ? n.dismissedByUids : [];
  if (dismissedBy.includes(user.uid)) return false;
  if (n.recipientUid === 'all') return true;
  if (n.recipientUid === user.uid) return true;
  if (n.recipientEmail && user.email && n.recipientEmail.toLowerCase() === user.email.toLowerCase()) {
    return true;
  }
  return false;
}

let lastAutoReviewCheckAt = 0;
async function ensureReviewDueNotifications(
  docsList?: Array<typeof documents.$inferSelect>,
) {
  const nowMs = Date.now();
  if (nowMs - lastAutoReviewCheckAt < 60_000) return;
  lastAutoReviewCheckAt = nowMs;
  try {
    const allDocs = docsList ?? (await db.select().from(documents));
    const existingReviewNotifs = await db
      .select()
      .from(notifications)
      .where(inArray(notifications.eventType, ['review_overdue', 'review_due', 'review_approaching']));
    const existingKeys = new Set(
      existingReviewNotifs.map((n) => `${n.documentId ?? ''}:${n.eventType}:${n.message.slice(0, 60)}`),
    );
    const existingDocReviewIds = new Set(
      existingReviewNotifs.map((n) => n.documentId).filter((id): id is number => id !== null),
    );

    const allUsers = await db.select().from(users);
    const userByName = new Map(allUsers.map((u) => [u.fullName.toLowerCase(), u]));
    const userByUid = new Map(allUsers.map((u) => [u.uid, u]));

    for (const doc of allDocs) {
      if (doc.status === 'archived' || !doc.nextReviewDate) continue;
      const overdue = isDocumentOutdated(doc.nextReviewDate, undefined, doc.status);
      const dueSoon = !overdue && isReviewApproaching(doc.nextReviewDate, 14);
      if (!overdue && !dueSoon) continue;
      if (existingDocReviewIds.has(doc.id)) continue;

      const ownerUser =
        (doc.ownerUid ? userByUid.get(doc.ownerUid) : undefined) ||
        (doc.ownerName ? userByName.get(doc.ownerName.toLowerCase()) : undefined);

      const eventType = overdue ? 'review_overdue' : 'review_due';
      const title = overdue
        ? `Review Overdue: ${doc.title}`
        : `Review Due Soon: ${doc.title}`;
      const message = overdue
        ? `Review date (${doc.nextReviewDate}) has passed. Owner ${doc.ownerName || 'Unassigned'} must review and re-verify this asset.`
        : `Scheduled review date (${doc.nextReviewDate}) is approaching. Please review and re-verify this asset.`;
      const key = `${doc.id}:${eventType}:${message.slice(0, 60)}`;
      if (existingKeys.has(key)) continue;

      await createHubNotification({
        recipientUid: ownerUser?.uid || 'all',
        recipientEmail: ownerUser?.email || 'sridhar@1cloudhub.com',
        eventType,
        title,
        message,
        documentId: doc.id,
        targetScreen: 'doc-details',
      });
      existingDocReviewIds.add(doc.id);
    }
  } catch (err) {
    console.warn('Auto review-due notification sync skipped:', err);
  }
}

async function notifyApprovalAssigned(params: {
  doc: {
    id: number;
    title: string;
    currentVersion: number;
    reviewerUid?: string | null;
    reviewerName?: string | null;
    reviewerTeam?: string | null;
    approverUid?: string | null;
    approverName?: string | null;
  };
  actor: { uid: string; fullName: string };
}) {
  try {
    const allUsers = await db.select().from(users);
    const recipients = new Map<string, { uid: string; email: string }>();

    const addMatch = (uid?: string | null, name?: string | null) => {
      for (const u of allUsers) {
        if (u.uid === params.actor.uid) continue;
        if (
          (uid && u.uid === uid) ||
          (name && u.fullName.toLowerCase() === name.trim().toLowerCase())
        ) {
          recipients.set(u.uid, { uid: u.uid, email: u.email });
        }
      }
    };

    addMatch(params.doc.reviewerUid, params.doc.reviewerName);
    addMatch(params.doc.approverUid, params.doc.approverName);

    // Also notify active admins who handle the approval queue
    for (const u of allUsers) {
      if (u.uid === params.actor.uid) continue;
      if (hasPermission(u.role, 'approve_governance')) {
        recipients.set(u.uid, { uid: u.uid, email: u.email });
      }
    }

    if (recipients.size === 0) {
      await createHubNotification({
        recipientUid: 'all',
        eventType: 'approval_assigned',
        title: `Approval Assigned: ${params.doc.title}`,
        message: `${params.actor.fullName} submitted "${params.doc.title}" (v${params.doc.currentVersion}) for review and approval.`,
        documentId: params.doc.id,
        targetScreen: 'approvals',
      });
      return;
    }

    await Promise.all(
      Array.from(recipients.values()).map((r) =>
        createHubNotification({
          recipientUid: r.uid,
          recipientEmail: r.email,
          eventType: 'approval_assigned',
          title: `Approval Assigned: ${params.doc.title}`,
          message: `${params.actor.fullName} assigned "${params.doc.title}" (v${params.doc.currentVersion}) to your approval queue (${params.doc.reviewerTeam || 'Governance'}).`,
          documentId: params.doc.id,
          targetScreen: 'approvals',
        }),
      ),
    );
  } catch (err) {
    console.warn('Approval notification dispatch skipped:', err);
  }
}

async function notifyTrackedCollectionsNewVersion(params: {
  docId: number;
  docTitle: string;
  versionNumber: number;
  actor: { uid: string; fullName: string };
  changeNote?: string;
}) {
  try {
    const linkedItems = await db
      .select({ collectionId: collectionItems.collectionId })
      .from(collectionItems)
      .where(eq(collectionItems.documentId, params.docId));
    if (linkedItems.length === 0) return;

    const colIds = Array.from(new Set(linkedItems.map((i) => i.collectionId)));
    const matchedCols = await db
      .select()
      .from(collections)
      .where(inArray(collections.id, colIds));
    if (matchedCols.length === 0) return;

    const allUsers = await db.select().from(users);
    const userByUid = new Map(allUsers.map((u) => [u.uid, u]));
    const notifiedUids = new Set<string>();

    for (const col of matchedCols) {
      const targetUid = col.isPinned ? 'all' : col.creatorUid || 'all';
      if (targetUid !== 'all' && targetUid === params.actor.uid) continue;
      const dedupKey = `${col.id}:${targetUid}`;
      if (notifiedUids.has(dedupKey)) continue;
      notifiedUids.add(dedupKey);

      const ownerUser = targetUid !== 'all' ? userByUid.get(targetUid) : undefined;
      await createHubNotification({
        recipientUid: targetUid,
        recipientEmail: ownerUser?.email || 'sridhar@1cloudhub.com',
        eventType: 'collection_version_updated',
        title: `New Version in "${col.name}": ${params.docTitle} (v${params.versionNumber})`,
        message: `${params.actor.fullName} published v${params.versionNumber} of "${params.docTitle}" inside tracked collection "${col.name}".${params.changeNote ? ` Note: ${params.changeNote}` : ''}`,
        documentId: params.docId,
        targetScreen: 'doc-versions',
      });
    }
  } catch (err) {
    console.warn('Collection version notification skipped:', err);
  }
}

async function fetchNotificationsForUser(user: { uid: string; email: string }, limitCount = 50) {
  const rows = await db
    .select()
    .from(notifications)
    .orderBy(desc(notifications.createdAt))
    .limit(limitCount * 2);
  return rows
    .filter((n) => isNotificationVisibleToUser(n, user))
    .slice(0, limitCount)
    .map((n) => formatNotificationForUser(n, user));
}

async function buildAnalyticsSnapshot() {
  const [
    allDocs,
    allCats,
    allUsers,
    allSearches,
    allMessages,
    allSyncLogs,
    allApprovals,
    allConnectors,
    allAudits,
    allOrgBuckets,
  ] = await Promise.all([
    db.select().from(documents),
    db.select().from(categories),
    db.select().from(users),
    db.select().from(searchLogs).orderBy(desc(searchLogs.createdAt)).limit(250),
    db.select().from(chatMessages).orderBy(desc(chatMessages.createdAt)).limit(200),
    db.select().from(connectorSyncLogs).orderBy(desc(connectorSyncLogs.createdAt)).limit(50),
    db.select().from(approvalActions).orderBy(desc(approvalActions.createdAt)).limit(100),
    db.select().from(connectors),
    db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200),
    db
      .select()
      .from(orgSettings)
      .where(
        inArray(orgSettings.key, [
          'deck_assembly_drafts_v1',
          'deck_slide_bookmarks_v1',
          'deck_assembly_gaps_v1',
        ]),
      ),
  ]);

  const catNameById = new Map<number, string>();
  for (const c of allCats) catNameById.set(c.id, c.name);

  const userDeptByUid = new Map<string, string>();
  for (const u of allUsers) userDeptByUid.set(u.uid, u.department);

  const bySourceMap = new Map<string, number>();
  const byStatusMap = new Map<string, number>();
  const byDepartmentMap = new Map<string, number>();
  const byCategoryMap = new Map<string, number>();

  for (const d of allDocs) {
    bySourceMap.set(d.sourceApp, (bySourceMap.get(d.sourceApp) ?? 0) + 1);
    byStatusMap.set(d.status, (byStatusMap.get(d.status) ?? 0) + 1);
    byDepartmentMap.set(d.department, (byDepartmentMap.get(d.department) ?? 0) + 1);
    const cName = catNameById.get(d.categoryId ?? -1) ?? 'Uncategorized';
    byCategoryMap.set(cName, (byCategoryMap.get(cName) ?? 0) + 1);
  }

  const queryFreq = new Map<string, { query: string; count: number; avgLatencyMs: number }>();
  const failedQueryMap = new Map<string, number>();
  const searchByDeptMap = new Map<string, number>();
  let successfulSearches = 0;
  let failedSearches = 0;

  for (const s of allSearches) {
    const dept = userDeptByUid.get(s.userUid) ?? 'Regional Sales';
    searchByDeptMap.set(dept, (searchByDeptMap.get(dept) ?? 0) + 1);

    if (s.resultCount > 0) {
      successfulSearches += 1;
    } else {
      failedSearches += 1;
      const fKey = s.query.trim();
      if (fKey) failedQueryMap.set(fKey, (failedQueryMap.get(fKey) ?? 0) + 1);
    }

    const key = s.query.trim().toLowerCase();
    if (!key) continue;
    const prev = queryFreq.get(key) ?? { query: s.query.trim(), count: 0, avgLatencyMs: 0 };
    const nextCount = prev.count + 1;
    queryFreq.set(key, {
      query: prev.query,
      count: nextCount,
      avgLatencyMs: Math.round((prev.avgLatencyMs * prev.count + s.latencyMs) / nextCount),
    });
  }

  const assistantMsgs = allMessages.filter((m) => m.role === 'assistant');
  const verifiedMsgs = assistantMsgs.filter((m) => m.confidence === 'verified').length;
  const avgAssistantLatency = assistantMsgs.length
    ? Math.round(assistantMsgs.reduce((acc, m) => acc + m.latencyMs, 0) / assistantMsgs.length)
    : 0;

  const avgSearchLatency = allSearches.length
    ? Math.round(allSearches.reduce((acc, s) => acc + s.latencyMs, 0) / allSearches.length)
    : 0;

  const blockedUnapprovedEditCount = allAudits.filter(
    (a) => a.action === 'governance.unapproved_edit_blocked',
  ).length;

  const managementKpis = computeManagementKpis({
    docs: allDocs,
    searches: allSearches,
    blockedUnapprovedEditCount,
  });

  const countryAvailability = PRIORITY_COUNTRIES.map((country) => {
    const matches = allDocs.filter((d) => d.country.toLowerCase() === country.toLowerCase());
    const publishedCount = matches.filter((d) => d.status === 'published').length;
    const inReviewCount = matches.filter(
      (d) => d.status === 'in_review' || d.status === 'approved',
    ).length;
    return {
      country,
      publishedCount,
      inReviewCount,
      hasOfficialDeck: matches.some(
        (d) => d.status === 'published' && d.docType === 'pitch_deck',
      ),
    };
  });

  const userCountryByUid = new Map(allUsers.map((u) => [u.uid, u.country]));
  const weeklyMap = new Map<string, { sortKey: string; week: string; quarter: string; hubSearches: number; successful: number }>();
  for (const s of allSearches) {
    const dt = s.createdAt instanceof Date ? s.createdAt : new Date(s.createdAt);
    if (Number.isNaN(dt.getTime())) continue;
    const monday = new Date(dt);
    const day = monday.getUTCDay();
    const diff = (day === 0 ? -6 : 1) - day;
    monday.setUTCDate(monday.getUTCDate() + diff);
    const sortKey = monday.toISOString().slice(0, 10);
    const weekLabel = monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const month = monday.getUTCMonth();
    const quarter = `Q${Math.floor(month / 3) + 1}`;
    const prev = weeklyMap.get(sortKey) ?? { sortKey, week: weekLabel, quarter, hubSearches: 0, successful: 0 };
    prev.hubSearches += 1;
    if (s.resultCount > 0) prev.successful += 1;
    weeklyMap.set(sortKey, prev);
  }
  const searchTrendWeekly = Array.from(weeklyMap.values())
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
    .slice(-10)
    .map((w) => ({
      week: w.week,
      quarter: w.quarter,
      hubSearches: w.hubSearches,
      legacySearches: 0,
      adoptionPct: w.hubSearches > 0 ? Math.round((w.successful / w.hubSearches) * 100) : 0,
    }));

  const adoptionByCountry = PRIORITY_COUNTRIES.map((country) => {
    const countryDocs = allDocs.filter((d) => d.country.toLowerCase() === country.toLowerCase());
    const verifiedAssets = countryDocs.filter(
      (d) => d.status === 'published' && d.verificationStatus === 'verified',
    ).length;
    const searches = allSearches.filter((s) => {
      const rawCountry = typeof s.filters?.country === 'string' ? s.filters.country : '';
      const explicit = rawCountry && rawCountry !== 'all' ? rawCountry : '';
      const resolvedCountry = explicit || userCountryByUid.get(s.userUid) || '';
      return resolvedCountry.toLowerCase() === country.toLowerCase();
    }).length;
    const adoptionPct =
      countryDocs.length > 0 ? Math.round((verifiedAssets / countryDocs.length) * 100) : 0;
    return {
      country,
      adoptionPct,
      searches,
      verifiedAssets,
    };
  });

  return {
    totals: {
      documents: allDocs.length,
      publishedDocuments: allDocs.filter((d) => d.status === 'published').length,
      inReviewDocuments: allDocs.filter((d) => d.status === 'in_review').length,
      outdatedDocuments: allDocs.filter((d) => d.isOutdated || isDocumentOutdated(d.nextReviewDate))
        .length,
      totalSearches: allSearches.length,
      successfulSearches,
      failedSearches,
      searchSuccessRate: allSearches.length
        ? Math.round((successfulSearches / allSearches.length) * 100)
        : 100,
      avgSearchLatencyMs: avgSearchLatency,
      assistantResponses: assistantMsgs.length,
      verifiedCitationRate: assistantMsgs.length
        ? Math.round((verifiedMsgs / assistantMsgs.length) * 100)
        : 100,
      avgAssistantLatencyMs: avgAssistantLatency,
      configuredConnectors: allConnectors.filter((c) => checkConnectorEnvConfigured(c.provider))
        .length,
      totalConnectors: allConnectors.length,
      approvalEvents: allApprovals.length,
    },
    managementKpis,
    documentsByCategory: Array.from(byCategoryMap.entries()).map(([category, count]) => ({
      category,
      count,
    })),
    documentsBySource: Array.from(bySourceMap.entries()).map(([source, count]) => ({
      source,
      count,
    })),
    documentsByStatus: Array.from(byStatusMap.entries()).map(([status, count]) => ({
      status,
      count,
    })),
    documentsByDepartment: Array.from(byDepartmentMap.entries()).map(([department, count]) => ({
      department,
      count,
    })),
    countryAvailability,
    searchActivityByDepartment: Array.from(searchByDeptMap.entries()).map(([department, count]) => ({
      department,
      count,
    })),
    failedQueries: Array.from(failedQueryMap.entries())
      .map(([query, count]) => ({ query, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    mostUsedDocuments: [...allDocs]
      .sort((a, b) => b.viewCount + b.downloadCount * 2 - (a.viewCount + a.downloadCount * 2))
      .slice(0, 6)
      .map((d) => ({
        id: d.id,
        title: d.title,
        sourceApp: d.sourceApp,
        department: d.department,
        status: d.status,
        viewCount: d.viewCount,
        downloadCount: d.downloadCount,
      })),
    topQueries: Array.from(queryFreq.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    recentSyncLogs: allSyncLogs.slice(0, 12),
    searchTrendWeekly,
    adoptionByCountry,
    deckAssembly: (() => {
      const getBucket = <T,>(key: string, fallback: T): T => {
        const row = allOrgBuckets.find((b) => b.key === key);
        if (!row || !row.value || typeof row.value !== 'object') return fallback;
        const data = (row.value as Record<string, unknown>).data;
        return (data !== undefined ? data : fallback) as T;
      };
      const drafts = getBucket<
        Array<{
          isTemplate?: boolean;
          isShared?: boolean;
          slides?: Array<{
            candidateId?: string;
            documentId?: number;
            fileName?: string;
            title?: string;
            slideType?: string;
          }>;
        }>
      >('deck_assembly_drafts_v1', []);
      const bookmarkMap = getBucket<Record<string, string[]>>('deck_slide_bookmarks_v1', {});
      const gapsList = getBucket<
        Array<{ topic: string; count: number; reason: string; lastRequestedAt: string }>
      >('deck_assembly_gaps_v1', []);

      const deckCounts = new Map<string, { documentId: number; fileName: string; count: number }>();
      const slideCounts = new Map<
        string,
        { candidateId: string; title: string; fileName: string; slideType: string; count: number }
      >();

      for (const draft of Array.isArray(drafts) ? drafts : []) {
        const seenDecksInDraft = new Set<string>();
        for (const s of Array.isArray(draft.slides) ? draft.slides : []) {
          const cid = String(s.candidateId || '').trim();
          const fn = String(s.fileName || 'Presentation.pptx').trim();
          const docId = Number(s.documentId) || 0;
          if (cid) {
            const prevSlide = slideCounts.get(cid);
            slideCounts.set(cid, {
              candidateId: cid,
              title: String(s.title || cid),
              fileName: fn,
              slideType: String(s.slideType || 'untagged'),
              count: (prevSlide?.count ?? 0) + 1,
            });
          }
          const dKey = `${docId}:${fn}`;
          if (!seenDecksInDraft.has(dKey)) {
            seenDecksInDraft.add(dKey);
            const prevDeck = deckCounts.get(dKey);
            deckCounts.set(dKey, {
              documentId: docId,
              fileName: fn,
              count: (prevDeck?.count ?? 0) + 1,
            });
          }
        }
      }

      const assembledAudits = allAudits.filter((a) => a.action === 'deck_assembled');
      for (const audit of assembledAudits) {
        const details = (audit.details ?? {}) as Record<string, unknown>;
        const sources = Array.isArray(details.sourceDocuments) ? details.sourceDocuments : [];
        for (const src of sources) {
          if (!src || typeof src !== 'object') continue;
          const sRec = src as Record<string, unknown>;
          const docId = Number(sRec.documentId) || 0;
          const fn = String(sRec.fileName || sRec.title || 'Presentation.pptx').trim();
          const dKey = `${docId}:${fn}`;
          const prevDeck = deckCounts.get(dKey);
          deckCounts.set(dKey, {
            documentId: docId,
            fileName: fn,
            count: (prevDeck?.count ?? 0) + 1,
          });
        }
      }

      const totalBookmarks = Object.values(bookmarkMap || {}).reduce(
        (acc, list) => acc + (Array.isArray(list) ? list.length : 0),
        0,
      );

      return {
        totalDecksAssembled: assembledAudits.length,
        totalDrafts: Array.isArray(drafts) ? drafts.length : 0,
        sharedTemplates: Array.isArray(drafts)
          ? drafts.filter((d) => Boolean(d.isTemplate || d.isShared)).length
          : 0,
        totalBookmarks,
        topReusedDecks: Array.from(deckCounts.values())
          .sort((a, b) => b.count - a.count)
          .slice(0, 6),
        topReusedSlides: Array.from(slideCounts.values())
          .sort((a, b) => b.count - a.count)
          .slice(0, 6),
        topContentGaps: (Array.isArray(gapsList) ? gapsList : [])
          .filter((g) => g && typeof g.topic === 'string' && g.topic.trim())
          .sort((a, b) => (b.count || 0) - (a.count || 0))
          .slice(0, 8),
      };
    })(),
  };
}

const REFRESH_COOKIE_NAME = '1ch_refresh_session';

registerSessionSecretResolver(async () => {
  const existing = await db
    .select()
    .from(orgSettings)
    .where(eq(orgSettings.key, 'auth_signing_secret'))
    .limit(1);
  const existingSecret =
    typeof existing[0]?.value?.secret === 'string' ? existing[0].value.secret.trim() : '';
  if (existingSecret) return existingSecret;

  const generated = crypto.randomBytes(32).toString('hex');
  await db
    .insert(orgSettings)
    .values({ key: 'auth_signing_secret', value: { secret: generated } })
    .onConflictDoNothing({ target: orgSettings.key });

  const reread = await db
    .select()
    .from(orgSettings)
    .where(eq(orgSettings.key, 'auth_signing_secret'))
    .limit(1);
  return typeof reread[0]?.value?.secret === 'string' ? reread[0].value.secret : generated;
});

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isSameOriginAuthRequest(req: express.Request): boolean {
  if (String(req.headers['x-requested-with'] || '') === '1CH-Atlas') {
    return true;
  }
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const originHeader = String(req.headers.origin || '');
  if (originHeader) {
    try {
      const parsedOrigin = new URL(originHeader);
      if (parsedOrigin.origin === getExpectedOrigin()) return true;
      if (hostHeader && parsedOrigin.host === hostHeader) return true;
    } catch {
      return false;
    }
  }
  return false;
}

function isHttpsRequest(req: express.Request): boolean {
  return Boolean(req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https'));
}

function setRefreshSessionCookie(
  req: express.Request,
  res: express.Response,
  refreshToken: string,
): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}`,
    'Path=/api/auth',
    'HttpOnly',
    `Max-Age=${Math.floor(REFRESH_TOKEN_TTL_MS / 1000)}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    // Do NOT add Partitioned (CHIPS): cookies set in top-level OAuth popups must be sent by the preview iframe.
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearRefreshSessionCookie(req: express.Request, res: express.Response): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=`,
    'Path=/api/auth',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function setOAuthStateCookie(
  req: express.Request,
  res: express.Response,
  nonce: string,
): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(nonce)}`,
    'Path=/auth/callback',
    'HttpOnly',
    'Max-Age=600',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearOAuthStateCookie(req: express.Request, res: express.Response): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=`,
    'Path=/auth/callback',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  let firebaseFrameOrigin = '';
  try {
    const fbCfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(fbCfgPath)) {
      const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as { authDomain?: unknown };
      const domain = typeof fbCfg.authDomain === 'string' ? fbCfg.authDomain.trim() : '';
      if (domain && /^[a-z0-9.-]+$/i.test(domain)) {
        firebaseFrameOrigin = ` https://${domain}`;
      }
    }
  } catch {
    // Ignore malformed optional firebase config
  }
  const cspHeader =
    `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://apis.google.com https://www.gstatic.com https://accounts.google.com; frame-src 'self'${firebaseFrameOrigin} https://accounts.google.com https://drive.google.com https://docs.google.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com https://cdn.prod.website-files.com; img-src 'self' data: blob: https:; media-src 'self' https: blob: data:; connect-src 'self' https: wss: ws:;`;

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', cspHeader);
    if (isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  registerCacheInvalidator(invalidateDocumentCache);
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
    const buckets = new Map<string, number[]>();
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const ip = (req.ip || req.socket.remoteAddress || 'unknown').trim();
      const key = `${options.label}:${ip}`;
      const now = Date.now();
      const cutoff = now - options.windowMs;
      const timestamps = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);
      if (timestamps.length >= options.max) {
        const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + options.windowMs - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          error: `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
        });
        return;
      }
      timestamps.push(now);
      buckets.set(key, timestamps);
      if (buckets.size > 2000) {
        for (const [k, list] of buckets.entries()) {
          if (!list.some((ts) => ts > cutoff)) buckets.delete(k);
        }
      }
      next();
    };
  }

  const authRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    label: 'auth',
  });
  const contactRateLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: 10,
    label: 'contact',
  });

  const previewRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 60,
    label: 'preview',
  });

  app.use(['/api/auth/persona-login', '/api/auth/demo-admin-login', '/api/auth/refresh'], authRateLimiter);

  if (process.env.NODE_ENV === 'production' && !(process.env.SESSION_SECRET || '').trim()) {
    console.warn(
      'Security notice: SESSION_SECRET is not set in production; falling back to persisted org_settings secret.',
    );
  }
  await ensureSessionSigningSecret().catch(() => null);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: '1CH ATLAS' });
  });

  app.post('/api/public/contact', contactRateLimiter, async (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 180) : '';
      const company = typeof req.body?.company === 'string' ? req.body.company.trim().slice(0, 120) : '';
      const region = typeof req.body?.region === 'string' ? req.body.region.trim().slice(0, 80) : 'Singapore';
      const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';

      if (name.length < 2) {
        res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
        return;
      }
      if (!email || !isValidEmailAddress(email)) {
        res.status(400).json({ error: 'Please enter a valid 1CloudHub email address.' });
        return;
      }
      if (message.length < 5) {
        res.status(400).json({ error: 'Please describe your support request (at least 5 characters).' });
        return;
      }

      await ensureDatabaseSeeded();
      const ticketId = `ATLAS-${Date.now().toString(36).toUpperCase()}`;
      const adminUsers = await db
        .select({ uid: users.uid, email: users.email })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));

      for (const admin of adminUsers) {
        await createHubNotification({
          recipientUid: admin.uid,
          recipientEmail: admin.email,
          eventType: 'support_request',
          title: `Support Request (${ticketId}) from ${name}`,
          message: `[${region}${company ? ` · ${company}` : ''}] ${message} (Reply to: ${email})`,
          documentId: null,
          targetScreen: 'admin-users',
        });
      }

      await writeAuditLog({
        actorUid: 'public-contact',
        actorName: name,
        actorEmail: email,
        action: 'public.contact_submitted',
        resourceType: 'support_ticket',
        resourceId: ticketId,
        details: { company, region, messageLength: message.length },
      });

      res.status(201).json({ ok: true, ticketId, region });
    } catch (error) {
      console.error('Public contact submission failed:', error);
      res.status(500).json({ error: 'Unable to submit support request right now.' });
    }
  });

  app.get('/api/auth/personas', (_req, res) => {
    res.json({ personas: DEMO_PERSONAS });
  });

  // ── Non-Production Fallback: Demo Admin Test Login ─────────────────────────
  app.get('/api/auth/demo-admin/status', (_req, res) => {
    res.json({
      enabled: isDemoAdminLoginEnabled(),
      email: DEMO_ADMIN_ACCOUNT.email,
      fullName: DEMO_ADMIN_ACCOUNT.fullName,
      role: DEMO_ADMIN_ACCOUNT.role,
    });
  });

  app.post('/api/auth/demo-admin-login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSameOriginAuthRequest(req)) {
        res.status(403).json({ error: 'Cross-origin demo login rejected.' });
        return;
      }
      if (!isDemoAdminLoginEnabled()) {
        res.status(403).json({
          error: 'Demo Admin Login is disabled in this environment. Use Microsoft Sign-In instead.',
        });
        return;
      }

      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!verifyDemoAdminCredentials(rawEmail, rawPassword)) {
        res.status(401).json({
          error: 'Invalid Demo Admin credentials. Use the test email and dummy password shown on the Demo Admin panel.',
        });
        return;
      }

      await Promise.all([ensureDatabaseSeeded(), ensureSessionSigningSecret()]);

      const now = new Date();
      const [existing] = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${DEMO_ADMIN_ACCOUNT.email}`)
        .limit(1);

      let dbUser;
      if (existing) {
        const [updated] = await db
          .update(users)
          .set({
            role: 'admin',
            status: 'active',
            joinedAt: existing.joinedAt ?? now,
            lastLoginAt: now,
            onboardingCompletedAt: existing.onboardingCompletedAt ?? now,
          })
          .where(eq(users.uid, existing.uid))
          .returning();
        dbUser = updated;
      } else {
        const [inserted] = await db
          .insert(users)
          .values({
            uid: DEMO_ADMIN_ACCOUNT.uid,
            email: DEMO_ADMIN_ACCOUNT.email,
            fullName: DEMO_ADMIN_ACCOUNT.fullName,
            role: 'admin',
            department: DEMO_ADMIN_ACCOUNT.department,
            country: DEMO_ADMIN_ACCOUNT.country,
            jobTitle: DEMO_ADMIN_ACCOUNT.jobTitle,
            location: 'Global Test Sandbox',
            status: 'active',
            joinedAt: now,
            lastLoginAt: now,
            onboardingCompletedAt: now,
          })
          .returning();
        dbUser = inserted;
      }

      const { token, expiresAt } = signPersonaTokenWithExpiry({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      const { refreshToken } = signPersonaRefreshToken({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      setRefreshSessionCookie(req, res, refreshToken);

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'auth.demo_admin_login',
        resourceType: 'user',
        resourceId: dbUser.uid,
        details: {
          role: dbUser.role,
          status: dbUser.status,
          demoTestMode: true,
        },
      });

      res.json({
        token,
        refreshToken,
        expiresAt,
        user: dbUser,
        isDemoAdmin: true,
      });
    } catch (error) {
      if (isTransientPgConnectionError(error)) {
        console.warn('Demo Admin login hit transient DB wake-up timeout:', error instanceof Error ? error.message : String(error));
        res.status(503).json({ error: 'Database is waking up — please retry signing in.' });
        return;
      }
      console.error('Demo Admin login failed:', error);
      res.status(500).json({ error: 'Unable to complete Demo Admin login.' });
    }
  });

  app.post('/api/auth/persona-login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSameOriginAuthRequest(req)) {
        res.status(403).json({ error: 'Cross-origin persona login rejected.' });
        return;
      }
      const personaUid = typeof req.body?.personaUid === 'string' ? req.body.personaUid.trim() : '';
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const rawFullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!verifyDummyPasscode(password)) {
        res.status(401).json({
          error: 'Invalid demo passcode. Use the dummy passcode shown on the login card.',
        });
        return;
      }

      const persona = findDemoPersona(personaUid || rawEmail);
      const targetEmail = persona ? persona.email.toLowerCase() : rawEmail;

      if (!targetEmail || !isValidEmailAddress(targetEmail)) {
        res.status(400).json({ error: 'Please select a persona or enter a valid work email address.' });
        return;
      }

      await Promise.all([ensureDatabaseSeeded(), ensureSessionSigningSecret()]);

      const resolution = await resolveUserSignIn({
        uid: persona?.uid,
        email: targetEmail,
        fullName: rawFullName || persona?.fullName,
      });
      const dbUser = resolution.user;

      if (resolution.transition === 'created_pending') {
        const adminUsers = await db
          .select({ uid: users.uid, email: users.email })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
        for (const admin of adminUsers) {
          await db.insert(notifications).values({
            recipientUid: admin.uid,
            recipientEmail: admin.email,
            eventType: 'user_pending_approval',
            title: `New user awaiting approval: ${dbUser.fullName}`,
            message: `${dbUser.email} signed in without an invitation and is awaiting role assignment in User Management.`,
            documentId: null,
            channel: 'in_app',
            emailStatus: 'queued',
            targetScreen: 'admin-users',
            isRead: false,
          });
        }
      }

      const { token, expiresAt } = signPersonaTokenWithExpiry({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      const { refreshToken } = signPersonaRefreshToken({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      setRefreshSessionCookie(req, res, refreshToken);

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: persona ? 'auth.persona_login' : 'auth.email_login',
        resourceType: 'user',
        resourceId: dbUser.uid,
        details: {
          role: dbUser.role,
          status: dbUser.status,
          department: dbUser.department,
          transition: resolution.transition,
        },
      });

      res.json({
        token,
        refreshToken,
        expiresAt,
        user: dbUser,
        transition: resolution.transition,
      });
    } catch (error) {
      if (error instanceof AccountStatusError) {
        clearRefreshSessionCookie(req, res);
        res.status(error.httpStatus).json({ error: error.message, code: error.code });
        return;
      }
      if (isTransientPgConnectionError(error)) {
        console.warn('Persona login hit transient DB wake-up timeout:', error instanceof Error ? error.message : String(error));
        res.status(503).json({ error: 'Database is waking up — please retry signing in.' });
        return;
      }
      console.error('Persona login failed:', error);
      res.status(500).json({ error: 'Unable to sign in.' });
    }
  });

  app.get('/api/auth/session', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await Promise.all([ensureDatabaseSeeded(), ensureSessionSigningSecret()]);
      const cookies = parseCookies(req.headers.cookie);
      const cookieRefreshToken = (cookies[REFRESH_COOKIE_NAME] || '').trim();
      if (!cookieRefreshToken) {
        res.json({ authenticated: false });
        return;
      }

      const verifiedPayload = verifyPersonaRefreshToken(cookieRefreshToken);
      if (!verifiedPayload) {
        clearRefreshSessionCookie(req, res);
        res.json({ authenticated: false });
        return;
      }

      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.uid, verifiedPayload.uid))
        .limit(1);

      const normalizedStatus = dbUser ? normalizeUserStatus(dbUser.status) : null;
      if (!dbUser || (normalizedStatus !== 'active' && normalizedStatus !== 'pending')) {
        clearRefreshSessionCookie(req, res);
        res.json({
          authenticated: false,
          code: normalizedStatus === 'deactivated' ? 'ACCOUNT_DEACTIVATED' : undefined,
        });
        return;
      }

      const { token, expiresAt } = signPersonaTokenWithExpiry({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      const { refreshToken } = signPersonaRefreshToken({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      setRefreshSessionCookie(req, res, refreshToken);

      void rehydrateDocumentBinariesForUser(dbUser);
      res.json({ authenticated: true, token, refreshToken, expiresAt, user: dbUser });
    } catch (error) {
      console.error('Session restore failed:', error);
      res.json({ authenticated: false });
    }
  });

  app.post('/api/auth/refresh', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSameOriginAuthRequest(req)) {
        res.status(403).json({ error: 'Cross-origin session refresh rejected.' });
        return;
      }
      await Promise.all([ensureDatabaseSeeded(), ensureSessionSigningSecret()]);

      const bodyRefreshToken =
        typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
      const cookies = parseCookies(req.headers.cookie);
      const cookieRefreshToken = (cookies[REFRESH_COOKIE_NAME] || '').trim();
      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';

      let verifiedPayload =
        (bodyRefreshToken ? verifyPersonaRefreshToken(bodyRefreshToken) : null) ||
        (cookieRefreshToken ? verifyPersonaRefreshToken(cookieRefreshToken) : null);

      if (!verifiedPayload && bearerToken.startsWith('persona.')) {
        const inspected = inspectPersonaToken(bearerToken);
        if (inspected.valid) {
          verifiedPayload = inspected.payload;
        }
      }

      if (!verifiedPayload) {
        clearRefreshSessionCookie(req, res);
        res.status(401).json({
          error: 'Your session expired, please sign in again.',
          code: 'SESSION_EXPIRED',
        });
        return;
      }

      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.uid, verifiedPayload.uid))
        .limit(1);

      const normalizedStatus = dbUser ? normalizeUserStatus(dbUser.status) : null;
      if (!dbUser || (normalizedStatus !== 'active' && normalizedStatus !== 'pending')) {
        clearRefreshSessionCookie(req, res);
        res.status(normalizedStatus === 'deactivated' ? 403 : 401).json({
          error:
            normalizedStatus === 'deactivated'
              ? 'Your account has been deactivated by an administrator.'
              : 'Your session expired, please sign in again.',
          code: normalizedStatus === 'deactivated' ? 'ACCOUNT_DEACTIVATED' : 'SESSION_EXPIRED',
        });
        return;
      }

      const { token, expiresAt } = signPersonaTokenWithExpiry({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      const { refreshToken } = signPersonaRefreshToken({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      setRefreshSessionCookie(req, res, refreshToken);

      res.json({ token, refreshToken, expiresAt, user: dbUser });
    } catch (error) {
      console.error('Session refresh failed:', error);
      res.status(500).json({ error: 'Unable to refresh session.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginAuthRequest(req)) {
      res.status(403).json({ error: 'Cross-origin logout rejected.' });
      return;
    }
    clearRefreshSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ── Microsoft Entra ID (Azure AD) OAuth 2.0 + OIDC + PKCE Authentication ────
  app.get('/api/auth/microsoft/status', (_req, res) => {
    const cfg = getMicrosoftOAuthConfig();
    res.json({
      configured: cfg.configured,
      tenantId: cfg.tenantId,
      redirectUri: cfg.redirectUri,
      missingVars: cfg.missingVars,
    });
  });

  app.get('/api/auth/microsoft/url', (req, res) => {
    const cfg = getMicrosoftOAuthConfig();
    if (!cfg.configured) {
      res.status(400).json({
        error: `Microsoft sign-in is not configured on this server. Missing: ${cfg.missingVars.join(', ')}.`,
        missingVars: cfg.missingVars,
        redirectUri: cfg.redirectUri,
      });
      return;
    }

    const { state, nonce, codeChallenge } = createMicrosoftOAuthState();
    setOAuthStateCookie(req, res, nonce);

    const url = buildMicrosoftAuthorizeUrl({
      tenantId: cfg.tenantId,
      clientId: cfg.clientId,
      redirectUri: cfg.redirectUri,
      state,
      codeChallenge,
    });

    res.json({ url, redirectUri: cfg.redirectUri });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    clearOAuthStateCookie(req, res);

    const sendCallbackHtml = (status: number, success: boolean, errorMessage?: string) => {
      res
        .status(status)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send(renderOAuthCallbackHtml(success, errorMessage));
    };

    try {
      const oauthError = typeof req.query.error === 'string' ? req.query.error.trim() : '';
      const oauthErrorDesc =
        typeof req.query.error_description === 'string'
          ? req.query.error_description.trim()
          : '';
      if (oauthError) {
        const cleanMessage =
          oauthError === 'access_denied'
            ? 'Microsoft sign-in was cancelled.'
            : oauthErrorDesc || `Microsoft sign-in failed (${oauthError}).`;
        sendCallbackHtml(400, false, cleanMessage);
        return;
      }

      const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
      const cookies = parseCookies(req.headers.cookie);
      const stateNonce = cookies[OAUTH_STATE_COOKIE_NAME];

      const verifiedState = consumeMicrosoftOAuthState(state, stateNonce);
      if (!code || !verifiedState) {
        sendCallbackHtml(
          400,
          false,
          'Invalid or expired Microsoft sign-in session. Please try signing in again.',
        );
        return;
      }

      const cfg = getMicrosoftOAuthConfig();
      if (!cfg.configured) {
        sendCallbackHtml(500, false, 'Microsoft sign-in is not configured on this server.');
        return;
      }

      const tokenRes = await fetch(getMicrosoftTokenEndpoint(cfg.tenantId), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: cfg.redirectUri,
          code_verifier: verifiedState.codeVerifier,
          scope: MICROSOFT_SCOPES,
        }).toString(),
      });

      const tokenData = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        id_token?: string;
        error?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || (!tokenData.access_token && !tokenData.id_token)) {
        console.error(
          'Microsoft OAuth token exchange failed:',
          tokenData.error || `HTTP ${tokenRes.status}`,
        );
        sendCallbackHtml(
          400,
          false,
          'Microsoft sign-in token exchange failed. Please verify the Entra ID Redirect URI and client secret.',
        );
        return;
      }

      let graphMe: Record<string, unknown> | null = null;
      let graphManagerEmail = '';
      if (tokenData.access_token) {
        try {
          const meRes = await fetch(
            'https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName,department,jobTitle,officeLocation',
            {
              headers: {
                Authorization: `Bearer ${tokenData.access_token}`,
                Accept: 'application/json',
              },
            },
          );
          if (meRes.ok) {
            graphMe = (await meRes.json().catch(() => null)) as Record<string, unknown> | null;
          }
        } catch (graphErr) {
          console.warn('Microsoft Graph /me lookup failed; falling back to id_token claims:', graphErr);
        }

        // Best-effort lookup of reporting manager from Microsoft Graph (/me/manager)
        try {
          const mgrRes = await fetch(
            'https://graph.microsoft.com/v1.0/me/manager?$select=id,displayName,mail,userPrincipalName',
            {
              headers: {
                Authorization: `Bearer ${tokenData.access_token}`,
                Accept: 'application/json',
              },
            },
          );
          if (mgrRes.ok) {
            const mgrJson = (await mgrRes.json().catch(() => null)) as Record<string, unknown> | null;
            const candidate =
              (typeof mgrJson?.mail === 'string' && mgrJson.mail.trim()) ||
              (typeof mgrJson?.userPrincipalName === 'string' && mgrJson.userPrincipalName.trim()) ||
              '';
            graphManagerEmail = normalizeEmail(candidate);
          }
        } catch {
          // Graceful fallback: manager may be unset or scope unavailable -> user goes to Unassigned
        }
      }

      const idTokenClaims = decodeIdTokenClaims(tokenData.id_token);
      const profile = extractMicrosoftProfile(graphMe, idTokenClaims);
      if (!profile) {
        sendCallbackHtml(
          400,
          false,
          'Could not read an email address from your Microsoft account. Ensure email/profile scopes are granted.',
        );
        return;
      }

      await Promise.all([ensureDatabaseSeeded(), ensureSessionSigningSecret()]);

      const resolution = await resolveUserSignIn({
        uid: `ms-${profile.microsoftId}`,
        email: profile.email,
        fullName: profile.fullName,
        department: profile.department,
        jobTitle: profile.jobTitle,
        managerEmail: graphManagerEmail || undefined,
        officeLocation:
          typeof graphMe?.officeLocation === 'string' ? graphMe.officeLocation.trim() : undefined,
      });
      const dbUser = resolution.user;

      if (resolution.transition === 'created_pending' || resolution.needsAdminOrgDetails) {
        const adminUsers = await db
          .select({ uid: users.uid, email: users.email })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
        for (const admin of adminUsers) {
          if (resolution.transition === 'created_pending') {
            await db.insert(notifications).values({
              recipientUid: admin.uid,
              recipientEmail: admin.email,
              eventType: 'user_pending_approval',
              title: `New user awaiting approval: ${dbUser.fullName}`,
              message: `${dbUser.email} signed in with Microsoft without an invitation and is awaiting role assignment in User Management.`,
              documentId: null,
              channel: 'in_app',
              emailStatus: 'queued',
              targetScreen: 'admin-users',
              isRead: false,
            });
          }
          if (resolution.needsAdminOrgDetails) {
            await db.insert(notifications).values({
              recipientUid: admin.uid,
              recipientEmail: admin.email,
              eventType: 'org_unassigned_user',
              title: `Complete org details for ${dbUser.fullName}`,
              message: `${dbUser.fullName} (${dbUser.email}) joined via Microsoft sign-in and was added to "Unassigned". Assign their Team and Reporting Manager in People.`,
              documentId: null,
              channel: 'in_app',
              emailStatus: 'queued',
              targetScreen: 'directory',
              isRead: false,
            });
          }
        }
      }

      const { refreshToken } = signPersonaRefreshToken({
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role,
      });
      setRefreshSessionCookie(req, res, refreshToken);

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'auth.microsoft_login',
        resourceType: 'user',
        resourceId: dbUser.uid,
        details: {
          provider: 'microsoft_entra_id',
          role: dbUser.role,
          status: dbUser.status,
          department: dbUser.department,
          transition: resolution.transition,
        },
      });

      sendCallbackHtml(200, true);
    } catch (error) {
      if (error instanceof AccountStatusError) {
        clearRefreshSessionCookie(req, res);
        sendCallbackHtml(error.httpStatus, false, error.message);
        return;
      }
      console.error('Microsoft OAuth callback error:', error);
      sendCallbackHtml(
        500,
        false,
        'An unexpected error occurred during Microsoft sign-in. Please try again.',
      );
    }
  });

  // Onboarding status check (allowed for both active and pending users; blocked for deactivated)
  app.get('/api/app/onboarding/me', requireAuthenticatedIdentity, async (req: AuthRequest, res) => {
    try {
      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.uid, req.user!.uid))
        .limit(1);

      if (!dbUser) {
        res.status(401).json({ error: 'Account not found.', code: 'ACCOUNT_REMOVED' });
        return;
      }

      const status = normalizeUserStatus(dbUser.status);
      if (status === 'deactivated') {
        res.status(403).json({
          error: 'Your account has been deactivated by an administrator.',
          code: 'ACCOUNT_DEACTIVATED',
        });
        return;
      }

      res.json({
        user: dbUser,
        status,
        onboardingSummary: getRoleOnboardingSummary(dbUser.role),
        allowedCapabilities: getAllowedCapabilitiesForRole(dbUser.role),
        needsWelcome: status === 'active' && !dbUser.onboardingCompletedAt,
      });
    } catch (error) {
      console.error('Onboarding status check failed:', error);
      res.status(500).json({ error: 'Unable to load onboarding status.' });
    }
  });

  // Mark first-login welcome experience as completed
  app.post('/api/app/onboarding/complete', requireAuth, async (req: AuthRequest, res) => {
    try {
      const [updated] = await db
        .update(users)
        .set({ onboardingCompletedAt: new Date() })
        .where(eq(users.uid, req.user!.uid))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      await writeAuditLog({
        actorUid: updated.uid,
        actorName: updated.fullName,
        actorEmail: updated.email,
        action: 'user.onboarding_completed',
        resourceType: 'user',
        resourceId: String(updated.id),
        details: { role: updated.role },
      });

      res.json({ user: updated });
    } catch (error) {
      console.error('Complete onboarding failed:', error);
      res.status(500).json({ error: 'Unable to complete onboarding.' });
    }
  });

  async function loadHydratedCollections(allowedDocIds?: Set<number> | null) {
    const [allCols, allItems, allUsers, allOrg] = await Promise.all([
      db.select().from(collections).orderBy(desc(collections.updatedAt)),
      db.select().from(collectionItems).orderBy(collectionItems.sortOrder, collectionItems.id),
      db.select().from(users),
      db.select().from(orgDirectory),
    ]);
    const userByUid = new Map(allUsers.map((u) => [u.uid, u]));
    const userByName = new Map(allUsers.map((u) => [u.fullName.toLowerCase(), u]));
    const orgByUid = new Map(allOrg.map((p) => [p.uid, p]));
    const orgByName = new Map(allOrg.map((p) => [p.fullName.toLowerCase(), p]));
    const itemsByCol = new Map<number, typeof allItems>();
    for (const item of allItems) {
      if (allowedDocIds && item.documentId && !allowedDocIds.has(item.documentId)) {
        continue;
      }
      const list = itemsByCol.get(item.collectionId) ?? [];
      list.push(item);
      itemsByCol.set(item.collectionId, list);
    }
    return allCols.map((c) => {
      const orgPerson =
        orgByUid.get(c.creatorUid) ?? orgByName.get((c.creatorName || '').toLowerCase());
      const ownerUser =
        userByUid.get(c.creatorUid) ?? userByName.get((c.creatorName || '').toLowerCase());
      return {
        ...c,
        ownerRole: orgPerson?.jobTitle || ownerUser?.jobTitle || ownerUser?.role || 'Accountable Owner',
        ownerDepartment: orgPerson?.department || ownerUser?.department || '1CloudHub',
        items: itemsByCol.get(c.id) ?? [],
      };
    });
  }

  let previewSnapshotCache: { payload: Record<string, unknown>; expiresAt: number } | null = null;
  const PREVIEW_SNAPSHOT_TTL_MS = 30_000;

  const isPublicPreviewEnabled = () => {
    const flag = String(process.env.ENABLE_PUBLIC_PREVIEW_SNAPSHOT || '').trim().toLowerCase();
    if (flag === 'false') return false;
    if (process.env.NODE_ENV === 'production') return flag === 'true';
    return true;
  };

  app.get('/api/preview/snapshot', previewRateLimiter, async (_req, res) => {
    try {
      if (!isPublicPreviewEnabled()) {
        res.status(403).json({
          error: 'Public workspace preview is disabled in production. Please sign in.',
        });
        return;
      }
      const nowMs = Date.now();
      if (previewSnapshotCache && previewSnapshotCache.expiresAt > nowMs) {
        res.setHeader('Cache-Control', 'public, max-age=30');
        res.json(previewSnapshotCache.payload);
        return;
      }

      await ensureDatabaseSeeded();
      const [
        allCats,
        allDocs,
        allVersions,
        allCollections,
        allConnectors,
        allSyncLogs,
        allApprovals,
        allNotifs,
        allMilestones,
        allUsers,
        allOrgDirectory,
        allPrompts,
        allCustomApps,
        allAudit,
        settingsRows,
        analytics,
      ] = await Promise.all([
        db.select().from(categories).orderBy(categories.id),
        db.select().from(documents).orderBy(desc(documents.updatedAt)),
        db
          .select({
            id: documentVersions.id,
            documentId: documentVersions.documentId,
            versionNumber: documentVersions.versionNumber,
            title: documentVersions.title,
            fileName: documentVersions.fileName,
            mimeType: documentVersions.mimeType,
            fileSize: documentVersions.fileSize,
            storagePath: documentVersions.storagePath,
            summary: documentVersions.summary,
            changeNote: documentVersions.changeNote,
            changedByUid: documentVersions.changedByUid,
            changedByName: documentVersions.changedByName,
            approvedByName: documentVersions.approvedByName,
            publishedAt: documentVersions.publishedAt,
            isOfficialLatest: documentVersions.isOfficialLatest,
            status: documentVersions.status,
            createdAt: documentVersions.createdAt,
          })
          .from(documentVersions)
          .orderBy(desc(documentVersions.versionNumber)),
        loadHydratedCollections(),
        db.select().from(connectors).orderBy(connectors.id),
        db.select().from(connectorSyncLogs).orderBy(desc(connectorSyncLogs.createdAt)).limit(30),
        db.select().from(approvalActions).orderBy(desc(approvalActions.createdAt)).limit(30),
        db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(30),
        db.select().from(rolloutMilestones).orderBy(rolloutMilestones.sortOrder),
        db.select().from(users).orderBy(users.fullName),
        db.select().from(orgDirectory).orderBy(orgDirectory.fullName),
        db.select().from(prompts).orderBy(desc(prompts.usageCount)),
        db.select().from(customApps).orderBy(desc(customApps.usageCount)),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(40),
        db.select().from(orgSettings).where(eq(orgSettings.key, 'organization')).limit(1),
        buildAnalyticsSnapshot(),
      ]);

      const validatedOrgDirectory = validateOrgDirectoryEntries(
        allOrgDirectory.map((r) => ({
          id: r.id,
          uid: r.uid,
          fullName: r.fullName,
          jobTitle: r.jobTitle,
          department: r.department,
          email: `${r.uid}@preview.1cloudhub.demo`,
          verified: r.verified,
          managerUid: r.managerUid,
          country: r.country,
          location: r.location,
          role: r.role,
          status: r.status,
          userUid: r.userUid,
          createdByInvite: r.createdByInvite,
          photoUrl: r.photoUrl,
        })),
        { throwOnViolation: false, excludeDeactivated: true },
      );

      const previewUser = {
        uid: 'preview-guest',
        email: 'preview@1cloudhub.demo',
        fullName: 'Preview Reviewer',
        role: 'sales' as const,
        department: 'Operations',
        country: 'Singapore',
        jobTitle: 'Enterprise Workspace Reviewer',
        location: 'Singapore HQ',
        permissions: {
          answerModerator: false,
          collectionsModerator: false,
          announcementsModerator: false,
          verificationModerator: false,
          canAccessInsights: true,
        },
        status: 'active',
      };

      const visibleDocs = allDocs
        .filter((d) => canUserAccessDocument(previewUser, d))
        .map(({ embedding: _emb, content: _content, ...rest }) => ({
          ...rest,
          content: '',
          isOutdated:
            rest.status === 'archived'
              ? false
              : rest.isOutdated || isDocumentOutdated(rest.nextReviewDate, undefined, rest.status),
        }));

      const visibleDocIds = new Set(visibleDocs.map((d) => d.id));
      const visibleVersions = allVersions
        .filter((v) => visibleDocIds.has(v.documentId))
        .map((v) => ({ ...v, content: '' }));

      const previewRealtimeMap = await readRealtimeStateMap().catch(() => ({} as RealtimeStateMap));
      const payload = {
        mode: 'preview',
        user: previewUser,
        categories: allCats,
        documents: visibleDocs,
        documentVersions: visibleVersions,
        collections: allCollections,
        connectors: allConnectors.map((c) => decorateConnector(c, previewRealtimeMap)),
        syncLogs: allSyncLogs,
        approvalActions: allApprovals,
        notifications: allNotifs
          .filter((n) => n.recipientUid === 'all')
          .map((n) => ({
            ...n,
            recipientEmail: 'preview@1cloudhub.demo',
          })),
        rolloutMilestones: allMilestones,
        users: allUsers
          .filter((u) => normalizeUserStatus(u.status) === 'active' && u.uid !== 'demo-test-admin')
          .map((u) => ({
            id: u.id,
            uid: u.uid,
            email: `${u.role || 'member'}-${u.id}@preview.1cloudhub.demo`,
            fullName: u.fullName,
            role: u.role,
            department: u.department,
            country: u.country,
            jobTitle: u.jobTitle,
            managerUid: u.managerUid,
            location: u.location,
            permissions: u.permissions,
            status: u.status,
            lastLoginAt: null,
          })),
        orgDirectory: validatedOrgDirectory,
        prompts: allPrompts,
        customApps: allCustomApps,
        auditLogs: allAudit
          .filter((a) => a.resourceType === 'document')
          .slice(0, 15)
          .map((a) => ({
            ...a,
            actorEmail: 'preview@1cloudhub.demo',
          })),
        settings: settingsRows[0]?.value ?? {},
        analytics,
      };

      previewSnapshotCache = { payload, expiresAt: nowMs + PREVIEW_SNAPSHOT_TTL_MS };
      res.setHeader('Cache-Control', 'public, max-age=30');
      res.json(payload);
    } catch (error) {
      console.error('Preview snapshot failed:', error);
      res.status(500).json({ error: 'Unable to load workspace preview.' });
    }
  });

  app.get('/api/app/bootstrap', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        req.user!.name,
      );

      const [
        allCats,
        allDocs,
        allCollections,
        allConnectors,
        allNotifs,
        allMilestones,
        allUsers,
        allOrgDirectory,
        allPrompts,
        allCustomApps,
        settingsRows,
      ] = await Promise.all([
        db.select().from(categories).orderBy(categories.id),
        db.select().from(documents).orderBy(desc(documents.updatedAt)),
        loadHydratedCollections(),
        db.select().from(connectors).orderBy(connectors.id),
        db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(30),
        db.select().from(rolloutMilestones).orderBy(rolloutMilestones.sortOrder),
        db.select().from(users).orderBy(users.fullName),
        db.select().from(orgDirectory).orderBy(orgDirectory.fullName),
        db.select().from(prompts).orderBy(desc(prompts.usageCount)),
        db.select().from(customApps).orderBy(desc(customApps.usageCount)),
        db.select().from(orgSettings).where(eq(orgSettings.key, 'organization')).limit(1),
      ]);

      await reconcileExpiredInvites().catch((err) => {
        console.warn('Expired invite reconciliation skipped during bootstrap:', err);
      });
      const validatedOrgDirectory = validateOrgDirectoryEntries(
        allOrgDirectory.map((r) => ({
          id: r.id,
          uid: r.uid,
          fullName: r.fullName,
          jobTitle: r.jobTitle,
          department: r.department,
          email: r.email,
          verified: r.verified,
          managerUid: r.managerUid,
          country: r.country,
          location: r.location,
          role: r.role,
          status: r.status,
          userUid: r.userUid,
          createdByInvite: r.createdByInvite,
          photoUrl: r.photoUrl,
        })),
        { throwOnViolation: false, excludeDeactivated: true },
      );

      await ensureReviewDueNotifications(allDocs);
      const [userNotifs, visibleDealKits] = await Promise.all([
        fetchNotificationsForUser(dbUser, 50),
        loadVisibleDealKits(dbUser, allDocs),
      ]);

      const accessibleDocs = allDocs
        .filter((d) => canUserAccessDocument(dbUser, d))
        .map(({ embedding: _emb, content: _content, ...rest }) => ({
          ...rest,
          content: '',
          isOutdated:
            rest.status === 'archived'
              ? false
              : rest.isOutdated || isDocumentOutdated(rest.nextReviewDate, undefined, rest.status),
        }));

      const accessibleDocIdSet =
        dbUser.role === 'admin' ? null : new Set(accessibleDocs.map((d) => d.id));
      const scopedCollections = accessibleDocIdSet
        ? allCollections.map((c) => ({
            ...c,
            items: c.items.filter((it) => !it.documentId || accessibleDocIdSet.has(it.documentId)),
          }))
        : allCollections;

      void rehydrateDocumentBinariesForDocs(accessibleDocs);

      const bootRealtimeMap = await readRealtimeStateMap().catch(() => ({} as RealtimeStateMap));
      res.json({
        user: dbUser,
        categories: allCats,
        documents: accessibleDocs,
        collections: scopedCollections,
        dealKits: visibleDealKits,
        connectors: allConnectors.map((c) => decorateConnector(c, bootRealtimeMap)),
        notifications: userNotifs,
        rolloutMilestones: allMilestones,
        users: allUsers.filter((u) => u.uid !== 'demo-test-admin' || dbUser.uid === 'demo-test-admin'),
        orgDirectory: validatedOrgDirectory,
        prompts: allPrompts,
        customApps: allCustomApps,
        settings: settingsRows[0]?.value ?? {},
      });
    } catch (error) {
      console.error('Bootstrap failed:', error);
      res.status(500).json({ error: 'Failed to load workspace data.' });
    }
  });

  app.get('/api/app/org-directory', requireAuth, async (_req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const validated = await loadVisibleOrgDirectory();
      res.json({ orgDirectory: validated });
    } catch (error) {
      console.error('List org directory failed:', error);
      res.status(500).json({ error: 'Failed to load organization directory.' });
    }
  });

  app.get('/api/app/org-teams', requireAuth, async (_req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const { teams } = await listOrgTeams();
      res.json({ teams });
    } catch (error) {
      console.error('List org teams failed:', error);
      res.status(500).json({ error: 'Failed to load teams.' });
    }
  });

  app.post('/api/app/org-teams', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_users')) {
        res.status(403).json({ error: 'Only Admins can add new teams.' });
        return;
      }

      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const leadUid = typeof req.body?.leadUid === 'string' ? req.body.leadUid : undefined;
      const result = await createCustomOrgTeam({
        name,
        leadUid,
        actor: { uid: actor.uid, fullName: actor.fullName, email: actor.email },
      });

      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.status(201).json({ team: result.team, teams: result.teams });
    } catch (error) {
      console.error('Create org team failed:', error);
      res.status(500).json({ error: 'Failed to create team.' });
    }
  });

  app.patch('/api/app/org-directory/:uid', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_users')) {
        res.status(403).json({ error: 'Only Admins can edit organization team and reporting lines.' });
        return;
      }

      const targetOrgUid = String(req.params.uid || '').trim();
      if (!targetOrgUid) {
        res.status(400).json({ error: 'Invalid person identifier.' });
        return;
      }

      const allOrgRows = await db.select().from(orgDirectory);
      const existingOrg = allOrgRows.find((r) => r.uid === targetOrgUid);
      if (!existingOrg) {
        res.status(404).json({ error: 'Person not found in the organization directory.' });
        return;
      }

      const linkedUsers = await db
        .select()
        .from(users)
        .where(
          existingOrg.userUid
            ? or(
                eq(users.uid, existingOrg.userUid),
                sql`lower(trim(${users.email})) = ${normalizeEmail(existingOrg.email)}`,
              )
            : sql`lower(trim(${users.email})) = ${normalizeEmail(existingOrg.email)}`,
        )
        .limit(1);
      const linkedUser = linkedUsers[0] ?? null;

      const rawStatus =
        typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : undefined;
      const nextStatus =
        rawStatus === 'deactivated' || rawStatus === 'inactive'
          ? 'deactivated'
          : rawStatus === 'active'
            ? 'active'
            : normalizeDirectoryStatus(existingOrg.status);

      const isDeactivating =
        nextStatus === 'deactivated' && normalizeDirectoryStatus(existingOrg.status) !== 'deactivated';

      if (isDeactivating && linkedUser && linkedUser.id === actor.id) {
        res.status(400).json({ error: 'You cannot deactivate your own Admin account.' });
        return;
      }

      if (
        isDeactivating &&
        linkedUser &&
        linkedUser.role === 'admin' &&
        normalizeUserStatus(linkedUser.status) === 'active'
      ) {
        const activeAdmins = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
        if (activeAdmins.length <= 1) {
          res.status(400).json({ error: 'At least one active Admin must remain in the workspace.' });
          return;
        }
      }

      let reassignment: {
        directReports: Array<{ uid: string; fullName: string }>;
        newManager: { uid: string; fullName: string } | null;
      } = { directReports: [], newManager: null };

      if (isDeactivating) {
        const check = validateDeactivationReassignment({
          actorRole: actor.role,
          targetUid: existingOrg.uid,
          reassignReportsToUid:
            typeof req.body?.reassignReportsToUid === 'string'
              ? req.body.reassignReportsToUid
              : undefined,
          orgPeople: allOrgRows,
        });
        if (!check.ok) {
          res.status(check.status).json({
            error: check.error,
            code: check.code,
            directReports: check.directReports,
          });
          return;
        }
        reassignment = {
          directReports: check.directReports.map((r) => ({ uid: r.uid, fullName: r.fullName })),
          newManager: check.newManager
            ? { uid: check.newManager.uid, fullName: check.newManager.fullName }
            : null,
        };
      }

      const teamProvided = req.body?.team !== undefined || req.body?.department !== undefined;
      const managerProvided =
        req.body?.managerUid !== undefined || req.body?.isTopOfOrg !== undefined;

      let nextDepartment = existingOrg.department;
      let nextManagerUid = existingOrg.managerUid;
      let nextManagerName: string | null =
        allOrgRows.find((p) => p.uid === existingOrg.managerUid)?.fullName ?? null;

      if (teamProvided || managerProvided) {
        const candidateTeam =
          typeof req.body?.team === 'string'
            ? req.body.team
            : typeof req.body?.department === 'string'
              ? req.body.department
              : existingOrg.department;
        const candidateManagerUid =
          req.body?.isTopOfOrg === true
            ? ''
            : typeof req.body?.managerUid === 'string'
              ? req.body.managerUid
              : existingOrg.managerUid;
        const isTopOfOrg =
          req.body?.isTopOfOrg === true || (managerProvided && candidateManagerUid.trim() === '');

        const validation = validateTeamAndManagerAssignment({
          actorRole: actor.role,
          targetUid: existingOrg.uid,
          targetEmail: existingOrg.email,
          team: candidateTeam,
          managerUid: candidateManagerUid,
          isTopOfOrg,
          orgPeople: allOrgRows,
        });

        if (!validation.ok) {
          res.status(validation.status).json({ error: validation.error, code: validation.code });
          return;
        }
        nextDepartment = validation.normalizedTeam;
        nextManagerUid = validation.normalizedManagerUid;
        nextManagerName = validation.manager?.fullName ?? null;
      }

      const nextJobTitle =
        typeof req.body?.jobTitle === 'string' && req.body.jobTitle.trim()
          ? req.body.jobTitle.trim()
          : existingOrg.jobTitle;
      const nextFullName =
        typeof req.body?.fullName === 'string' && req.body.fullName.trim()
          ? req.body.fullName.trim()
          : existingOrg.fullName;

      const oldManagerName =
        allOrgRows.find((p) => p.uid === existingOrg.managerUid)?.fullName ?? null;
      const now = new Date();

      const { updatedOrg, updatedUser } = await db.transaction(async (tx) => {
        // Reassign direct reports first when deactivating a manager
        if (isDeactivating && reassignment.directReports.length > 0 && reassignment.newManager) {
          for (const report of reassignment.directReports) {
            await tx
              .update(orgDirectory)
              .set({ managerUid: reassignment.newManager.uid, updatedAt: now })
              .where(eq(orgDirectory.uid, report.uid));

            const reportRow = allOrgRows.find((r) => r.uid === report.uid);
            if (reportRow) {
              await tx
                .update(users)
                .set({ managerUid: reassignment.newManager.uid })
                .where(
                  reportRow.userUid
                    ? or(
                        eq(users.uid, reportRow.userUid),
                        sql`lower(trim(${users.email})) = ${normalizeEmail(reportRow.email)}`,
                      )
                    : sql`lower(trim(${users.email})) = ${normalizeEmail(reportRow.email)}`,
                );
            }
          }
        }

        // Team & manager edits NEVER change the person's access role
        const [savedOrg] = await tx
          .update(orgDirectory)
          .set({
            fullName: nextFullName,
            jobTitle: nextJobTitle,
            department: nextDepartment,
            managerUid: nextManagerUid,
            status: nextStatus,
            updatedAt: now,
          })
          .where(eq(orgDirectory.id, existingOrg.id))
          .returning();

        let savedUser: typeof users.$inferSelect | null = null;
        if (linkedUser) {
          const [u] = await tx
            .update(users)
            .set({
              fullName: nextFullName,
              jobTitle: nextJobTitle,
              department: nextDepartment,
              managerUid: nextManagerUid,
              status: isDeactivating
                ? 'deactivated'
                : rawStatus === 'active'
                  ? 'active'
                  : linkedUser.status,
            })
            .where(eq(users.id, linkedUser.id))
            .returning();
          savedUser = u;
        }

        return { updatedOrg: savedOrg, updatedUser: savedUser };
      });

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: isDeactivating ? 'org_directory.deactivated' : 'org_directory.updated',
        resourceType: 'org_directory',
        resourceId: updatedOrg.uid,
        details: {
          email: updatedOrg.email,
          oldValue: {
            fullName: existingOrg.fullName,
            jobTitle: existingOrg.jobTitle,
            department: existingOrg.department,
            managerUid: existingOrg.managerUid,
            managerName: oldManagerName,
            status: existingOrg.status,
          },
          newValue: {
            fullName: updatedOrg.fullName,
            jobTitle: updatedOrg.jobTitle,
            department: updatedOrg.department,
            managerUid: updatedOrg.managerUid,
            managerName: nextManagerName,
            status: updatedOrg.status,
            reassignedDirectReports: reassignment.directReports.map((r) => r.uid),
            reassignedToManagerUid: reassignment.newManager?.uid ?? null,
          },
        },
      });

      const [freshOrgDirectory, freshUsers] = await Promise.all([
        loadVisibleOrgDirectory(),
        db.select().from(users).orderBy(users.fullName),
      ]);

      res.json({
        person: updatedOrg,
        user: updatedUser,
        orgDirectory: freshOrgDirectory,
        users: freshUsers.filter((u) => u.uid !== 'demo-test-admin' || actor.uid === 'demo-test-admin'),
      });
    } catch (error) {
      console.error('Update org directory person failed:', error);
      res.status(500).json({ error: 'Failed to update person.' });
    }
  });

  app.post('/api/app/admin/org-directory/backfill', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_users')) {
        res.status(403).json({ error: 'Only Admins can run the People directory backfill.' });
        return;
      }
      const result = await runActiveUsersDirectoryBackfill();
      const freshOrgDirectory = await loadVisibleOrgDirectory();
      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: 'org_directory.backfill_run',
        resourceType: 'org_directory',
        resourceId: 'backfill',
        details: {
          oldValue: null,
          newValue: result,
        },
      });
      res.json({ ...result, orgDirectory: freshOrgDirectory });
    } catch (error) {
      console.error('Org directory backfill failed:', error);
      res.status(500).json({ error: 'Failed to run directory backfill.' });
    }
  });

  app.post('/api/app/org-directory', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'manage_users')) {
        res.status(403).json({ error: 'Only Admins can add people to the organization directory.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
      const jobTitle = typeof body.jobTitle === 'string' ? body.jobTitle.trim() : '';
      const teamRaw =
        typeof body.team === 'string'
          ? body.team
          : typeof body.department === 'string'
            ? body.department
            : '';
      const email = normalizeEmail(typeof body.email === 'string' ? body.email : '');
      const managerUid = typeof body.managerUid === 'string' ? body.managerUid.trim() : '';
      const isTopOfOrg = body.isTopOfOrg === true || managerUid === '';
      const country = typeof body.country === 'string' && body.country.trim() ? body.country.trim() : 'Global';
      const location = typeof body.location === 'string' && body.location.trim() ? body.location.trim() : '1CloudHub';
      const role = typeof body.role === 'string' && body.role.trim() ? body.role.trim() : 'delivery';
      const verified = Boolean(body.verified);

      if (!fullName || !email || !isValidEmailAddress(email)) {
        res.status(400).json({ error: 'Valid fullName and work email are required.' });
        return;
      }

      if (isExcludedServiceAccount({ fullName, jobTitle })) {
        res.status(400).json({
          error:
            'Entry excluded by org chart policy: service/PAM accounts (titles containing "Access" or dotted codename accounts) cannot be added as people.',
        });
        return;
      }

      const existing = await db.select().from(orgDirectory);
      if (existing.some((r) => normalizeEmail(r.email) === email)) {
        res.status(409).json({
          error: `A directory entry with email "${email}" already exists.`,
        });
        return;
      }

      const assignment = validateTeamAndManagerAssignment({
        actorRole: dbUser.role,
        targetEmail: email,
        team: teamRaw,
        managerUid: isTopOfOrg ? '' : managerUid,
        isTopOfOrg,
        orgPeople: existing,
      });
      if (!assignment.ok) {
        res.status(assignment.status).json({ error: assignment.error, code: assignment.code });
        return;
      }

      const slug = fullName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const uid =
        typeof body.uid === 'string' && body.uid.trim() ? body.uid.trim() : `org-${slug}`;

      const candidate = {
        uid,
        fullName,
        jobTitle,
        department: assignment.normalizedTeam,
        email,
        verified,
        managerUid: assignment.normalizedManagerUid,
        country,
        location,
        role,
        status: 'active',
        userUid: '',
        createdByInvite: false,
        photoUrl: null,
      };

      try {
        validateOrgDirectoryEntries(
          [
            ...existing.map((r) => ({
              uid: r.uid,
              fullName: r.fullName,
              jobTitle: r.jobTitle,
              department: r.department,
              email: r.email,
              verified: r.verified,
              managerUid: r.managerUid,
              country: r.country,
              location: r.location,
              role: r.role,
              status: r.status,
              userUid: r.userUid,
              createdByInvite: r.createdByInvite,
              photoUrl: r.photoUrl,
            })),
            candidate,
          ],
          { throwOnViolation: true, excludeDeactivated: true },
        );
      } catch (validationErr) {
        res.status(400).json({
          error:
            validationErr instanceof Error
              ? validationErr.message
              : 'Invalid organization directory relationship.',
        });
        return;
      }

      const [created] = await db.insert(orgDirectory).values(candidate).returning();
      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'org_directory_added',
        resourceType: 'org_directory',
        resourceId: created.uid,
        details: {
          oldValue: null,
          newValue: {
            fullName: created.fullName,
            department: created.department,
            managerUid: created.managerUid,
            managerName: assignment.manager?.fullName ?? null,
          },
        },
      });
      const freshOrgDirectory = await loadVisibleOrgDirectory();
      res.status(201).json({ person: created, orgDirectory: freshOrgDirectory });
    } catch (error) {
      console.error('Add org directory person failed:', error);
      res.status(500).json({ error: 'Failed to add person to organization directory.' });
    }
  });

  app.get('/api/app/documents', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const allDocs = await db.select().from(documents).orderBy(desc(documents.updatedAt));
      const accessible = allDocs
        .filter((d) => canUserAccessDocument(dbUser, d))
        .map(({ embedding: _emb, content: _content, ...rest }) => ({
          ...rest,
          content: '',
          isOutdated:
            rest.status === 'archived'
              ? false
              : rest.isOutdated || isDocumentOutdated(rest.nextReviewDate, undefined, rest.status),
        }));
      res.json({ documents: accessible });
    } catch (error) {
      console.error('List documents failed:', error);
      res.status(500).json({ error: 'Failed to load documents.' });
    }
  });

  app.get('/api/app/documents/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'You do not have permission to view this document.' });
        return;
      }

      if (doc.storagePath) {
        const resolved = path.resolve(doc.storagePath);
        if (resolved.startsWith(UPLOAD_DIR + path.sep) && !fs.existsSync(resolved)) {
          void rehydrateDocumentBinariesForDocs([doc]);
        }
      }

      await db
        .update(documents)
        .set({ viewCount: sql`${documents.viewCount} + 1` })
        .where(eq(documents.id, docId));

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'document.viewed',
        resourceType: 'document',
        resourceId: String(docId),
        details: { title: doc.title, version: doc.currentVersion },
      });

      const canViewActivity = canViewDocumentActivity(dbUser, doc);

      const [versions, approvals, allDocs, activity, docComments] = await Promise.all([
        db
          .select()
          .from(documentVersions)
          .where(eq(documentVersions.documentId, docId))
          .orderBy(desc(documentVersions.versionNumber)),
        db
          .select()
          .from(approvalActions)
          .where(eq(approvalActions.documentId, docId))
          .orderBy(desc(approvalActions.createdAt)),
        db.select().from(documents),
        canViewActivity
          ? db
              .select()
              .from(auditLogs)
              .where(and(eq(auditLogs.resourceType, 'document'), eq(auditLogs.resourceId, String(docId))))
              .orderBy(desc(auditLogs.createdAt))
              .limit(100)
          : Promise.resolve([]),
        db
          .select()
          .from(documentComments)
          .where(eq(documentComments.documentId, docId))
          .orderBy(documentComments.createdAt),
      ]);

      const related = rankSearchResults(
        allDocs.filter((d) => d.id !== docId),
        dbUser,
        `${doc.title} ${(doc.tags ?? []).join(' ')}`,
        {},
        doc.embedding ?? [],
      )
        .slice(0, 4)
        .map(({ embedding: _emb, ...rest }) => rest);

      const { embedding: _emb, ...cleanDoc } = doc;
      res.json({
        document: {
          ...cleanDoc,
          viewCount: doc.viewCount + 1,
          isOutdated:
            doc.status === 'archived'
              ? false
              : doc.isOutdated || isDocumentOutdated(doc.nextReviewDate, undefined, doc.status),
        },
        versions,
        approvals,
        related,
        activity,
        comments: await enrichCommentsWithAnnotations(docComments),
        canViewActivity,
      });
    } catch (error) {
      console.error('Get document failed:', error);
      res.status(500).json({ error: 'Failed to load document details.' });
    }
  });

  // Document Annotation Metadata Helper (stored in PostgreSQL org_settings JSON bucket — zero destructive DDL)
  interface CommentAnnotationMeta {
    pageNumber?: number | null;
    pageLabel?: string | null;
    quoteText?: string | null;
    resolved?: boolean;
    resolvedByUid?: string | null;
    resolvedByName?: string | null;
    resolvedAt?: string | null;
  }

  const ANNOTATIONS_BUCKET_KEY = 'doc_annotations_meta_v1';

  async function enrichCommentsWithAnnotations<T extends { id: number }>(rows: T[]) {
    if (rows.length === 0) return rows.map((r) => ({ ...r, pageNumber: null, pageLabel: null, quoteText: null, resolved: false, resolvedByUid: null, resolvedByName: null, resolvedAt: null }));
    const metaMap = await readOrgJsonBucket<Record<string, CommentAnnotationMeta>>(
      ANNOTATIONS_BUCKET_KEY,
      {},
    );
    return rows.map((row) => {
      const meta = metaMap[String(row.id)];
      return {
        ...row,
        pageNumber: meta?.pageNumber ?? null,
        pageLabel: meta?.pageLabel ?? null,
        quoteText: meta?.quoteText ?? null,
        resolved: Boolean(meta?.resolved),
        resolvedByUid: meta?.resolvedByUid ?? null,
        resolvedByName: meta?.resolvedByName ?? null,
        resolvedAt: meta?.resolvedAt ?? null,
      };
    });
  }

  // Document Comments & Threaded Discussions with @mentions + Page/Slide Annotations
  app.get('/api/app/documents/:id/comments', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'You do not have permission to view comments on this document.' });
        return;
      }
      const comments = await db
        .select()
        .from(documentComments)
        .where(eq(documentComments.documentId, docId))
        .orderBy(documentComments.createdAt);
      res.json({ comments: await enrichCommentsWithAnnotations(comments) });
    } catch (error) {
      console.error('Get document comments failed:', error);
      res.status(500).json({ error: 'Failed to load document comments.' });
    }
  });

  app.post('/api/app/documents/:id/comments', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'You do not have permission to comment on this document.' });
        return;
      }

      const content = String(req.body.content || '').trim();
      if (!content) {
        res.status(400).json({ error: 'Comment cannot be empty.' });
        return;
      }
      if (content.length > 2500) {
        res.status(400).json({ error: 'Comment is too long (max 2,500 characters).' });
        return;
      }

      const rawParentId = req.body.parentCommentId ? Number(req.body.parentCommentId) : null;
      let parentCommentId: number | null = null;
      if (rawParentId !== null && isPgInt32Id(rawParentId)) {
        const [parentRow] = await db
          .select()
          .from(documentComments)
          .where(and(eq(documentComments.id, rawParentId), eq(documentComments.documentId, docId)))
          .limit(1);
        if (parentRow) {
          parentCommentId = parentRow.id;
        }
      }

      const allUsers = await db.select().from(users);
      const explicitUids = new Set<string>(
        Array.isArray(req.body.mentionedUids)
          ? req.body.mentionedUids.map((u: unknown) => String(u))
          : [],
      );
      const lowerContent = content.toLowerCase();
      const resolvedMentions: Array<{ uid: string; fullName: string; email: string }> = [];
      const seenMentionKeys = new Set<string>();

      for (const u of allUsers) {
        const nameMatch = lowerContent.includes(`@${u.fullName.toLowerCase()}`);
        const emailMatch = u.email && lowerContent.includes(`@${u.email.toLowerCase()}`);
        const dedupeKey = u.fullName.trim().toLowerCase() || u.uid;
        if ((explicitUids.has(u.uid) || nameMatch || emailMatch) && !seenMentionKeys.has(dedupeKey)) {
          seenMentionKeys.add(dedupeKey);
          resolvedMentions.push({ uid: u.uid, fullName: u.fullName, email: u.email });
        }
      }

      const [createdComment] = await db
        .insert(documentComments)
        .values({
          documentId: docId,
          parentCommentId,
          authorUid: dbUser.uid,
          authorName: dbUser.fullName,
          authorRole: dbUser.role,
          content,
          mentions: resolvedMentions,
        })
        .returning();

      // Optional page/slide anchor + quoted excerpt metadata
      const rawPageNum =
        req.body.pageNumber !== undefined && req.body.pageNumber !== null
          ? Number(req.body.pageNumber)
          : null;
      const safePageNumber =
        rawPageNum !== null && Number.isInteger(rawPageNum) && rawPageNum >= 1 && rawPageNum <= 2000
          ? rawPageNum
          : null;
      const safePageLabel =
        typeof req.body.pageLabel === 'string' && req.body.pageLabel.trim()
          ? req.body.pageLabel.trim().slice(0, 48)
          : safePageNumber !== null
          ? `Page ${safePageNumber}`
          : null;
      const safeQuoteText =
        typeof req.body.quoteText === 'string' && req.body.quoteText.trim()
          ? req.body.quoteText.trim().slice(0, 280)
          : null;

      if (safePageNumber !== null || safeQuoteText !== null) {
        const metaMap = await readOrgJsonBucket<Record<string, CommentAnnotationMeta>>(
          ANNOTATIONS_BUCKET_KEY,
          {},
        );
        metaMap[String(createdComment.id)] = {
          pageNumber: safePageNumber,
          pageLabel: safePageLabel,
          quoteText: safeQuoteText,
          resolved: false,
        };
        await writeOrgJsonBucket(ANNOTATIONS_BUCKET_KEY, metaMap);
      }

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'document.comment_added',
        resourceType: 'document',
        resourceId: String(docId),
        details: {
          commentId: createdComment.id,
          parentCommentId,
          mentionCount: resolvedMentions.length,
        },
      });

      // Notify @mentioned users, document owner, and prior commenters on the same document
      const notifiedUids = new Set<string>([dbUser.uid]);
      const createdNotifications: Array<typeof notifications.$inferSelect> = [];
      const userByUid = new Map(allUsers.map((u) => [u.uid, u]));
      const userByName = new Map(allUsers.map((u) => [u.fullName.toLowerCase(), u]));
      const excerpt = content.length > 120 ? `${content.slice(0, 117)}...` : content;

      // 1. Mentioned users
      for (const m of resolvedMentions) {
        if (notifiedUids.has(m.uid)) continue;
        notifiedUids.add(m.uid);
        const n = await createHubNotification({
          recipientUid: m.uid,
          recipientEmail: m.email,
          eventType: 'document_mention',
          title: `${dbUser.fullName} mentioned you on ${doc.title}`,
          message: `"${excerpt}"`,
          documentId: docId,
          targetScreen: 'doc-comments',
        });
        createdNotifications.push(n);
      }

      // 2. Document owner
      const ownerUser =
        (doc.ownerUid ? userByUid.get(doc.ownerUid) : undefined) ||
        (doc.ownerName ? userByName.get(doc.ownerName.toLowerCase()) : undefined);
      if (ownerUser && !notifiedUids.has(ownerUser.uid)) {
        notifiedUids.add(ownerUser.uid);
        const n = await createHubNotification({
          recipientUid: ownerUser.uid,
          recipientEmail: ownerUser.email,
          eventType: 'document_comment',
          title: `New comment on ${doc.title}`,
          message: `${dbUser.fullName} commented on your document: "${excerpt}"`,
          documentId: docId,
          targetScreen: 'doc-comments',
        });
        createdNotifications.push(n);
      }

      // 3. Prior commenters on this document
      const priorComments = await db
        .select({ authorUid: documentComments.authorUid })
        .from(documentComments)
        .where(eq(documentComments.documentId, docId));
      for (const pc of priorComments) {
        if (!pc.authorUid || notifiedUids.has(pc.authorUid)) continue;
        const commenter = userByUid.get(pc.authorUid);
        if (!commenter) continue;
        notifiedUids.add(commenter.uid);
        const n = await createHubNotification({
          recipientUid: commenter.uid,
          recipientEmail: commenter.email,
          eventType: 'document_comment',
          title: `New reply on ${doc.title}`,
          message: `${dbUser.fullName} also commented on "${doc.title}": "${excerpt}"`,
          documentId: docId,
          targetScreen: 'doc-comments',
        });
        createdNotifications.push(n);
      }

      const updatedComments = await db
        .select()
        .from(documentComments)
        .where(eq(documentComments.documentId, docId))
        .orderBy(documentComments.createdAt);

      const enrichedAll = await enrichCommentsWithAnnotations(updatedComments);
      const enrichedCreated =
        enrichedAll.find((c) => c.id === createdComment.id) ?? createdComment;

      res.status(201).json({
        comment: enrichedCreated,
        comments: enrichedAll,
        notificationsCreated: createdNotifications.length,
      });
    } catch (error) {
      console.error('Create document comment failed:', error);
      res.status(500).json({ error: 'Failed to post comment.' });
    }
  });

  app.patch('/api/app/documents/:id/comments/:commentId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      const commentId = Number(req.params.commentId);
      if (!isPgInt32Id(docId) || !isPgInt32Id(commentId)) {
        res.status(404).json({ error: 'Annotation not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'You do not have permission to update annotations on this document.' });
        return;
      }
      const [existing] = await db
        .select()
        .from(documentComments)
        .where(and(eq(documentComments.id, commentId), eq(documentComments.documentId, docId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Annotation not found.' });
        return;
      }
      if (
        dbUser.role !== 'admin' &&
        existing.authorUid !== dbUser.uid &&
        doc.ownerUid !== dbUser.uid
      ) {
        res.status(403).json({
          error: 'Only the comment author, document owner, or an Admin can resolve or reopen this thread.',
        });
        return;
      }
      const resolved = Boolean(req.body.resolved ?? req.body.isResolved);
      const metaMap = await readOrgJsonBucket<Record<string, CommentAnnotationMeta>>(
        ANNOTATIONS_BUCKET_KEY,
        {},
      );
      const prev = metaMap[String(commentId)] ?? {};
      metaMap[String(commentId)] = {
        ...prev,
        resolved,
        resolvedByUid: resolved ? dbUser.uid : null,
        resolvedByName: resolved ? dbUser.fullName : null,
        resolvedAt: resolved ? new Date().toISOString() : null,
      };
      await writeOrgJsonBucket(ANNOTATIONS_BUCKET_KEY, metaMap);

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: resolved ? 'document.annotation_resolved' : 'document.annotation_reopened',
        resourceType: 'document',
        resourceId: String(docId),
        details: { commentId, pageLabel: prev.pageLabel ?? null },
      });

      const updatedComments = await db
        .select()
        .from(documentComments)
        .where(eq(documentComments.documentId, docId))
        .orderBy(documentComments.createdAt);
      const enrichedAll = await enrichCommentsWithAnnotations(updatedComments);
      const enrichedOne = enrichedAll.find((c) => c.id === commentId) ?? existing;

      res.json({ comment: enrichedOne, comments: enrichedAll });
    } catch (error) {
      console.error('Update document annotation failed:', error);
      res.status(500).json({ error: 'Failed to update annotation.' });
    }
  });

  app.delete('/api/app/documents/:id/comments/:commentId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      const commentId = Number(req.params.commentId);
      if (!isPgInt32Id(docId) || !isPgInt32Id(commentId)) {
        res.status(404).json({ error: 'Comment not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [existing] = await db
        .select()
        .from(documentComments)
        .where(and(eq(documentComments.id, commentId), eq(documentComments.documentId, docId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Comment not found.' });
        return;
      }
      if (existing.authorUid !== dbUser.uid && dbUser.role !== 'admin') {
        res.status(403).json({ error: 'Only the comment author or an administrator can delete this comment.' });
        return;
      }
      await db.delete(documentComments).where(eq(documentComments.id, commentId));
      const metaMap = await readOrgJsonBucket<Record<string, CommentAnnotationMeta>>(
        ANNOTATIONS_BUCKET_KEY,
        {},
      );
      if (metaMap[String(commentId)]) {
        delete metaMap[String(commentId)];
        await writeOrgJsonBucket(ANNOTATIONS_BUCKET_KEY, metaMap);
      }
      res.json({ deleted: true, commentId, deletedId: commentId });
    } catch (error) {
      console.error('Delete document comment failed:', error);
      res.status(500).json({ error: 'Failed to delete comment.' });
    }
  });

  app.get('/api/app/documents/:id/activity', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'You do not have permission to view this document.' });
        return;
      }
      if (!canViewDocumentActivity(dbUser, doc)) {
        res.status(403).json({
          error: 'Document activity audit trail is restricted to the document owner and administrators.',
        });
        return;
      }
      const activity = await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.resourceType, 'document'), eq(auditLogs.resourceId, String(docId))))
        .orderBy(desc(auditLogs.createdAt))
        .limit(150);
      res.json({ activity, canViewActivity: true });
    } catch (error) {
      console.error('Load document activity failed:', error);
      res.status(500).json({ error: 'Failed to load document activity log.' });
    }
  });

  app.get('/api/app/documents/:id/download', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }

      await db
        .update(documents)
        .set({ downloadCount: sql`${documents.downloadCount} + 1` })
        .where(eq(documents.id, docId));

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'document.downloaded',
        resourceType: 'document',
        resourceId: String(doc.id),
        details: { title: doc.title, fileName: doc.fileName, version: doc.currentVersion },
      });

      const safeDownloadName = sanitizeFileName(doc.fileName || `${doc.title}.txt`);
      if (doc.storagePath) {
        const resolved = path.resolve(doc.storagePath);
        if (hasNonEmptyDiskFile(resolved)) {
          // Ensure disk-only legacy uploads get backed up into PostgreSQL asynchronously
          void ensureDocumentFileBackedUp(doc, resolved);
          streamDiskFileSafely(
            resolved,
            doc.mimeType || 'application/octet-stream',
            `attachment; filename="${safeDownloadName}"`,
            res,
          );
          return;
        }
      }

      const pgBinary =
        (await loadDocumentBinaryFromDb(doc.id, doc.currentVersion)) ??
        (await loadDocumentBinaryFromDb(doc.id));
      if (pgBinary && pgBinary.buffer.length > 0) {
        rehydrateDiskCacheBestEffort(doc.storagePath, pgBinary.buffer);
        res.setHeader('X-Atlas-Storage-Source', 'postgres');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Type', pgBinary.mimeType || doc.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
        res.send(pgBinary.buffer);
        return;
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
      res.send(doc.content);
    } catch (error) {
      console.error('Download failed:', error);
      res.status(500).json({ error: 'Failed to download document.' });
    }
  });

  app.get('/api/app/documents/:id/versions/:versionId/download', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      const versionId = Number(req.params.versionId);
      if (!isPgInt32Id(docId) || !isPgInt32Id(versionId)) {
        res.status(404).json({ error: 'Document or version not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [[doc], [targetVer]] = await Promise.all([
        db.select().from(documents).where(eq(documents.id, docId)).limit(1),
        db.select().from(documentVersions).where(eq(documentVersions.id, versionId)).limit(1),
      ]);
      if (!doc || !targetVer || targetVer.documentId !== docId) {
        res.status(404).json({ error: 'Version not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }

      await db
        .update(documents)
        .set({ downloadCount: sql`${documents.downloadCount} + 1` })
        .where(eq(documents.id, docId));

      const rawName = targetVer.fileName || doc.fileName || `${targetVer.title || doc.title}-v${targetVer.versionNumber}.txt`;
      const safeName = sanitizeFileName(rawName);

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'document.version_downloaded',
        resourceType: 'document',
        resourceId: String(docId),
        details: {
          title: doc.title,
          version: targetVer.versionNumber,
          fileName: safeName,
        },
      });

      if (targetVer.storagePath) {
        const resolved = path.resolve(targetVer.storagePath);
        if (hasNonEmptyDiskFile(resolved)) {
          streamDiskFileSafely(
            resolved,
            targetVer.mimeType || doc.mimeType || 'application/octet-stream',
            `attachment; filename="${safeName}"`,
            res,
          );
          return;
        }
      }

      if (targetVer.versionNumber === doc.currentVersion && doc.storagePath) {
        const resolved = path.resolve(doc.storagePath);
        if (hasNonEmptyDiskFile(resolved)) {
          streamDiskFileSafely(
            resolved,
            targetVer.mimeType || doc.mimeType || 'application/octet-stream',
            `attachment; filename="${safeName}"`,
            res,
          );
          return;
        }
      }

      const pgVersionBinary =
        (await loadDocumentBinaryFromDb(docId, targetVer.versionNumber)) ??
        (targetVer.versionNumber === doc.currentVersion
          ? await loadDocumentBinaryFromDb(docId)
          : null);
      if (pgVersionBinary && pgVersionBinary.buffer.length > 0) {
        rehydrateDiskCacheBestEffort(targetVer.storagePath, pgVersionBinary.buffer);
        res.setHeader('X-Atlas-Storage-Source', 'postgres');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Type', pgVersionBinary.mimeType || targetVer.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.send(pgVersionBinary.buffer);
        return;
      }

      const textFallbackName = /\.(txt|md|csv|json|log)$/i.test(safeName)
        ? safeName
        : `${safeName.replace(/\.[^.]+$/, '')}-v${targetVer.versionNumber}.txt`;
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${textFallbackName}"`);
      res.send(targetVer.content || `${targetVer.title}\n\n${targetVer.summary}`);
    } catch (error) {
      console.error('Version download failed:', error);
      res.status(500).json({ error: 'Failed to download document version.' });
    }
  });

  const ONLYOFFICE_SERVER_URL = (process.env.ONLYOFFICE_SERVER_URL || '').trim();
  const ONLYOFFICE_JWT_SECRET = (process.env.ONLYOFFICE_JWT_SECRET || '').trim();
  const isOnlyOfficeConfigured = Boolean(ONLYOFFICE_SERVER_URL && ONLYOFFICE_JWT_SECRET);
  if (ONLYOFFICE_SERVER_URL && !ONLYOFFICE_JWT_SECRET) {
    console.warn(
      'OnlyOffice disabled: ONLYOFFICE_SERVER_URL is set without ONLYOFFICE_JWT_SECRET. Configure both to enable OnlyOffice.',
    );
  }

  const handleOnlyOfficeToken = async (req: AuthRequest, res: any) => {
    try {
      if (!isOnlyOfficeConfigured) {
        res.status(503).json({
          configured: false,
          error: 'OnlyOffice Document Server is not configured; using built-in document viewer.',
        });
        return;
      }
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }

      const fileName = doc.fileName || `${doc.title}.docx`;
      const ext = fileName.split('.').pop()?.toLowerCase() || 'docx';
      const fileType = ext === 'ppt' ? 'pptx' : ext === 'xls' ? 'xlsx' : ext === 'doc' ? 'docx' : ext;
      const key = `doc-${doc.id}-v${doc.currentVersion || 1}-${Date.now()}`;

      const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'https';
      const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
      const rawFetchToken = jwt.sign(
        { purpose: 'onlyoffice_fetch', docId: doc.id, uid: dbUser.uid },
        ONLYOFFICE_JWT_SECRET,
        { expiresIn: '5m' },
      );
      const fileUrl = `${protocol}://${host}/api/documents/${doc.id}/raw-file?ooToken=${encodeURIComponent(rawFetchToken)}`;

      const documentConfig = {
        fileType,
        key,
        title: fileName,
        url: fileUrl,
        permissions: {
          edit: false,
          download: true,
          print: true,
        },
      };

      const editorConfig = {
        mode: 'view',
        lang: 'en',
      };

      const payload = {
        document: documentConfig,
        editorConfig,
      };

      const token = jwt.sign(payload, ONLYOFFICE_JWT_SECRET, { expiresIn: '2h' });

      res.json({
        configured: true,
        onlyofficeServerUrl: ONLYOFFICE_SERVER_URL,
        token,
        documentConfig,
        editorConfig,
      });
    } catch (err) {
      console.error('OnlyOffice token generation failed:', err);
      res.status(500).json({ error: 'Failed to generate OnlyOffice token.' });
    }
  };

  const MAX_DB_FILE_BYTES = 25 * 1024 * 1024;

  const persistDocumentBinaryToDb = async (params: {
    documentId: number;
    versionNumber: number;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ ok: boolean; skipped?: boolean; error?: string }> => {
    if (!params.buffer || params.buffer.length === 0) {
      return { ok: false, skipped: true };
    }
    if (params.buffer.length > MAX_DB_FILE_BYTES) {
      return { ok: true, skipped: true };
    }
    try {
      await db
        .delete(documentFiles)
        .where(
          and(
            eq(documentFiles.documentId, params.documentId),
            eq(documentFiles.versionNumber, params.versionNumber),
          ),
        );
      await db.insert(documentFiles).values({
        documentId: params.documentId,
        versionNumber: params.versionNumber,
        fileName: sanitizeFileName(params.fileName || 'document.bin'),
        mimeType: params.mimeType || 'application/octet-stream',
        fileSize: params.buffer.length,
        contentBase64: params.buffer.toString('base64'),
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Failed to persist document binary to PostgreSQL:', err);
      return { ok: false, error: msg };
    }
  };

  const ensureDocumentFileBackedUp = async (
    doc: Pick<typeof documents.$inferSelect, 'id' | 'currentVersion' | 'fileName' | 'mimeType'>,
    resolvedDiskPath: string,
  ) => {
    try {
      if (!isPgInt32Id(doc.id)) return;
      const targetVersion = doc.currentVersion || 1;
      const existing = await loadDocumentBinaryFromDb(doc.id, targetVersion);
      if (existing) return;
      const buf = fs.readFileSync(resolvedDiskPath);
      if (!buf.length || buf.length > MAX_DB_FILE_BYTES) return;
      await persistDocumentBinaryToDb({
        documentId: doc.id,
        versionNumber: targetVersion,
        fileName: doc.fileName || path.basename(resolvedDiskPath),
        mimeType: doc.mimeType || 'application/octet-stream',
        buffer: buf,
      });
    } catch (err) {
      console.warn('Async backup of disk upload to PostgreSQL failed:', doc.id, err);
    }
  };

  const inFlightRehydrations = new Set<string>();
  let startupSyncPromise: Promise<void> | null = null;

  const rehydrateDocumentBinariesForDocs = async (
    docsList: Array<{
      id: number;
      currentVersion?: number | null;
      storagePath?: string | null;
    }>,
  ) => {
    try {
      const missingOnDisk = docsList.filter((doc) => {
        if (!isPgInt32Id(doc.id) || !doc.storagePath) return false;
        const resolved = path.resolve(doc.storagePath);
        if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return false;
        if (fs.existsSync(resolved)) return false;
        const key = `doc:${doc.id}:${doc.currentVersion || 1}`;
        return !inFlightRehydrations.has(key);
      });
      if (missingOnDisk.length === 0) return;

      const docIds = Array.from(new Set(missingOnDisk.map((d) => d.id)));
      const pgMeta = await db
        .select({
          documentId: documentFiles.documentId,
          versionNumber: documentFiles.versionNumber,
        })
        .from(documentFiles)
        .where(inArray(documentFiles.documentId, docIds));

      const availableDocIds = new Set(pgMeta.map((m) => m.documentId));
      const targets = missingOnDisk.filter((d) => availableDocIds.has(d.id));
      if (targets.length === 0) return;

      for (const doc of targets) {
        const targetVersion = doc.currentVersion || 1;
        const key = `doc:${doc.id}:${targetVersion}`;
        if (inFlightRehydrations.has(key)) continue;
        inFlightRehydrations.add(key);
        try {
          const pgBin =
            (await loadDocumentBinaryFromDb(doc.id, targetVersion)) ??
            (await loadDocumentBinaryFromDb(doc.id));
          if (pgBin?.buffer) {
            rehydrateDiskCacheBestEffort(doc.storagePath, pgBin.buffer);
          }
        } catch (err) {
          console.warn('Rehydration of document binary failed:', doc.id, err);
        } finally {
          inFlightRehydrations.delete(key);
        }
      }
    } catch (err) {
      console.warn('Background document binary rehydration skipped:', err);
    }
  };

  const rehydrateDocumentBinariesForUser = async (
    dbUser: typeof users.$inferSelect,
  ) => {
    try {
      const docsWithPath = await db
        .select()
        .from(documents)
        .where(isNotNull(documents.storagePath));
      const accessible = docsWithPath.filter((d) => canUserAccessDocument(dbUser, d));
      await rehydrateDocumentBinariesForDocs(accessible);
    } catch (err) {
      console.warn('Session-restore binary rehydration skipped:', err);
    }
  };

  const syncDocumentBinariesWithPostgres = async () => {
    if (startupSyncPromise) return startupSyncPromise;
    startupSyncPromise = (async () => {
      try {
        const [docsWithPath, versWithPath, existingFileRows] = await Promise.all([
          db
            .select({
              id: documents.id,
              currentVersion: documents.currentVersion,
              fileName: documents.fileName,
              mimeType: documents.mimeType,
              storagePath: documents.storagePath,
            })
            .from(documents)
            .where(isNotNull(documents.storagePath)),
          db
            .select({
              id: documentVersions.id,
              documentId: documentVersions.documentId,
              versionNumber: documentVersions.versionNumber,
              fileName: documentVersions.fileName,
              mimeType: documentVersions.mimeType,
              storagePath: documentVersions.storagePath,
            })
            .from(documentVersions)
            .where(isNotNull(documentVersions.storagePath)),
          db
            .select({
              documentId: documentFiles.documentId,
              versionNumber: documentFiles.versionNumber,
            })
            .from(documentFiles),
        ]);

        const dbVersionSet = new Set(
          existingFileRows.map((r) => `${r.documentId}@${r.versionNumber}`),
        );
        const docLatestDbVersion = new Map<number, number>();
        for (const r of existingFileRows) {
          const prev = docLatestDbVersion.get(r.documentId) ?? 0;
          if (r.versionNumber > prev) docLatestDbVersion.set(r.documentId, r.versionNumber);
        }

        let backedUpCount = 0;
        let canonicalSyncedCount = 0;
        let rehydratedCount = 0;

        // Step A (Disk -> DB): persist any disk files missing from document_files at exact version
        for (const doc of docsWithPath) {
          if (!doc.storagePath) continue;
          const targetVer = doc.currentVersion || 1;
          const key = `${doc.id}@${targetVer}`;
          if (dbVersionSet.has(key)) continue;
          const resolved = path.resolve(doc.storagePath);
          if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) continue;
          let fileSize = 0;
          try {
            fileSize = fs.statSync(resolved).size;
          } catch {
            continue;
          }
          if (!fileSize || fileSize > MAX_DB_FILE_BYTES) continue;
          const buf = fs.readFileSync(resolved);
          if (!buf.length || buf.length > MAX_DB_FILE_BYTES) continue;
          const saved = await persistDocumentBinaryToDb({
            documentId: doc.id,
            versionNumber: targetVer,
            fileName: doc.fileName || path.basename(resolved),
            mimeType: doc.mimeType || 'application/octet-stream',
            buffer: buf,
          });
          if (saved.ok && !saved.skipped) {
            dbVersionSet.add(key);
            const prev = docLatestDbVersion.get(doc.id) ?? 0;
            if (targetVer > prev) docLatestDbVersion.set(doc.id, targetVer);
            backedUpCount += 1;
          }
        }

        for (const ver of versWithPath) {
          if (!ver.storagePath) continue;
          const key = `${ver.documentId}@${ver.versionNumber}`;
          if (dbVersionSet.has(key)) continue;
          const resolved = path.resolve(ver.storagePath);
          if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) continue;
          let fileSize = 0;
          try {
            fileSize = fs.statSync(resolved).size;
          } catch {
            continue;
          }
          if (!fileSize || fileSize > MAX_DB_FILE_BYTES) continue;
          const buf = fs.readFileSync(resolved);
          if (!buf.length || buf.length > MAX_DB_FILE_BYTES) continue;
          const saved = await persistDocumentBinaryToDb({
            documentId: ver.documentId,
            versionNumber: ver.versionNumber,
            fileName: ver.fileName || path.basename(resolved),
            mimeType: ver.mimeType || 'application/octet-stream',
            buffer: buf,
          });
          if (saved.ok && !saved.skipped) {
            dbVersionSet.add(key);
            const prev = docLatestDbVersion.get(ver.documentId) ?? 0;
            if (ver.versionNumber > prev) docLatestDbVersion.set(ver.documentId, ver.versionNumber);
            backedUpCount += 1;
          }
        }

        // Step B (Canonical DB version sync): if doc has a DB binary row (e.g. v1) but not at currentVersion (e.g. v3),
        // promote the latest available DB binary row to currentVersion
        for (const doc of docsWithPath) {
          if (!doc.storagePath) continue;
          const targetVer = doc.currentVersion || 1;
          const key = `${doc.id}@${targetVer}`;
          if (dbVersionSet.has(key) || !docLatestDbVersion.has(doc.id)) continue;
          const latestBin = await loadDocumentBinaryFromDb(doc.id);
          if (!latestBin?.buffer || latestBin.buffer.length > MAX_DB_FILE_BYTES) continue;
          const saved = await persistDocumentBinaryToDb({
            documentId: doc.id,
            versionNumber: targetVer,
            fileName: doc.fileName || latestBin.fileName,
            mimeType: doc.mimeType || latestBin.mimeType,
            buffer: latestBin.buffer,
          });
          if (saved.ok && !saved.skipped) {
            dbVersionSet.add(key);
            const prev = docLatestDbVersion.get(doc.id) ?? 0;
            if (targetVer > prev) docLatestDbVersion.set(doc.id, targetVer);
            canonicalSyncedCount += 1;
          }
        }

        // Step C (DB -> Disk): rehydrate missing uploads/ files from PostgreSQL
        for (const doc of docsWithPath) {
          if (!doc.storagePath || !docLatestDbVersion.has(doc.id)) continue;
          const resolved = path.resolve(doc.storagePath);
          if (!resolved.startsWith(UPLOAD_DIR + path.sep) || fs.existsSync(resolved)) continue;
          const targetVer = doc.currentVersion || 1;
          const pgBin =
            (await loadDocumentBinaryFromDb(doc.id, targetVer)) ??
            (await loadDocumentBinaryFromDb(doc.id));
          if (!pgBin?.buffer) continue;
          rehydrateDiskCacheBestEffort(doc.storagePath, pgBin.buffer);
          if (fs.existsSync(resolved)) rehydratedCount += 1;
        }

        for (const ver of versWithPath) {
          if (!ver.storagePath) continue;
          const key = `${ver.documentId}@${ver.versionNumber}`;
          if (!dbVersionSet.has(key)) continue;
          const resolved = path.resolve(ver.storagePath);
          if (!resolved.startsWith(UPLOAD_DIR + path.sep) || fs.existsSync(resolved)) continue;
          const pgBin = await loadDocumentBinaryFromDb(ver.documentId, ver.versionNumber);
          if (!pgBin?.buffer) continue;
          rehydrateDiskCacheBestEffort(ver.storagePath, pgBin.buffer);
          if (fs.existsSync(resolved)) rehydratedCount += 1;
        }

        if (backedUpCount > 0 || canonicalSyncedCount > 0 || rehydratedCount > 0) {
          console.log(
            `PostgreSQL document_files sync complete: ${backedUpCount} backed up from disk, ${canonicalSyncedCount} promoted to currentVersion, ${rehydratedCount} rehydrated to disk.`,
          );
        }

        // Step D (PDF placeholder text backfill): ensure any uploaded PDFs whose content was a placeholder
        // get full deterministic text extracted and indexed immediately
        try {
          const pdfCandidates = await db
            .select({
              id: documents.id,
              title: documents.title,
              fileName: documents.fileName,
              mimeType: documents.mimeType,
              currentVersion: documents.currentVersion,
              storagePath: documents.storagePath,
              content: documents.content,
              summary: documents.summary,
            })
            .from(documents)
            .where(
              or(
                ilike(documents.fileName, '%.pdf'),
                eq(documents.mimeType, 'application/pdf'),
              ),
            );

          let pdfBackfilled = 0;
          for (const pdfDocRow of pdfCandidates) {
            if (!isPlaceholderExtractedContent(pdfDocRow.content)) continue;
            let pdfBuf: Buffer | null = null;
            if (pdfDocRow.storagePath) {
              const resolved = path.resolve(pdfDocRow.storagePath);
              if (hasNonEmptyDiskFile(resolved)) {
                pdfBuf = fs.readFileSync(resolved);
              }
            }
            if (!pdfBuf) {
              const pgBin =
                (await loadDocumentBinaryFromDb(pdfDocRow.id, pdfDocRow.currentVersion)) ??
                (await loadDocumentBinaryFromDb(pdfDocRow.id));
              if (pgBin?.buffer?.length) pdfBuf = pgBin.buffer;
            }
            if (!pdfBuf || pdfBuf.length === 0) continue;

            const extracted = await extractPdfFullTextServer(pdfBuf).catch(() => null);
            const cleanText = (extracted?.text || '').trim();
            if (!cleanText || isPlaceholderExtractedContent(cleanText)) continue;

            const nextSummary =
              pdfDocRow.summary && !isPlaceholderExtractedContent(pdfDocRow.summary)
                ? pdfDocRow.summary
                : cleanText.replace(/\s+/g, ' ').slice(0, 220);
            const nextEmbedding = await generateEmbedding(
              `${pdfDocRow.title}\n${nextSummary}\n${cleanText.slice(0, 4000)}`,
              3500,
            ).catch(() => null);

            await db
              .update(documents)
              .set({
                content: cleanText,
                summary: nextSummary,
                ...(nextEmbedding ? { embedding: nextEmbedding } : {}),
                updatedAt: new Date(),
              })
              .where(eq(documents.id, pdfDocRow.id));
            pdfBackfilled += 1;
          }
          if (pdfBackfilled > 0) {
            invalidateDocumentCache();
            console.log(`Backfilled full extracted text for ${pdfBackfilled} PDF document(s).`);
          }
        } catch (pdfBackfillErr) {
          console.warn('Startup PDF text backfill skipped:', pdfBackfillErr);
        }
      } catch (err) {
        console.warn('Startup bidirectional document_files sync skipped:', err);
      } finally {
        startupSyncPromise = null;
      }
    })();
    return startupSyncPromise;
  };

  const loadDocumentBinaryFromDb = async (
    documentId: number,
    versionNumber?: number,
  ): Promise<{ buffer: Buffer; fileName: string; mimeType: string; fileSize: number } | null> => {
    if (!isPgInt32Id(documentId)) return null;
    try {
      let row: typeof documentFiles.$inferSelect | undefined;
      if (typeof versionNumber === 'number' && Number.isInteger(versionNumber) && versionNumber > 0) {
        const [exact] = await db
          .select()
          .from(documentFiles)
          .where(
            and(
              eq(documentFiles.documentId, documentId),
              eq(documentFiles.versionNumber, versionNumber),
            ),
          )
          .orderBy(desc(documentFiles.id))
          .limit(1);
        row = exact;
      }
      if (!row && versionNumber === undefined) {
        const [latest] = await db
          .select()
          .from(documentFiles)
          .where(eq(documentFiles.documentId, documentId))
          .orderBy(desc(documentFiles.versionNumber), desc(documentFiles.id))
          .limit(1);
        row = latest;
      }
      if (!row || !row.contentBase64) return null;
      const buffer = Buffer.from(row.contentBase64, 'base64');
      return {
        buffer,
        fileName: row.fileName,
        mimeType: row.mimeType,
        fileSize: row.fileSize || buffer.length,
      };
    } catch (err) {
      console.warn('Failed to load document binary from PostgreSQL:', err);
      return null;
    }
  };

  const rehydrateDiskCacheBestEffort = (storagePath: string | null | undefined, buffer: Buffer) => {
    if (!storagePath || !buffer.length) return;
    try {
      const resolved = path.resolve(storagePath);
      if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return;
      if (!fs.existsSync(UPLOAD_DIR)) {
        fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      }
      if (!fs.existsSync(resolved)) {
        fs.writeFileSync(resolved, buffer);
      }
    } catch {
      // Best-effort cache rehydration; ignore read-only disk errors
    }
  };

  const ensureStarterDealKits = async (allDocsInput?: Array<typeof documents.$inferSelect>) => {
    const existing = await db.select({ id: dealKits.id }).from(dealKits).limit(1);
    if (existing.length > 0) return;

    const docsList =
      allDocsInput ?? (await db.select().from(documents).orderBy(desc(documents.updatedAt)));
    const activeDocs = docsList.filter((d) => d.status !== 'archived' && d.accessLevel === 'public');

    const pickIds = (matcher: (d: typeof documents.$inferSelect) => boolean, fallbackOffset: number) => {
      const matched = activeDocs.filter(matcher).slice(0, 4).map((d) => d.id);
      if (matched.length >= 2) return matched;
      const fallback = activeDocs.slice(fallbackOffset, fallbackOffset + 3).map((d) => d.id);
      return Array.from(new Set([...matched, ...fallback])).slice(0, 4);
    };

    const starterKits = [
      {
        name: 'APAC Enterprise Discovery Kit',
        description: 'Core company overview, pitch deck, and AWS transformation credentials for first client meetings.',
        stage: 'Discovery',
        audience: 'Sales',
        documentIds: pickIds(
          (d) =>
            d.docType === 'pitch_deck' ||
            /pitch|overview|company|profile|aws|transformation/i.test(`${d.title} ${d.fileName}`),
          0,
        ),
        creatorUid: 'system',
        creatorName: '1CH ATLAS Enablement',
        isShared: true,
      },
      {
        name: 'Security & Compliance Trust Pack',
        description: 'Architecture security briefs, governance standards, and proven enterprise case studies.',
        stage: 'Technical Validation',
        audience: 'Presales',
        documentIds: pickIds(
          (d) =>
            d.docType === 'case_study' ||
            /security|compliance|bank|architecture|governance|migration/i.test(`${d.title} ${d.fileName}`),
          3,
        ),
        creatorUid: 'system',
        creatorName: '1CH ATLAS Enablement',
        isShared: true,
      },
      {
        name: 'Commercial Proposal & NDA Kit',
        description: 'Approved commercial quotation templates, mutual NDAs, and SOW guidelines ready for deal closing.',
        stage: 'Proposal & Commercial',
        audience: 'Sales',
        documentIds: pickIds(
          (d) =>
            /nda|quotation|pricing|commercial|proposal|sow|agreement/i.test(`${d.title} ${d.fileName}`),
          6,
        ),
        creatorUid: 'system',
        creatorName: '1CH ATLAS Enablement',
        isShared: true,
      },
    ];

    for (const kit of starterKits) {
      await db.insert(dealKits).values(kit);
    }
  };

  const loadVisibleDealKits = async (
    dbUser: typeof users.$inferSelect,
    allDocsInput?: Array<typeof documents.$inferSelect>,
  ) => {
    await ensureStarterDealKits(allDocsInput);
    const [kits, docsList] = await Promise.all([
      db.select().from(dealKits).orderBy(desc(dealKits.isShared), desc(dealKits.updatedAt)),
      allDocsInput ? Promise.resolve(allDocsInput) : db.select().from(documents),
    ]);
    const accessibleIds = new Set(
      docsList.filter((d) => canUserAccessDocument(dbUser, d)).map((d) => d.id),
    );
    return kits
      .filter((k) => k.isShared || k.creatorUid === dbUser.uid || dbUser.role === 'admin')
      .map((k) => ({
        ...k,
        documentIds: (Array.isArray(k.documentIds) ? k.documentIds : []).filter((id) =>
          accessibleIds.has(Number(id)),
        ),
      }));
  };

  const handleRawFile = async (req: AuthRequest, res: any) => {
    try {
      const docId = Number(req.params.id);
      if (!Number.isInteger(docId) || docId <= 0) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      let doc: any = null;
      if (isPgInt32Id(docId)) {
        const [found] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
        doc = found;
      }
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (doc && doc.storagePath) {
        const resolved = path.resolve(doc.storagePath);
        if (hasNonEmptyDiskFile(resolved)) {
          void ensureDocumentFileBackedUp(doc, resolved);
          const safeName = sanitizeFileName(doc.fileName || `${doc.title}.bin`);
          streamDiskFileSafely(
            resolved,
            doc.mimeType || 'application/octet-stream',
            `inline; filename="${safeName}"`,
            res,
          );
          return;
        }
      }

      // Check PostgreSQL durable binary storage (survives container restarts & deploys)
      if (doc && isPgInt32Id(doc.id)) {
        const pgBinary =
          (await loadDocumentBinaryFromDb(doc.id, doc.currentVersion)) ??
          (await loadDocumentBinaryFromDb(doc.id));
        if (pgBinary && pgBinary.buffer.length > 0) {
          rehydrateDiskCacheBestEffort(doc.storagePath, pgBinary.buffer);
          const safeName = sanitizeFileName(doc.fileName || pgBinary.fileName || `${doc.title}.bin`);
          res.setHeader('X-Atlas-Storage-Source', 'postgres');
          res.setHeader('Content-Type', doc.mimeType || pgBinary.mimeType || 'application/octet-stream');
          res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
          res.send(pgBinary.buffer);
          return;
        }
      }

      // Check uploads directory for files matching exact docId prefix
      const idStr = String(docId);
      if (fs.existsSync(UPLOAD_DIR)) {
        const files = fs.readdirSync(UPLOAD_DIR);
        const matched = files.find((f) => f.startsWith(`${idStr}-`));
        if (matched) {
          const fullPath = path.resolve(UPLOAD_DIR, matched);
          if (hasNonEmptyDiskFile(fullPath)) {
            void ensureDocumentFileBackedUp(doc, fullPath);
            const ext = matched.split('.').pop()?.toLowerCase() || '';
            let mime = 'application/octet-stream';
            if (ext === 'pptx') mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
            else if (ext === 'docx') mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
            else if (ext === 'xlsx') mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            else if (ext === 'pdf') mime = 'application/pdf';
            streamDiskFileSafely(
              fullPath,
              mime,
              `inline; filename="${sanitizeFileName(matched)}"`,
              res,
            );
            return;
          }
        }
      }

      // If this document was a real user upload (storagePath was recorded) whose file is no longer on disk or in DB,
      // do NOT silently substitute an unrelated sample file — return its indexed text with an explicit header.
      if (doc && doc.storagePath) {
        res.setHeader('X-Atlas-Text-Fallback', '1');
        res.setHeader('X-Atlas-Original-File-Missing', '1');
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.send(
          doc.content ||
            doc.summary ||
            'Original uploaded file is no longer available on the server disk — please re-upload a new version to restore the binary file.',
        );
        return;
      }

      // Fallback for seeded workspace assets (storagePath === null): serve matching sample document
      let sampleFile = '1CH-Master-Company-Pitch-Deck-v4.pptx';
      let mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      const title = doc?.title || '';
      const mimeType = doc?.mimeType || '';
      const fName = doc?.fileName || '';
      const extHint = fName.split('.').pop()?.toLowerCase() || '';

      if (
        extHint === 'xlsx' ||
        extHint === 'xls' ||
        extHint === 'csv' ||
        mimeType.includes('sheet') ||
        mimeType.includes('excel') ||
        doc?.docType === 'spreadsheet' ||
        /quotation|rate card|margin calculator|benchmarks/i.test(title + fName)
      ) {
        sampleFile = '1CH-Commercial-Quotation-Template-v2.xlsx';
        mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      } else if (
        extHint === 'docx' ||
        extHint === 'doc' ||
        mimeType.includes('word') ||
        mimeType.includes('wordprocessingml') ||
        /\.(docx?|rtf)$/i.test(fName) ||
        /\b(nda|agreement|msa|sow|guidelines|mandate|agenda)\b/i.test(title)
      ) {
        sampleFile = '1CH-Standard-Mutual-NDA-2026-v3.docx';
        mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      } else if (
        extHint === 'pdf' ||
        mimeType.includes('pdf') ||
        doc?.docType === 'case_study' ||
        /case study|security brief/i.test(title + fName)
      ) {
        sampleFile = '1CH-CS-ASEAN-Bank-Migration-v2.pdf';
        mime = 'application/pdf';
      } else if (/gen[\s-]?ai|transformation|aws|bedrock|rag|accelerator/i.test(title + fName)) {
        sampleFile = 'Gen-AI-Led-Transformation-on-AWS.pptx';
        mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      }

      const samplePath = path.resolve(process.cwd(), 'public/assets/sample-docs', sampleFile);
      if (fs.existsSync(samplePath)) {
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', `inline; filename="${sampleFile}"`);
        const stream = fs.createReadStream(samplePath);
        stream.on('error', (err) => {
          console.error('Sample stream error:', samplePath, err);
          if (!res.headersSent) res.status(500).json({ error: 'Failed to read sample asset.' });
        });
        stream.pipe(res);
        return;
      }

      if (doc && doc.content) {
        res.setHeader('Content-Type', doc.mimeType || 'text/plain; charset=utf-8');
        res.send(doc.content);
        return;
      }

      res.status(404).json({ error: 'Original file not available on server — please re-upload.' });
    } catch (err) {
      console.error('Raw file serve failed:', err);
      res.status(500).json({ error: 'Failed to serve raw file.' });
    }
  };

  const handleVersionRawFile = async (req: AuthRequest, res: any) => {
    try {
      const docId = Number(req.params.id);
      const versionId = Number(req.params.versionId);
      if (!isPgInt32Id(docId) || !isPgInt32Id(versionId)) {
        res.status(404).json({ error: 'Version not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [[doc], [targetVer]] = await Promise.all([
        db.select().from(documents).where(eq(documents.id, docId)).limit(1),
        db.select().from(documentVersions).where(eq(documentVersions.id, versionId)).limit(1),
      ]);
      if (!doc || !targetVer || targetVer.documentId !== docId) {
        res.status(404).json({ error: 'Version not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, doc)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const safeName = sanitizeFileName(targetVer.fileName || doc.fileName || `${doc.title}.bin`);
      if (targetVer.storagePath) {
        const resolved = path.resolve(targetVer.storagePath);
        if (hasNonEmptyDiskFile(resolved)) {
          streamDiskFileSafely(
            resolved,
            targetVer.mimeType || doc.mimeType || 'application/octet-stream',
            `inline; filename="${safeName}"`,
            res,
          );
          return;
        }
      }

      const pgVerBinary =
        (await loadDocumentBinaryFromDb(docId, targetVer.versionNumber)) ??
        (targetVer.versionNumber === doc.currentVersion
          ? await loadDocumentBinaryFromDb(docId)
          : null);
      if (pgVerBinary && pgVerBinary.buffer.length > 0) {
        rehydrateDiskCacheBestEffort(targetVer.storagePath, pgVerBinary.buffer);
        res.setHeader('X-Atlas-Storage-Source', 'postgres');
        res.setHeader('Content-Type', targetVer.mimeType || pgVerBinary.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
        res.send(pgVerBinary.buffer);
        return;
      }

      if (targetVer.versionNumber === doc.currentVersion) {
        return handleRawFile(req, res);
      }

      res.setHeader('X-Atlas-Text-Fallback', '1');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(targetVer.content || `${targetVer.title}\n\n${targetVer.summary}`);
    } catch (err) {
      console.error('Version raw file serve failed:', err);
      res.status(500).json({ error: 'Failed to serve version file.' });
    }
  };

  const requireAuthOrOnlyOffice = (
    req: AuthRequest,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    const rawOo = typeof req.query.ooToken === 'string' ? req.query.ooToken.trim() : '';
    if (isOnlyOfficeConfigured && rawOo) {
      try {
        const claims = jwt.verify(rawOo, ONLYOFFICE_JWT_SECRET) as {
          purpose?: string;
          docId?: number;
          uid?: string;
        };
        if (
          claims?.purpose === 'onlyoffice_fetch' &&
          Number(claims.docId) === Number(req.params.id) &&
          typeof claims.uid === 'string'
        ) {
          req.user = { uid: claims.uid, email: '' };
          next();
          return;
        }
      } catch {
        // Fall through to standard requireAuth
      }
    }
    return requireAuth(req, res, next);
  };

  app.get('/api/documents/:id/onlyoffice-token', requireAuth, handleOnlyOfficeToken);
  app.get('/api/app/documents/:id/onlyoffice-token', requireAuth, handleOnlyOfficeToken);

  app.get('/api/documents/:id/raw-file', requireAuthOrOnlyOffice, handleRawFile);
  app.get('/api/app/documents/:id/raw-file', requireAuthOrOnlyOffice, handleRawFile);
  app.get('/api/documents/:id/versions/:versionId/raw-file', requireAuth, handleVersionRawFile);
  app.get('/api/app/documents/:id/versions/:versionId/raw-file', requireAuth, handleVersionRawFile);

  // =========================================================================
  // DECK ASSEMBLY (SALES / PRESALES VERBATIM COMPILER — ZERO AI GENERATION)
  // =========================================================================
  const ASSEMBLED_DECK_TTL_MS = 60 * 60 * 1000; // 1 hour L1 cache
  const ASSEMBLED_DECK_MAX_ENTRIES = 30;
  const ASSEMBLED_DECK_DB_MAX_PER_OWNER = 20;
  const ASSEMBLED_DECK_DB_MAX_TOTAL = 30;
  const assembledDecksCache = new Map<
    string,
    {
      ownerUid: string;
      fileName: string;
      buffer: Buffer;
      createdAt: number;
    }
  >();

  const pruneAssembledDecksCache = () => {
    const now = Date.now();
    for (const [key, entry] of assembledDecksCache.entries()) {
      if (now - entry.createdAt > ASSEMBLED_DECK_TTL_MS) {
        assembledDecksCache.delete(key);
      }
    }
    while (assembledDecksCache.size > ASSEMBLED_DECK_MAX_ENTRIES) {
      const oldestKey = assembledDecksCache.keys().next().value;
      if (!oldestKey) break;
      assembledDecksCache.delete(oldestKey);
    }
  };

  const persistAssembledDeckToDb = async (params: {
    id: string;
    ownerUid: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ ok: boolean; skipped?: boolean; error?: string }> => {
    if (!params.buffer || params.buffer.length === 0) {
      return { ok: false, skipped: true };
    }
    if (params.buffer.length > MAX_DB_FILE_BYTES) {
      return { ok: true, skipped: true };
    }
    try {
      await db.delete(assembledDecks).where(eq(assembledDecks.id, params.id));
      await db.insert(assembledDecks).values({
        id: params.id,
        ownerUid: params.ownerUid,
        fileName: sanitizeFileName(params.fileName || 'Assembled-Deck.pptx'),
        mimeType:
          params.mimeType ||
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        fileSize: params.buffer.length,
        contentBase64: params.buffer.toString('base64'),
      });

      // Prune oldest rows beyond per-owner and global caps so DB storage stays bounded
      const [ownerRows, allRows] = await Promise.all([
        db
          .select({ id: assembledDecks.id })
          .from(assembledDecks)
          .where(eq(assembledDecks.ownerUid, params.ownerUid))
          .orderBy(desc(assembledDecks.createdAt)),
        db
          .select({ id: assembledDecks.id })
          .from(assembledDecks)
          .orderBy(desc(assembledDecks.createdAt)),
      ]);
      const toDelete = new Set<string>();
      for (const row of ownerRows.slice(ASSEMBLED_DECK_DB_MAX_PER_OWNER)) {
        toDelete.add(row.id);
      }
      for (const row of allRows.slice(ASSEMBLED_DECK_DB_MAX_TOTAL)) {
        toDelete.add(row.id);
      }
      if (toDelete.size > 0) {
        await db.delete(assembledDecks).where(inArray(assembledDecks.id, Array.from(toDelete)));
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Failed to persist assembled deck to PostgreSQL:', err);
      return { ok: false, error: msg };
    }
  };

  const loadAssembledDeckFromDb = async (
    assemblyId: string,
  ): Promise<{
    ownerUid: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
    createdAt: number;
  } | null> => {
    try {
      const [row] = await db
        .select()
        .from(assembledDecks)
        .where(eq(assembledDecks.id, assemblyId))
        .limit(1);
      if (!row || !row.contentBase64) return null;
      const buffer = Buffer.from(row.contentBase64, 'base64');
      if (!buffer.length) return null;
      return {
        ownerUid: row.ownerUid,
        fileName: row.fileName,
        mimeType: row.mimeType,
        buffer,
        createdAt: row.createdAt ? new Date(row.createdAt).getTime() : Date.now(),
      };
    } catch (err) {
      console.warn('Failed to load assembled deck from PostgreSQL:', err);
      return null;
    }
  };

  /**
   * Resolves the real `.pptx` binary for a governed document if it owns an actual `.pptx` file
   * (either uploaded to PostgreSQL/disk, or one of the distinct seeded sample `.pptx` decks).
   */
  const resolveOwnedPptxBuffer = async (
    doc: typeof documents.$inferSelect,
  ): Promise<Buffer | null> => {
    const fnLower = (doc.fileName || '').toLowerCase();
    const mimeLower = (doc.mimeType || '').toLowerCase();
    const isPptx =
      fnLower.endsWith('.pptx') ||
      mimeLower.includes('presentationml.presentation') ||
      mimeLower.includes('powerpoint');
    if (!isPptx) return null;

    // 1. Real uploaded binary on confined UPLOAD_DIR disk
    if (doc.storagePath) {
      const resolved = path.resolve(doc.storagePath);
      if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
        void ensureDocumentFileBackedUp(doc, resolved);
        return fs.readFileSync(resolved);
      }
    }

    // 2. Durable PostgreSQL binary (`document_files`)
    if (isPgInt32Id(doc.id)) {
      const pgBin =
        (await loadDocumentBinaryFromDb(doc.id, doc.currentVersion)) ??
        (await loadDocumentBinaryFromDb(doc.id));
      if (pgBin?.buffer) {
        rehydrateDiskCacheBestEffort(doc.storagePath, pgBin.buffer);
        return pgBin.buffer;
      }
    }

    // 3. Confined UPLOAD_DIR prefix fallback (`${doc.id}-*`)
    if (isPgInt32Id(doc.id) && fs.existsSync(UPLOAD_DIR)) {
      const prefix = `${doc.id}-`;
      const matched = fs.readdirSync(UPLOAD_DIR).find((f) => f.startsWith(prefix) && f.toLowerCase().endsWith('.pptx'));
      if (matched) {
        const fullPath = path.resolve(UPLOAD_DIR, matched);
        if (fullPath.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(fullPath)) {
          void ensureDocumentFileBackedUp(doc, fullPath);
          return fs.readFileSync(fullPath);
        }
      }
    }

    // 3. Seeded sample `.pptx` binaries (1-to-1 mapped so slides never duplicate across unrelated seeded docs)
    if (!doc.storagePath) {
      let sampleFile: string | null = null;
      if (
        doc.assetKey === '1ch-master-company-deck' ||
        fnLower === '1ch-master-company-pitch-deck-v4.pptx'
      ) {
        sampleFile = '1CH-Master-Company-Pitch-Deck-v4.pptx';
      } else if (
        fnLower === 'gen-ai-led-transformation-on-aws.pptx' ||
        doc.assetKey === '1ch-solution-aiml'
      ) {
        sampleFile = 'Gen-AI-Led-Transformation-on-AWS.pptx';
      }
      if (sampleFile) {
        const samplePath = path.resolve(process.cwd(), 'public/assets/sample-docs', sampleFile);
        if (fs.existsSync(samplePath)) {
          return fs.readFileSync(samplePath);
        }
      }
    }

    return null;
  };

  /**
   * Lists all Approved/Verified slides and document sections accessible to a Sales/Presales user
   * so the standalone PowerPoint compiler can browse and pull slides directly across governed decks.
   */
  app.get('/api/app/deck-assembly/catalog', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({
          error: 'An assigned workspace role is required to use Assemble Deck.',
        });
        return;
      }

      const allDocs = await db.select().from(documents).orderBy(desc(documents.updatedAt));
      const accessibleDocs = allDocs.filter((d) => canUserAccessDocument(dbUser, d));

      let staleCount = 0;
      let pendingCount = 0;
      let archivedOrDeprecatedCount = 0;
      let totalExcluded = 0;

      const candidates: DeckCandidateSlide[] = [];
      const sourceDocuments: Array<{
        documentId: number;
        title: string;
        fileName: string;
        sourceKind: 'pptx_slide' | 'doc_section';
        governanceLabel: 'Verified' | 'Approved';
        slideCount: number;
        department: string;
        serviceLine: string;
        industry: string;
        lastVerifiedOrUpdatedAt: string;
      }> = [];

      for (const doc of accessibleDocs) {
        const govDoc: DeckGovernanceDocInput = {
          id: doc.id,
          title: doc.title,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          docType: doc.docType,
          sourceApp: doc.sourceApp,
          department: doc.department,
          serviceLine: doc.serviceLine,
          industry: doc.industry,
          country: doc.country,
          dealStage: doc.dealStage,
          status: doc.status,
          verificationStatus: doc.verificationStatus,
          verifiedAt: doc.verifiedAt,
          verifiedUntil: doc.verifiedUntil,
          verifiedByName: doc.verifiedByName,
          nextReviewDate: doc.nextReviewDate,
          isOutdated: doc.isOutdated,
          migrationStatus: doc.migrationStatus,
          currentVersion: doc.currentVersion,
          tags: Array.isArray(doc.tags) ? (doc.tags as string[]) : [],
          summary: doc.summary,
          content: doc.content,
          updatedAt: doc.updatedAt,
          lastPublishedAt: doc.lastPublishedAt,
        };

        const eligibility = evaluateGovernanceEligibility(govDoc);
        if (!eligibility.eligible) {
          totalExcluded += 1;
          const reason = eligibility.exclusionReason || 'Unverified';
          if (reason === 'Stale / Overdue Review') staleCount += 1;
          else if (reason === 'Pending Review' || reason === 'Draft') pendingCount += 1;
          else archivedOrDeprecatedCount += 1;
          continue;
        }

        const governanceLabel = eligibility.governanceLabel === 'Verified' ? 'Verified' : 'Approved';
        const lastDate = String(
          doc.verifiedAt?.toISOString?.() ||
            doc.lastPublishedAt?.toISOString?.() ||
            doc.updatedAt?.toISOString?.() ||
            new Date().toISOString(),
        );

        const pptxBuf = await resolveOwnedPptxBuffer(doc);
        let docCandidates: DeckCandidateSlide[] = [];

        if (pptxBuf) {
          try {
            const slides = await inspectPptxSlides(pptxBuf);
            docCandidates = slides.map((s) => ({
              candidateId: `doc-${doc.id}-slide-${s.slideNumber}`,
              documentId: doc.id,
              documentTitle: doc.title,
              fileName: doc.fileName,
              sourceKind: 'pptx_slide' as const,
              sourceIndex: s.slideNumber,
              totalSourceItems: slides.length,
              title: s.title,
              verbatimLines: s.verbatimLines,
              excerpt: s.excerpt,
              slideType: classifySlideType(s.title, s.excerpt, s.slideNumber, govDoc),
              version: doc.currentVersion,
              status: doc.status,
              verificationStatus: doc.verificationStatus || 'verified',
              governanceLabel,
              lastVerifiedOrUpdatedAt: lastDate,
              department: doc.department,
              serviceLine: doc.serviceLine,
              industry: doc.industry,
              relevanceScore: 100,
              matchedTerms: [],
              visualPreview: s.visualPreview,
            }));
          } catch {
            docCandidates = extractVerbatimDocumentSections(govDoc, governanceLabel);
          }
        } else {
          docCandidates = extractVerbatimDocumentSections(govDoc, governanceLabel);
        }

        if (docCandidates.length > 0) {
          sourceDocuments.push({
            documentId: doc.id,
            title: doc.title,
            fileName: doc.fileName,
            sourceKind: docCandidates[0].sourceKind,
            governanceLabel,
            slideCount: docCandidates.length,
            department: doc.department,
            serviceLine: doc.serviceLine,
            industry: doc.industry,
            lastVerifiedOrUpdatedAt: lastDate,
          });
          candidates.push(...docCandidates);
        }
      }

      // Present native PPTX decks first, then verified document sections
      candidates.sort((a, b) => {
        if (a.sourceKind !== b.sourceKind) return a.sourceKind === 'pptx_slide' ? -1 : 1;
        return a.documentId - b.documentId || a.sourceIndex - b.sourceIndex;
      });
      sourceDocuments.sort((a, b) => {
        if (a.sourceKind !== b.sourceKind) return a.sourceKind === 'pptx_slide' ? -1 : 1;
        return a.title.localeCompare(b.title);
      });

      res.json({
        candidates,
        sourceDocuments,
        excludedSummary: {
          totalExcluded,
          staleCount,
          pendingCount,
          archivedOrDeprecatedCount,
        },
      });
    } catch (error) {
      console.error('Deck assembly catalog failed:', error);
      res.status(500).json({ error: 'Failed to load verified slide catalog.' });
    }
  });

  app.get('/api/app/deck-assembly/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({
          error: 'An assigned workspace role is required to use Assemble Deck.',
        });
        return;
      }

      const rows = await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'deck_assembled'), eq(auditLogs.actorUid, dbUser.uid)))
        .orderBy(desc(auditLogs.createdAt))
        .limit(15);

      pruneAssembledDecksCache();
      const assemblyIds = rows
        .map((row) => String(row.resourceId || '').trim())
        .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      const persistedOwnerMap = new Map<string, string>();
      if (assemblyIds.length > 0) {
        const persistedRows = await db
          .select({ id: assembledDecks.id, ownerUid: assembledDecks.ownerUid })
          .from(assembledDecks)
          .where(inArray(assembledDecks.id, assemblyIds));
        for (const p of persistedRows) {
          persistedOwnerMap.set(p.id, p.ownerUid);
        }
      }
      const history = rows.map((row) => {
        const details = (row.details || {}) as Record<string, unknown>;
        const assemblyId = String(row.resourceId || '');
        const cacheEntry = assembledDecksCache.get(assemblyId);
        const persistedOwner = persistedOwnerMap.get(assemblyId);
        const downloadable = Boolean(
          (cacheEntry && cacheEntry.ownerUid === dbUser.uid) ||
            persistedOwner === dbUser.uid,
        );
        return {
          id: row.id,
          assemblyId,
          fileName: String(details.outputFileName || 'Assembled-Deck.pptx'),
          requestText: String(details.requestText || ''),
          slideCount: Number(details.slideCount || 0),
          usedStandardTitleSlide: Boolean(details.usedStandardTitleSlide),
          sourceDocuments: Array.isArray(details.sourceDocuments) ? details.sourceDocuments : [],
          assembledAt:
            String(details.assembledAt || '') ||
            row.createdAt?.toISOString?.() ||
            new Date().toISOString(),
          downloadable,
        };
      });

      res.json({ history });
    } catch (error) {
      console.error('Deck assembly history failed:', error);
      res.status(500).json({ error: 'Failed to load deck assembly history.' });
    }
  });

  // Saved Deck Drafts & Reusable Team Templates + Per-User Slide Bookmarks (PostgreSQL-persisted)
  interface StoredDeckDraftSlide {
    candidateId: string;
    documentId: number;
    sourceKind: 'pptx_slide' | 'doc_section';
    sourceIndex: number;
    title: string;
    fileName: string;
    slideType: string;
    sourceVersion?: number;
  }

  interface StoredDeckDraft {
    id: string;
    name: string;
    requestText: string;
    includeStandardTitle: boolean;
    isTemplate: boolean;
    isShared: boolean;
    autoUpdateToLatest?: boolean;
    tags: string[];
    slides: StoredDeckDraftSlide[];
    creatorUid: string;
    creatorName: string;
    creatorRole: string;
    createdAt: string;
    updatedAt: string;
  }

  async function readOrgJsonBucket<T>(key: string, fallback: T): Promise<T> {
    const [row] = await db.select().from(orgSettings).where(eq(orgSettings.key, key)).limit(1);
    if (!row || !row.value || typeof row.value !== 'object') return fallback;
    const payload = (row.value as Record<string, unknown>).data;
    return (payload !== undefined ? payload : fallback) as T;
  }

  async function writeOrgJsonBucket<T>(key: string, data: T): Promise<void> {
    const existing = await db.select().from(orgSettings).where(eq(orgSettings.key, key)).limit(1);
    const wrapped = { data } as Record<string, unknown>;
    if (existing.length > 0) {
      await db
        .update(orgSettings)
        .set({ value: wrapped, updatedAt: new Date() })
        .where(eq(orgSettings.key, key));
    } else {
      await db.insert(orgSettings).values({ key, value: wrapped });
    }
  }

  function sanitizeDraftSlides(raw: unknown): StoredDeckDraftSlide[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: StoredDeckDraftSlide[] = [];
    for (const item of raw.slice(0, 60)) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const candidateId = typeof rec.candidateId === 'string' ? rec.candidateId.trim() : '';
      const documentId = Number(rec.documentId);
      const sourceIndex = Number(rec.sourceIndex);
      const sourceKind = rec.sourceKind === 'doc_section' ? 'doc_section' : 'pptx_slide';
      if (!candidateId || !isPgInt32Id(documentId) || !Number.isInteger(sourceIndex) || sourceIndex < 1) {
        continue;
      }
      if (seen.has(candidateId)) continue;
      seen.add(candidateId);
      const rawVer = Number(rec.sourceVersion);
      const sourceVersion =
        Number.isInteger(rawVer) && rawVer >= 1 && rawVer <= 1000 ? rawVer : undefined;
      out.push({
        candidateId,
        documentId,
        sourceKind,
        sourceIndex,
        title: typeof rec.title === 'string' ? rec.title.trim().slice(0, 180) : `Slide ${sourceIndex}`,
        fileName: typeof rec.fileName === 'string' ? rec.fileName.trim().slice(0, 180) : 'Presentation.pptx',
        slideType: typeof rec.slideType === 'string' ? rec.slideType.trim().slice(0, 40) : 'untagged',
        ...(sourceVersion !== undefined ? { sourceVersion } : {}),
      });
    }
    return out;
  }

  app.get('/api/app/deck-assembly/drafts', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({ error: 'An assigned workspace role is required to view deck drafts.' });
        return;
      }
      const allDrafts = await readOrgJsonBucket<StoredDeckDraft[]>('deck_assembly_drafts_v1', []);
      const visible = allDrafts
        .filter((d) => d.creatorUid === dbUser.uid || d.isShared || d.isTemplate || dbUser.role === 'admin')
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      res.json({ drafts: visible });
    } catch (error) {
      console.error('List deck drafts failed:', error);
      res.status(500).json({ error: 'Failed to load saved deck drafts.' });
    }
  });

  app.post('/api/app/deck-assembly/drafts', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({ error: 'An assigned workspace role is required to save deck drafts.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
      if (!name) {
        res.status(400).json({ error: 'Please enter a name for this deck draft or template.' });
        return;
      }
      const slides = sanitizeDraftSlides(body.slides);
      if (slides.length === 0) {
        res.status(400).json({ error: 'Add at least one verified slide before saving a deck draft.' });
        return;
      }
      const tags = Array.isArray(body.tags)
        ? body.tags
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 40))
            .slice(0, 8)
        : [];
      const nowIso = new Date().toISOString();
      const draft: StoredDeckDraft = {
        id: `draft-${crypto.randomBytes(6).toString('hex')}`,
        name,
        requestText: typeof body.requestText === 'string' ? body.requestText.trim().slice(0, 400) : '',
        includeStandardTitle: body.includeStandardTitle !== false,
        isTemplate: Boolean(body.isTemplate),
        isShared: Boolean(body.isShared || body.isTemplate),
        autoUpdateToLatest: Boolean(body.autoUpdateToLatest),
        tags,
        slides,
        creatorUid: dbUser.uid,
        creatorName: dbUser.fullName,
        creatorRole: dbUser.role,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const allDrafts = await readOrgJsonBucket<StoredDeckDraft[]>('deck_assembly_drafts_v1', []);
      const next = [draft, ...allDrafts].slice(0, 120);
      await writeOrgJsonBucket('deck_assembly_drafts_v1', next);
      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: draft.isTemplate ? 'deck_template_saved' : 'deck_draft_saved',
        resourceType: 'deck_draft',
        resourceId: draft.id,
        details: { name: draft.name, slideCount: draft.slides.length, isTemplate: draft.isTemplate },
      });
      res.status(201).json({ draft });
    } catch (error) {
      console.error('Save deck draft failed:', error);
      res.status(500).json({ error: 'Failed to save deck draft.' });
    }
  });

  app.patch('/api/app/deck-assembly/drafts/:draftId', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({ error: 'Unauthorized.' });
        return;
      }
      const draftId = String(req.params.draftId || '').trim();
      const allDrafts = await readOrgJsonBucket<StoredDeckDraft[]>('deck_assembly_drafts_v1', []);
      const idx = allDrafts.findIndex((d) => d.id === draftId);
      if (idx < 0) {
        res.status(404).json({ error: 'Deck draft not found.' });
        return;
      }
      const target = allDrafts[idx];
      if (target.creatorUid !== dbUser.uid && dbUser.role !== 'admin') {
        res.status(403).json({ error: 'Only the draft creator or an Admin can edit this saved deck.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const updated: StoredDeckDraft = {
        ...target,
        name:
          typeof body.name === 'string' && body.name.trim()
            ? body.name.trim().slice(0, 120)
            : target.name,
        requestText:
          typeof body.requestText === 'string'
            ? body.requestText.trim().slice(0, 400)
            : target.requestText,
        includeStandardTitle:
          typeof body.includeStandardTitle === 'boolean'
            ? body.includeStandardTitle
            : target.includeStandardTitle,
        isTemplate: typeof body.isTemplate === 'boolean' ? body.isTemplate : target.isTemplate,
        isShared:
          typeof body.isShared === 'boolean'
            ? body.isShared
            : typeof body.isTemplate === 'boolean' && body.isTemplate
              ? true
              : target.isShared,
        autoUpdateToLatest:
          typeof body.autoUpdateToLatest === 'boolean'
            ? body.autoUpdateToLatest
            : Boolean(target.autoUpdateToLatest),
        slides: Array.isArray(body.slides) ? sanitizeDraftSlides(body.slides) : target.slides,
        updatedAt: new Date().toISOString(),
      };
      allDrafts[idx] = updated;
      await writeOrgJsonBucket('deck_assembly_drafts_v1', allDrafts);
      res.json({ draft: updated });
    } catch (error) {
      console.error('Update deck draft failed:', error);
      res.status(500).json({ error: 'Failed to update deck draft.' });
    }
  });

  app.delete('/api/app/deck-assembly/drafts/:draftId', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({ error: 'Unauthorized.' });
        return;
      }
      const draftId = String(req.params.draftId || '').trim();
      const allDrafts = await readOrgJsonBucket<StoredDeckDraft[]>('deck_assembly_drafts_v1', []);
      const target = allDrafts.find((d) => d.id === draftId);
      if (!target) {
        res.status(404).json({ error: 'Deck draft not found.' });
        return;
      }
      if (target.creatorUid !== dbUser.uid && dbUser.role !== 'admin') {
        res.status(403).json({ error: 'Only the draft creator or an Admin can delete this saved deck.' });
        return;
      }
      const remaining = allDrafts.filter((d) => d.id !== draftId);
      await writeOrgJsonBucket('deck_assembly_drafts_v1', remaining);
      res.json({ deleted: true, id: draftId });
    } catch (error) {
      console.error('Delete deck draft failed:', error);
      res.status(500).json({ error: 'Failed to delete deck draft.' });
    }
  });

  app.get('/api/app/deck-assembly/bookmarks', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({ error: 'Unauthorized.' });
        return;
      }
      const map = await readOrgJsonBucket<Record<string, string[]>>('deck_slide_bookmarks_v1', {});
      res.json({ bookmarkedIds: Array.isArray(map[dbUser.uid]) ? map[dbUser.uid] : [] });
    } catch (error) {
      console.error('Load slide bookmarks failed:', error);
      res.status(500).json({ error: 'Failed to load slide bookmarks.' });
    }
  });

  app.post('/api/app/deck-assembly/bookmarks/toggle', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({ error: 'Unauthorized.' });
        return;
      }
      const candidateId =
        typeof req.body?.candidateId === 'string' ? req.body.candidateId.trim().slice(0, 120) : '';
      if (!candidateId) {
        res.status(400).json({ error: 'candidateId is required.' });
        return;
      }
      const map = await readOrgJsonBucket<Record<string, string[]>>('deck_slide_bookmarks_v1', {});
      const current = new Set<string>(Array.isArray(map[dbUser.uid]) ? map[dbUser.uid] : []);
      let bookmarked = false;
      if (current.has(candidateId)) {
        current.delete(candidateId);
        bookmarked = false;
      } else {
        current.add(candidateId);
        bookmarked = true;
      }
      const updatedList = Array.from(current).slice(0, 200);
      map[dbUser.uid] = updatedList;
      await writeOrgJsonBucket('deck_slide_bookmarks_v1', map);
      res.json({ bookmarked, bookmarkedIds: updatedList });
    } catch (error) {
      console.error('Toggle slide bookmark failed:', error);
      res.status(500).json({ error: 'Failed to update slide bookmark.' });
    }
  });

  app.post('/api/app/deck-assembly/search', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({
          error: 'An assigned workspace role is required to use Assemble Deck.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const requestText = typeof body.request === 'string' ? body.request.trim() : '';
      if (!requestText || requestText.length > 1000) {
        res.status(400).json({
          error: 'Please enter a deck request describing the topic, audience, or use case (max 1000 characters).',
        });
        return;
      }

      const analysis = analyzeDeckRequest(requestText);
      const allDocs = await db.select().from(documents).orderBy(desc(documents.updatedAt));
      const accessibleDocs = allDocs.filter((d) => canUserAccessDocument(dbUser, d));

      const excludedDocs: Array<{ doc: DeckGovernanceDocInput; exclusionReason: string }> = [];
      let staleCount = 0;
      let pendingCount = 0;
      let archivedOrDeprecatedCount = 0;

      const allApprovedCandidates: DeckCandidateSlide[] = [];

      for (const doc of accessibleDocs) {
        const govDoc: DeckGovernanceDocInput = {
          id: doc.id,
          title: doc.title,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          docType: doc.docType,
          sourceApp: doc.sourceApp,
          department: doc.department,
          serviceLine: doc.serviceLine,
          industry: doc.industry,
          country: doc.country,
          dealStage: doc.dealStage,
          status: doc.status,
          verificationStatus: doc.verificationStatus,
          verifiedAt: doc.verifiedAt,
          verifiedUntil: doc.verifiedUntil,
          verifiedByName: doc.verifiedByName,
          nextReviewDate: doc.nextReviewDate,
          isOutdated: doc.isOutdated,
          migrationStatus: doc.migrationStatus,
          currentVersion: doc.currentVersion,
          tags: Array.isArray(doc.tags) ? (doc.tags as string[]) : [],
          summary: doc.summary,
          content: doc.content,
          updatedAt: doc.updatedAt,
          lastPublishedAt: doc.lastPublishedAt,
        };

        const eligibility = evaluateGovernanceEligibility(govDoc);
        if (!eligibility.eligible) {
          const reason = eligibility.exclusionReason || 'Unverified';
          excludedDocs.push({ doc: govDoc, exclusionReason: reason });
          if (reason === 'Stale / Overdue Review') staleCount += 1;
          else if (reason === 'Pending Review' || reason === 'Draft') pendingCount += 1;
          else archivedOrDeprecatedCount += 1;
          continue;
        }

        const governanceLabel = eligibility.governanceLabel === 'Verified' ? 'Verified' : 'Approved';
        const lastDate = String(
          doc.verifiedAt?.toISOString?.() ||
            doc.lastPublishedAt?.toISOString?.() ||
            doc.updatedAt?.toISOString?.() ||
            new Date().toISOString(),
        );

        const pptxBuf = await resolveOwnedPptxBuffer(doc);
        let docCandidates: DeckCandidateSlide[] = [];

        if (pptxBuf) {
          try {
            const slides = await inspectPptxSlides(pptxBuf);
            docCandidates = slides.map((s) => {
              const slideType = classifySlideType(s.title, s.excerpt, s.slideNumber, govDoc);
              return {
                candidateId: `doc-${doc.id}-slide-${s.slideNumber}`,
                documentId: doc.id,
                documentTitle: doc.title,
                fileName: doc.fileName,
                sourceKind: 'pptx_slide' as const,
                sourceIndex: s.slideNumber,
                totalSourceItems: slides.length,
                title: s.title,
                verbatimLines: s.verbatimLines,
                excerpt: s.excerpt,
                slideType,
                version: doc.currentVersion,
                status: doc.status,
                verificationStatus: doc.verificationStatus || 'verified',
                governanceLabel,
                lastVerifiedOrUpdatedAt: lastDate,
                department: doc.department,
                serviceLine: doc.serviceLine,
                industry: doc.industry,
                relevanceScore: 0,
                matchedTerms: [],
                visualPreview: s.visualPreview,
              };
            });
          } catch (inspectErr) {
            console.warn(`PPTX inspect fallback for doc #${doc.id}:`, inspectErr);
            docCandidates = extractVerbatimDocumentSections(govDoc, governanceLabel);
          }
        } else {
          docCandidates = extractVerbatimDocumentSections(govDoc, governanceLabel);
        }

        allApprovedCandidates.push(...docCandidates);
      }

      // Intelligently compose a cohesive multi-deck pitch blueprint across all verified decks
      const plan = composeMultiDeckPitchPlan(allApprovedCandidates, analysis);
      const gaps = detectRequestGaps(analysis, plan.candidates, excludedDocs);

      if (gaps.length > 0) {
        try {
          const existingGaps = await readOrgJsonBucket<
            Array<{ topic: string; count: number; reason: string; lastRequestedAt: string }>
          >('deck_assembly_gaps_v1', []);
          const gapMap = new Map<
            string,
            { topic: string; count: number; reason: string; lastRequestedAt: string }
          >();
          for (const entry of Array.isArray(existingGaps) ? existingGaps : []) {
            if (!entry || typeof entry.topic !== 'string') continue;
            gapMap.set(entry.topic.trim().toLowerCase(), entry);
          }
          const nowIso = new Date().toISOString();
          for (const g of gaps) {
            const cleanTopic = String(g.requestedTopic || '').trim().slice(0, 120);
            if (!cleanTopic) continue;
            const key = cleanTopic.toLowerCase();
            const prev = gapMap.get(key);
            gapMap.set(key, {
              topic: prev?.topic || cleanTopic,
              count: (prev?.count ?? 0) + 1,
              reason: String(g.reason || prev?.reason || 'No verified slide matched this topic.').slice(0, 220),
              lastRequestedAt: nowIso,
            });
          }
          const nextGaps = Array.from(gapMap.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 60);
          await writeOrgJsonBucket('deck_assembly_gaps_v1', nextGaps);
        } catch (gapLogErr) {
          console.warn('Gap logging skipped:', gapLogErr);
        }
      }

      res.json({
        request: requestText,
        candidates: plan.candidates,
        recommendedIds: plan.recommendedIds,
        sourceBreakdown: plan.sourceBreakdown,
        gaps,
        excludedSummary: {
          totalExcluded: excludedDocs.length,
          staleCount,
          pendingCount,
          archivedOrDeprecatedCount,
        },
        targetSlideRange: analysis.targetSlideRange,
        hasSourceTitleSlide: plan.candidates.some(
          (c) => c.recommendedForDeck && c.slideType === 'title',
        ),
      });
    } catch (error) {
      console.error('Deck assembly search failed:', error);
      res.status(500).json({ error: 'Failed to search governed sources for deck assembly.' });
    }
  });

  app.post('/api/app/deck-assembly/assemble', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({
          error: 'An assigned workspace role is required to use Assemble Deck.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const requestText = typeof body.requestText === 'string' ? body.requestText.trim() : '';
      const orderMode =
        body.orderMode === 'custom'
          ? 'custom'
          : body.orderMode === 'source'
            ? 'source'
            : 'recommended';
      const includeStandardTitleSlideIfMissing =
        body.includeStandardTitleSlideIfMissing !== false;
      const rawSelections = Array.isArray(body.selectedCandidates) ? body.selectedCandidates : [];

      if (!requestText || requestText.length > 1000) {
        res.status(400).json({ error: 'A valid requestText is required.' });
        return;
      }
      if (rawSelections.length === 0 || rawSelections.length > 60) {
        res.status(400).json({
          error: 'Select between 1 and 60 verified slides or document sections to assemble.',
        });
        return;
      }

      const docIds = Array.from(
        new Set(
          rawSelections
            .map((item) => Number((item as Record<string, unknown>)?.documentId))
            .filter((id) => isPgInt32Id(id)),
        ),
      );
      if (docIds.length === 0) {
        res.status(400).json({ error: 'No valid document IDs provided.' });
        return;
      }

      const dbDocs = await db.select().from(documents).where(inArray(documents.id, docIds));
      const docById = new Map(dbDocs.map((d) => [d.id, d]));

      // Cache inspected slides & buffers per docId so multi-slide selections from one deck parse once
      const pptxBufferCache = new Map<number, Buffer | null>();
      const pptxSlidesCache = new Map<number, Awaited<ReturnType<typeof inspectPptxSlides>>>();
      const docSectionsCache = new Map<number, DeckCandidateSlide[]>();

      const resolvedCandidates: Array<{
        candidate: DeckCandidateSlide;
        buffer?: Buffer;
      }> = [];

      for (const rawSel of rawSelections) {
        const sel = rawSel as Record<string, unknown>;
        const docId = Number(sel.documentId);
        const sourceIndex = Number(sel.sourceIndex);
        const sourceKind = sel.sourceKind === 'pptx_slide' ? 'pptx_slide' : 'doc_section';

        if (!isPgInt32Id(docId) || !Number.isInteger(sourceIndex) || sourceIndex < 1) {
          res.status(400).json({ error: 'Invalid candidate slide selection payload.' });
          return;
        }

        const doc = docById.get(docId);
        if (!doc || !canUserAccessDocument(dbUser, doc)) {
          res.status(403).json({
            error: `Document #${docId} is inaccessible or does not exist.`,
          });
          return;
        }

        const govDoc: DeckGovernanceDocInput = {
          id: doc.id,
          title: doc.title,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          docType: doc.docType,
          sourceApp: doc.sourceApp,
          department: doc.department,
          serviceLine: doc.serviceLine,
          industry: doc.industry,
          country: doc.country,
          dealStage: doc.dealStage,
          status: doc.status,
          verificationStatus: doc.verificationStatus,
          verifiedAt: doc.verifiedAt,
          verifiedUntil: doc.verifiedUntil,
          verifiedByName: doc.verifiedByName,
          nextReviewDate: doc.nextReviewDate,
          isOutdated: doc.isOutdated,
          migrationStatus: doc.migrationStatus,
          currentVersion: doc.currentVersion,
          tags: Array.isArray(doc.tags) ? (doc.tags as string[]) : [],
          summary: doc.summary,
          content: doc.content,
          updatedAt: doc.updatedAt,
          lastPublishedAt: doc.lastPublishedAt,
        };

        const eligibility = evaluateGovernanceEligibility(govDoc);
        if (!eligibility.eligible) {
          res.status(400).json({
            error: `Document "${doc.title}" cannot be included in an assembled deck (${eligibility.exclusionReason}). Only Approved or Verified content is allowed.`,
          });
          return;
        }

        const governanceLabel = eligibility.governanceLabel === 'Verified' ? 'Verified' : 'Approved';
        const lastDate = String(
          doc.verifiedAt?.toISOString?.() ||
            doc.lastPublishedAt?.toISOString?.() ||
            doc.updatedAt?.toISOString?.() ||
            new Date().toISOString(),
        );

        if (sourceKind === 'pptx_slide') {
          let buf = pptxBufferCache.get(docId);
          if (buf === undefined) {
            buf = await resolveOwnedPptxBuffer(doc);
            pptxBufferCache.set(docId, buf);
          }
          if (!buf) {
            res.status(400).json({
              error: `Source PPTX binary for "${doc.title}" is not available for verbatim slide extraction.`,
            });
            return;
          }
          let slides = pptxSlidesCache.get(docId);
          if (!slides) {
            slides = await inspectPptxSlides(buf);
            pptxSlidesCache.set(docId, slides);
          }
          const slide = slides[sourceIndex - 1];
          if (!slide) {
            res.status(400).json({
              error: `Slide ${sourceIndex} not found in "${doc.fileName}".`,
            });
            return;
          }
          const slideType = classifySlideType(slide.title, slide.excerpt, slide.slideNumber, govDoc);
          resolvedCandidates.push({
            candidate: {
              candidateId: `doc-${doc.id}-slide-${slide.slideNumber}`,
              documentId: doc.id,
              documentTitle: doc.title,
              fileName: doc.fileName,
              sourceKind: 'pptx_slide',
              sourceIndex: slide.slideNumber,
              totalSourceItems: slides.length,
              title: slide.title,
              verbatimLines: slide.verbatimLines,
              excerpt: slide.excerpt,
              slideType,
              version: doc.currentVersion,
              status: doc.status,
              verificationStatus: doc.verificationStatus || 'verified',
              governanceLabel,
              lastVerifiedOrUpdatedAt: lastDate,
              department: doc.department,
              serviceLine: doc.serviceLine,
              industry: doc.industry,
              relevanceScore: 0,
              matchedTerms: [],
            },
            buffer: buf,
          });
        } else {
          let sections = docSectionsCache.get(docId);
          if (!sections) {
            sections = extractVerbatimDocumentSections(govDoc, governanceLabel);
            docSectionsCache.set(docId, sections);
          }
          const sec = sections[sourceIndex - 1];
          if (!sec) {
            res.status(400).json({
              error: `Section ${sourceIndex} not found in "${doc.fileName}".`,
            });
            return;
          }
          resolvedCandidates.push({ candidate: sec });
        }
      }

      // Preserve user order or apply canonical deck flow ordering
      const bufferByCandidateId = new Map<string, Buffer>();
      for (const rc of resolvedCandidates) {
        if (rc.buffer) bufferByCandidateId.set(rc.candidate.candidateId, rc.buffer);
      }

      const orderedCandidates = orderCandidatesForAssembly(
        resolvedCandidates.map((rc) => rc.candidate),
        orderMode,
      );

      const assemblyInputs: AssemblySlideInput[] = orderedCandidates.map((c) => ({
        candidateId: c.candidateId,
        documentId: c.documentId,
        documentTitle: c.documentTitle,
        fileName: c.fileName,
        version: c.version,
        status: c.status,
        verificationStatus: c.verificationStatus,
        governanceLabel: c.governanceLabel,
        lastVerifiedOrUpdatedAt: c.lastVerifiedOrUpdatedAt,
        slideType: c.slideType,
        sourceKind: c.sourceKind,
        sourceIndex: c.sourceIndex,
        title: c.title,
        verbatimLines: c.verbatimLines,
        sourcePptxBuffer: bufferByCandidateId.get(c.candidateId),
      }));

      const assembledAtIso = new Date().toISOString();
      const compiled = await assembleVerbatimPptx(assemblyInputs, {
        requestText,
        requesterName: dbUser.fullName,
        requesterRole: dbUser.role,
        assembledAtIso,
        includeStandardTitleSlideIfMissing,
      });

      const slug = requestText
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 42);
      const outputFileName = `1CH-Assembled-Deck-${slug || 'compiled'}-${assembledAtIso.slice(0, 10)}.pptx`;
      const assemblyId = crypto.randomUUID();

      const persistedDeck = await persistAssembledDeckToDb({
        id: assemblyId,
        ownerUid: dbUser.uid,
        fileName: outputFileName,
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        buffer: compiled.buffer,
      });
      if (!persistedDeck.ok && !persistedDeck.skipped) {
        throw new Error(`Failed to persist assembled deck binary durably: ${persistedDeck.error || 'database error'}`);
      }

      pruneAssembledDecksCache();
      assembledDecksCache.set(assemblyId, {
        ownerUid: dbUser.uid,
        fileName: outputFileName,
        buffer: compiled.buffer,
        createdAt: Date.now(),
      });

      const uniqueSources = Array.from(
        new Map(
          orderedCandidates.map((c) => [
            c.documentId,
            {
              documentId: c.documentId,
              title: c.documentTitle,
              fileName: c.fileName,
              version: c.version,
              governanceLabel: c.governanceLabel,
            },
          ]),
        ).values(),
      );

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'deck_assembled',
        resourceType: 'assembled_deck',
        resourceId: assemblyId,
        details: {
          requesterRole: dbUser.role,
          requestText,
          outputFileName,
          slideCount: compiled.slideCount,
          usedStandardTitleSlide: compiled.usedStandardTitleSlide,
          sourceDocuments: uniqueSources,
          assembledAt: assembledAtIso,
        },
      });

      res.status(201).json({
        assemblyId,
        fileName: outputFileName,
        slideCount: compiled.slideCount,
        usedStandardTitleSlide: compiled.usedStandardTitleSlide,
        manifest: compiled.manifest,
        sourceDocuments: uniqueSources,
        requesterName: dbUser.fullName,
        requesterRole: dbUser.role,
        assembledAt: assembledAtIso,
        downloadUrl: `/api/app/deck-assembly/download/${assemblyId}`,
      });
    } catch (error) {
      console.error('Deck assembly compile failed:', error);
      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : 'Failed to compile assembled PowerPoint deck.',
      });
    }
  });

  app.get('/api/app/deck-assembly/download/:assemblyId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const assemblyId = String(req.params.assemblyId || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(assemblyId)) {
        res.status(400).json({ error: 'Invalid deck assembly identifier.' });
        return;
      }

      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!canAssembleDeck(dbUser.role)) {
        res.status(403).json({ error: 'An assigned workspace role is required to download assembled decks.' });
        return;
      }

      pruneAssembledDecksCache();
      let entry = assembledDecksCache.get(assemblyId);
      if (!entry) {
        const dbEntry = await loadAssembledDeckFromDb(assemblyId);
        if (!dbEntry) {
          res.status(404).json({
            error: 'Assembled deck download link has expired. Please re-assemble the deck.',
          });
          return;
        }
        entry = {
          ownerUid: dbEntry.ownerUid,
          fileName: dbEntry.fileName,
          buffer: dbEntry.buffer,
          createdAt: Date.now(),
        };
        if (dbEntry.buffer.length <= MAX_DB_FILE_BYTES) {
          assembledDecksCache.set(assemblyId, entry);
          pruneAssembledDecksCache();
        }
      }

      if (entry.ownerUid !== dbUser.uid && !hasPermission(dbUser.role, 'manage_settings')) {
        res.status(403).json({ error: 'You do not have permission to download this assembled deck.' });
        return;
      }

      const safeFileName = sanitizeFileName(entry.fileName);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(entry.buffer);
    } catch (error) {
      console.error('Download assembled deck failed:', error);
      res.status(500).json({ error: 'Failed to download assembled deck.' });
    }
  });

  const handleHealthCheck = async (_req: any, res: any) => {
    const startTime = Date.now();
    if (!isOnlyOfficeConfigured) {
      res.json({
        status: 'unconfigured',
        configured: false,
        latencyMs: Date.now() - startTime,
        jwtSignedOk: false,
        serverReachable: false,
        timestamp: new Date().toISOString(),
      });
      return;
    }
    try {
      const parsedOoUrl = new URL(ONLYOFFICE_SERVER_URL);
      const blockedHost = /^(169\.254\.169\.254|metadata\.google\.internal)$/i.test(parsedOoUrl.hostname);
      if ((parsedOoUrl.protocol !== 'https:' && parsedOoUrl.protocol !== 'http:') || blockedHost) {
        res.json({
          status: 'unconfigured',
          configured: false,
          latencyMs: Date.now() - startTime,
          jwtSignedOk: false,
          serverReachable: false,
          timestamp: new Date().toISOString(),
        });
        return;
      }
      const testJwt = jwt.sign({ test: true }, ONLYOFFICE_JWT_SECRET, { expiresIn: '1m' });
      const decoded = jwt.verify(testJwt, ONLYOFFICE_JWT_SECRET);
      const latencyMs = Date.now() - startTime;

      let serverReachable = false;
      try {
        const healthTarget = new URL('/web-apps/apps/api/documents/api.js', parsedOoUrl.origin);
        const headRes = await fetch(healthTarget.toString(), { method: 'HEAD', signal: AbortSignal.timeout(4000) });
        serverReachable = headRes.ok || headRes.status < 500;
      } catch {
        serverReachable = false;
      }

      res.json({
        status: serverReachable ? 'healthy' : 'unreachable',
        configured: true,
        latencyMs,
        jwtSignedOk: Boolean(decoded),
        serverReachable,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.json({
        status: 'unreachable',
        configured: true,
        latencyMs: Date.now() - startTime,
        jwtSignedOk: false,
        serverReachable: false,
        error: 'OnlyOffice health check failed.',
      });
    }
  };

  app.get('/api/onlyoffice/health', handleHealthCheck);
  app.get('/api/app/onlyoffice/health', handleHealthCheck);



  app.post('/api/app/documents/upload', requireAuth, handleSingleFileUpload, async (req: AuthRequest, res) => {
    let storagePath: string | null = null;
    let createdDocId: number | null = null;

    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'upload_documents')) {
        res.status(403).json({
          error: `${getRoleLabel(dbUser.role)} role does not have permission to upload documents.`,
        });
        return;
      }

      const file = req.file;
      const bodyTitle = String(req.body.title || '').trim();
      const bodyContent = String(req.body.content || '').trim();
      const folder = String(req.body.folder || '/General').trim();
      const accessLevel = ALLOWED_ACCESS_LEVELS.has(String(req.body.accessLevel))
        ? String(req.body.accessLevel)
        : 'public';
      const submitForReview = req.body.submitForReview === 'true' || req.body.submitForReview === true;
      const runAiClassify = req.body.autoClassify !== 'false';
      const rawIdempotencyKey = typeof req.body.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';
      const idempotencyKey = /^[a-zA-Z0-9_-]{8,80}$/.test(rawIdempotencyKey) ? rawIdempotencyKey : '';

      if (!file && !bodyContent) {
        res.status(400).json({ error: 'Please attach a file or enter document text content.' });
        return;
      }
      if (file) {
        const uploadCheck = validateUploadFile({ name: file.originalname, size: file.size });
        if (!uploadCheck.valid) {
          res.status(400).json({ error: uploadCheck.error || 'Unsupported file upload.' });
          return;
        }
      }

      if (idempotencyKey) {
        const [existingIdempotent] = await db
          .select()
          .from(documents)
          .where(
            and(
              eq(documents.ownerUid, dbUser.uid),
              sql`${documents.extractedMetadata}->>'idempotencyKey' = ${idempotencyKey}`,
            ),
          )
          .limit(1);
        if (existingIdempotent) {
          const { embedding: _emb, ...cleanExisting } = existingIdempotent;
          res.status(200).json({ document: cleanExisting, duplicate: null, idempotentReplay: true });
          return;
        }
      }

      const fileName = sanitizeFileName(file?.originalname || `${bodyTitle || 'untitled'}.md`);
      const mimeType = file?.mimetype || 'text/markdown';
      const fileSize = file?.size || Buffer.byteLength(bodyContent, 'utf8');
      let extractedText = bodyContent;
      let base64Data: string | undefined;

      if (file) {
        const dest = resolveSafeUploadPath(fileName);
        fs.writeFileSync(dest, file.buffer);
        storagePath = dest;

        const extractionResult = await extractServerDocumentText(file.buffer, fileName, mimeType);
        if (extractionResult.text) {
          extractedText = extractionResult.text;
        }
        if (extractionResult.needsVisionBase64 && file.buffer.length <= 15 * 1024 * 1024) {
          base64Data = file.buffer.toString('base64');
        }
      }

      const title = bodyTitle || fileName.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');
      const [allCats, existingDocsRaw] = await Promise.all([
        db.select().from(categories),
        getCachedDocuments(),
      ]);
      const catNames = allCats.map((c) => c.name);

      let summary = String(req.body.summary || '').trim();
      let department = String(req.body.department || dbUser.department || 'Operations').trim();
      let country = String(req.body.country || dbUser.country || 'Global').trim();
      let industry = String(req.body.industry || 'Enterprise').trim();
      let docType = String(req.body.docType || 'guide').trim();
      let tags: string[] = String(req.body.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      let categoryId: number | null = req.body.categoryId ? Number(req.body.categoryId) : null;
      let extractedMetadata: Record<string, unknown> = {
        aiClassified: false,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      };

      const aiMeta =
        runAiClassify && process.env.GEMINI_API_KEY
          ? await classifyAndExtractDocument({
              title,
              fileName,
              mimeType,
              textContent: extractedText,
              base64Data,
              categories: catNames,
            }).catch((aiErr) => {
              const parsedErr = parseGeminiError(aiErr);
              console.warn('AI auto-classification fallback:', parsedErr.status, parsedErr.message);
              return null;
            })
          : null;

      if (aiMeta) {
        if (aiMeta.extractedText && isPlaceholderExtractedContent(extractedText)) {
          extractedText = aiMeta.extractedText;
        }
        if (!summary) {
          summary = aiMeta.summary;
        }
        if (!req.body.department) department = aiMeta.department;
        if (!req.body.country) country = aiMeta.country;
        if (!req.body.industry) industry = aiMeta.industry;
        if (!req.body.docType) docType = aiMeta.docType;
        if (!tags.length) tags = aiMeta.tags;
        if (!categoryId) {
          const matchedCat = allCats.find(
            (c) => c.name.toLowerCase() === aiMeta.suggestedCategory.toLowerCase(),
          );
          categoryId = matchedCat?.id ?? allCats[0]?.id ?? null;
        }
        extractedMetadata = {
          aiClassified: true,
          keyEntities: aiMeta.keyEntities,
          suggestedCategory: aiMeta.suggestedCategory,
          ...(idempotencyKey ? { idempotencyKey } : {}),
        };
      }

      if (!extractedText) {
        extractedText = `Uploaded file "${fileName}" (${mimeType}, ${fileSize} bytes).`;
      }
      if (!summary) {
        summary = extractedText.replace(/\s+/g, ' ').slice(0, 220);
      }

      // Compute vector embedding after text extraction & AI enrichment complete
      const finalEmbedSeed = `${title}\n${summary}\n${extractedText.slice(0, 4000)}`;
      const embedding = await generateEmbedding(finalEmbedSeed, 3500);

      const duplicate = detectDuplicateDocument(title, extractedText, existingDocsRaw);
      const nextReviewDate = computeNextQuarterlyReviewDate();
      const initialStatus = submitForReview ? 'in_review' : 'draft';

      const subcategory = String(req.body.subcategory || '').trim();
      const serviceLine = String(req.body.serviceLine || '').trim();
      const dealStage = String(req.body.dealStage || 'Discovery').trim();
      const matchedCategoryObj = allCats.find((c) => c.id === categoryId);
      const ownershipRule = getRequiredOwnershipModel(
        matchedCategoryObj?.slug || matchedCategoryObj?.name || docType,
        subcategory,
      );
      const ownerName = String(req.body.ownerName || dbUser.fullName).trim();
      const reviewerName = String(req.body.reviewerName || ownershipRule.reviewerTeam).trim();
      const approverName = String(req.body.approverName || 'Geraldine Viji Cruz Xavio').trim();
      const assetKey =
        String(req.body.assetKey || '').trim() ||
        title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 64);

      const parsedAllowedDepts = parseAllowedDepartments(
        req.body.allowedDepartments,
        req.body.department ? department : ownershipRule.ownerTeam,
      );

      const [created] = await db
        .insert(documents)
        .values({
          title,
          fileName,
          mimeType,
          fileSize,
          folder,
          categoryId,
          subcategory,
          serviceLine,
          dealStage,
          sourceApp: 'knowledge_library',
          sourceUrl: '',
          country,
          industry,
          department: req.body.department ? department : ownershipRule.ownerTeam,
          docType,
          ownerUid: dbUser.uid,
          ownerName,
          ownerTeam: ownershipRule.ownerTeam,
          reviewerName,
          reviewerTeam: ownershipRule.reviewerTeam,
          approverName,
          status: initialStatus,
          accessLevel,
          allowedDepartments: parsedAllowedDepts,
          tags,
          summary,
          content: extractedText,
          extractedMetadata,
          embedding,
          currentVersion: 1,
          reviewFrequency: 'quarterly',
          lastPublishedAt: null,
          nextReviewDate,
          isOutdated: false,
          duplicateOfId: duplicate?.duplicateOfId ?? null,
          assetKey,
          migrationStatus: 'native',
          storagePath,
        })
        .returning();

      createdDocId = created.id;
      invalidateDocumentCache();
      syncEventHub.broadcastDocumentUpserted(created);

      await db.insert(documentVersions).values({
        documentId: created.id,
        versionNumber: 1,
        title: created.title,
        fileName: created.fileName,
        mimeType: created.mimeType,
        fileSize: created.fileSize,
        storagePath: created.storagePath ?? null,
        content: created.content,
        summary: created.summary,
        changeNote: 'Initial governed draft upload',
        changedByUid: dbUser.uid,
        changedByName: dbUser.fullName,
        approvedByName: '',
        publishedAt: null,
        isOfficialLatest: false,
        status: initialStatus,
      });

      if (file?.buffer && file.buffer.length > 0) {
        const persisted = await persistDocumentBinaryToDb({
          documentId: created.id,
          versionNumber: 1,
          fileName: created.fileName,
          mimeType: created.mimeType,
          buffer: file.buffer,
        });
        if (!persisted.ok && !persisted.skipped) {
          throw new Error(`Failed to persist uploaded file binary durably: ${persisted.error || 'database error'}`);
        }
      }

      if (submitForReview) {
        await db.insert(approvalActions).values({
          documentId: created.id,
          action: 'submitted',
          actorUid: dbUser.uid,
          actorName: dbUser.fullName,
          actorRole: dbUser.role,
          comment: `Submitted for ${ownershipRule.reviewerTeam} review upon upload.`,
        });
        await notifyApprovalAssigned({ doc: created, actor: dbUser });
      }

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'document.uploaded',
        resourceType: 'document',
        resourceId: String(created.id),
        details: { title: created.title, fileName, subcategory, serviceLine, dealStage },
      });

      const { embedding: _emb, ...cleanCreated } = created;
      res.status(201).json({ document: cleanCreated, duplicate });
    } catch (error) {
      console.error('Upload failed, rolling back partial artifacts:', error);
      unlinkSafeUploadFile(storagePath);
      if (createdDocId && isPgInt32Id(createdDocId)) {
        try {
          await db.delete(documentFiles).where(eq(documentFiles.documentId, createdDocId));
          await db.delete(approvalActions).where(eq(approvalActions.documentId, createdDocId));
          await db.delete(documentVersions).where(eq(documentVersions.documentId, createdDocId));
          await db.delete(documents).where(eq(documents.id, createdDocId));
          invalidateDocumentCache();
        } catch (rollbackErr) {
          console.error('Upload rollback cleanup failed:', createdDocId, rollbackErr);
        }
      }
      res.status(500).json({ error: 'Failed to upload and process document.' });
    }
  });

  // Replace / upload new file version without overwriting prior versions
  app.post('/api/app/documents/:id/replace', requireAuth, handleSingleFileUpload, async (req: AuthRequest, res) => {
    let destPath: string | null = null;
    let insertedVersionId: number | null = null;
    let targetDocId: number | null = null;
    let nextVersionNumber: number | null = null;

    try {
      await ensureDatabaseSeeded();
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      targetDocId = docId;
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'edit_documents')) {
        res.status(403).json({
          error: `${getRoleLabel(dbUser.role)} role does not have permission to upload new document versions.`,
        });
        return;
      }
      const [existing] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, existing)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }
      if (existing.accessLevel === 'private' && dbUser.role !== 'admin' && existing.ownerUid !== dbUser.uid) {
        res.status(403).json({ error: 'Only the owner or an administrator can replace a private document.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a replacement file to upload as a new version.' });
        return;
      }
      const uploadCheck = validateUploadFile({ name: file.originalname, size: file.size });
      if (!uploadCheck.valid) {
        res.status(400).json({ error: uploadCheck.error || 'Unsupported replacement file.' });
        return;
      }

      const existingVersions = await db
        .select()
        .from(documentVersions)
        .where(eq(documentVersions.documentId, docId));

      // Backfill a baseline snapshot of current version if none existed yet
      if (existingVersions.length === 0) {
        await db.insert(documentVersions).values({
          documentId: docId,
          versionNumber: existing.currentVersion,
          title: existing.title,
          fileName: existing.fileName,
          mimeType: existing.mimeType,
          fileSize: existing.fileSize,
          storagePath: existing.storagePath ?? null,
          content: existing.content,
          summary: existing.summary,
          changeNote: 'Preserved baseline before new file upload',
          changedByUid: existing.ownerUid || dbUser.uid,
          changedByName: existing.ownerName || dbUser.fullName,
          approvedByName: existing.status === 'published' ? existing.approverName : '',
          publishedAt: existing.lastPublishedAt,
          isOfficialLatest: existing.status === 'published',
          status: existing.status,
        });
      }

      const fileName = sanitizeFileName(file.originalname || existing.fileName || 'document.txt');
      const mimeType = file.mimetype || existing.mimeType || 'application/octet-stream';
      const fileSize = file.size || file.buffer.length;
      const dest = resolveSafeUploadPath(fileName);
      fs.writeFileSync(dest, file.buffer);
      destPath = dest;

      const extractionResult = await extractServerDocumentText(file.buffer, fileName, mimeType);
      let extractedText = extractionResult.text;
      if (!extractedText) {
        extractedText = `Uploaded file "${fileName}" (${mimeType}, ${fileSize} bytes).`;
      }

      const nextTitle =
        typeof req.body.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : existing.title;
      const nextSummary =
        typeof req.body.summary === 'string' && req.body.summary.trim()
          ? req.body.summary.trim()
          : extractedText.replace(/\s+/g, ' ').slice(0, 220) || existing.summary;
      const noteText =
        String(req.body.changeNote || '').trim() ||
        `Uploaded replacement file "${fileName}" (${fileSize} bytes)`;
      const submitForReview = req.body.submitForReview === 'true' || req.body.submitForReview === true;
      const maxExistingVer = existingVersions.reduce((m, v) => Math.max(m, v.versionNumber), existing.currentVersion);
      const nextVerNum = Math.max(existing.currentVersion, maxExistingVer) + 1;
      nextVersionNumber = nextVerNum;
      const nextStatus =
        submitForReview
          ? 'in_review'
          : existing.status === 'published' || existing.status === 'approved'
            ? 'draft'
            : existing.status;

      const updatedEmbedding = await generateEmbedding(
        `${nextTitle}\n${nextSummary}\n${extractedText.slice(0, 4000)}`,
        3500,
      );

      // Ensure baseline binary is preserved in PostgreSQL if it was only on disk before
      if (existing.storagePath) {
        const existingResolved = path.resolve(existing.storagePath);
        if (hasNonEmptyDiskFile(existingResolved)) {
          const alreadyStored = await loadDocumentBinaryFromDb(docId, existing.currentVersion);
          if (!alreadyStored) {
            await persistDocumentBinaryToDb({
              documentId: docId,
              versionNumber: existing.currentVersion,
              fileName: existing.fileName,
              mimeType: existing.mimeType,
              buffer: fs.readFileSync(existingResolved),
            });
          }
        }
      }

      // Persist replacement binary durably BEFORE mutating documents.currentVersion / documentVersions
      const persistedNewVer = await persistDocumentBinaryToDb({
        documentId: docId,
        versionNumber: nextVerNum,
        fileName,
        mimeType,
        buffer: file.buffer,
      });
      if (!persistedNewVer.ok && !persistedNewVer.skipped) {
        throw new Error(`Failed to persist replacement version binary durably: ${persistedNewVer.error || 'database error'}`);
      }

      await db
        .update(documentVersions)
        .set({ isOfficialLatest: false })
        .where(eq(documentVersions.documentId, docId));

      const [newVersion] = await db
        .insert(documentVersions)
        .values({
          documentId: docId,
          versionNumber: nextVerNum,
          title: nextTitle,
          fileName,
          mimeType,
          fileSize,
          storagePath: dest,
          content: extractedText,
          summary: nextSummary,
          changeNote: noteText,
          changedByUid: dbUser.uid,
          changedByName: dbUser.fullName,
          approvedByName: '',
          publishedAt: null,
          isOfficialLatest: false,
          status: nextStatus,
        })
        .returning();
      insertedVersionId = newVersion.id;

      const [updatedDoc] = await db
        .update(documents)
        .set({
          title: nextTitle,
          fileName,
          mimeType,
          fileSize,
          storagePath: dest,
          content: extractedText,
          summary: nextSummary,
          embedding: updatedEmbedding,
          currentVersion: nextVerNum,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, docId))
        .returning();

      invalidateDocumentCache();

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'document.version_uploaded',
        resourceType: 'document',
        resourceId: String(docId),
        details: {
          title: updatedDoc.title,
          version: nextVerNum,
          fileName,
          fileSize,
          changeNote: noteText,
          status: nextStatus,
        },
      });

      await notifyTrackedCollectionsNewVersion({
        docId,
        docTitle: updatedDoc.title,
        versionNumber: nextVerNum,
        actor: dbUser,
        changeNote: noteText,
      });

      if (submitForReview) {
        await notifyApprovalAssigned({ doc: updatedDoc, actor: dbUser });
      }

      const { embedding: _emb, ...cleanDoc } = updatedDoc;
      res.status(201).json({ document: cleanDoc, version: newVersion });
    } catch (error) {
      console.error('Replace document version failed, rolling back version artifacts:', error);
      unlinkSafeUploadFile(destPath);
      if (targetDocId && nextVersionNumber) {
        try {
          await db
            .delete(documentFiles)
            .where(
              and(
                eq(documentFiles.documentId, targetDocId),
                eq(documentFiles.versionNumber, nextVersionNumber),
              ),
            );
        } catch {
          // ignore
        }
      }
      if (insertedVersionId) {
        try {
          await db.delete(documentVersions).where(eq(documentVersions.id, insertedVersionId));
        } catch {
          // ignore
        }
      }
      res.status(500).json({ error: 'Failed to upload new document version.' });
    }
  });

  app.post('/api/app/documents/bulk', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'bulk_actions')) {
        res.status(403).json({
          error: `${getRoleLabel(dbUser.role)} role does not have permission to perform bulk document actions.`,
        });
        return;
      }

      const rawIds: unknown[] = Array.isArray(req.body.documentIds) ? req.body.documentIds : [];
      const docIds = Array.from(
        new Set(rawIds.map((v) => Number(v)).filter((n) => isPgInt32Id(n))),
      ).slice(0, 100);
      const action = String(req.body.action || '').trim();

      if (docIds.length === 0) {
        res.status(400).json({ error: 'Select at least one persisted workspace document.' });
        return;
      }
      if (!['move_collection', 'add_tag', 'archive', 'delete', 'change_status'].includes(action)) {
        res.status(400).json({ error: 'Unsupported bulk action.' });
        return;
      }

      const targetStatus = String(req.body.status || '').trim();
      const bulkPerm = canPerformBulkAction(dbUser.role, action, targetStatus);
      if (!bulkPerm.allowed) {
        res.status(403).json({ error: bulkPerm.reason || 'Bulk action not permitted for your role.' });
        return;
      }

      const targetDocs = await db.select().from(documents).where(inArray(documents.id, docIds));
      if (targetDocs.length === 0) {
        res.status(404).json({ error: 'No matching documents found.' });
        return;
      }

      const targetStatusActionMap: Record<string, string> = {
        draft: 'changes_requested',
        in_review: 'submitted',
        approved: 'approved',
        published: 'published',
        archived: 'archived',
      };
      if (action === 'change_status') {
        if (!['draft', 'in_review', 'approved', 'published', 'archived'].includes(targetStatus)) {
          res.status(400).json({ error: 'Invalid approval status selected.' });
          return;
        }
        const govAction = targetStatusActionMap[targetStatus];
        const govPerm = canPerformGovernanceAction(dbUser.role, govAction);
        if (!govPerm.allowed) {
          res.status(403).json({
            error: govPerm.reason || 'Bulk status change not permitted for your role.',
          });
          return;
        }
      }

      const skipped: Array<{ id: number; title: string; reason: string }> = [];
      const eligibleDocs: typeof targetDocs = [];
      for (const doc of targetDocs) {
        if (!canUserAccessDocument(dbUser, doc)) {
          skipped.push({ id: doc.id, title: doc.title, reason: 'No access' });
          continue;
        }
        if (doc.accessLevel === 'private' && dbUser.role !== 'admin' && doc.ownerUid !== dbUser.uid) {
          skipped.push({ id: doc.id, title: doc.title, reason: 'Private to owner' });
          continue;
        }
        if (action === 'change_status') {
          if (doc.status !== targetStatus && !validateGovernanceTransition(doc.status, targetStatus)) {
            skipped.push({
              id: doc.id,
              title: doc.title,
              reason: `Cannot transition directly from ${doc.status} to ${targetStatus}`,
            });
            continue;
          }
          if (targetStatus === 'published') {
            const publishCheck = canPublishAsset({
              actorRole: dbUser.role,
              currentStatus: doc.status,
              ownerName: doc.ownerName,
              isLocalized: doc.isLocalized,
            });
            if (!publishCheck.allowed) {
              skipped.push({
                id: doc.id,
                title: doc.title,
                reason: publishCheck.reason || 'Prior approval required before publishing',
              });
              continue;
            }
          }
        }
        eligibleDocs.push(doc);
      }

      if (eligibleDocs.length === 0) {
        res.status(403).json({
          error: skipped[0]?.reason
            ? `Action blocked for selected documents (${skipped[0].reason}).`
            : 'No eligible documents for this bulk action.',
          skipped,
        });
        return;
      }

      const eligibleIds = eligibleDocs.map((d) => d.id);
      const now = new Date();
      let updatedDocuments: Array<Omit<CachedDocRow, 'embedding'>> = [];
      let deletedIds: number[] = [];
      let updatedCollections: Awaited<ReturnType<typeof loadHydratedCollections>> | undefined;

      if (action === 'move_collection') {
        const collectionId = Number(req.body.collectionId);
        if (!isPgInt32Id(collectionId)) {
          res.status(400).json({ error: 'Select a target Collection.' });
          return;
        }
        const [col] = await db.select().from(collections).where(eq(collections.id, collectionId)).limit(1);
        if (!col) {
          res.status(404).json({ error: 'Target Collection not found.' });
          return;
        }
        const existingItems = await db
          .select()
          .from(collectionItems)
          .where(eq(collectionItems.collectionId, collectionId));
        const existingDocIds = new Set(
          existingItems.map((it) => it.documentId).filter((id): id is number => Boolean(id)),
        );
        let sortOrder = existingItems.reduce((m, it) => Math.max(m, it.sortOrder), 0);

        const toInsert = eligibleDocs
          .filter((doc) => !existingDocIds.has(doc.id))
          .map((doc) => {
            sortOrder += 1;
            return {
              collectionId,
              documentId: doc.id,
              title: doc.title,
              url: doc.sourceUrl || '',
              sourceApp: doc.sourceApp || 'knowledge_library',
              fileName: doc.fileName || '',
              description: doc.summary || '',
              sortOrder,
              addedByName: dbUser.fullName,
            };
          });

        if (toInsert.length > 0) {
          await db.insert(collectionItems).values(toInsert);
          await db.update(collections).set({ updatedAt: now }).where(eq(collections.id, collectionId));
        }

        updatedCollections = await loadHydratedCollections();
        updatedDocuments = eligibleDocs.map(({ embedding: _emb, ...clean }) => clean);

        await Promise.all(
          eligibleDocs.map((doc) =>
            writeAuditLog({
              actorUid: dbUser.uid,
              actorName: dbUser.fullName,
              actorEmail: dbUser.email,
              action: 'document.bulk_move_collection',
              resourceType: 'document',
              resourceId: String(doc.id),
              details: { collectionId, collectionName: col.name, title: doc.title },
            }),
          ),
        );
      } else if (action === 'add_tag') {
        const tag = String(req.body.tag || '').trim().toLowerCase();
        if (!tag) {
          res.status(400).json({ error: 'Enter a tag to apply.' });
          return;
        }
        const results = await Promise.all(
          eligibleDocs.map(async (doc) => {
            const nextTags = Array.from(new Set([...(doc.tags ?? []), tag]));
            const [updated] = await db
              .update(documents)
              .set({ tags: nextTags, updatedAt: now })
              .where(eq(documents.id, doc.id))
              .returning();
            await writeAuditLog({
              actorUid: dbUser.uid,
              actorName: dbUser.fullName,
              actorEmail: dbUser.email,
              action: 'document.bulk_tag_added',
              resourceType: 'document',
              resourceId: String(doc.id),
              details: { tag, title: doc.title },
            });
            const { embedding: _emb, ...clean } = updated;
            return clean;
          }),
        );
        updatedDocuments = results;
      } else if (action === 'archive') {
        const updatedRows = await db
          .update(documents)
          .set({ status: 'archived', isOutdated: false, updatedAt: now })
          .where(inArray(documents.id, eligibleIds))
          .returning();
        await db
          .update(documentVersions)
          .set({ isOfficialLatest: false })
          .where(inArray(documentVersions.documentId, eligibleIds));
        updatedDocuments = updatedRows.map(({ embedding: _emb, ...clean }) => clean);
        await Promise.all(
          updatedRows.map((doc) =>
            writeAuditLog({
              actorUid: dbUser.uid,
              actorName: dbUser.fullName,
              actorEmail: dbUser.email,
              action: 'document.bulk_archived',
              resourceType: 'document',
              resourceId: String(doc.id),
              details: { title: doc.title, previousStatus: targetDocs.find((t) => t.id === doc.id)?.status },
            }),
          ),
        );
      } else if (action === 'change_status') {
        const nextReview = targetStatus === 'published' ? computeNextQuarterlyReviewDate(now) : undefined;
        const results = await Promise.all(
          eligibleDocs.map(async (doc) => {
            if (targetStatus === 'published') {
              if (doc.assetKey) {
                await db
                  .update(documents)
                  .set({ status: 'archived', updatedAt: now })
                  .where(
                    and(
                      eq(documents.assetKey, doc.assetKey),
                      eq(documents.country, doc.country),
                      eq(documents.status, 'published'),
                      ne(documents.id, doc.id),
                    ),
                  );
              }
              await db
                .update(documentVersions)
                .set({ status: 'archived', isOfficialLatest: false })
                .where(
                  and(
                    eq(documentVersions.documentId, doc.id),
                    eq(documentVersions.isOfficialLatest, true),
                  ),
                );
              await db
                .update(documentVersions)
                .set({
                  status: 'published',
                  isOfficialLatest: true,
                  approvedByName: dbUser.fullName,
                  publishedAt: now,
                })
                .where(
                  and(
                    eq(documentVersions.documentId, doc.id),
                    eq(documentVersions.versionNumber, doc.currentVersion),
                  ),
                );
            }
            const [updated] = await db
              .update(documents)
              .set({
                status: targetStatus,
                approverName:
                  targetStatus === 'approved' || targetStatus === 'published'
                    ? dbUser.fullName
                    : doc.approverName,
                lastPublishedAt: targetStatus === 'published' ? now : doc.lastPublishedAt,
                nextReviewDate: nextReview ?? doc.nextReviewDate,
                verificationStatus:
                  targetStatus === 'published' ? 'verified' : doc.verificationStatus,
                verifiedByUid: targetStatus === 'published' ? dbUser.uid : doc.verifiedByUid,
                verifiedByName: targetStatus === 'published' ? dbUser.fullName : doc.verifiedByName,
                verifiedAt: targetStatus === 'published' ? now : doc.verifiedAt,
                verifiedUntil:
                  targetStatus === 'published' ? (nextReview ?? doc.verifiedUntil) : doc.verifiedUntil,
                isOutdated:
                  targetStatus === 'archived'
                    ? false
                    : targetStatus === 'published'
                      ? false
                      : doc.isOutdated,
                updatedAt: now,
              })
              .where(eq(documents.id, doc.id))
              .returning();
            await writeAuditLog({
              actorUid: dbUser.uid,
              actorName: dbUser.fullName,
              actorEmail: dbUser.email,
              action: 'document.bulk_status_changed',
              resourceType: 'document',
              resourceId: String(doc.id),
              details: { from: doc.status, to: targetStatus, title: doc.title },
            });
            if (targetStatus === 'in_review' && doc.status !== 'in_review') {
              await notifyApprovalAssigned({ doc: updated, actor: dbUser });
            }
            const { embedding: _emb, ...clean } = updated;
            return clean;
          }),
        );
        updatedDocuments = results;
      } else if (action === 'delete') {
        const candidatePaths = Array.from(
          new Set(eligibleDocs.map((d) => d.storagePath).filter((p): p is string => Boolean(p))),
        );
        await db.delete(documents).where(inArray(documents.id, eligibleIds));
        deletedIds = eligibleIds;

        if (candidatePaths.length > 0) {
          const [remainingDocs, remainingVers] = await Promise.all([
            db.select({ storagePath: documents.storagePath }).from(documents),
            db.select({ storagePath: documentVersions.storagePath }).from(documentVersions),
          ]);
          const stillUsed = new Set(
            [...remainingDocs, ...remainingVers]
              .map((r) => r.storagePath)
              .filter((p): p is string => Boolean(p)),
          );
          for (const p of candidatePaths) {
            if (stillUsed.has(p)) continue;
            try {
              const resolved = path.resolve(p);
              if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
                fs.unlinkSync(resolved);
              }
            } catch {
              // ignore cleanup errors
            }
          }
        }

        await Promise.all(
          eligibleDocs.map((doc) =>
            writeAuditLog({
              actorUid: dbUser.uid,
              actorName: dbUser.fullName,
              actorEmail: dbUser.email,
              action: 'document.bulk_deleted',
              resourceType: 'document',
              resourceId: String(doc.id),
              details: { title: doc.title, fileName: doc.fileName },
            }),
          ),
        );
      }

      invalidateDocumentCache();
      for (const delId of deletedIds) {
        syncEventHub.broadcastDocumentRemoved({
          documentId: delId,
          sourceApp: 'knowledge_library',
          reason: 'deleted',
        });
      }
      for (const docRow of updatedDocuments) {
        syncEventHub.broadcastDocumentUpserted(docRow);
      }
      res.json({
        action,
        updatedCount: action === 'delete' ? deletedIds.length : updatedDocuments.length,
        updatedDocuments,
        deletedIds,
        skipped,
        collections: updatedCollections,
      });
    } catch (error) {
      console.error('Bulk document action failed:', error);
      res.status(500).json({ error: 'Failed to execute bulk action.' });
    }
  });

  app.patch('/api/app/documents/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'edit_documents')) {
        res.status(403).json({
          error: `${getRoleLabel(dbUser.role)} role does not have permission to edit documents or metadata.`,
        });
        return;
      }
      const [existing] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, existing)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }
      if (existing.accessLevel === 'private' && dbUser.role !== 'admin' && existing.ownerUid !== dbUser.uid) {
        res.status(403).json({ error: 'Only the document owner or administrator can modify a private document.' });
        return;
      }

      const createNewVersion = Boolean(req.body.createNewVersion);
      const contentModified =
        (typeof req.body.content === 'string' && req.body.content !== existing.content) ||
        (typeof req.body.title === 'string' && req.body.title.trim() !== existing.title);

      // Strict Governance Principle: Published content must NEVER be silently overwritten without a new version + approval cycle!
      if (!canDirectlyEditContent(existing.status) && contentModified && !createNewVersion) {
        await writeAuditLog({
          actorUid: dbUser.uid,
          actorName: dbUser.fullName,
          actorEmail: dbUser.email,
          action: 'governance.unapproved_edit_blocked',
          resourceType: 'document',
          resourceId: String(docId),
          details: { title: existing.title, attemptedBy: dbUser.role },
        });
        res.status(409).json({
          error:
            'Official Published assets cannot be modified directly. Save as a new Draft version to trigger a formal Review → Approve → Publish cycle.',
        });
        return;
      }

      const nextVersionNum = createNewVersion ? existing.currentVersion + 1 : existing.currentVersion;
      const nextStatus =
        !canDirectlyEditContent(existing.status) && createNewVersion ? 'draft' : existing.status;
      const nextTitle =
        typeof req.body.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : existing.title;
      const nextContent = typeof req.body.content === 'string' ? req.body.content : existing.content;
      const nextSummary = typeof req.body.summary === 'string' ? req.body.summary : existing.summary;
      const nextReviewDate =
        typeof req.body.nextReviewDate === 'string'
          ? req.body.nextReviewDate
          : existing.nextReviewDate;

      const nextAccessLevel =
        typeof req.body.accessLevel === 'string' && ALLOWED_ACCESS_LEVELS.has(req.body.accessLevel)
          ? req.body.accessLevel
          : existing.accessLevel;
      const nextAllowedDepartments =
        req.body.allowedDepartments !== undefined
          ? parseAllowedDepartments(req.body.allowedDepartments, existing.department || 'Operations')
          : existing.allowedDepartments;

      const permissionsChanged =
        nextAccessLevel !== existing.accessLevel ||
        JSON.stringify(nextAllowedDepartments) !== JSON.stringify(existing.allowedDepartments);

      const updatedEmbedding =
        createNewVersion && nextContent !== existing.content
          ? await generateEmbedding(`${nextTitle}\n${nextSummary}\n${nextContent.slice(0, 4000)}`)
          : existing.embedding;

      const [updated] = await db
        .update(documents)
        .set({
          title: nextTitle,
          content: nextContent,
          summary: nextSummary,
          folder: typeof req.body.folder === 'string' ? req.body.folder : existing.folder,
          categoryId:
            req.body.categoryId !== undefined
              ? req.body.categoryId
                ? Number(req.body.categoryId)
                : null
              : existing.categoryId,
          subcategory:
            typeof req.body.subcategory === 'string' ? req.body.subcategory : existing.subcategory,
          serviceLine:
            typeof req.body.serviceLine === 'string' ? req.body.serviceLine : existing.serviceLine,
          dealStage:
            typeof req.body.dealStage === 'string' ? req.body.dealStage : existing.dealStage,
          department:
            typeof req.body.department === 'string' ? req.body.department : existing.department,
          country: typeof req.body.country === 'string' ? req.body.country : existing.country,
          industry: typeof req.body.industry === 'string' ? req.body.industry : existing.industry,
          accessLevel: nextAccessLevel,
          allowedDepartments: nextAllowedDepartments,
          tags: Array.isArray(req.body.tags) ? req.body.tags : existing.tags,
          ownerName:
            typeof req.body.ownerName === 'string' ? req.body.ownerName : existing.ownerName,
          ownerTeam:
            typeof req.body.ownerTeam === 'string' ? req.body.ownerTeam : existing.ownerTeam,
          reviewerName:
            typeof req.body.reviewerName === 'string'
              ? req.body.reviewerName
              : existing.reviewerName,
          approverName:
            typeof req.body.approverName === 'string'
              ? req.body.approverName
              : existing.approverName,
          status: nextStatus,
          nextReviewDate,
          isOutdated: nextStatus === 'archived' ? false : isDocumentOutdated(nextReviewDate, undefined, nextStatus),
          currentVersion: nextVersionNum,
          embedding: updatedEmbedding,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, docId))
        .returning();

      invalidateDocumentCache();
      syncEventHub.broadcastDocumentUpserted(updated);

      if (createNewVersion) {
        await db
          .update(documentVersions)
          .set({ isOfficialLatest: false })
          .where(eq(documentVersions.documentId, docId));
        await db.insert(documentVersions).values({
          documentId: docId,
          versionNumber: nextVersionNum,
          title: updated.title,
          fileName: updated.fileName,
          mimeType: updated.mimeType,
          fileSize: existing.storagePath
            ? existing.fileSize || Buffer.byteLength(updated.content || '', 'utf8')
            : Buffer.byteLength(updated.content || '', 'utf8'),
          storagePath: existing.storagePath ?? null,
          content: updated.content,
          summary: updated.summary,
          changeNote: String(
            req.body.changeNote ||
              `Created Draft v${nextVersionNum} for formal review & approval`,
          ),
          changedByUid: dbUser.uid,
          changedByName: dbUser.fullName,
          approvedByName: '',
          publishedAt: null,
          isOfficialLatest: false,
          status: nextStatus,
        });

        // Keep durable binary synced to the newly created version when metadata/content updates without re-upload
        if (existing.storagePath) {
          let carriedBuf: Buffer | null = null;
          const resolved = path.resolve(existing.storagePath);
          if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
            carriedBuf = fs.readFileSync(resolved);
          }
          if (!carriedBuf) {
            const pgExisting =
              (await loadDocumentBinaryFromDb(docId, existing.currentVersion)) ??
              (await loadDocumentBinaryFromDb(docId));
            if (pgExisting?.buffer) {
              carriedBuf = pgExisting.buffer;
              rehydrateDiskCacheBestEffort(existing.storagePath, carriedBuf);
            }
          }
          if (carriedBuf && carriedBuf.length > 0 && carriedBuf.length <= MAX_DB_FILE_BYTES) {
            const persisted = await persistDocumentBinaryToDb({
              documentId: docId,
              versionNumber: nextVersionNum,
              fileName: updated.fileName || existing.fileName,
              mimeType: updated.mimeType || existing.mimeType,
              buffer: carriedBuf,
            });
            if (!persisted.ok && !persisted.skipped) {
              throw new Error(
                `Failed to copy document binary to v${nextVersionNum}: ${persisted.error || 'database error'}`,
              );
            }
          }
        }
      }

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: createNewVersion
          ? 'document.version_created'
          : permissionsChanged
            ? 'document.permissions_updated'
            : 'document.updated',
        resourceType: 'document',
        resourceId: String(docId),
        details: {
          title: updated.title,
          version: nextVersionNum,
          status: nextStatus,
          accessLevel: updated.accessLevel,
          allowedDepartments: updated.allowedDepartments,
        },
      });

      if (createNewVersion) {
        await notifyTrackedCollectionsNewVersion({
          docId,
          docTitle: updated.title,
          versionNumber: nextVersionNum,
          actor: dbUser,
          changeNote: typeof req.body.changeNote === 'string' ? req.body.changeNote : '',
        });
      }

      const { embedding: _emb, ...clean } = updated;
      res.json({ document: clean });
    } catch (error) {
      console.error('Update document failed:', error);
      res.status(500).json({ error: 'Failed to update document.' });
    }
  });

  // Controlled Country Localization Request (Country Heads / Regional Teams → Brand/Marketing & Approver)
  app.post('/api/app/documents/:id/localize', requireAuth, async (req: AuthRequest, res) => {
    try {
      const masterId = Number(req.params.id);
      if (!isPgInt32Id(masterId)) {
        res.status(404).json({ error: 'Master asset not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'request_localization')) {
        res.status(403).json({
          error: `${getRoleLabel(dbUser.role)} role does not have permission to request document localizations.`,
        });
        return;
      }
      const [master] = await db.select().from(documents).where(eq(documents.id, masterId)).limit(1);
      if (!master) {
        res.status(404).json({ error: 'Master asset not found.' });
        return;
      }

      const targetCountry = String(req.body.country || '').trim();
      const notes = String(req.body.notes || '').trim();
      if (!targetCountry) {
        res.status(400).json({ error: 'Target country is required for localization.' });
        return;
      }

      const [countryCat] = await db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'country-pitch-decks'))
        .limit(1);

      const localizedTitle =
        String(req.body.title || '').trim() ||
        `${master.title.replace(/\(.*?\)/g, '').trim()} — ${targetCountry} Localized`;
      const localizedContent = `${master.content}\n\n## ${targetCountry} Localization Notes\n- Requested by: ${dbUser.fullName} (${dbUser.role})\n- Linked Global Master: ${master.title} (v${master.currentVersion})\n- Localization Scope: ${notes || `Regional compliance, local references, and market positioning for ${targetCountry}.`}`;

      const [created] = await db
        .insert(documents)
        .values({
          title: localizedTitle,
          fileName: `${targetCountry.toLowerCase()}-${master.fileName}`,
          mimeType: master.mimeType,
          fileSize: Buffer.byteLength(localizedContent, 'utf8'),
          folder: `/Country Pitch Decks/${targetCountry}`,
          categoryId: countryCat?.id ?? master.categoryId,
          subcategory: targetCountry,
          serviceLine: master.serviceLine,
          dealStage: master.dealStage,
          sourceApp: 'knowledge_library',
          sourceUrl: '',
          country: targetCountry,
          industry: master.industry,
          department: 'Brand/Marketing',
          docType: master.docType,
          ownerUid: master.ownerUid || dbUser.uid,
          ownerName: master.ownerName || 'Ajay Samuel A',
          ownerTeam: 'Brand/Marketing',
          reviewerName: 'Ajay Samuel A',
          reviewerTeam: 'Brand/Marketing',
          approverName: master.approverName || 'Geraldine Viji Cruz Xavio',
          status: 'in_review',
          accessLevel: 'public',
          allowedDepartments: ['Brand/Marketing', 'Regional Sales', 'Sales'],
          tags: Array.from(new Set([...(master.tags ?? []), targetCountry.toLowerCase(), 'localized'])),
          summary: `Controlled ${targetCountry} localization of "${master.title}" submitted by ${dbUser.fullName} for Brand/Marketing consistency review and Content Approver sign-off.`,
          content: localizedContent,
          currentVersion: 1,
          reviewFrequency: 'quarterly',
          lastPublishedAt: null,
          nextReviewDate: computeNextQuarterlyReviewDate(),
          isOutdated: false,
          assetKey: `${master.assetKey || `master-${master.id}`}-${targetCountry.toLowerCase()}`,
          masterAssetId: master.id,
          isLocalized: true,
          isAuthorizedLocalization: true,
          migrationStatus: 'native',
        })
        .returning();

      await db.insert(documentVersions).values({
        documentId: created.id,
        versionNumber: 1,
        title: created.title,
        fileName: created.fileName,
        mimeType: created.mimeType,
        fileSize: created.fileSize,
        storagePath: null,
        content: created.content,
        summary: created.summary,
        changeNote: `Localization request for ${targetCountry} linked to Master #${master.id}`,
        changedByUid: dbUser.uid,
        changedByName: dbUser.fullName,
        approvedByName: '',
        publishedAt: null,
        isOfficialLatest: false,
        status: 'in_review',
      });

      await db.insert(approvalActions).values({
        documentId: created.id,
        action: 'submitted',
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorRole: dbUser.role,
        comment: `Requested ${targetCountry} localization from Master "${master.title}". Routed to Brand/Marketing & Content Approver.`,
      });

      const notif = await createHubNotification({
        eventType: 'submitted_for_review',
        title: `Country Localization Requested: ${targetCountry}`,
        message: `${dbUser.fullName} submitted "${created.title}" for Brand/Marketing review and Content Approver sign-off.`,
        documentId: created.id,
      });

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'localization.requested',
        resourceType: 'document',
        resourceId: String(created.id),
        details: { masterId: master.id, targetCountry },
      });

      const { embedding: _emb, ...clean } = created;
      res.status(201).json({ document: clean, notification: notif });
    } catch (error) {
      console.error('Localization request failed:', error);
      res.status(500).json({ error: 'Failed to create controlled country localization.' });
    }
  });

  app.post('/api/app/documents/:id/governance', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      const action = String(req.body.action || '');
      const comment = String(req.body.comment || '').trim();
      const targetStatusMap: Record<string, string> = {
        submitted: 'in_review',
        approved: 'approved',
        rejected: 'rejected',
        changes_requested: 'draft',
        published: 'published',
        archived: 'archived',
        review_scheduled: doc.status,
      };

      const targetStatus = targetStatusMap[action];
      if (!targetStatus) {
        res.status(400).json({ error: 'Unsupported governance action.' });
        return;
      }

      const govPerm = canPerformGovernanceAction(dbUser.role, action);
      if (!govPerm.allowed) {
        res.status(403).json({ error: govPerm.reason || 'Not authorized for this governance action.' });
        return;
      }

      if (action !== 'review_scheduled' && !validateGovernanceTransition(doc.status, targetStatus)) {
        res.status(400).json({
          error: `Cannot transition document from "${doc.status}" to "${targetStatus}". Follow Draft → Review → Approve → Publish → Notify → Quarterly Review.`,
        });
        return;
      }

      if (action === 'published') {
        const pubCheck = canPublishAsset({
          actorRole: dbUser.role,
          currentStatus: doc.status,
          ownerName: doc.ownerName,
          isLocalized: doc.isLocalized,
        });
        if (!pubCheck.allowed) {
          res.status(403).json({ error: pubCheck.reason });
          return;
        }
      }

      const now = new Date();
      const nextReviewDate =
        action === 'published'
          ? computeNextQuarterlyReviewDate(now)
          : typeof req.body.nextReviewDate === 'string' && req.body.nextReviewDate
            ? req.body.nextReviewDate
            : doc.nextReviewDate;

      // Enforce single official published version per canonical assetKey + country
      let replacedPrior = false;
      if (action === 'published') {
        if (doc.assetKey) {
          const priorSiblings = await db
            .update(documents)
            .set({ status: 'archived', updatedAt: now })
            .where(
              and(
                eq(documents.assetKey, doc.assetKey),
                eq(documents.country, doc.country),
                eq(documents.status, 'published'),
                ne(documents.id, docId),
              ),
            )
            .returning({ id: documents.id });
          if (priorSiblings.length > 0) replacedPrior = true;
        }

        // Archive previous published snapshots for this document
        const archivedVers = await db
          .update(documentVersions)
          .set({ status: 'archived', isOfficialLatest: false })
          .where(and(eq(documentVersions.documentId, docId), eq(documentVersions.isOfficialLatest, true)))
          .returning({ id: documentVersions.id });
        if (archivedVers.length > 0) replacedPrior = true;

        // Mark latest version snapshot as Official Latest with approver & publish timestamp
        await db
          .update(documentVersions)
          .set({
            status: 'published',
            isOfficialLatest: true,
            approvedByName: dbUser.fullName,
            publishedAt: now,
          })
          .where(
            and(
              eq(documentVersions.documentId, docId),
              eq(documentVersions.versionNumber, doc.currentVersion),
            ),
          );
      }

      const [updated] = await db
        .update(documents)
        .set({
          status: targetStatus,
          approverName:
            action === 'approved' || action === 'published' ? dbUser.fullName : doc.approverName,
          lastPublishedAt: action === 'published' ? now : doc.lastPublishedAt,
          nextReviewDate,
          reviewFrequency: 'quarterly',
          verificationStatus:
            action === 'published' ? 'verified' : doc.verificationStatus,
          verifiedByUid: action === 'published' ? dbUser.uid : doc.verifiedByUid,
          verifiedByName: action === 'published' ? dbUser.fullName : doc.verifiedByName,
          verifiedAt: action === 'published' ? now : doc.verifiedAt,
          verifiedUntil: action === 'published' ? nextReviewDate : doc.verifiedUntil,
          isOutdated:
            targetStatus === 'archived'
              ? false
              : isDocumentOutdated(nextReviewDate, undefined, targetStatus),
          updatedAt: now,
        })
        .where(eq(documents.id, docId))
        .returning();

      invalidateDocumentCache();

      const [loggedAction] = await db
        .insert(approvalActions)
        .values({
          documentId: docId,
          action,
          actorUid: dbUser.uid,
          actorName: dbUser.fullName,
          actorRole: dbUser.role,
          comment: comment || `Document ${action.replace('_', ' ')}`,
        })
        .returning();

      // Trigger mandatory in-app + email notification for lifecycle events
      const notifTypeMap: Record<string, { eventType: string; title: string; message: string }> = {
        submitted: {
          eventType: 'submitted_for_review',
          title: `Submitted for Review: ${doc.title}`,
          message: `${dbUser.fullName} submitted v${doc.currentVersion} to ${doc.reviewerTeam || 'Reviewers'}.`,
        },
        approved: {
          eventType: 'approved',
          title: `Approved: ${doc.title}`,
          message: `${dbUser.fullName} approved v${doc.currentVersion}. Ready for official publication.`,
        },
        rejected: {
          eventType: 'rejected',
          title: `Rejected: ${doc.title}`,
          message: `${dbUser.fullName} rejected v${doc.currentVersion}. ${comment || ''}`.trim(),
        },
        changes_requested: {
          eventType: 'changes_requested',
          title: `Changes Requested: ${doc.title}`,
          message: `${dbUser.fullName} requested revisions before approval. ${comment || ''}`.trim(),
        },
        published: {
          eventType: replacedPrior ? 'replaced' : 'published',
          title: replacedPrior
            ? `Official Version Replaced: ${doc.title} (v${doc.currentVersion})`
            : `New Official Asset Published: ${doc.title} (v${doc.currentVersion})`,
          message: `${dbUser.fullName} published v${doc.currentVersion} as the single official version. Previous version auto-archived; next quarterly review set for ${nextReviewDate}.`,
        },
        archived: {
          eventType: 'retired',
          title: `Content Retired / Archived: ${doc.title}`,
          message: `${dbUser.fullName} archived "${doc.title}" (preserved under retention policy).`,
        },
      };

      let createdNotif;
      if (action === 'submitted') {
        await notifyApprovalAssigned({ doc: updated, actor: dbUser });
        createdNotif = await createHubNotification({
          eventType: 'approval_assigned',
          title: `Approval Assigned: ${doc.title}`,
          message: `${dbUser.fullName} submitted v${doc.currentVersion} to ${doc.reviewerTeam || 'Reviewers'} for approval.`,
          documentId: docId,
          targetScreen: 'approvals',
        });
      } else if (notifTypeMap[action]) {
        createdNotif = await createHubNotification({
          ...notifTypeMap[action],
          documentId: docId,
          targetScreen: action === 'approved' ? 'approvals' : 'doc-details',
        });
      }

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: `governance.${action}`,
        resourceType: 'document',
        resourceId: String(docId),
        details: { title: doc.title, from: doc.status, to: targetStatus, comment, replacedPrior },
      });

      const { embedding: _emb, ...clean } = updated;
      res.json({ document: clean, approvalAction: loggedAction, notification: createdNotif });
    } catch (error) {
      console.error('Governance action failed:', error);
      res.status(500).json({ error: 'Failed to execute governance workflow action.' });
    }
  });

  app.post('/api/app/documents/:id/verify', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'verify_content')) {
        res.status(403).json({
          error: 'Only Admins can verify or deprecate content.',
        });
        return;
      }
      const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!doc || !canUserAccessDocument(dbUser, doc)) {
        res.status(404).json({ error: 'Document not accessible.' });
        return;
      }

      const action = String(req.body.action || 'verify');
      const reminderPeriod = String(req.body.reminderPeriod || doc.verificationReminder || '3 months');
      const reason = String(req.body.reason || '');

      let patch: Record<string, unknown> = { updatedAt: new Date() };
      if (action === 'verify') {
        const nextUntil = computeVerifiedUntilDate(reminderPeriod);
        patch = {
          ...patch,
          verificationStatus: 'verified',
          verifiedByUid: dbUser.uid,
          verifiedByName: dbUser.fullName,
          verifiedAt: new Date(),
          verificationReminder: reminderPeriod,
          verifiedUntil: nextUntil,
          nextReviewDate: nextUntil,
          isOutdated: false,
          verificationReason: '',
          verificationRequestedBy: '',
        };
      } else if (action === 'deprecate') {
        patch = {
          ...patch,
          verificationStatus: 'deprecated',
          verifiedByUid: dbUser.uid,
          verifiedByName: dbUser.fullName,
          verifiedAt: new Date(),
          verificationReason: reason || 'Deprecated by content owner',
        };
      } else if (action === 'request') {
        patch = {
          ...patch,
          verificationStatus: 'unverified',
          verificationReason: reason || 'Verification requested',
          verificationRequestedBy: dbUser.fullName,
        };
      } else if (action === 'toggle_sticky') {
        patch = {
          ...patch,
          hideStickyTab: Boolean(req.body.hideStickyTab),
        };
      }

      const [updated] = await db
        .update(documents)
        .set(patch)
        .where(eq(documents.id, docId))
        .returning();

      invalidateDocumentCache();
      syncEventHub.broadcastDocumentUpserted(updated);

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: `document.verification_${action}`,
        resourceType: 'document',
        resourceId: String(docId),
        details: { title: doc.title, verificationStatus: updated.verificationStatus, reminderPeriod },
      });

      const { embedding: _emb, ...clean } = updated;
      res.json({ document: clean });
    } catch (error) {
      console.error('Document verification action failed:', error);
      res.status(500).json({ error: 'Failed to update document verification.' });
    }
  });

  // Bulk verify multiple documents at once (Admin-only governance automation)
  app.post('/api/app/verification/bulk-verify', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'verify_content')) {
        res.status(403).json({ error: 'Only Admins can bulk-verify documents.' });
        return;
      }

      const rawIds: unknown[] = Array.isArray(req.body?.documentIds) ? req.body.documentIds : [];
      const docIds = Array.from(
        new Set(
          rawIds
            .map((v) => Number(v))
            .filter((n) => isPgInt32Id(n)),
        ),
      ).slice(0, 100);

      if (docIds.length === 0) {
        res.status(400).json({ error: 'Select at least one document to verify.' });
        return;
      }

      const reminderPeriod = String(req.body?.reminderPeriod || '3 months').trim() || '3 months';
      const verifiedUntil = computeVerifiedUntilDate(reminderPeriod);
      const now = new Date();

      const updatedRows = await db
        .update(documents)
        .set({
          verificationStatus: 'verified',
          verifiedByUid: dbUser.uid,
          verifiedByName: dbUser.fullName,
          verifiedAt: now,
          verificationReminder: reminderPeriod,
          verifiedUntil,
          nextReviewDate: verifiedUntil,
          verificationReason: '',
          verificationRequestedBy: '',
          isOutdated: false,
          updatedAt: now,
        })
        .where(inArray(documents.id, docIds))
        .returning();

      invalidateDocumentCache();

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'document.verification_bulk_verify',
        resourceType: 'document',
        resourceId: docIds.join(','),
        details: {
          count: updatedRows.length,
          reminderPeriod,
          verifiedUntil,
        },
      });

      res.json({
        updatedCount: updatedRows.length,
        verifiedUntil,
        documents: updatedRows.map(({ embedding: _emb, ...rest }) => rest),
      });
    } catch (error) {
      console.error('Bulk verify failed:', error);
      res.status(500).json({ error: 'Failed to bulk-verify documents.' });
    }
  });

  // Send overdue / unverified review reminders to document owners & reviewers (Admin-only)
  app.post('/api/app/verification/send-reminders', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'verify_content')) {
        res.status(403).json({ error: 'Only Admins can send overdue review reminders.' });
        return;
      }

      const allDocs = await db.select().from(documents);
      const requestedIds = Array.isArray(req.body?.documentIds)
        ? new Set(req.body.documentIds.map((v: unknown) => Number(v)).filter((n: number) => isPgInt32Id(n)))
        : null;

      const targetDocs = allDocs.filter((d) => {
        if (d.status === 'archived') return false;
        if (requestedIds && requestedIds.size > 0) return requestedIds.has(d.id);
        if (['draft', 'in_review', 'approved', 'rejected'].includes(String(d.status || ''))) {
          return false;
        }
        const outdated = d.isOutdated || isDocumentOutdated(d.nextReviewDate, undefined, d.status);
        return outdated || d.verificationStatus === 'unverified';
      });

      if (targetDocs.length === 0) {
        res.json({ remindersSent: 0, documentCount: 0, message: 'No overdue or unverified documents need reminders right now.' });
        return;
      }

      const allUsers = await db.select().from(users);
      const userByUid = new Map(allUsers.map((u) => [u.uid, u]));
      const recentCutoff = Date.now() - 12 * 60 * 60 * 1000;
      const force = Boolean(req.body?.force);
      const existingNotifs = await db
        .select()
        .from(notifications)
        .where(eq(notifications.eventType, 'verification_reminder'));

      let remindersSent = 0;
      const remindedDocIds: number[] = [];
      const createdNotifications: Array<typeof notifications.$inferSelect> = [];
      const customNote =
        typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 240) : '';

      for (const doc of targetDocs.slice(0, 50)) {
        const alreadySentRecently =
          !force &&
          existingNotifs.some(
            (n) =>
              n.documentId === doc.id &&
              new Date(n.createdAt).getTime() >= recentCutoff,
          );
        if (alreadySentRecently) continue;

        const recipientUid = doc.ownerUid || doc.reviewerUid || 'all';
        const recipientUser = recipientUid !== 'all' ? userByUid.get(recipientUid) : undefined;
        const [inserted] = await db
          .insert(notifications)
          .values({
            recipientUid,
            recipientEmail: recipientUser?.email || 'sridhar@1cloudhub.com',
            eventType: 'verification_reminder',
            title: `Review Reminder: ${doc.title}`,
            message: `${dbUser.fullName} requested a freshness review for "${doc.title}" (${
              doc.verificationStatus === 'unverified' ? 'currently unverified' : 'review date overdue'
            })${customNote ? ` — ${customNote}` : ''}.`,
            documentId: doc.id,
            channel: 'in_app_and_email',
            emailStatus: 'queued',
            targetScreen: 'verification',
          })
          .returning();
        if (inserted) createdNotifications.push(inserted);
        remindedDocIds.push(doc.id);
        remindersSent += 1;
      }

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'verification.reminders_sent',
        resourceType: 'verification',
        resourceId: remindedDocIds.length === 1 ? String(remindedDocIds[0]) : 'bulk',
        details: { remindersSent, remindedDocIds, candidateDocuments: targetDocs.length },
      });

      res.json({
        remindersSent,
        remindedDocIds,
        notifications: createdNotifications,
        documentCount: targetDocs.length,
        message:
          remindersSent > 0
            ? `Sent ${remindersSent} review reminder${remindersSent === 1 ? '' : 's'} to document owners.`
            : 'Reminders were already sent in the last 12 hours for all matching documents.',
      });
    } catch (error) {
      console.error('Send verification reminders failed:', error);
      res.status(500).json({ error: 'Failed to send verification reminders.' });
    }
  });

  app.get('/api/app/governance/staleness-reminders', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'verify_content')) {
        res.status(403).json({ error: 'Only Admins can view governance staleness reminders.' });
        return;
      }
      const allNotifs = await db
        .select()
        .from(notifications)
        .where(eq(notifications.eventType, 'verification_reminder'))
        .orderBy(desc(notifications.createdAt))
        .limit(300);

      const lastRemindedByDocId: Record<number, string> = {};
      for (const n of allNotifs) {
        if (n.documentId && !lastRemindedByDocId[n.documentId]) {
          lastRemindedByDocId[n.documentId] =
            n.createdAt?.toISOString?.() ?? new Date().toISOString();
        }
      }
      res.json({ lastRemindedByDocId });
    } catch (error) {
      console.error('Load staleness reminders failed:', error);
      res.status(500).json({ error: 'Failed to load staleness reminder history.' });
    }
  });

  // Saved Deal Kits CRUD (Sales / Presales / Delivery / Admin)
  app.get('/api/app/deal-kits', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const kits = await loadVisibleDealKits(dbUser);
      res.json({ dealKits: kits });
    } catch (error) {
      console.error('List deal kits failed:', error);
      res.status(500).json({ error: 'Failed to load deal kits.' });
    }
  });

  app.post('/api/app/deal-kits', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const name = String(req.body?.name || '').trim().slice(0, 120);
      const description = String(req.body?.description || '').trim().slice(0, 400);
      const stage = String(req.body?.stage || 'Discovery').trim().slice(0, 60) || 'Discovery';
      const audience = String(req.body?.audience || getRoleLabel(dbUser.role)).trim().slice(0, 60);
      const rawDocIds: unknown[] = Array.isArray(req.body?.documentIds) ? req.body.documentIds : [];
      const docIds = Array.from(
        new Set(rawDocIds.map((v) => Number(v)).filter((n) => isPgInt32Id(n))),
      ).slice(0, 25);

      if (!name) {
        res.status(400).json({ error: 'Deal Kit name is required.' });
        return;
      }
      if (docIds.length === 0) {
        res.status(400).json({ error: 'Select at least one document for this Deal Kit.' });
        return;
      }

      // Only Admin or Presales can publish team-shared Deal Kits; Sales/Delivery create personal Deal Kit shortcuts
      const canShareWithTeam = dbUser.role === 'admin' || dbUser.role === 'presales';
      const isShared = canShareWithTeam ? Boolean(req.body?.isShared) : false;

      const [created] = await db
        .insert(dealKits)
        .values({
          name,
          description,
          stage,
          audience,
          documentIds: docIds,
          creatorUid: dbUser.uid,
          creatorName: dbUser.fullName,
          isShared,
        })
        .returning();

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'deal_kit.created',
        resourceType: 'deal_kit',
        resourceId: String(created.id),
        details: { name: created.name, stage: created.stage, count: docIds.length, isShared },
      });

      res.status(201).json({ dealKit: created });
    } catch (error) {
      console.error('Create deal kit failed:', error);
      res.status(500).json({ error: 'Failed to save deal kit.' });
    }
  });

  app.delete('/api/app/deal-kits/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const kitId = Number(req.params.id);
      if (!isPgInt32Id(kitId)) {
        res.status(404).json({ error: 'Deal kit not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [existing] = await db.select().from(dealKits).where(eq(dealKits.id, kitId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Deal kit not found.' });
        return;
      }
      if (dbUser.role !== 'admin' && existing.creatorUid !== dbUser.uid) {
        res.status(403).json({ error: 'Only the kit creator or an Admin can delete this Deal Kit.' });
        return;
      }

      await db.delete(dealKits).where(eq(dealKits.id, kitId));

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'deal_kit.deleted',
        resourceType: 'deal_kit',
        resourceId: String(kitId),
        details: { name: existing.name },
      });

      res.json({ deleted: true });
    } catch (error) {
      console.error('Delete deal kit failed:', error);
      res.status(500).json({ error: 'Failed to delete deal kit.' });
    }
  });

  app.get('/api/app/collections', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      let allowedDocIds: Set<number> | null = null;
      if (dbUser.role !== 'admin') {
        const allDocs = await db.select().from(documents);
        allowedDocIds = new Set(
          allDocs.filter((d) => canUserAccessDocument(dbUser, d)).map((d) => d.id),
        );
      }
      const hydrated = await loadHydratedCollections(allowedDocIds);
      res.json({ collections: hydrated });
    } catch (error) {
      console.error('Collections fetch failed:', error);
      res.status(500).json({ error: 'Failed to load collections.' });
    }
  });

  const canManageCollectionRecord = (
    actor: { uid: string; role: string },
    col: { creatorUid: string },
  ): boolean =>
    actor.role === 'admin' ||
    (hasPermission(actor.role, 'edit_documents') && col.creatorUid === actor.uid);

  app.post('/api/app/collections', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'edit_documents')) {
        res.status(403).json({
          error: `${getRoleLabel(dbUser.role)} role does not have permission to create collections.`,
        });
        return;
      }
      const name = String(req.body.name || '').trim();
      if (!name) {
        res.status(400).json({ error: 'Collection name is required.' });
        return;
      }
      const [created] = await db
        .insert(collections)
        .values({
          name,
          emoji: String(req.body.emoji || '📚'),
          description: String(req.body.description || '').trim(),
          creatorUid: dbUser.uid,
          creatorName: dbUser.fullName,
        })
        .returning();
      res.status(201).json({ collection: { ...created, items: [] } });
    } catch (error) {
      console.error('Create collection failed:', error);
      res.status(500).json({ error: 'Failed to create collection.' });
    }
  });

  app.post('/api/app/documents/:id/versions/:versionId/restore', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      const versionId = Number(req.params.versionId);
      if (!isPgInt32Id(docId) || !isPgInt32Id(versionId)) {
        res.status(404).json({ error: 'Document or version not found.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'edit_documents')) {
        res.status(403).json({
          error: `${getRoleLabel(dbUser.role)} role does not have permission to restore document versions.`,
        });
        return;
      }
      const [existingDoc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!existingDoc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      if (!canUserAccessDocument(dbUser, existingDoc)) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }
      if (
        existingDoc.accessLevel === 'private' &&
        dbUser.role !== 'admin' &&
        existingDoc.ownerUid !== dbUser.uid
      ) {
        res.status(403).json({
          error: 'Only the document owner or administrator can restore a private document.',
        });
        return;
      }
      const [targetVer] = await db
        .select()
        .from(documentVersions)
        .where(eq(documentVersions.id, versionId))
        .limit(1);
      if (!targetVer || targetVer.documentId !== docId) {
        res.status(404).json({ error: 'Version snapshot not found.' });
        return;
      }
      const nextVerNum = existingDoc.currentVersion + 1;
      const shouldPublishImmediately =
        existingDoc.status === 'published' && dbUser.role === 'admin';
      const nextRestoredStatus = shouldPublishImmediately ? 'published' : 'draft';
      if (shouldPublishImmediately) {
        await db
          .update(documentVersions)
          .set({ isOfficialLatest: false })
          .where(eq(documentVersions.documentId, docId));
      }

      const restoredTitle = targetVer.title || existingDoc.title;
      const restoredFileName = targetVer.fileName || existingDoc.fileName;
      const restoredMimeType = targetVer.mimeType || existingDoc.mimeType;
      const restoredFileSize =
        targetVer.fileSize > 0
          ? targetVer.fileSize
          : Buffer.byteLength(targetVer.content || '', 'utf8');
      const restoredStoragePath = targetVer.storagePath ?? null;

      const [restoredVersion] = await db
        .insert(documentVersions)
        .values({
          documentId: docId,
          versionNumber: nextVerNum,
          title: restoredTitle,
          fileName: restoredFileName,
          mimeType: restoredMimeType,
          fileSize: restoredFileSize,
          storagePath: restoredStoragePath,
          content: targetVer.content,
          summary: targetVer.summary || existingDoc.summary,
          changeNote: shouldPublishImmediately
            ? `Restored from v${targetVer.versionNumber} by ${dbUser.fullName}`
            : `Restored from v${targetVer.versionNumber} as Draft by ${dbUser.fullName} (awaiting approval)`,
          changedByUid: dbUser.uid,
          changedByName: dbUser.fullName,
          approvedByName: shouldPublishImmediately ? dbUser.fullName : '',
          publishedAt: shouldPublishImmediately ? new Date() : null,
          isOfficialLatest: shouldPublishImmediately,
          status: nextRestoredStatus,
        })
        .returning();

      const [updatedDoc] = await db
        .update(documents)
        .set({
          title: restoredTitle,
          fileName: restoredFileName,
          mimeType: restoredMimeType,
          fileSize: restoredFileSize,
          storagePath: restoredStoragePath,
          content: targetVer.content,
          summary: targetVer.summary || existingDoc.summary,
          status: nextRestoredStatus,
          currentVersion: nextVerNum,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, docId))
        .returning();

      // Copy restored version's durable binary to the newly created version number
      let restoredBuffer: Buffer | null = null;
      if (restoredStoragePath) {
        const resolved = path.resolve(restoredStoragePath);
        if (resolved.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
          restoredBuffer = fs.readFileSync(resolved);
        }
      }
      if (!restoredBuffer) {
        const pgVer =
          (await loadDocumentBinaryFromDb(docId, targetVer.versionNumber)) ??
          (targetVer.versionNumber === existingDoc.currentVersion
            ? await loadDocumentBinaryFromDb(docId)
            : null);
        if (pgVer) {
          restoredBuffer = pgVer.buffer;
          rehydrateDiskCacheBestEffort(restoredStoragePath, restoredBuffer);
        }
      }
      if (restoredBuffer) {
        const persisted = await persistDocumentBinaryToDb({
          documentId: docId,
          versionNumber: nextVerNum,
          fileName: restoredFileName,
          mimeType: restoredMimeType,
          buffer: restoredBuffer,
        });
        if (!persisted.ok && !persisted.skipped) {
          throw new Error(
            `Failed to persist restored version binary durably: ${persisted.error || 'database error'}`,
          );
        }
      }

      invalidateDocumentCache();

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'document.version_restored',
        resourceType: 'document',
        resourceId: String(docId),
        details: { fromVersion: targetVer.versionNumber, newVersion: nextVerNum },
      });

      await notifyTrackedCollectionsNewVersion({
        docId,
        docTitle: updatedDoc.title,
        versionNumber: nextVerNum,
        actor: dbUser,
        changeNote: `Restored from v${targetVer.versionNumber}`,
      });

      const { embedding: _emb, ...cleanDoc } = updatedDoc;
      res.json({ document: cleanDoc, version: restoredVersion });
    } catch (error) {
      console.error('Version restore failed:', error);
      res.status(500).json({ error: 'Failed to restore document version.' });
    }
  });

  app.patch('/api/app/collections/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!isPgInt32Id(id)) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      const [dbUser, foundCollections] = await Promise.all([
        getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
        db.select().from(collections).where(eq(collections.id, id)).limit(1),
      ]);
      const existing = foundCollections[0];
      if (!existing) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      if (!canManageCollectionRecord(dbUser, existing)) {
        res.status(403).json({
          error: 'Only Admins or the collection creator (with edit permission) can modify this collection.',
        });
        return;
      }
      const wantsOwnerReassign =
        (typeof req.body.creatorUid === 'string' &&
          req.body.creatorUid.trim() &&
          req.body.creatorUid.trim() !== existing.creatorUid) ||
        (typeof req.body.creatorName === 'string' &&
          req.body.creatorName.trim() &&
          req.body.creatorName.trim() !== existing.creatorName);
      if (wantsOwnerReassign && dbUser.role !== 'admin') {
        res.status(403).json({ error: 'Only Admins can reassign collection ownership.' });
        return;
      }

      const nextCreatorUid =
        dbUser.role === 'admin' && typeof req.body.creatorUid === 'string' && req.body.creatorUid.trim()
          ? req.body.creatorUid.trim()
          : existing.creatorUid;
      const nextCreatorName =
        dbUser.role === 'admin' && typeof req.body.creatorName === 'string' && req.body.creatorName.trim()
          ? req.body.creatorName.trim()
          : existing.creatorName;
      const [updated] = await db
        .update(collections)
        .set({
          name: typeof req.body.name === 'string' && req.body.name.trim() ? req.body.name.trim() : existing.name,
          emoji: typeof req.body.emoji === 'string' ? req.body.emoji : existing.emoji,
          description: typeof req.body.description === 'string' ? req.body.description : existing.description,
          isPinned: typeof req.body.isPinned === 'boolean' ? req.body.isPinned : existing.isPinned,
          creatorUid: nextCreatorUid,
          creatorName: nextCreatorName,
          updatedAt: new Date(),
        })
        .where(eq(collections.id, id))
        .returning();
      const [items, matchedUsers, matchedOrg] = await Promise.all([
        db
          .select()
          .from(collectionItems)
          .where(eq(collectionItems.collectionId, id))
          .orderBy(collectionItems.sortOrder, collectionItems.id),
        db.select().from(users).where(eq(users.uid, updated.creatorUid)).limit(1),
        db.select().from(orgDirectory).where(eq(orgDirectory.uid, updated.creatorUid)).limit(1),
      ]);
      const orgPerson = matchedOrg[0];
      const ownerUser = matchedUsers[0];
      res.json({
        collection: {
          ...updated,
          ownerRole: orgPerson?.jobTitle || ownerUser?.jobTitle || ownerUser?.role || 'Accountable Owner',
          ownerDepartment: orgPerson?.department || ownerUser?.department || '1CloudHub',
          items,
        },
      });
    } catch (error) {
      console.error('Update collection failed:', error);
      res.status(500).json({ error: 'Failed to update collection.' });
    }
  });

  app.delete('/api/app/collections/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!isPgInt32Id(id)) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      const [dbUser, foundCollections] = await Promise.all([
        getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
        db.select().from(collections).where(eq(collections.id, id)).limit(1),
      ]);
      const existing = foundCollections[0];
      if (!existing) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      if (!canManageCollectionRecord(dbUser, existing)) {
        res.status(403).json({
          error: 'Only Admins or the collection creator (with edit permission) can delete this collection.',
        });
        return;
      }
      await db.delete(collections).where(eq(collections.id, id));
      res.json({ deleted: true });
    } catch (error) {
      console.error('Delete collection failed:', error);
      res.status(500).json({ error: 'Failed to delete collection.' });
    }
  });

  app.post('/api/app/collections/:id/items', requireAuth, async (req: AuthRequest, res) => {
    try {
      const collectionId = Number(req.params.id);
      if (!isPgInt32Id(collectionId)) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      const [dbUser, foundCollections] = await Promise.all([
        getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
        db.select().from(collections).where(eq(collections.id, collectionId)).limit(1),
      ]);
      const existingCol = foundCollections[0];
      if (!existingCol) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      if (!canManageCollectionRecord(dbUser, existingCol)) {
        res.status(403).json({
          error: 'Only Admins or the collection creator (with edit permission) can add items to this collection.',
        });
        return;
      }
      const requestedDocId = req.body.documentId ? Number(req.body.documentId) : null;
      let title = String(req.body.title || '').trim();
      let sourceApp = String(req.body.sourceApp || 'knowledge_library');
      let fileName = String(req.body.fileName || '');

      if (requestedDocId !== null) {
        if (!isPgInt32Id(requestedDocId)) {
          res.status(404).json({ error: 'Referenced document not found.' });
          return;
        }
        const [refDoc] = await db.select().from(documents).where(eq(documents.id, requestedDocId)).limit(1);
        if (!refDoc || !canUserAccessDocument(dbUser, refDoc)) {
          res.status(404).json({ error: 'Referenced document not found.' });
          return;
        }
        if (!title) title = refDoc.title;
        if (!req.body.sourceApp && refDoc.sourceApp) sourceApp = refDoc.sourceApp;
        if (!fileName && refDoc.fileName) fileName = refDoc.fileName;
      }

      if (!title) {
        res.status(400).json({ error: 'Link title is required.' });
        return;
      }
      const existingItems = await db
        .select()
        .from(collectionItems)
        .where(eq(collectionItems.collectionId, collectionId));
      const maxOrder = existingItems.reduce((m, it) => Math.max(m, it.sortOrder), 0);

      const [created] = await db
        .insert(collectionItems)
        .values({
          collectionId,
          documentId: requestedDocId,
          childCollectionId: req.body.childCollectionId ? Number(req.body.childCollectionId) : null,
          title,
          url: String(req.body.url || ''),
          sourceApp,
          fileName,
          description: String(req.body.description || ''),
          sortOrder: maxOrder + 1,
          addedByName: dbUser.fullName,
        })
        .returning();

      await db.update(collections).set({ updatedAt: new Date() }).where(eq(collections.id, collectionId));
      res.status(201).json({ item: created });
    } catch (error) {
      console.error('Add collection item failed:', error);
      res.status(500).json({ error: 'Failed to add link to collection.' });
    }
  });

  app.patch('/api/app/collections/:id/items/:itemId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const collectionId = Number(req.params.id);
      const itemId = Number(req.params.itemId);
      if (!isPgInt32Id(collectionId) || !isPgInt32Id(itemId)) {
        res.status(404).json({ error: 'Collection item not found.' });
        return;
      }
      const [dbUser, foundCollections] = await Promise.all([
        getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
        db.select().from(collections).where(eq(collections.id, collectionId)).limit(1),
      ]);
      const existingCol = foundCollections[0];
      if (!existingCol) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      if (!canManageCollectionRecord(dbUser, existingCol)) {
        res.status(403).json({
          error: 'Only Admins or the collection creator (with edit permission) can modify items in this collection.',
        });
        return;
      }
      const items = await db
        .select()
        .from(collectionItems)
        .where(eq(collectionItems.collectionId, collectionId))
        .orderBy(collectionItems.sortOrder, collectionItems.id);

      const idx = items.findIndex((i) => i.id === itemId);
      if (idx === -1) {
        res.status(404).json({ error: 'Collection item not found.' });
        return;
      }

      if (typeof req.body.description === 'string') {
        await db
          .update(collectionItems)
          .set({ description: req.body.description })
          .where(and(eq(collectionItems.id, itemId), eq(collectionItems.collectionId, collectionId)));
      }

      if (req.body.direction === 'up' && idx > 0) {
        const cur = items[idx];
        const prev = items[idx - 1];
        await db.update(collectionItems).set({ sortOrder: prev.sortOrder }).where(eq(collectionItems.id, cur.id));
        await db.update(collectionItems).set({ sortOrder: cur.sortOrder }).where(eq(collectionItems.id, prev.id));
      } else if (req.body.direction === 'down' && idx < items.length - 1) {
        const cur = items[idx];
        const next = items[idx + 1];
        await db.update(collectionItems).set({ sortOrder: next.sortOrder }).where(eq(collectionItems.id, cur.id));
        await db.update(collectionItems).set({ sortOrder: cur.sortOrder }).where(eq(collectionItems.id, next.id));
      }

      const refreshed = await db
        .select()
        .from(collectionItems)
        .where(eq(collectionItems.collectionId, collectionId))
        .orderBy(collectionItems.sortOrder, collectionItems.id);
      res.json({ items: refreshed });
    } catch (error) {
      console.error('Update collection item failed:', error);
      res.status(500).json({ error: 'Failed to update collection item.' });
    }
  });

  app.delete('/api/app/collections/:id/items/:itemId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const collectionId = Number(req.params.id);
      const itemId = Number(req.params.itemId);
      if (!isPgInt32Id(collectionId) || !isPgInt32Id(itemId)) {
        res.status(404).json({ error: 'Collection item not found.' });
        return;
      }
      const [dbUser, foundCollections] = await Promise.all([
        getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
        db.select().from(collections).where(eq(collections.id, collectionId)).limit(1),
      ]);
      const existingCol = foundCollections[0];
      if (!existingCol) {
        res.status(404).json({ error: 'Collection not found.' });
        return;
      }
      if (!canManageCollectionRecord(dbUser, existingCol)) {
        res.status(403).json({
          error: 'Only Admins or the collection creator (with edit permission) can remove items from this collection.',
        });
        return;
      }
      await db
        .delete(collectionItems)
        .where(and(eq(collectionItems.id, itemId), eq(collectionItems.collectionId, collectionId)));
      res.json({ deleted: true });
    } catch (error) {
      console.error('Delete collection item failed:', error);
      res.status(500).json({ error: 'Failed to delete collection item.' });
    }
  });

  const resolveReadableDiskFile = (docRecord?: { storagePath?: string | null; fileName?: string | null }): string | null => {
    if (docRecord?.storagePath) {
      const resolvedUpload = path.resolve(docRecord.storagePath);
      if (resolvedUpload.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(resolvedUpload)) {
        return resolvedUpload;
      }
    }
    if (docRecord?.fileName) {
      const sampleDocsDir = path.resolve(process.cwd(), 'public', 'assets', 'sample-docs');
      const safeBase = path.basename(docRecord.fileName);
      const sampleCandidate = path.resolve(sampleDocsDir, safeBase);
      if (sampleCandidate.startsWith(sampleDocsDir + path.sep) && fs.existsSync(sampleCandidate)) {
        return sampleCandidate;
      }
    }
    return null;
  };

  const prepareDocumentSummaryInput = async (req: AuthRequest) => {
    const t0 = Date.now();
    const docId = Number(req.params.id);
    const clientContext =
      typeof req.body?.documentContext === 'string'
        ? req.body.documentContext.trim().slice(0, 120000)
        : '';
    const clientTitle =
      typeof req.body?.documentTitle === 'string' ? req.body.documentTitle.trim().slice(0, 240) : '';
    const clientFileName =
      typeof req.body?.fileName === 'string' ? req.body.fileName.trim().slice(0, 240) : '';

    const [dbUser, dbDoc] = await Promise.all([
      getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
      getDocumentByIdFast(docId),
    ]);
    const retrievalMs = Date.now() - t0;

    if (dbDoc && !canUserAccessDocument(dbUser, dbDoc)) {
      return { errorStatus: 403, errorMessage: 'Document not accessible.' as string };
    }
    if (!dbDoc && !clientContext) {
      return {
        errorStatus: 404,
        errorMessage: 'Document not found or has no readable content to summarize.' as string,
      };
    }

    const tCtx = Date.now();
    const effectiveTitle = dbDoc?.title || clientTitle || 'Document';
    const effectiveFileName = dbDoc?.fileName || clientFileName || '';
    const effectiveMime = dbDoc?.mimeType || '';

    const hasRealClientText = Boolean(clientContext && !isPlaceholderExtractedContent(clientContext));
    const hasRealDbText = Boolean(dbDoc?.content && !isPlaceholderExtractedContent(dbDoc.content));

    let diskExtractedText = '';
    let pdfBase64: string | undefined;

    // Only read & re-parse binary file if neither clientContext nor DB already has real extracted text
    if (!hasRealClientText && !hasRealDbText) {
      const diskPath = resolveReadableDiskFile(dbDoc);
      let fileBuf: Buffer | null = null;
      let fileHintName = effectiveFileName || (diskPath ? path.basename(diskPath) : '');
      if (diskPath) {
        try {
          fileBuf = fs.readFileSync(diskPath);
        } catch (readErr) {
          console.warn('Unable to read disk file for summarize:', readErr);
        }
      } else if (dbDoc?.id) {
        const pgBin =
          (await loadDocumentBinaryFromDb(dbDoc.id, dbDoc.currentVersion)) ??
          (await loadDocumentBinaryFromDb(dbDoc.id));
        if (pgBin) {
          rehydrateDiskCacheBestEffort(dbDoc.storagePath, pgBin.buffer);
          fileBuf = pgBin.buffer;
          fileHintName = fileHintName || pgBin.fileName;
        }
      }
      if (fileBuf) {
        try {
          const lowerFile = fileHintName.toLowerCase();
          if (effectiveMime === 'application/pdf' || lowerFile.endsWith('.pdf')) {
            pdfBase64 = fileBuf.toString('base64');
          } else {
            const parsed = await extractFullTextFromBuffer(
              fileBuf,
              fileHintName || 'document.bin',
              effectiveMime,
            );
            if (parsed?.text) {
              diskExtractedText = parsed.text.trim();
            }
          }
        } catch (readErr) {
          console.warn('Unable to re-extract text from binary file for summarize:', readErr);
        }
      }
    }

    const candidates = [diskExtractedText, clientContext, dbDoc?.content || ''].filter(
      (txt) => txt && !isPlaceholderExtractedContent(txt),
    );
    const bestText =
      candidates.sort((a, b) => b.length - a.length)[0] ||
      diskExtractedText ||
      clientContext ||
      dbDoc?.content ||
      '';
    const contextAssemblyMs = Date.now() - tCtx;

    return {
      dbUser,
      dbDoc,
      effectiveTitle,
      effectiveFileName,
      effectiveMime,
      diskExtractedText,
      bestText,
      pdfBase64: !bestText || isPlaceholderExtractedContent(bestText) ? pdfBase64 : undefined,
      retrievalMs,
      contextAssemblyMs,
    };
  };

  const persistFreshSummaryAsync = (
    dbDoc: CachedDocRow | undefined,
    summary: string,
    confidence: string,
    diskExtractedText: string,
  ) => {
    if (!dbDoc || !summary || confidence === 'insufficient') return;
    const updateFields: Record<string, unknown> = {
      summary,
      updatedAt: new Date(),
    };
    if (
      diskExtractedText &&
      (isPlaceholderExtractedContent(dbDoc.content) || diskExtractedText.length > (dbDoc.content || '').length + 200)
    ) {
      updateFields.content = diskExtractedText;
    }
    void db
      .update(documents)
      .set(updateFields)
      .where(eq(documents.id, dbDoc.id))
      .then(() => invalidateDocumentCache())
      .catch(() => {});
  };

  app.post('/api/app/documents/:id/summarize', requireAuth, async (req: AuthRequest, res) => {
    const start = Date.now();
    try {
      const prepared = await prepareDocumentSummaryInput(req);
      if ('errorStatus' in prepared) {
        res.status(prepared.errorStatus || 500).json({ error: prepared.errorMessage });
        return;
      }

      const result = await summarizeWholeDocument({
        title: prepared.effectiveTitle,
        fileName: prepared.effectiveFileName,
        mimeType: prepared.effectiveMime,
        fullText: prepared.bestText,
        base64Data: prepared.pdfBase64,
      });

      persistFreshSummaryAsync(prepared.dbDoc, result.summary, result.confidence, prepared.diskExtractedText);

      const totalMs = Date.now() - start;
      const timings = {
        retrievalMs: prepared.retrievalMs,
        contextAssemblyMs: prepared.contextAssemblyMs,
        ttftMs: prepared.retrievalMs + prepared.contextAssemblyMs + result.timings.ttftMs,
        generationMs: result.timings.generationMs,
        totalMs,
        model: result.timings.model,
        contextChars: result.timings.contextChars,
      };
      logAiStageTimings('/api/app/documents/:id/summarize', timings);

      res.json({ summary: result.summary, confidence: result.confidence, timings });
    } catch (error) {
      const parsedErr = parseGeminiError(error);
      console.warn('Summarize failed:', parsedErr.status, parsedErr.message);
      res.status(parsedErr.status).json({ error: parsedErr.message });
    }
  });

  app.post('/api/app/documents/:id/summarize/stream', requireAuth, async (req: AuthRequest, res) => {
    const start = Date.now();
    const sse = initSseStream(req, res);
    try {
      sse.send('status', { phase: 'Reading', label: 'Reading full document...' });
      const prepared = await prepareDocumentSummaryInput(req);
      if ('errorStatus' in prepared) {
        sse.send('error', { status: prepared.errorStatus || 500, error: prepared.errorMessage });
        sse.end();
        return;
      }

      sse.send('status', { phase: 'Generating', label: 'Synthesizing executive summary...' });
      const result = await streamSummarizeWholeDocument(
        {
          title: prepared.effectiveTitle,
          fileName: prepared.effectiveFileName,
          mimeType: prepared.effectiveMime,
          fullText: prepared.bestText,
          base64Data: prepared.pdfBase64,
          abortSignal: sse.signal,
        },
        (delta) => sse.send('delta', { text: delta }),
      );

      persistFreshSummaryAsync(prepared.dbDoc, result.summary, result.confidence, prepared.diskExtractedText);

      const totalMs = Date.now() - start;
      const timings = {
        retrievalMs: prepared.retrievalMs,
        contextAssemblyMs: prepared.contextAssemblyMs,
        ttftMs: prepared.retrievalMs + prepared.contextAssemblyMs + result.timings.ttftMs,
        generationMs: result.timings.generationMs,
        totalMs,
        model: result.timings.model,
        contextChars: result.timings.contextChars,
      };
      logAiStageTimings('/api/app/documents/:id/summarize/stream', timings);

      sse.send('done', {
        summary: result.summary,
        confidence: result.confidence,
        timings,
      });
      sse.end();
    } catch (error) {
      if (!sse.isClosed()) {
        const parsedErr = parseGeminiError(error);
        console.warn('Summarize stream failed:', parsedErr.status, parsedErr.message);
        sse.send('error', { status: parsedErr.status, error: parsedErr.message });
        sse.end();
      }
    }
  });

  const prepareDocumentAskInput = async (req: AuthRequest) => {
    const t0 = Date.now();
    const docId = Number(req.params.id);
    const question = String(req.body.question || '').trim();
    const history = Array.isArray(req.body.history) ? req.body.history : [];
    const extractedContext =
      typeof req.body.documentContext === 'string' ? req.body.documentContext.trim().slice(0, 80000) : '';
    const clientDocTitle =
      typeof req.body.documentTitle === 'string' ? req.body.documentTitle.trim().slice(0, 200) : '';
    const rawUnit = String(req.body.pageUnit || 'Page');
    const pageUnit = ['Slide', 'Page', 'Sheet'].includes(rawUnit) ? rawUnit : 'Page';

    if (!question) {
      return { errorStatus: 400, errorMessage: 'Question cannot be empty.' as string };
    }

    const [dbUser, dbDoc] = await Promise.all([
      getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
      getDocumentByIdFast(docId),
    ]);
    const retrievalMs = Date.now() - t0;

    if (dbDoc && !canUserAccessDocument(dbUser, dbDoc)) {
      return { errorStatus: 403, errorMessage: 'Document not accessible.' as string };
    }
    if (!dbDoc && !extractedContext) {
      return { errorStatus: 404, errorMessage: 'Document not found or has no readable text content.' as string };
    }

    const tCtx = Date.now();
    const hasRealClientText = Boolean(extractedContext && !isPlaceholderExtractedContent(extractedContext));
    const hasRealDbText = Boolean(dbDoc?.content && !isPlaceholderExtractedContent(dbDoc.content));

    let diskFallbackText = '';
    if (dbDoc && !hasRealClientText && !hasRealDbText) {
      const diskPath = resolveReadableDiskFile(dbDoc);
      let fileBuf: Buffer | null = null;
      let hintName = dbDoc.fileName || (diskPath ? path.basename(diskPath) : '');
      if (diskPath && !diskPath.toLowerCase().endsWith('.pdf')) {
        try {
          fileBuf = fs.readFileSync(diskPath);
        } catch {
          // ignore
        }
      } else if (!diskPath && dbDoc.id && !(dbDoc.mimeType || '').includes('pdf')) {
        const pgBin =
          (await loadDocumentBinaryFromDb(dbDoc.id, dbDoc.currentVersion)) ??
          (await loadDocumentBinaryFromDb(dbDoc.id));
        if (pgBin) {
          rehydrateDiskCacheBestEffort(dbDoc.storagePath, pgBin.buffer);
          fileBuf = pgBin.buffer;
          hintName = hintName || pgBin.fileName;
        }
      }
      if (fileBuf && !hintName.toLowerCase().endsWith('.pdf')) {
        try {
          const parsed = await extractFullTextFromBuffer(
            fileBuf,
            hintName || 'document.bin',
            dbDoc.mimeType || '',
          );
          if (parsed?.text) diskFallbackText = parsed.text.trim();
        } catch {
          // ignore
        }
      }
    }

    const scopedSource = dbDoc
      ? {
          id: dbDoc.id,
          title: dbDoc.title,
          sourceApp: dbDoc.sourceApp,
          status: dbDoc.status,
          department: dbDoc.department,
          ownerName: dbDoc.ownerName,
          summary: dbDoc.summary,
          content:
            (hasRealClientText ? extractedContext : '') ||
            diskFallbackText ||
            dbDoc.content,
        }
      : {
          id: isPgInt32Id(docId) ? docId : 0,
          title: clientDocTitle || 'Uploaded Document',
          sourceApp: 'Upload',
          status: 'draft',
          department: dbUser.department || 'Enterprise',
          ownerName: dbUser.fullName,
          summary: extractedContext.slice(0, 240),
          content: extractedContext,
        };

    const customInstructions = `You are answering strictly about the single open document "${scopedSource.title}".
- Ground every claim exclusively in the extracted ${pageUnit.toLowerCase()} text provided in the source below.
- ALWAYS cite which ${pageUnit} number(s) the information came from (e.g., "According to ${pageUnit} 4..." or "(${pageUnit} 2)").
- If the answer is not present in this document, state clearly that this document does not contain that information.
- Keep responses concise, structured with clean Markdown bullets or short paragraphs, and suggest 2 relevant follow-up questions about this document.`;

    const contextAssemblyMs = Date.now() - tCtx;
    return {
      question,
      history: history.slice(-6).map((h: { role?: string; content?: string }) => ({
        role: (h.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: String(h.content || ''),
      })),
      scopedSource,
      customInstructions,
      retrievalMs,
      contextAssemblyMs,
    };
  };

  app.post('/api/app/documents/:id/ask', requireAuth, async (req: AuthRequest, res) => {
    const start = Date.now();
    try {
      const prepared = await prepareDocumentAskInput(req);
      if ('errorStatus' in prepared) {
        res.status(prepared.errorStatus || 500).json({ error: prepared.errorMessage });
        return;
      }

      const result = await generateGroundedAnswer({
        question: prepared.question,
        history: prepared.history,
        sources: [prepared.scopedSource],
        mode: 'qa',
        knowledgeScope: 'company',
        customInstructions: prepared.customInstructions,
      });

      const totalMs = Date.now() - start;
      const timings = {
        retrievalMs: prepared.retrievalMs,
        contextAssemblyMs: prepared.contextAssemblyMs,
        ttftMs: prepared.retrievalMs + prepared.contextAssemblyMs + result.timings.ttftMs,
        generationMs: result.timings.generationMs,
        totalMs,
        model: result.timings.model,
        contextChars: result.timings.contextChars,
      };
      logAiStageTimings('/api/app/documents/:id/ask', timings);

      res.json({
        answer: result.answer,
        confidence: result.confidence,
        followUpSuggestions: result.followUpSuggestions,
        timings,
      });
    } catch (error) {
      const parsedErr = parseGeminiError(error);
      console.warn('Document Q&A failed:', parsedErr.status, parsedErr.message);
      res.status(parsedErr.status).json({ error: parsedErr.message });
    }
  });

  app.post('/api/app/documents/:id/ask/stream', requireAuth, async (req: AuthRequest, res) => {
    const start = Date.now();
    const sse = initSseStream(req, res);
    try {
      sse.send('status', { phase: 'Reading', label: 'Analyzing document sections...' });
      const prepared = await prepareDocumentAskInput(req);
      if ('errorStatus' in prepared) {
        sse.send('error', { status: prepared.errorStatus || 500, error: prepared.errorMessage });
        sse.end();
        return;
      }

      sse.send('status', { phase: 'Generating', label: 'Writing grounded response...' });
      const result = await streamGroundedAnswer(
        {
          question: prepared.question,
          history: prepared.history,
          sources: [prepared.scopedSource],
          mode: 'qa',
          knowledgeScope: 'company',
          customInstructions: prepared.customInstructions,
          abortSignal: sse.signal,
        },
        (delta) => sse.send('delta', { text: delta }),
      );

      const totalMs = Date.now() - start;
      const timings = {
        retrievalMs: prepared.retrievalMs,
        contextAssemblyMs: prepared.contextAssemblyMs,
        ttftMs: prepared.retrievalMs + prepared.contextAssemblyMs + result.timings.ttftMs,
        generationMs: result.timings.generationMs,
        totalMs,
        model: result.timings.model,
        contextChars: result.timings.contextChars,
      };
      logAiStageTimings('/api/app/documents/:id/ask/stream', timings);

      sse.send('done', {
        answer: result.answer,
        confidence: result.confidence,
        followUpSuggestions: result.followUpSuggestions,
        timings,
      });
      sse.end();
    } catch (error) {
      if (!sse.isClosed()) {
        const parsedErr = parseGeminiError(error);
        console.warn('Document Q&A stream failed:', parsedErr.status, parsedErr.message);
        sse.send('error', { status: parsedErr.status, error: parsedErr.message });
        sse.end();
      }
    }
  });

  app.post('/api/app/search', requireAuth, async (req: AuthRequest, res) => {
    const start = Date.now();
    try {
      await ensureDatabaseSeeded();
      const query = String(req.body.query || '').trim();
      const filters: SearchFilters = req.body.filters || {};
      const includeAiSynthesis = Boolean(req.body.includeAiSynthesis);

      const computeEmb = Boolean(query) && shouldComputeQueryEmbedding(cachedDocuments, filters.sourceApp || 'all');
      const [dbUser, allDocs, queryEmbedding] = await Promise.all([
        getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
        getCachedDocuments(),
        computeEmb ? getCachedQueryEmbedding(query) : Promise.resolve<number[]>([]),
      ]);

      const ranked = rankSearchResults(allDocs, dbUser, query, filters, queryEmbedding);
      const retrievalMs = Date.now() - start;

      if (query) {
        void db
          .insert(searchLogs)
          .values({
            userUid: dbUser.uid,
            query,
            filters: filters as Record<string, unknown>,
            resultCount: ranked.length,
            latencyMs: retrievalMs,
          })
          .catch((logErr) => console.warn('Search log insert skipped:', logErr));
      }

      let synthesis: {
        answer: string;
        confidence: string;
        citedSourceIds: number[];
        citations: Array<{
          documentId: number;
          title: string;
          sourceApp: string;
          sourceUrl: string;
          status: string;
        }>;
      } | null = null;
      let synthesisError: string | null = null;

      if (includeAiSynthesis) {
        const relevance = evaluateRetrievalRelevance({ query, ranked });
        if (query && !relevance.sufficient) {
          synthesis = {
            answer: NO_ANSWER_COMPANY_SOURCE_MESSAGE,
            confidence: 'insufficient',
            citedSourceIds: [],
            citations: [],
          };
        } else if (relevance.matchedSources.length > 0) {
          const tCtx = Date.now();
          const synthesisSources = selectDistinctTopSources(relevance.matchedSources, 3);
          const synthesisQuestion =
            query || 'Provide an executive overview of the key official documents in these search results.';
          const contextAssemblyMs = Date.now() - tCtx;
          try {
            const generated = await generateGroundedAnswer({
              question: synthesisQuestion,
              history: [],
              sources: synthesisSources,
              mode: 'qa',
            });
            const citedIds =
              generated.citedSourceIds.length > 0
                ? generated.citedSourceIds
                : generated.confidence !== 'insufficient'
                  ? synthesisSources.slice(0, 2).map((s) => s.id)
                  : [];
            const citations = synthesisSources
              .filter((s) => citedIds.includes(s.id))
              .map((s) => ({
                documentId: s.id,
                title: s.title,
                sourceApp: s.sourceApp,
                sourceUrl: s.sourceUrl,
                status: s.status,
              }));
            synthesis = {
              answer: generated.answer,
              confidence: generated.confidence,
              citedSourceIds: citedIds,
              citations,
            };
            logAiStageTimings('/api/app/search?ai', {
              retrievalMs,
              contextAssemblyMs,
              ttftMs: retrievalMs + contextAssemblyMs + generated.timings.ttftMs,
              generationMs: generated.timings.generationMs,
              totalMs: Date.now() - start,
              model: generated.timings.model,
              contextChars: generated.timings.contextChars,
            });
          } catch (err) {
            const parsedErr = parseGeminiError(err);
            console.warn('Search AI synthesis failed:', parsedErr.status, parsedErr.message);
            synthesisError = parsedErr.message;
          }
        }
      }

      res.json({
        results: ranked.map(({ embedding: _emb, content: _content, ...rest }) => ({
          ...rest,
          content: '',
          isOutdated: rest.isOutdated || isDocumentOutdated(rest.nextReviewDate),
        })),
        latencyMs: retrievalMs,
        total: ranked.length,
        synthesis,
        synthesisError,
      });
    } catch (error) {
      console.error('Search failed:', error);
      res.status(500).json({ error: 'Enterprise search failed.' });
    }
  });

  // Dedicated streaming AI Overview endpoint (no redundant search log or result list refetch)
  app.post('/api/app/search/overview/stream', requireAuth, async (req: AuthRequest, res) => {
    const start = Date.now();
    const sse = initSseStream(req, res);
    try {
      await ensureDatabaseSeeded();
      const query = String(req.body.query || '').trim();
      const filters: SearchFilters = req.body.filters || {};
      const candidateIds: number[] = Array.isArray(req.body.documentIds)
        ? req.body.documentIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 6)
        : [];

      sse.send('status', { phase: 'Searching', label: 'Selecting top verified sources...' });

      const computeEmb =
        candidateIds.length === 0 &&
        Boolean(query) &&
        shouldComputeQueryEmbedding(cachedDocuments, filters.sourceApp || 'all');

      const [dbUser, allDocs, queryEmbedding] = await Promise.all([
        getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
        getCachedDocuments(),
        computeEmb ? getCachedQueryEmbedding(query) : Promise.resolve<number[]>([]),
      ]);
      const retrievalMs = Date.now() - start;

      const tCtx = Date.now();
      let synthesisSources: Array<CachedDocRow & { snippet?: string }> = [];
      let insufficientRelevance = false;

      if (query) {
        const candidatePool =
          candidateIds.length > 0
            ? allDocs.filter((d) => candidateIds.includes(d.id))
            : allDocs;
        const ranked = rankSearchResults(candidatePool, dbUser, query, filters, queryEmbedding);
        const relevance = evaluateRetrievalRelevance({ query, ranked });
        if (!relevance.sufficient) {
          insufficientRelevance = true;
        } else {
          synthesisSources = selectDistinctTopSources(relevance.matchedSources, 3);
        }
      } else if (candidateIds.length > 0) {
        const byId = new Map(allDocs.map((d) => [d.id, d]));
        const picked = candidateIds
          .map((id) => byId.get(id))
          .filter((d): d is CachedDocRow => Boolean(d && canUserAccessDocument(dbUser, d)));
        synthesisSources = selectDistinctTopSources(picked, 3);
      } else {
        const ranked = rankSearchResults(allDocs, dbUser, query, filters, queryEmbedding);
        synthesisSources = selectDistinctTopSources(ranked, 3);
      }
      const contextAssemblyMs = Date.now() - tCtx;

      if (insufficientRelevance || synthesisSources.length === 0) {
        const noAnswerText = query
          ? NO_ANSWER_COMPANY_SOURCE_MESSAGE
          : 'No accessible company documents matched your current search filters.';
        sse.send('delta', { text: noAnswerText });
        sse.send('done', {
          answer: noAnswerText,
          confidence: 'insufficient',
          citedSourceIds: [],
          citations: [],
          timings: {
            retrievalMs,
            contextAssemblyMs,
            ttftMs: Date.now() - start,
            generationMs: 0,
            totalMs: Date.now() - start,
            model: 'relevance-gate',
            contextChars: 0,
          },
        });
        sse.end();
        return;
      }

      sse.send('status', {
        phase: 'Generating',
        label: `Synthesizing answer from ${synthesisSources.length} sources...`,
      });

      const synthesisQuestion =
        query || 'Provide an executive overview of the key official documents in these search results.';

      const generated = await streamGroundedAnswer(
        {
          question: synthesisQuestion,
          history: [],
          sources: synthesisSources,
          mode: 'qa',
          abortSignal: sse.signal,
        },
        (delta) => sse.send('delta', { text: delta }),
      );

      const citedIds =
        generated.citedSourceIds.length > 0
          ? generated.citedSourceIds
          : generated.confidence !== 'insufficient'
            ? synthesisSources.slice(0, 2).map((s) => s.id)
            : [];
      const citations = synthesisSources
        .filter((s) => citedIds.includes(s.id))
        .map((s) => ({
          documentId: s.id,
          title: s.title,
          sourceApp: s.sourceApp,
          sourceUrl: s.sourceUrl,
          status: s.status,
        }));

      const totalMs = Date.now() - start;
      const timings = {
        retrievalMs,
        contextAssemblyMs,
        ttftMs: retrievalMs + contextAssemblyMs + generated.timings.ttftMs,
        generationMs: generated.timings.generationMs,
        totalMs,
        model: generated.timings.model,
        contextChars: generated.timings.contextChars,
      };
      logAiStageTimings('/api/app/search/overview/stream', timings);

      sse.send('done', {
        answer: generated.answer,
        confidence: generated.confidence,
        citedSourceIds: citedIds,
        citations,
        timings,
      });
      sse.end();
    } catch (error) {
      if (!sse.isClosed()) {
        const parsedErr = parseGeminiError(error);
        console.warn('Search AI Overview stream failed:', parsedErr.status, parsedErr.message);
        sse.send('error', { status: parsedErr.status, error: parsedErr.message });
        sse.end();
      }
    }
  });

  app.get('/api/app/assistant/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const sessions = await db
        .select()
        .from(chatSessions)
        .where(eq(chatSessions.userUid, dbUser.uid))
        .orderBy(desc(chatSessions.updatedAt));
      res.json({ sessions });
    } catch (error) {
      console.error('Load sessions failed:', error);
      res.status(500).json({ error: 'Failed to load chat sessions.' });
    }
  });

  app.get('/api/app/assistant/sessions/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params.id);
      if (!isPgInt32Id(sessionId)) {
        res.status(400).json({ error: 'Invalid chat session ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [session] = await db.select().from(chatSessions).where(eq(chatSessions.id, sessionId)).limit(1);
      if (!session || session.userUid !== dbUser.uid) {
        res.status(404).json({ error: 'Chat session not found.' });
        return;
      }
      const messages = await db
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.sessionId, sessionId))
        .orderBy(chatMessages.createdAt);
      res.json({ session, messages });
    } catch (error) {
      console.error('Load messages failed:', error);
      res.status(500).json({ error: 'Failed to load messages.' });
    }
  });

  app.patch('/api/app/assistant/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params.id);
      if (!isPgInt32Id(sessionId)) {
        res.status(400).json({ error: 'Invalid chat session ID.' });
        return;
      }
      const nextTitle = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
      if (!nextTitle) {
        res.status(400).json({ error: 'A thread title is required.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [session] = await db
        .select()
        .from(chatSessions)
        .where(eq(chatSessions.id, sessionId))
        .limit(1);
      if (!session || (session.userUid !== dbUser.uid && dbUser.role !== 'admin')) {
        res.status(404).json({ error: 'Chat session not found.' });
        return;
      }
      const [updated] = await db
        .update(chatSessions)
        .set({ title: nextTitle, updatedAt: new Date() })
        .where(eq(chatSessions.id, sessionId))
        .returning();
      res.json({ session: updated });
    } catch (error) {
      console.error('Rename session failed:', error);
      res.status(500).json({ error: 'Failed to rename chat thread.' });
    }
  });

  app.delete('/api/app/assistant/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params.id);
      if (!isPgInt32Id(sessionId)) {
        res.status(400).json({ error: 'Invalid chat session ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [session] = await db
        .select()
        .from(chatSessions)
        .where(eq(chatSessions.id, sessionId))
        .limit(1);
      if (!session || (session.userUid !== dbUser.uid && dbUser.role !== 'admin')) {
        res.status(404).json({ error: 'Chat session not found.' });
        return;
      }
      await db.delete(chatMessages).where(eq(chatMessages.sessionId, sessionId));
      await db.delete(chatSessions).where(eq(chatSessions.id, sessionId));
      res.json({ deleted: true, id: sessionId });
    } catch (error) {
      console.error('Delete session failed:', error);
      res.status(500).json({ error: 'Failed to delete chat thread.' });
    }
  });

  const loadAuthorizedKnowledgeGraph = async (dbUser: typeof users.$inferSelect, allDocs?: CachedDocRow[]) => {
    const [docsList, allCols, allColItems, allKits] = await Promise.all([
      allDocs ? Promise.resolve(allDocs) : getCachedDocuments(),
      db.select().from(collections),
      db.select().from(collectionItems).orderBy(collectionItems.sortOrder, collectionItems.id),
      db.select().from(dealKits),
    ]);
    const itemsByCol = new Map<number, Array<{ documentId?: number | null; title?: string }>>();
    for (const item of allColItems) {
      const list = itemsByCol.get(item.collectionId) ?? [];
      list.push({ documentId: item.documentId, title: item.title });
      itemsByCol.set(item.collectionId, list);
    }
    const hydratedCollections = allCols.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      creatorName: c.creatorName,
      items: itemsByCol.get(c.id) ?? [],
    }));
    const visibleDealKits = allKits
      .filter((k) => k.isShared || k.creatorUid === dbUser.uid)
      .map((k) => ({
        id: k.id,
        name: k.name,
        description: k.description,
        stage: k.stage,
        audience: k.audience,
        documentIds: Array.isArray(k.documentIds) ? k.documentIds : [],
      }));

    return buildEnterpriseKnowledgeGraph({
      documents: docsList,
      collections: hydratedCollections,
      dealKits: visibleDealKits,
      user: dbUser,
    });
  };

  app.get('/api/app/knowledge-graph', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const sourceFilter =
        typeof req.query.sourceApp === 'string' ? req.query.sourceApp.trim().toLowerCase() : 'all';
      const focusDocId = req.query.focusDocId ? Number(req.query.focusDocId) : null;

      const fullGraph = await loadAuthorizedKnowledgeGraph(dbUser);
      if (!q && (!sourceFilter || sourceFilter === 'all') && !focusDocId) {
        res.json({ graph: fullGraph });
        return;
      }

      if (focusDocId && Number.isInteger(focusDocId)) {
        const neighborhood = getNodeNeighborhood(fullGraph, `doc:${focusDocId}`, 2);
        const filteredNodes = fullGraph.nodes.filter((n) => neighborhood.nodeIds.has(n.id));
        const filteredEdges = fullGraph.edges.filter((e) => neighborhood.edgeIds.has(e.id));
        res.json({
          graph: {
            ...fullGraph,
            nodes: filteredNodes.length > 0 ? filteredNodes : fullGraph.nodes,
            edges: filteredEdges.length > 0 ? filteredEdges : fullGraph.edges,
          },
        });
        return;
      }

      const matchingIds = new Set<string>();
      for (const n of fullGraph.nodes) {
        const matchesSource =
          !sourceFilter ||
          sourceFilter === 'all' ||
          n.sourceApp === sourceFilter ||
          n.type !== 'document';
        const matchesQ =
          !q ||
          n.label.toLowerCase().includes(q) ||
          (n.sublabel || '').toLowerCase().includes(q) ||
          (n.description || '').toLowerCase().includes(q);
        if (matchesSource && matchesQ) {
          matchingIds.add(n.id);
        }
      }
      const expandedIds = new Set(matchingIds);
      const keptEdges = fullGraph.edges.filter((e) => {
        if (matchingIds.has(e.source) || matchingIds.has(e.target)) {
          expandedIds.add(e.source);
          expandedIds.add(e.target);
          return true;
        }
        return false;
      });
      const keptNodes = fullGraph.nodes.filter((n) => expandedIds.has(n.id));

      res.json({
        graph: {
          ...fullGraph,
          nodes: keptNodes,
          edges: keptEdges,
        },
      });
    } catch (error) {
      console.error('Knowledge graph build failed:', error);
      res.status(500).json({ error: 'Failed to generate Knowledge Graph.' });
    }
  });

  const prepareAssistantContext = async (req: AuthRequest) => {
    const t0 = Date.now();
    await ensureDatabaseSeeded();
    const question = String(req.body.question || '').trim();
    const mode = (['qa', 'summarize', 'compare', 'draft'].includes(String(req.body.mode))
      ? String(req.body.mode)
      : 'qa') as 'qa' | 'summarize' | 'compare' | 'draft';
    const sourceFilter = String(req.body.sourceApp || 'all');
    const requestedScope = req.body.knowledgeScope === 'world' ? 'world' : 'company';
    const appId = req.body.appId ? Number(req.body.appId) : null;
    const promptId = req.body.promptId ? Number(req.body.promptId) : null;
    const attachedFileName = String(req.body.attachedFileName || '').trim();
    const attachedFileContent = String(req.body.attachedFileContent || '').trim();
    const requestedSessionId = req.body.sessionId ? Number(req.body.sessionId) : null;

    if (!question) {
      return { errorStatus: 400, errorMessage: 'Question cannot be empty.' as string };
    }

    const isPlatformQuestion = !appId && !attachedFileName && isPlatformIdentityQuestion(question);

    const [dbUser, foundAppRows, existingSessionRows, allDocs] = await Promise.all([
      getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name),
      appId
        ? db.select().from(customApps).where(eq(customApps.id, appId)).limit(1)
        : Promise.resolve([]),
      requestedSessionId
        ? db.select().from(chatSessions).where(eq(chatSessions.id, requestedSessionId)).limit(1)
        : Promise.resolve([]),
      isPlatformQuestion ? Promise.resolve([]) : getCachedDocuments(),
    ]);

    let customInstructions = '';
    let effectiveScope: 'company' | 'world' = requestedScope;
    const foundApp = foundAppRows[0];
    if (foundApp) {
      customInstructions = foundApp.instructions;
      effectiveScope = foundApp.useWorldKnowledge ? 'world' : 'company';
    }

    if (foundApp && appId) {
      void db
        .update(customApps)
        .set({ usageCount: sql`${customApps.usageCount} + 1` })
        .where(eq(customApps.id, appId))
        .catch(() => {});
    }
    if (promptId) {
      void db
        .update(prompts)
        .set({ usageCount: sql`${prompts.usageCount} + 1` })
        .where(eq(prompts.id, promptId))
        .catch(() => {});
    }

    const existingSession = existingSessionRows[0];
    let sessionRow =
      existingSession && existingSession.userUid === dbUser.uid ? existingSession : null;
    let priorMessages: Array<typeof chatMessages.$inferSelect> = [];

    if (sessionRow) {
      priorMessages = await db
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.sessionId, sessionRow.id))
        .orderBy(chatMessages.createdAt);
    } else {
      const [newSession] = await db
        .insert(chatSessions)
        .values({
          userUid: dbUser.uid,
          title: question.slice(0, 72),
        })
        .returning();
      sessionRow = newSession;
    }

    const turnClassification =
      !isPlatformQuestion && !appId && !attachedFileName
        ? classifyConversationTurn(question, priorMessages)
        : { kind: 'specific_query' as const, reason: 'Specific query', clarifyingQuestions: [] };

    const isConversationalTurn =
      !isPlatformQuestion &&
      (turnClassification.kind === 'greeting_or_chitchat' ||
        turnClassification.kind === 'clarification_needed');

    const contextual = buildConversationalRetrievalQuery(question, priorMessages);
    const computeEmb =
      !isPlatformQuestion &&
      !isConversationalTurn &&
      shouldComputeQueryEmbedding(cachedDocuments, sourceFilter);
    const qEmb = computeEmb ? await getCachedQueryEmbedding(contextual.retrievalQuery) : [];

    const retrievalMs = Date.now() - t0;
    const tCtx = Date.now();

    const sessionId = sessionRow.id;
    const historyPayload = priorMessages.map((m) => ({
      role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: m.content,
    }));

    const userMsgInsertPromise = db.insert(chatMessages).values({
      sessionId,
      role: 'user',
      content: attachedFileName ? `[Attached: ${attachedFileName}]\n${question}` : question,
      citations: [],
      confidence: 'verified',
      steps: [],
      knowledgeScope: effectiveScope,
      latencyMs: 0,
    });

    type EnrichedSource = CachedDocRow & {
      score: number;
      snippet: string;
      graphConnectionNote?: string;
    };

    let topSources: EnrichedSource[] = [];
    let attachedDataset:
      | { fileName: string; summaryText: string; tableMarkdown: string }
      | undefined;
    let steps: Array<{ phase: string; label: string; detail?: string }> = [];
    let noRelevantSource = false;
    let graphEntitiesUsed: string[] = [];
    let conflictNotes: string[] = [];
    let recencyNotes: string[] = [];
    let conflictSummary = '';
    let accessibleRepos: string[] = [];
    let sampleTopics: string[] = [];

    if (isPlatformQuestion) {
      steps = [
        {
          phase: 'Intent',
          label: 'Recognized direct question about 1CH ATLAS',
          detail: 'Answered from canonical 1CH ATLAS product & content governance overview',
        },
      ];
    } else if (isConversationalTurn) {
      const accessibleDocs = allDocs.filter((d) => canUserAccessDocument(dbUser, d));
      accessibleRepos = Array.from(
        new Set(accessibleDocs.map((d) => formatRepositoryLabel(d.sourceApp))),
      ).slice(0, 8);
      sampleTopics = Array.from(
        new Set(
          accessibleDocs
            .flatMap((d) => [d.serviceLine, d.industry, d.subcategory])
            .filter((v): v is string => Boolean(v && v !== 'General' && v !== 'Cross-Industry')),
        ),
      ).slice(0, 6);
      steps = [
        {
          phase: 'Conversation',
          label:
            turnClassification.kind === 'greeting_or_chitchat'
              ? 'Natural conversational exchange'
              : 'Requesting quick clarification to narrow enterprise scope',
          detail: turnClassification.reason,
        },
      ];
    } else {
      const isListOrDiscovery = /\b(case\s*stud|success\s*stor|examples?|list|all|which|portfolio)\b/i.test(
        contextual.retrievalQuery,
      );
      const sourceLimit = isListOrDiscovery ? 7 : mode === 'compare' || mode === 'summarize' ? 6 : 5;
      const searchFilter = sourceFilter !== 'all' ? { sourceApp: sourceFilter } : {};

      if (contextual.isFollowUp && contextual.previousTopic) {
        steps.push({
          phase: 'Context',
          label: 'Carried forward session conversation context',
          detail: `Continuing from: "${contextual.previousTopic}"`,
        });
      }

      // Stage 1: Primary hybrid search across all authorized repositories
      const ranked = rankSearchResults(
        allDocs,
        dbUser,
        contextual.retrievalQuery,
        searchFilter,
        qEmb,
      );

      const relevance = evaluateRetrievalRelevance({
        query: contextual.retrievalQuery,
        ranked,
      });

      const primaryMatched = selectDistinctTopSources(relevance.matchedSources, sourceLimit);
      topSources = primaryMatched.map((s) => ({ ...s }));
      steps.push({
        phase: 'Primary Search',
        label:
          primaryMatched.length > 0
            ? `Found ${primaryMatched.length} direct matches across enterprise connectors`
            : `No direct high-threshold match on initial query "${question.slice(0, 42)}"`,
        detail: sourceFilter !== 'all' ? `Filtered to ${sourceFilter}` : 'All authorized enterprise repositories',
      });

      // Stage 2: Preserve prior thread cited docs for follow-up continuity
      if (contextual.isFollowUp && topSources.length < sourceLimit) {
        const priorCitedIds = new Set<number>();
        for (const msg of priorMessages.slice(-6)) {
          if (msg.role !== 'assistant' || !Array.isArray(msg.citations)) continue;
          for (const cit of msg.citations as Array<{ documentId?: number }>) {
            if (typeof cit.documentId === 'number') priorCitedIds.add(cit.documentId);
          }
        }
        if (priorCitedIds.size > 0) {
          const existingIds = new Set(topSources.map((s) => s.id));
          const priorDocs = allDocs
            .filter(
              (d) =>
                priorCitedIds.has(d.id) &&
                !existingIds.has(d.id) &&
                canUserAccessDocument(dbUser, d) &&
                (sourceFilter === 'all' || d.sourceApp === sourceFilter),
            )
            .slice(0, sourceLimit - topSources.length)
            .map((d) => ({ ...d, score: 2.0, snippet: d.summary }));
          if (priorDocs.length > 0 && relevance.sufficient) {
            topSources = [...topSources, ...priorDocs];
          }
        }
      }

      // Stage 3: Knowledge Graph multi-hop expansion across connected repositories
      const userGraph = await loadAuthorizedKnowledgeGraph(dbUser, allDocs);
      const docById = new Map(allDocs.map((d) => [d.id, d]));
      const graphHits = findGraphRelatedDocuments({
        graph: userGraph,
        seedDocIds: topSources.map((s) => s.id),
        query: contextual.retrievalQuery,
        excludeDocIds: new Set(topSources.map((s) => s.id)),
        sourceAppFilter: sourceFilter,
        limit: 4,
      });

      const strongGraphHits = relevance.sufficient
        ? graphHits
        : graphHits.filter((h) => h.graphScore >= 2.4);

      if (strongGraphHits.length > 0) {
        const addedFromGraph: EnrichedSource[] = [];
        const maxGraphCap = sourceLimit + 1;
        for (const hit of strongGraphHits) {
          const cap = hit.crossRepository ? maxGraphCap : sourceLimit;
          if (topSources.length + addedFromGraph.length >= cap) break;
          const docRow = docById.get(hit.documentId);
          if (!docRow || !canUserAccessDocument(dbUser, docRow)) continue;
          if (!matchesQueryDomainScope(contextual.retrievalQuery, docRow)) continue;
          addedFromGraph.push({
            ...docRow,
            score: Number((hit.graphScore + 1.5).toFixed(3)),
            snippet: docRow.summary,
            graphConnectionNote: hit.connectionReason,
          });
          for (const ent of hit.viaEntities) {
            if (!graphEntitiesUsed.includes(ent)) graphEntitiesUsed.push(ent);
          }
        }
        if (addedFromGraph.length > 0) {
          topSources = [...topSources, ...addedFromGraph];
          const crossRepoCount = addedFromGraph.filter(
            (d) =>
              primaryMatched.length === 0 ||
              primaryMatched.every((p) => p.sourceApp !== d.sourceApp),
          ).length;
          steps.push({
            phase: 'Knowledge Graph',
            label: `Expanded via ${graphEntitiesUsed.slice(0, 3).join(', ') || 'connected entities'} (+${addedFromGraph.length} linked assets)`,
            detail:
              crossRepoCount > 0
                ? `Surfaced ${crossRepoCount} cross-repository connections (${addedFromGraph.map((d) => formatRepositoryLabel(d.sourceApp)).join(', ')})`
                : addedFromGraph.map((d) => d.title).slice(0, 2).join(', '),
          });
        }
      }

      // Collect Knowledge Graph entity & project anchors connected to the selected sources
      if (topSources.length > 0) {
        for (const srcDoc of topSources.slice(0, 4)) {
          const nb = getNodeNeighborhood(userGraph, `doc:${srcDoc.id}`, 1);
          if (!nb) continue;
          for (const ent of [...nb.neighborsByType.entity, ...nb.neighborsByType.project]) {
            if (!graphEntitiesUsed.includes(ent.label)) {
              graphEntitiesUsed.push(ent.label);
            }
            if (graphEntitiesUsed.length >= 6) break;
          }
          if (graphEntitiesUsed.length >= 6) break;
        }
      }

      // Stage 4: Automatic query-broadening fallback when strict initial results are sparse/empty
      if ((!relevance.sufficient || topSources.length < 2) && effectiveScope === 'company') {
        const broadened = broadenRetrievalSearch({
          docs: allDocs,
          user: dbUser,
          query: contextual.retrievalQuery,
          filters: searchFilter,
          queryEmbedding: qEmb,
          excludeIds: new Set(topSources.map((s) => s.id)),
          limit: Math.max(1, sourceLimit - topSources.length),
        });
        if (broadened.length > 0) {
          const addedBroad = broadened.slice(0, Math.max(1, sourceLimit - topSources.length));
          topSources = [...topSources, ...addedBroad];
          steps.push({
            phase: 'Broadened Search',
            label: `Automatically broadened search (+${addedBroad.length} supporting records)`,
            detail: addedBroad.map((b) => `${b.title} (${b.matchedVia})`).slice(0, 2).join('; '),
          });
        }
      }

      // Final authoritative reranking & diversity cap
      if (topSources.length > 1) {
        const statusPriority = (st: string) =>
          st === 'published' ? 0.65 : st === 'approved' ? 0.35 : st === 'in_review' ? 0.05 : -0.2;
        topSources = [...topSources]
          .sort((a, b) => b.score + statusPriority(b.status) - (a.score + statusPriority(a.status)))
          .slice(0, sourceLimit);
      }

      if (effectiveScope === 'company' && !attachedFileName && topSources.length === 0) {
        noRelevantSource = true;
        steps.push({
          phase: 'Relevance',
          label: 'Exhaustive multi-step search found no verified matching source',
          detail: `Top score ${relevance.rawTopScore.toFixed(2)} (threshold ${relevance.threshold.toFixed(1)}) — abstaining rather than guessing`,
        });
      } else {
        const conflictReport = detectSourceConflictsAndVersions(topSources);
        conflictNotes = conflictReport.conflictNotes;
        recencyNotes = conflictReport.recencyNotes;
        conflictSummary = conflictReport.conflictNotes[0] || '';
        if (conflictReport.hasConflicts || conflictReport.recencyNotes.length > 0) {
          steps.push({
            phase: 'Version & Conflict Check',
            label: conflictReport.hasConflicts
              ? `Detected ${conflictReport.conflictNotes.length} cross-source difference(s) to highlight`
              : 'Verified latest official version priority across sources',
            detail: conflictReport.summaryText.slice(0, 160),
          });
        }
        steps.push({
          phase: 'Reading',
          label: `Synthesizing from ${topSources.length} authorized sources across ${Array.from(new Set(topSources.map((s) => formatRepositoryLabel(s.sourceApp)))).join(', ') || 'enterprise index'}`,
          detail: topSources.slice(0, 3).map((s) => s.title).join(', '),
        });
      }

      if (attachedFileName && attachedFileContent) {
        const isTabular =
          attachedFileName.toLowerCase().endsWith('.csv') ||
          attachedFileName.toLowerCase().endsWith('.tsv') ||
          attachedFileContent.includes(',');
        if (isTabular) {
          const parsed = parseCsvDataset(attachedFileContent);
          const statSummary = parsed.numericSummaries.length
            ? `Numeric columns — ${parsed.numericSummaries
                .map((c) => `${c.column}: sum=${c.sum}, avg=${c.avg}, min=${c.min}, max=${c.max}`)
                .join(' | ')}`
            : `Rows: ${parsed.totalRows}, Columns: ${parsed.headers.join(', ')}`;
          attachedDataset = {
            fileName: attachedFileName,
            summaryText: `Total rows: ${parsed.totalRows}. Columns: ${parsed.headers.join(', ')}. ${statSummary}`,
            tableMarkdown: parsed.previewMarkdown || attachedFileContent.slice(0, 4000),
          };
          steps.push({
            phase: 'Analyzing',
            label: `Parsed ${attachedFileName} (${parsed.totalRows} rows × ${parsed.headers.length} columns)`,
            detail: statSummary.slice(0, 140),
          });
        } else {
          attachedDataset = {
            fileName: attachedFileName,
            summaryText: `Text attachment (${attachedFileContent.length} characters)`,
            tableMarkdown: attachedFileContent.slice(0, 5000),
          };
          steps.push({
            phase: 'Analyzing',
            label: `Read attached file ${attachedFileName}`,
          });
        }
      }
    }

    const contextAssemblyMs = Date.now() - tCtx;

    return {
      dbUser,
      question,
      mode,
      appId,
      effectiveScope,
      customInstructions,
      isPlatformQuestion,
      isConversationalTurn,
      turnClassification,
      accessibleRepos,
      sampleTopics,
      noRelevantSource,
      contextual,
      sessionRow,
      sessionId,
      historyPayload,
      userMsgInsertPromise,
      topSources,
      graphEntitiesUsed: graphEntitiesUsed.slice(0, 6),
      conflictNotes,
      recencyNotes,
      conflictSummary,
      attachedDataset,
      steps,
      retrievalMs,
      contextAssemblyMs,
    };
  };

  app.post('/api/app/assistant/ask', requireAuth, async (req: AuthRequest, res) => {
    const start = Date.now();
    try {
      const prepared = await prepareAssistantContext(req);
      if ('errorStatus' in prepared) {
        res.status(prepared.errorStatus || 500).json({ error: prepared.errorMessage });
        return;
      }

      let ragResult: {
        answer: string;
        confidence: 'verified' | 'partial' | 'insufficient';
        citedSourceIds: number[];
        followUpSuggestions: string[];
        conflictDetected?: boolean;
        conflictSummary?: string;
        needsClarification?: boolean;
        timings: AiGenerationTimings;
      };
      let citations: Array<{
        documentId: number;
        title: string;
        sourceApp: string;
        sourceUrl: string;
        excerpt: string;
        status: string;
      }> = [];

      if (prepared.noRelevantSource) {
        await prepared.userMsgInsertPromise;
        ragResult = {
          answer: NO_ANSWER_COMPANY_SOURCE_MESSAGE,
          confidence: 'insufficient',
          citedSourceIds: [],
          followUpSuggestions: [],
          timings: {
            ttftMs: 0,
            generationMs: 0,
            model: 'relevance-gate',
            contextChars: 0,
          },
        };
      } else if (prepared.isPlatformQuestion) {
        const [, platformAnswer] = await Promise.all([
          prepared.userMsgInsertPromise,
          generatePlatformAboutAnswer({
            question: prepared.question,
            history: prepared.historyPayload,
            mode: prepared.mode,
          }),
        ]);
        ragResult = platformAnswer;
      } else if (prepared.isConversationalTurn) {
        const [, convoAnswer] = await Promise.all([
          prepared.userMsgInsertPromise,
          generateConversationalReply({
            question: prepared.question,
            turnKind:
              prepared.turnClassification.kind === 'clarification_needed'
                ? 'clarification_needed'
                : 'greeting_or_chitchat',
            history: prepared.historyPayload,
            userName: prepared.dbUser.fullName,
            accessibleRepos: prepared.accessibleRepos,
            sampleTopics: prepared.sampleTopics,
            clarifyingQuestions: prepared.turnClassification.clarifyingQuestions,
          }),
        ]);
        ragResult = convoAnswer;
      } else {
        const [, grounded] = await Promise.all([
          prepared.userMsgInsertPromise,
          generateGroundedAnswer({
            question: prepared.question,
            history: prepared.historyPayload,
            sources: prepared.topSources,
            mode: prepared.mode,
            knowledgeScope: prepared.effectiveScope,
            customInstructions: prepared.customInstructions,
            conflictNotes: prepared.conflictNotes,
            recencyNotes: prepared.recencyNotes,
            attachedDataset: prepared.attachedDataset,
          }),
        ]);
        ragResult = grounded;
        citations =
          ragResult.confidence === 'insufficient'
            ? []
            : prepared.topSources
                .filter((s) => ragResult.citedSourceIds.includes(s.id))
                .map((s) => ({
                  documentId: s.id,
                  title: s.title,
                  sourceApp: s.sourceApp,
                  sourceUrl: s.sourceUrl,
                  excerpt: s.snippet || s.summary,
                  status: s.status,
                }));
      }

      const latencyMs = Date.now() - start;
      const now = new Date();
      const timings = {
        retrievalMs: prepared.retrievalMs,
        contextAssemblyMs: prepared.contextAssemblyMs,
        ttftMs: prepared.retrievalMs + prepared.contextAssemblyMs + ragResult.timings.ttftMs,
        generationMs: ragResult.timings.generationMs,
        totalMs: latencyMs,
        model: ragResult.timings.model,
        contextChars: ragResult.timings.contextChars,
      };
      logAiStageTimings(`/api/app/assistant/ask:${prepared.mode}`, timings);

      const [[assistantMsg]] = await Promise.all([
        db
          .insert(chatMessages)
          .values({
            sessionId: prepared.sessionId,
            role: 'assistant',
            content: ragResult.answer,
            citations,
            confidence: ragResult.confidence,
            steps: prepared.steps,
            knowledgeScope: prepared.effectiveScope,
            latencyMs,
          })
          .returning(),
        db
          .update(chatSessions)
          .set({ updatedAt: now })
          .where(eq(chatSessions.id, prepared.sessionId)),
      ]);

      void writeAuditLog({
        actorUid: prepared.dbUser.uid,
        actorName: prepared.dbUser.fullName,
        actorEmail: prepared.dbUser.email,
        action: 'assistant.query',
        resourceType: 'chat_session',
        resourceId: String(prepared.sessionId),
        details: {
          mode: prepared.mode,
          knowledgeScope: prepared.effectiveScope,
          appId: prepared.appId,
          platformIntent: prepared.isPlatformQuestion,
          noRelevantSource: prepared.noRelevantSource,
          confidence: ragResult.confidence,
          citationCount: citations.length,
        },
      }).catch(() => {});

      res.json({
        sessionId: prepared.sessionId,
        session: {
          ...prepared.sessionRow,
          updatedAt: now.toISOString(),
        },
        message: {
          ...assistantMsg,
          followUpSuggestions: ragResult.followUpSuggestions,
          graphEntities: prepared.graphEntitiesUsed,
          conflictSummary: ragResult.conflictSummary || prepared.conflictSummary || undefined,
          needsClarification: ragResult.needsClarification,
        },
        timings,
      });
    } catch (error) {
      const parsedErr = parseGeminiError(error);
      console.warn('AI Assistant error:', parsedErr.status, parsedErr.message);
      res.status(parsedErr.status).json({ error: parsedErr.message });
    }
  });

  app.post('/api/app/assistant/ask/stream', requireAuth, async (req: AuthRequest, res) => {
    const start = Date.now();
    const sse = initSseStream(req, res);
    try {
      sse.send('status', { phase: 'Searching', label: 'Searching repositories & Knowledge Graph...' });
      const prepared = await prepareAssistantContext(req);
      if ('errorStatus' in prepared) {
        sse.send('error', { status: prepared.errorStatus || 500, error: prepared.errorMessage });
        sse.end();
        return;
      }

      sse.send('meta', {
        sessionId: prepared.sessionId,
        steps: prepared.steps,
        graphEntities: prepared.graphEntitiesUsed,
        conflictSummary: prepared.conflictSummary || undefined,
      });

      let ragResult: {
        answer: string;
        confidence: 'verified' | 'partial' | 'insufficient';
        citedSourceIds: number[];
        followUpSuggestions: string[];
        conflictDetected?: boolean;
        conflictSummary?: string;
        needsClarification?: boolean;
        timings: AiGenerationTimings;
      };
      let citations: Array<{
        documentId: number;
        title: string;
        sourceApp: string;
        sourceUrl: string;
        excerpt: string;
        status: string;
      }> = [];

      if (prepared.noRelevantSource) {
        await prepared.userMsgInsertPromise;
        sse.send('delta', { text: NO_ANSWER_COMPANY_SOURCE_MESSAGE });
        ragResult = {
          answer: NO_ANSWER_COMPANY_SOURCE_MESSAGE,
          confidence: 'insufficient',
          citedSourceIds: [],
          followUpSuggestions: [],
          timings: {
            ttftMs: 0,
            generationMs: 0,
            model: 'relevance-gate',
            contextChars: 0,
          },
        };
      } else {
        sse.send('status', {
          phase: 'Generating',
          label: prepared.isPlatformQuestion
            ? 'Writing 1CH ATLAS overview...'
            : prepared.isConversationalTurn
              ? 'Composing conversational reply...'
              : `Synthesizing across ${prepared.topSources.length} authorized sources...`,
        });

        if (prepared.isPlatformQuestion) {
          const [, platformAnswer] = await Promise.all([
            prepared.userMsgInsertPromise,
            streamPlatformAboutAnswer(
              {
                question: prepared.question,
                history: prepared.historyPayload,
                mode: prepared.mode,
                abortSignal: sse.signal,
              },
              (delta) => sse.send('delta', { text: delta }),
            ),
          ]);
          ragResult = platformAnswer;
        } else if (prepared.isConversationalTurn) {
          const [, convoAnswer] = await Promise.all([
            prepared.userMsgInsertPromise,
            streamConversationalReply(
              {
                question: prepared.question,
                turnKind:
                  prepared.turnClassification.kind === 'clarification_needed'
                    ? 'clarification_needed'
                    : 'greeting_or_chitchat',
                history: prepared.historyPayload,
                userName: prepared.dbUser.fullName,
                accessibleRepos: prepared.accessibleRepos,
                sampleTopics: prepared.sampleTopics,
                clarifyingQuestions: prepared.turnClassification.clarifyingQuestions,
                abortSignal: sse.signal,
              },
              (delta) => sse.send('delta', { text: delta }),
            ),
          ]);
          ragResult = convoAnswer;
        } else {
          const [, grounded] = await Promise.all([
            prepared.userMsgInsertPromise,
            streamGroundedAnswer(
              {
                question: prepared.question,
                history: prepared.historyPayload,
                sources: prepared.topSources,
                mode: prepared.mode,
                knowledgeScope: prepared.effectiveScope,
                customInstructions: prepared.customInstructions,
                conflictNotes: prepared.conflictNotes,
                recencyNotes: prepared.recencyNotes,
                attachedDataset: prepared.attachedDataset,
                abortSignal: sse.signal,
              },
              (delta) => sse.send('delta', { text: delta }),
            ),
          ]);
          ragResult = grounded;
          citations =
            ragResult.confidence === 'insufficient'
              ? []
              : prepared.topSources
                  .filter((s) => ragResult.citedSourceIds.includes(s.id))
                  .map((s) => ({
                    documentId: s.id,
                    title: s.title,
                    sourceApp: s.sourceApp,
                    sourceUrl: s.sourceUrl,
                    excerpt: s.snippet || s.summary,
                    status: s.status,
                  }));
        }
      }

      const latencyMs = Date.now() - start;
      const now = new Date();
      const timings = {
        retrievalMs: prepared.retrievalMs,
        contextAssemblyMs: prepared.contextAssemblyMs,
        ttftMs: prepared.retrievalMs + prepared.contextAssemblyMs + ragResult.timings.ttftMs,
        generationMs: ragResult.timings.generationMs,
        totalMs: latencyMs,
        model: ragResult.timings.model,
        contextChars: ragResult.timings.contextChars,
      };
      logAiStageTimings(`/api/app/assistant/ask/stream:${prepared.mode}`, timings);

      const [[assistantMsg]] = await Promise.all([
        db
          .insert(chatMessages)
          .values({
            sessionId: prepared.sessionId,
            role: 'assistant',
            content: ragResult.answer,
            citations,
            confidence: ragResult.confidence,
            steps: prepared.steps,
            knowledgeScope: prepared.effectiveScope,
            latencyMs,
          })
          .returning(),
        db
          .update(chatSessions)
          .set({ updatedAt: now })
          .where(eq(chatSessions.id, prepared.sessionId)),
      ]);

      void writeAuditLog({
        actorUid: prepared.dbUser.uid,
        actorName: prepared.dbUser.fullName,
        actorEmail: prepared.dbUser.email,
        action: 'assistant.query',
        resourceType: 'chat_session',
        resourceId: String(prepared.sessionId),
        details: {
          mode: prepared.mode,
          knowledgeScope: prepared.effectiveScope,
          appId: prepared.appId,
          platformIntent: prepared.isPlatformQuestion,
          confidence: ragResult.confidence,
          citationCount: citations.length,
          streamed: true,
        },
      }).catch(() => {});

      sse.send('done', {
        sessionId: prepared.sessionId,
        session: {
          ...prepared.sessionRow,
          updatedAt: now.toISOString(),
        },
        message: {
          ...assistantMsg,
          followUpSuggestions: ragResult.followUpSuggestions,
          graphEntities: prepared.graphEntitiesUsed,
          conflictSummary: ragResult.conflictSummary || prepared.conflictSummary || undefined,
          needsClarification: ragResult.needsClarification,
        },
        timings,
      });
      sse.end();
    } catch (error) {
      if (!sse.isClosed()) {
        const parsedErr = parseGeminiError(error);
        console.warn('AI Assistant stream error:', parsedErr.status, parsedErr.message);
        sse.send('error', { status: parsedErr.status, error: parsedErr.message });
        sse.end();
      }
    }
  });

  app.get('/api/app/prompts', requireAuth, async (_req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const [allPrompts, sharingMap] = await Promise.all([
        db.select().from(prompts).orderBy(desc(prompts.usageCount)),
        readOrgJsonBucket<Record<string, boolean>>('prompt_sharing_v1', {}),
      ]);
      const hydrated = allPrompts.map((p) => ({
        ...p,
        isShared: Boolean(sharingMap?.[String(p.id)]),
      }));
      res.json({ prompts: hydrated });
    } catch (error) {
      console.error('Load prompts failed:', error);
      res.status(500).json({ error: 'Failed to load prompt library.' });
    }
  });

  app.post('/api/app/prompts', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const title = String(req.body.title || '').trim();
      const promptTemplate = String(req.body.promptTemplate || '').trim();
      if (!title || !promptTemplate) {
        res.status(400).json({ error: 'Prompt title and instructions template are required.' });
        return;
      }
      const canSharePrompt = dbUser.role === 'admin' || dbUser.role === 'presales';
      const isShared = canSharePrompt ? Boolean(req.body.isShared) : false;
      const [created] = await db
        .insert(prompts)
        .values({
          title,
          description: String(req.body.description || title),
          promptTemplate,
          goal: String(req.body.goal || 'Streamline enterprise synthesis and drafting.'),
          steps: Array.isArray(req.body.steps) ? req.body.steps : [],
          inputFields: Array.isArray(req.body.inputFields) ? req.body.inputFields : [],
          category: String(req.body.category || 'Workflow'),
          department: String(req.body.department || dbUser.department || 'All Teams'),
          creatorName: dbUser.fullName,
          creatorUid: dbUser.uid,
          usageCount: 0,
          isFavorite: false,
        })
        .returning();
      if (isShared) {
        const sharingMap = await readOrgJsonBucket<Record<string, boolean>>('prompt_sharing_v1', {});
        sharingMap[String(created.id)] = true;
        await writeOrgJsonBucket('prompt_sharing_v1', sharingMap);
      }
      res.status(201).json({ prompt: { ...created, isShared } });
    } catch (error) {
      console.error('Create prompt failed:', error);
      res.status(500).json({ error: 'Failed to create prompt.' });
    }
  });

  app.patch('/api/app/prompts/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const promptId = Number(req.params.id);
      if (!isPgInt32Id(promptId)) {
        res.status(400).json({ error: 'Invalid prompt ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [existing] = await db.select().from(prompts).where(eq(prompts.id, promptId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Prompt not found.' });
        return;
      }
      const sharingMap = await readOrgJsonBucket<Record<string, boolean>>('prompt_sharing_v1', {});
      let nextShared = Boolean(sharingMap[String(promptId)]);
      if (typeof req.body.isFavorite === 'boolean') {
        if (existing.creatorUid !== dbUser.uid && dbUser.role !== 'admin') {
          res.status(403).json({ error: 'Only the prompt creator or an Admin can favorite or pin this prompt.' });
          return;
        }
      }
      if (typeof req.body.isShared === 'boolean') {
        if (existing.creatorUid !== dbUser.uid && dbUser.role !== 'admin') {
          res.status(403).json({ error: 'Only the prompt creator or an Admin can change team sharing.' });
          return;
        }
        nextShared = req.body.isShared;
        sharingMap[String(promptId)] = nextShared;
        await writeOrgJsonBucket('prompt_sharing_v1', sharingMap);
      }
      const [updated] = await db
        .update(prompts)
        .set({
          isFavorite:
            typeof req.body.isFavorite === 'boolean' ? req.body.isFavorite : existing.isFavorite,
          usageCount: req.body.incrementUsage ? existing.usageCount + 1 : existing.usageCount,
        })
        .where(eq(prompts.id, promptId))
        .returning();
      res.json({ prompt: { ...updated, isShared: nextShared } });
    } catch (error) {
      console.error('Update prompt failed:', error);
      res.status(500).json({ error: 'Failed to update prompt.' });
    }
  });

  app.get('/api/app/apps', requireAuth, async (_req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const allApps = await db.select().from(customApps).orderBy(desc(customApps.usageCount));
      res.json({ customApps: allApps });
    } catch (error) {
      console.error('Load apps failed:', error);
      res.status(500).json({ error: 'Failed to load custom apps.' });
    }
  });

  app.post('/api/app/apps', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const name = String(req.body.name || '').trim();
      const instructions = String(req.body.instructions || '').trim();
      if (!name || !instructions) {
        res.status(400).json({ error: 'App name and instructions are required.' });
        return;
      }
      const [created] = await db
        .insert(customApps)
        .values({
          name,
          description: String(req.body.description || name),
          iconKey: String(req.body.iconKey || 'sparkles'),
          iconColor: String(req.body.iconColor || '#2F55FA'),
          instructions,
          useCompanyKnowledge: req.body.useCompanyKnowledge !== false,
          useWorldKnowledge: Boolean(req.body.useWorldKnowledge),
          creatorName: dbUser.fullName,
          creatorUid: dbUser.uid,
          starterPrompts: Array.isArray(req.body.starterPrompts)
            ? req.body.starterPrompts.filter((s: unknown) => typeof s === 'string' && s.trim())
            : ['Summarize the key guidelines for my active customer deal'],
          usageCount: 0,
        })
        .returning();
      res.status(201).json({ customApp: created });
    } catch (error) {
      console.error('Create custom app failed:', error);
      res.status(500).json({ error: 'Failed to create custom app.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Real-Time Sync Stream (SSE) & Non-Sensitive Source Freshness API
  // ---------------------------------------------------------------------------
  app.get('/api/app/sync/stream', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      syncEventHub.register({
        uid: dbUser.uid,
        role: dbUser.role,
        department: dbUser.department,
        req,
        res,
      });
    } catch (error) {
      console.error('SSE sync stream error:', error);
      res.status(500).json({ error: 'Unable to open live sync stream.' });
    }
  });

  app.get('/api/app/sync/freshness', requireAuth, async (_req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const [allConnectors, realtimeMap] = await Promise.all([
        db.select().from(connectors).orderBy(connectors.id),
        readRealtimeStateMap().catch(() => ({} as RealtimeStateMap)),
      ]);
      const items = allConnectors
        .filter((c) =>
          (CORE_REALTIME_PROVIDERS as readonly string[]).includes(c.provider),
        )
        .map((c) => {
          const dec = decorateConnector(c, realtimeMap);
          return {
            provider: c.provider,
            name: c.name,
            status: dec.status,
            isConfigured: dec.isConfigured,
            lastSyncAt: c.lastSyncAt ? c.lastSyncAt.toISOString() : null,
            indexedItemsCount: c.indexedItemsCount,
            mode: dec.realtime.mode,
            subscriptionStatus: dec.realtime.subscriptionStatus,
            pendingChanges: dec.realtime.pendingChanges,
            lastWebhookAt: dec.realtime.lastWebhookAt,
            hasError: Boolean(dec.realtime.lastError || c.lastError),
          };
        });
      res.json({
        sources: items,
        activeClients: syncEventHub.getActiveClientCount(),
        serverTime: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Load freshness summary failed:', error);
      res.status(500).json({ error: 'Failed to load source freshness status.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Native Provider Webhook Endpoints (HMAC / clientState authenticated)
  // ---------------------------------------------------------------------------
  const webhookLimiter = createRateLimiter({ windowMs: 60_000, max: 180, label: 'webhooks' });

  app.post('/api/webhooks/microsoft-graph', webhookLimiter, async (req, res) => {
    const expectedClientState = getGraphWebhookClientState();
    if (!expectedClientState) {
      res.status(503).json({ error: 'Microsoft Graph webhook authentication is not configured on the server.' });
      return;
    }

    // 1. Microsoft Graph validation handshake
    const validationToken = typeof req.query.validationToken === 'string' ? req.query.validationToken : '';
    if (validationToken) {
      if (validationToken.length > 1024 || /[\r\n]/.test(validationToken)) {
        res.status(400).json({ error: 'Invalid validationToken.' });
        return;
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.status(200).send(validationToken);
      return;
    }

    const notificationsList = Array.isArray(req.body?.value) ? req.body.value : [];
    if (notificationsList.length === 0) {
      res.status(400).json({ error: 'Invalid Graph notification payload.' });
      return;
    }

    let accepted = 0;
    for (const n of notificationsList.slice(0, 25)) {
      if (!verifyGraphClientState(String(n?.clientState || ''), expectedClientState)) {
        res.status(401).json({ error: 'Invalid Graph webhook clientState.' });
        return;
      }
      accepted += 1;
    }

    // Respond quickly (< 3s) per Microsoft Graph contract while processing delta asynchronously
    res.status(202).json({ accepted });
    for (const n of notificationsList.slice(0, 25)) {
      void handleMicrosoftGraphNotification(n).catch((err) => {
        console.warn('Graph webhook delta processing failed:', err instanceof Error ? err.message : err);
      });
    }
  });

  app.post('/api/webhooks/slack', webhookLimiter, async (req, res) => {
    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body || {}));
    const signingSecret = (process.env.SLACK_SIGNING_SECRET || '').trim();
    if (!signingSecret) {
      res.status(503).json({ error: 'SLACK_SIGNING_SECRET is not configured on the server.' });
      return;
    }
    const ok = verifySlackSignature({
      rawBody,
      signingSecret,
      timestampHeader: String(req.headers['x-slack-request-timestamp'] || ''),
      signatureHeader: String(req.headers['x-slack-signature'] || ''),
    });
    if (!ok) {
      res.status(401).json({ error: 'Invalid Slack webhook signature.' });
      return;
    }
    if (req.body?.type === 'url_verification' && typeof req.body?.challenge === 'string') {
      res.status(200).json({ challenge: req.body.challenge });
      return;
    }

    const evt = req.body?.event;
    if (!evt || typeof evt !== 'object') {
      res.status(200).json({ ok: true });
      return;
    }
    const eventType = String(evt.type || '');
    const eventId = String(req.body?.event_id || evt.event_ts || '');
    const fileId = String(evt.file_id || evt.file?.id || evt.ts || '');

    if (!fileId) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    res.status(200).json({ ok: true, queued: true });
    const isDeleted = eventType === 'file_deleted' || eventType === 'file_unshared';
    void processSingleWebhookEvent({
      provider: 'slack',
      eventId,
      item: {
        provider: 'slack',
        externalId: fileId,
        title: String(evt.file?.title || evt.file?.name || `Slack item ${fileId}`),
        fileName: String(evt.file?.name || `${fileId}.txt`),
        mimeType: String(evt.file?.mimetype || 'text/plain'),
        fileSize: Number(evt.file?.size || 0),
        folder: `/Slack/#${String(evt.channel_name || evt.channel || 'general')}`,
        sourceUrl: String(evt.file?.permalink || ''),
        content: String(evt.file?.plain_text || evt.file?.preview || evt.text || ''),
        deleted: isDeleted,
        permissions: {
          isDeletedOrRevoked: isDeleted,
          isPrivate: Boolean(evt.channel_type === 'group' || evt.channel_type === 'im'),
          isPublicOrgWide: evt.channel_type === 'channel',
          allowedPrincipals: evt.channel_name ? [`#${evt.channel_name}`] : [],
        },
        updatedAt: new Date(),
      },
    }).catch((err) => {
      console.warn('Slack webhook processing error:', err instanceof Error ? err.message : err);
    });
  });

  app.post('/api/webhooks/jira', webhookLimiter, async (req, res) => {
    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body || {}));
    const secret = (process.env.JIRA_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      res.status(503).json({ error: 'JIRA_WEBHOOK_SECRET is not configured on the server.' });
      return;
    }
    const ok = verifyAtlassianHmacSignature({
      rawBody,
      secret,
      signatureHeader: String(req.headers['x-hub-signature'] || ''),
    });
    if (!ok) {
      res.status(401).json({ error: 'Invalid Jira webhook signature.' });
      return;
    }

    const webhookEvent = String(req.body?.webhookEvent || '');
    const issue = req.body?.issue;
    const issueKey = String(issue?.key || req.body?.attachment?.id || '');
    if (!issueKey) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }
    const isDeleted = webhookEvent.includes('deleted');
    const summary = String(issue?.fields?.summary || issueKey);
    const descText = extractAdfText(issue?.fields?.description);
    const baseUrl = (process.env.JIRA_BASE_URL || '').trim().replace(/\/+$/, '');
    const eventId = `jira:${webhookEvent}:${issueKey}:${req.body?.timestamp || Date.now()}`;

    res.status(202).json({ ok: true, queued: true });
    void processSingleWebhookEvent({
      provider: 'jira',
      eventId,
      item: {
        provider: 'jira',
        externalId: issueKey,
        title: `${issueKey}: ${summary}`,
        fileName: `${issueKey}.md`,
        mimeType: 'text/markdown',
        fileSize: Buffer.byteLength(descText, 'utf8'),
        folder: `/Jira/${String(issue?.fields?.project?.key || 'Project')}`,
        sourceUrl: baseUrl ? `${baseUrl}/browse/${encodeURIComponent(issueKey)}` : '',
        content: `${summary}\n\n${descText}`.trim(),
        ownerName: issue?.fields?.assignee?.displayName,
        deleted: isDeleted,
        permissions: {
          isDeletedOrRevoked: isDeleted,
          isPrivate: Boolean(issue?.fields?.security),
          isPublicOrgWide: !issue?.fields?.security,
          allowedPrincipals: issue?.fields?.security?.name ? [issue.fields.security.name] : [],
        },
        updatedAt: new Date(),
      },
    }).catch((err) => {
      console.warn('Jira webhook processing error:', err instanceof Error ? err.message : err);
    });
  });

  app.post('/api/webhooks/confluence', webhookLimiter, async (req, res) => {
    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body || {}));
    const secret = (process.env.CONFLUENCE_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      res.status(503).json({ error: 'CONFLUENCE_WEBHOOK_SECRET is not configured on the server.' });
      return;
    }
    const ok = verifyAtlassianHmacSignature({
      rawBody,
      secret,
      signatureHeader: String(req.headers['x-hub-signature'] || ''),
    });
    if (!ok) {
      res.status(401).json({ error: 'Invalid Confluence webhook signature.' });
      return;
    }

    const eventName = String(req.body?.event || req.body?.webhookEvent || '');
    const page = req.body?.page || req.body?.content || req.body?.attachment;
    const pageId = String(page?.id || '');
    if (!pageId) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }
    const isDeleted =
      eventName.includes('removed') ||
      eventName.includes('trashed') ||
      eventName.includes('deleted') ||
      page?.status === 'trashed';
    const title = String(page?.title || `Page ${pageId}`);
    const bodyHtml = String(page?.body?.storage?.value || '');
    const content = stripHtmlToPlainText(bodyHtml);
    const spaceKey = String(page?.spaceKey || page?.space?.key || 'Space');
    const baseUrl = (process.env.CONFLUENCE_BASE_URL || '').trim().replace(/\/+$/, '');
    const eventId = `confluence:${eventName}:${pageId}:${page?.version?.number || Date.now()}`;
    const restricted = Boolean(
      page?.restrictions?.read?.restrictions?.user?.results?.length ||
        page?.restrictions?.read?.restrictions?.group?.results?.length,
    );

    res.status(202).json({ ok: true, queued: true });
    void processSingleWebhookEvent({
      provider: 'confluence',
      eventId,
      item: {
        provider: 'confluence',
        externalId: pageId,
        title,
        fileName: `${title.replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60)}.html`,
        mimeType: 'text/html',
        fileSize: Buffer.byteLength(content, 'utf8'),
        folder: `/Confluence/${spaceKey}`,
        sourceUrl: page?._links?.webui && baseUrl ? `${baseUrl}/wiki${page._links.webui}` : baseUrl,
        content,
        deleted: isDeleted,
        permissions: {
          isDeletedOrRevoked: isDeleted,
          isPublicOrgWide: !restricted,
          isPrivate: restricted,
        },
        updatedAt: new Date(),
      },
    }).catch((err) => {
      console.warn('Confluence webhook processing error:', err instanceof Error ? err.message : err);
    });
  });

  // ---------------------------------------------------------------------------
  // Admin Connector Management, Real-Time Subscription & Delta Recovery Routes
  // ---------------------------------------------------------------------------
  app.get('/api/app/connectors', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'manage_settings')) {
        res.status(403).json({ error: 'Only Administrators can view enterprise connector settings.' });
        return;
      }
      const [allConnectors, logs, realtimeMap] = await Promise.all([
        db.select().from(connectors).orderBy(connectors.id),
        db.select().from(connectorSyncLogs).orderBy(desc(connectorSyncLogs.createdAt)).limit(60),
        readRealtimeStateMap().catch(() => ({} as RealtimeStateMap)),
      ]);
      res.json({
        connectors: allConnectors.map((c) => decorateConnector(c, realtimeMap)),
        syncLogs: logs,
      });
    } catch (error) {
      console.error('Load connectors failed:', error);
      res.status(500).json({ error: 'Failed to load connectors.' });
    }
  });

  app.patch('/api/app/connectors/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const connectorId = Number(req.params.id);
      if (!isPgInt32Id(connectorId)) {
        res.status(400).json({ error: 'Invalid connector ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'manage_settings')) {
        res.status(403).json({ error: 'Administrator privileges required to configure connectors.' });
        return;
      }
      const [existing] = await db.select().from(connectors).where(eq(connectors.id, connectorId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Connector not found.' });
        return;
      }

      const envConfigured = checkConnectorEnvConfigured(existing.provider);
      const oauthConnected =
        (existing.provider === 'google_drive' || existing.provider === 'gmail') &&
        existing.status === 'connected';
      const effectiveConfigured = envConfigured || oauthConnected;
      const nextStatus =
        req.body.action === 'pause'
          ? 'paused'
          : req.body.action === 'disconnect'
            ? 'not_configured'
            : effectiveConfigured
              ? existing.status === 'connected' && req.body.action !== 'reconnect'
                ? 'connected'
                : envConfigured
                  ? 'configured'
                  : 'connected'
              : 'not_configured';

      const sanitizedScopes: string[] = Array.isArray(req.body.selectedScopes)
        ? Array.from(
            new Set<string>(
              (req.body.selectedScopes as unknown[])
                .filter((s: unknown): s is string => typeof s === 'string')
                .map((s) => s.trim())
                .filter((s) => s.length > 0 && s.length <= 120),
            ),
          ).slice(0, 50)
        : existing.selectedScopes;

      const mergedAvailableScopes: string[] = Array.from(
        new Set<string>([...(existing.availableScopes ?? []), ...sanitizedScopes]),
      ).slice(0, 60);

      const [updated] = await db
        .update(connectors)
        .set({
          selectedScopes: sanitizedScopes,
          availableScopes: mergedAvailableScopes,
          syncFrequency: typeof req.body.syncFrequency === 'string' ? req.body.syncFrequency : existing.syncFrequency,
          respectSourcePermissions:
            typeof req.body.respectSourcePermissions === 'boolean'
              ? req.body.respectSourcePermissions
              : existing.respectSourcePermissions,
          legacyReadOnly:
            typeof req.body.legacyReadOnly === 'boolean'
              ? req.body.legacyReadOnly
              : existing.legacyReadOnly,
          status: nextStatus,
          isConfigured: req.body.action === 'disconnect' ? false : effectiveConfigured,
          lastError: oauthConnected && req.body.action !== 'disconnect' ? null : existing.lastError,
          updatedAt: new Date(),
        })
        .where(eq(connectors.id, connectorId))
        .returning();

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action:
          typeof req.body.legacyReadOnly === 'boolean'
            ? 'connector.legacy_readonly_updated'
            : 'connector.updated',
        resourceType: 'connector',
        resourceId: String(connectorId),
        details: {
          provider: existing.provider,
          syncFrequency: updated.syncFrequency,
          legacyReadOnly: updated.legacyReadOnly,
          status: updated.status,
        },
      });

      // Automatically trigger initial full sync + webhook subscription when authorized/reconnected
      let initialSyncResult = null;
      if (envConfigured && req.body.action === 'reconnect') {
        initialSyncResult = await runConnectorSync({
          connectorId: updated.id,
          triggerType: 'initial',
          webhookBaseUrl: process.env.APP_URL,
        }).catch(() => null);
      }

      const realtimeMap = await readRealtimeStateMap().catch(() => ({} as RealtimeStateMap));
      res.json({
        connector: decorateConnector(updated, realtimeMap),
        initialSyncResult,
      });
    } catch (error) {
      console.error('Update connector failed:', error);
      res.status(500).json({ error: 'Failed to update connector configuration.' });
    }
  });

  app.post('/api/app/connectors/:id/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      const connectorId = Number(req.params.id);
      if (!isPgInt32Id(connectorId)) {
        res.status(400).json({ error: 'Invalid connector ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'manage_settings')) {
        res.status(403).json({ error: 'Administrator privileges required to trigger connector sync.' });
        return;
      }
      const mode =
        req.body?.triggerType === 'initial' || req.body?.triggerType === 'delta_recovery'
          ? req.body.triggerType
          : 'manual';

      const result = await runConnectorSync({
        connectorId,
        triggerType: mode,
        webhookBaseUrl: process.env.APP_URL,
      });

      const [latestLog] = await db
        .select()
        .from(connectorSyncLogs)
        .where(eq(connectorSyncLogs.connectorId, connectorId))
        .orderBy(desc(connectorSyncLogs.createdAt))
        .limit(1);

      if (result.status === 'blocked_unconfigured') {
        res.status(400).json({ error: result.message, syncLog: latestLog, result });
        return;
      }

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'connector.synced',
        resourceType: 'connector',
        resourceId: String(connectorId),
        details: {
          provider: result.provider,
          triggerType: result.triggerType,
          itemsScanned: result.itemsScanned,
          itemsAdded: result.itemsAdded,
          itemsUpdated: result.itemsUpdated,
          itemsDeleted: result.itemsDeleted,
          itemsSkippedScope: result.itemsSkippedScope,
        },
      });

      res.json({ syncLog: latestLog, result });
    } catch (error) {
      console.error('Connector sync error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Connector sync failed.',
      });
    }
  });

  app.post('/api/app/connectors/:id/subscribe', requireAuth, async (req: AuthRequest, res) => {
    try {
      const connectorId = Number(req.params.id);
      if (!isPgInt32Id(connectorId)) {
        res.status(400).json({ error: 'Invalid connector ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'manage_settings')) {
        res.status(403).json({ error: 'Administrator privileges required to manage webhooks.' });
        return;
      }
      const [conn] = await db.select().from(connectors).where(eq(connectors.id, connectorId)).limit(1);
      if (!conn) {
        res.status(404).json({ error: 'Connector not found.' });
        return;
      }
      const subscription = await ensureConnectorWebhookSubscription(conn.provider, process.env.APP_URL);
      const realtimeMap = await readRealtimeStateMap().catch(() => ({} as RealtimeStateMap));
      res.json({
        subscription,
        connector: decorateConnector(conn, realtimeMap),
      });
    } catch (error) {
      console.error('Webhook subscription failed:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to register webhook subscription.',
      });
    }
  });

  app.post('/api/app/connectors/:id/reconcile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const connectorId = Number(req.params.id);
      if (!isPgInt32Id(connectorId)) {
        res.status(400).json({ error: 'Invalid connector ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'manage_settings')) {
        res.status(403).json({ error: 'Administrator privileges required to run delta recovery.' });
        return;
      }
      const result = await runConnectorSync({
        connectorId,
        triggerType: 'delta_recovery',
        webhookBaseUrl: process.env.APP_URL,
      });
      const [latestLog] = await db
        .select()
        .from(connectorSyncLogs)
        .where(eq(connectorSyncLogs.connectorId, connectorId))
        .orderBy(desc(connectorSyncLogs.createdAt))
        .limit(1);
      if (result.status === 'blocked_unconfigured') {
        res.status(400).json({ error: result.message, syncLog: latestLog, result });
        return;
      }
      res.json({ syncLog: latestLog, result });
    } catch (error) {
      console.error('Delta recovery failed:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Delta recovery failed.',
      });
    }
  });

  registerGoogleDriveRoutes(app, {
    requireAuth,
    getOrCreateUser,
    writeAuditLog,
    invalidateDocumentCache,
  });

  registerGmailRoutes(app, {
    requireAuth,
    getOrCreateUser,
    writeAuditLog,
    invalidateDocumentCache,
  });

  app.patch('/api/app/migration/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!isPgInt32Id(docId)) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_settings')) {
        res.status(403).json({ error: 'Administrator privileges required for migration triage.' });
        return;
      }
      const [existing] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      const migrationStatus = String(req.body.migrationStatus || existing.migrationStatus);
      const nextStatus =
        migrationStatus === 'obsolete' || migrationStatus === 'retired_readonly'
          ? 'archived'
          : migrationStatus === 'approved_migrated'
            ? 'in_review'
            : existing.status;

      const [updated] = await db
        .update(documents)
        .set({
          migrationStatus,
          ownerName:
            typeof req.body.ownerName === 'string' ? req.body.ownerName.trim() : existing.ownerName,
          categoryId:
            req.body.categoryId !== undefined
              ? req.body.categoryId
                ? Number(req.body.categoryId)
                : null
              : existing.categoryId,
          subcategory:
            typeof req.body.subcategory === 'string' ? req.body.subcategory : existing.subcategory,
          tags: Array.isArray(req.body.tags) ? req.body.tags : existing.tags,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, docId))
        .returning();

      invalidateDocumentCache();

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: 'migration.triaged',
        resourceType: 'document',
        resourceId: String(docId),
        details: { title: updated.title, migrationStatus, ownerName: updated.ownerName },
      });

      const { embedding: _emb, ...clean } = updated;
      res.json({ document: clean });
    } catch (error) {
      console.error('Migration triage failed:', error);
      res.status(500).json({ error: 'Failed to update migration triage record.' });
    }
  });

  app.get('/api/app/governance', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(dbUser.role, 'approve_governance') && !hasPermission(dbUser.role, 'request_localization')) {
        res.status(403).json({ error: 'Only Administrators and Presales Leads can access governance queues.' });
        return;
      }
      const [allDocs, actions, versions] = await Promise.all([
        db.select().from(documents).orderBy(desc(documents.updatedAt)),
        db.select().from(approvalActions).orderBy(desc(approvalActions.createdAt)).limit(60),
        db.select().from(documentVersions).orderBy(desc(documentVersions.createdAt)).limit(80),
      ]);
      await ensureReviewDueNotifications(allDocs);
      const notifs = await fetchNotificationsForUser(dbUser, 50);

      const accessible = allDocs
        .filter((d) => canUserAccessDocument(dbUser, d))
        .map(({ embedding: _emb, content: _content, ...rest }) => ({
          ...rest,
          content: '',
          isOutdated: rest.isOutdated || isDocumentOutdated(rest.nextReviewDate),
        }));

      const accessibleIds = new Set(accessible.map((d) => d.id));
      res.json({
        documents: accessible,
        approvalActions: actions,
        documentVersions: versions
          .filter((v) => accessibleIds.has(v.documentId))
          .map(({ content: _verContent, ...rest }) => ({ ...rest, content: '' })),
        notifications: notifs,
      });
    } catch (error) {
      console.error('Governance load failed:', error);
      res.status(500).json({ error: 'Failed to load governance metrics.' });
    }
  });

  app.get('/api/app/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      await ensureReviewDueNotifications();
      const notifs = await fetchNotificationsForUser(dbUser, 60);
      res.json({ notifications: notifs });
    } catch (error) {
      console.error('Notifications fetch failed:', error);
      res.status(500).json({ error: 'Failed to load notifications.' });
    }
  });

  app.patch('/api/app/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const notifId = Number(req.params.id);
      if (!isPgInt32Id(notifId)) {
        res.status(400).json({ error: 'Invalid notification ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [existing] = await db
        .select()
        .from(notifications)
        .where(eq(notifications.id, notifId))
        .limit(1);
      if (!existing || !isNotificationVisibleToUser(existing, dbUser)) {
        res.status(404).json({ error: 'Notification not found.' });
        return;
      }
      const nextReadBy = Array.from(
        new Set([...(Array.isArray(existing.readByUids) ? existing.readByUids : []), dbUser.uid]),
      );
      const [updated] = await db
        .update(notifications)
        .set({
          readByUids: nextReadBy,
          isRead: existing.recipientUid === dbUser.uid ? true : existing.isRead,
        })
        .where(eq(notifications.id, notifId))
        .returning();
      res.json({ notification: formatNotificationForUser(updated, dbUser) });
    } catch (error) {
      console.error('Notification mark read failed:', error);
      res.status(500).json({ error: 'Failed to mark notification read.' });
    }
  });

  app.post('/api/app/notifications/mark-all-read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const recent = await db
        .select()
        .from(notifications)
        .orderBy(desc(notifications.createdAt))
        .limit(150);
      const visibleUnread = recent.filter((n) => {
        if (!isNotificationVisibleToUser(n, dbUser)) return false;
        const readBy = Array.isArray(n.readByUids) ? n.readByUids : [];
        return !n.isRead && !readBy.includes(dbUser.uid);
      });
      await Promise.all(
        visibleUnread.map((n) => {
          const nextReadBy = Array.from(
            new Set([...(Array.isArray(n.readByUids) ? n.readByUids : []), dbUser.uid]),
          );
          return db
            .update(notifications)
            .set({
              readByUids: nextReadBy,
              isRead: n.recipientUid === dbUser.uid ? true : n.isRead,
            })
            .where(eq(notifications.id, n.id));
        }),
      );
      const updatedList = await fetchNotificationsForUser(dbUser, 60);
      res.json({ notifications: updatedList });
    } catch (error) {
      console.error('Mark all notifications read failed:', error);
      res.status(500).json({ error: 'Failed to mark notifications as read.' });
    }
  });

  app.delete('/api/app/notifications/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const notifId = Number(req.params.id);
      if (!isPgInt32Id(notifId)) {
        res.status(400).json({ error: 'Invalid notification ID.' });
        return;
      }
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const [existing] = await db
        .select()
        .from(notifications)
        .where(eq(notifications.id, notifId))
        .limit(1);
      if (!existing || !isNotificationVisibleToUser(existing, dbUser)) {
        res.status(404).json({ error: 'Notification not found.' });
        return;
      }
      const nextDismissed = Array.from(
        new Set([
          ...(Array.isArray(existing.dismissedByUids) ? existing.dismissedByUids : []),
          dbUser.uid,
        ]),
      );
      const nextReadBy = Array.from(
        new Set([...(Array.isArray(existing.readByUids) ? existing.readByUids : []), dbUser.uid]),
      );
      await db
        .update(notifications)
        .set({
          dismissedByUids: nextDismissed,
          readByUids: nextReadBy,
          isRead: existing.recipientUid === dbUser.uid ? true : existing.isRead,
        })
        .where(eq(notifications.id, notifId));
      res.json({ dismissed: true, id: notifId });
    } catch (error) {
      console.error('Notification dismiss failed:', error);
      res.status(500).json({ error: 'Failed to dismiss notification.' });
    }
  });

  app.post('/api/app/notifications/check-reviews', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'approve_governance')) {
        res.status(403).json({ error: 'Administrator privileges required to trigger review escalations.' });
        return;
      }
      const [allDocs, allUsers] = await Promise.all([
        db.select().from(documents),
        db.select().from(users),
      ]);
      const userByUid = new Map(allUsers.map((u) => [u.uid, u]));
      const userByName = new Map(allUsers.map((u) => [u.fullName.toLowerCase(), u]));
      const created: Array<typeof notifications.$inferSelect> = [];

      for (const doc of allDocs) {
        if (doc.status !== 'published') continue;
        const ownerUser =
          (doc.ownerUid ? userByUid.get(doc.ownerUid) : undefined) ||
          (doc.ownerName ? userByName.get(doc.ownerName.toLowerCase()) : undefined);
        if (isDocumentOutdated(doc.nextReviewDate)) {
          const n = await createHubNotification({
            recipientUid: ownerUser?.uid || 'all',
            recipientEmail: ownerUser?.email || 'sridhar@1cloudhub.com',
            eventType: 'review_overdue',
            title: `Escalation — Overdue Quarterly Review: ${doc.title}`,
            message: `Quarterly review date (${doc.nextReviewDate}) passed. Escalated to owner ${doc.ownerName || 'Unassigned'} and Administrator by ${actor.fullName}.`,
            documentId: doc.id,
            targetScreen: 'doc-details',
          });
          created.push(n);
        } else if (isReviewApproaching(doc.nextReviewDate, 21)) {
          const n = await createHubNotification({
            recipientUid: ownerUser?.uid || 'all',
            recipientEmail: ownerUser?.email || 'sridhar@1cloudhub.com',
            eventType: 'review_approaching',
            title: `Reminder — Upcoming Quarterly Review: ${doc.title}`,
            message: `Mandatory quarterly review due ${doc.nextReviewDate}. Owner ${doc.ownerName || 'Unassigned'} notified via in-app & email.`,
            documentId: doc.id,
            targetScreen: 'doc-details',
          });
          created.push(n);
        }
      }

      const latest = await fetchNotificationsForUser(actor, 50);
      res.json({ createdCount: created.length, notifications: latest });
    } catch (error) {
      console.error('Review escalation failed:', error);
      res.status(500).json({ error: 'Failed to run quarterly review escalations.' });
    }
  });

  app.get('/api/app/analytics', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (dbUser.role !== 'admin' && dbUser.permissions?.canAccessInsights === false) {
        res.status(403).json({ error: 'Insights access has been disabled for your account.' });
        return;
      }
      const analytics = await buildAnalyticsSnapshot();
      res.json(analytics);
    } catch (error) {
      console.error('Analytics load failed:', error);
      res.status(500).json({ error: 'Failed to load analytics.' });
    }
  });

  app.get('/api/app/admin', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureDatabaseSeeded();
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_settings')) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      const [allUsers, allCats, logs, milestones, settingsRows] = await Promise.all([
        db.select().from(users).orderBy(users.fullName),
        db.select().from(categories).orderBy(categories.id),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
        db.select().from(rolloutMilestones).orderBy(rolloutMilestones.sortOrder),
        db.select().from(orgSettings).where(eq(orgSettings.key, 'organization')).limit(1),
      ]);
      res.json({
        users: allUsers.filter((u) => u.uid !== 'demo-test-admin' || actor.uid === 'demo-test-admin'),
        categories: allCats,
        auditLogs: logs,
        rolloutMilestones: milestones,
        settings: settingsRows[0]?.value ?? {},
      });
    } catch (error) {
      console.error('Admin load failed:', error);
      res.status(500).json({ error: 'Failed to load administration data.' });
    }
  });

  app.patch('/api/app/admin/rollout/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const milestoneId = Number(req.params.id);
      if (!isPgInt32Id(milestoneId)) {
        res.status(400).json({ error: 'Invalid rollout milestone ID.' });
        return;
      }
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_settings')) {
        res.status(403).json({ error: 'Administrator privileges required to update rollout progress.' });
        return;
      }
      const [existing] = await db
        .select()
        .from(rolloutMilestones)
        .where(eq(rolloutMilestones.id, milestoneId))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Rollout milestone not found.' });
        return;
      }

      const nextStatus = ['completed', 'in_progress', 'pending'].includes(String(req.body.status))
        ? String(req.body.status)
        : existing.status;
      const nextPct =
        typeof req.body.progressPct === 'number'
          ? Math.max(0, Math.min(100, Math.round(req.body.progressPct)))
          : nextStatus === 'completed'
            ? 100
            : nextStatus === 'pending'
              ? 0
              : existing.progressPct;

      const [updated] = await db
        .update(rolloutMilestones)
        .set({ status: nextStatus, progressPct: nextPct, updatedAt: new Date() })
        .where(eq(rolloutMilestones.id, milestoneId))
        .returning();

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: 'rollout.milestone_updated',
        resourceType: 'rollout_milestone',
        resourceId: String(milestoneId),
        details: { title: updated.title, status: updated.status, progressPct: updated.progressPct },
      });

      res.json({ milestone: updated });
    } catch (error) {
      console.error('Rollout milestone update failed:', error);
      res.status(500).json({ error: 'Failed to update rollout milestone.' });
    }
  });

  // Invite a single user (Admin only) — atomically creates user + org_directory entry
  app.post('/api/app/admin/users/invite', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_users')) {
        res.status(403).json({ error: 'Administrator privileges required to invite users.' });
        return;
      }

      const email = normalizeEmail(req.body?.email);
      const role = String(req.body?.role || '').trim().toLowerCase();
      const fullName = String(req.body?.fullName || '').trim();
      const jobTitle = String(req.body?.jobTitle || '').trim();
      const team = normalizeTeamName(req.body?.team ?? req.body?.department ?? '');
      const managerUid = typeof req.body?.managerUid === 'string' ? req.body.managerUid.trim() : '';
      const isTopOfOrg = req.body?.isTopOfOrg === true;
      const country = String(req.body?.country || '').trim() || 'Singapore';

      if (!fullName) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }
      if (!email || !isValidEmailAddress(email)) {
        res.status(400).json({ error: 'Please enter a valid work email address.' });
        return;
      }
      if (!jobTitle) {
        res.status(400).json({ error: 'Job title is required.' });
        return;
      }
      if (!isValidRole(role)) {
        res.status(400).json({ error: 'Invalid role. Must be one of: admin, sales, presales, delivery.' });
        return;
      }
      if (isExcludedServiceAccount({ fullName, jobTitle })) {
        res.status(400).json({
          error: 'Service or PAM accounts cannot be invited as people in the organization directory.',
        });
        return;
      }

      const existing = await db
        .select()
        .from(users)
        .where(sql`lower(trim(${users.email})) = ${email}`)
        .limit(1);

      if (existing.length > 0) {
        const existingStatus = normalizeUserStatus(existing[0].status);
        res.status(409).json({
          error:
            existingStatus === 'invited'
              ? `${email} already has a pending invitation.`
              : existingStatus === 'pending'
                ? `${email} is already awaiting approval in the Pending list — assign a role to approve them.`
                : `${email} already has an account (${existingStatus}).`,
        });
        return;
      }

      const allOrgRows = await db.select().from(orgDirectory);
      const existingOrgByEmail = allOrgRows.find((p) => normalizeEmail(p.email) === email) ?? null;

      const assignment = validateTeamAndManagerAssignment({
        actorRole: actor.role,
        targetUid: existingOrgByEmail?.uid,
        targetEmail: email,
        team,
        managerUid: isTopOfOrg ? '' : managerUid,
        isTopOfOrg,
        orgPeople: allOrgRows,
      });

      if (!assignment.ok) {
        res.status(assignment.status).json({ error: assignment.error, code: assignment.code });
        return;
      }

      const { user: created, orgPerson, linkedExistingDirectoryEntry } =
        await createInvitedUserWithDirectory({
          email,
          fullName,
          jobTitle,
          role,
          team: assignment.normalizedTeam,
          managerUid: assignment.normalizedManagerUid,
          country,
          actor: { uid: actor.uid, fullName: actor.fullName, email: actor.email },
        });

      const oldManagerName = existingOrgByEmail?.managerUid
        ? allOrgRows.find((p) => p.uid === existingOrgByEmail.managerUid)?.fullName ?? null
        : null;

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: 'user.invited',
        resourceType: 'user',
        resourceId: String(created.id),
        details: {
          email: created.email,
          linkedExistingDirectoryEntry,
          oldValue: existingOrgByEmail
            ? {
                department: existingOrgByEmail.department,
                managerUid: existingOrgByEmail.managerUid,
                managerName: oldManagerName,
                status: existingOrgByEmail.status,
              }
            : null,
          newValue: {
            fullName: created.fullName,
            jobTitle: created.jobTitle,
            role: created.role,
            department: created.department,
            managerUid: assignment.normalizedManagerUid,
            managerName: assignment.manager?.fullName ?? null,
            orgDirectoryUid: orgPerson.uid,
            status: 'invited',
          },
        },
      });

      const freshOrgDirectory = await loadVisibleOrgDirectory();
      const confirmationMessage = formatInviteConfirmationMessage({
        fullName: created.fullName,
        team: assignment.normalizedTeam,
        managerName: assignment.manager?.fullName ?? null,
      });

      res.status(201).json({
        user: created,
        orgPerson,
        orgDirectory: freshOrgDirectory,
        confirmationMessage,
      });
    } catch (error) {
      console.error('Invite user failed:', error);
      res.status(500).json({ error: 'Failed to invite user.' });
    }
  });

  // Bulk invite users via pasted email list or CSV (Admin only) — supports team & manager email per row
  app.post('/api/app/admin/users/bulk-invite', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_users')) {
        res.status(403).json({ error: 'Administrator privileges required to bulk invite users.' });
        return;
      }

      const role = String(req.body?.role || '').trim().toLowerCase();
      const defaultTeam = normalizeTeamName(req.body?.team ?? req.body?.department ?? '');
      const defaultManagerUid =
        typeof req.body?.defaultManagerUid === 'string' ? req.body.defaultManagerUid.trim() : '';
      const defaultTopOfOrg = req.body?.defaultTopOfOrg === true;
      const defaultCountry = String(req.body?.country || '').trim() || 'Singapore';
      const rawInput = typeof req.body?.rawInput === 'string' ? req.body.rawInput : '';

      if (!isValidRole(role)) {
        res.status(400).json({ error: 'Invalid role. Must be one of: admin, sales, presales, delivery.' });
        return;
      }

      const allOrgRows = await db.select().from(orgDirectory);
      const defaultManager = defaultManagerUid
        ? allOrgRows.find((p) => p.uid === defaultManagerUid)
        : undefined;

      const parsed = parseBulkInviteRows(rawInput, {
        defaultTeam,
        defaultManagerEmail: defaultManager?.email || '',
        defaultTopOfOrg,
      });

      if (parsed.rows.length === 0 && parsed.errors.length === 0) {
        res.status(400).json({
          error: 'Please paste at least one row or upload a CSV file.',
          invalid: [],
          rowErrors: [],
        });
        return;
      }

      if (parsed.rows.length > 200) {
        res.status(400).json({ error: 'Bulk invite supports up to 200 users per batch.' });
        return;
      }

      const existingRows = await db.select({ email: users.email, status: users.status }).from(users);
      const existingByEmail = new Map(
        existingRows.map((r) => [normalizeEmail(r.email), normalizeUserStatus(r.status)]),
      );

      const orgByEmail = new Map(allOrgRows.map((p) => [normalizeEmail(p.email), p]));
      const invited: Array<typeof users.$inferSelect> = [];
      const skipped: Array<{ rowNumber: number; email: string; reason: string }> = [];
      const rowErrors = [...parsed.errors];

      for (const row of parsed.rows) {
        const existingStatus = existingByEmail.get(row.email);
        if (existingStatus) {
          skipped.push({
            rowNumber: row.rowNumber,
            email: row.email,
            reason: `Already exists (${existingStatus})`,
          });
          continue;
        }

        const resolvedFullName = row.fullName || deriveDisplayNameFromEmail(row.email);
        const resolvedJobTitle = row.jobTitle || `${getRoleLabel(role)} Member`;

        if (isExcludedServiceAccount({ fullName: resolvedFullName, jobTitle: resolvedJobTitle })) {
          rowErrors.push({
            rowNumber: row.rowNumber,
            email: row.email,
            raw: row.email,
            error: 'Service/PAM accounts cannot be invited as people.',
          });
          continue;
        }

        let managerUidForRow = '';
        if (!row.isTopOfOrg) {
          const matchedManager = orgByEmail.get(normalizeEmail(row.managerEmail));
          if (!matchedManager) {
            rowErrors.push({
              rowNumber: row.rowNumber,
              email: row.email,
              raw: row.email,
              error: `Reporting manager "${row.managerEmail}" was not found in the directory.`,
            });
            continue;
          }
          managerUidForRow = matchedManager.uid;
        }

        const existingOrgByEmail = orgByEmail.get(row.email) ?? null;
        const validation = validateTeamAndManagerAssignment({
          actorRole: actor.role,
          targetUid: existingOrgByEmail?.uid,
          targetEmail: row.email,
          team: row.team,
          managerUid: managerUidForRow,
          isTopOfOrg: row.isTopOfOrg,
          orgPeople: allOrgRows,
        });

        if (!validation.ok) {
          rowErrors.push({
            rowNumber: row.rowNumber,
            email: row.email,
            raw: row.email,
            error: validation.error,
          });
          continue;
        }

        try {
          const { user: created, orgPerson } = await createInvitedUserWithDirectory({
            email: row.email,
            fullName: resolvedFullName,
            jobTitle: resolvedJobTitle,
            role,
            team: validation.normalizedTeam,
            managerUid: validation.normalizedManagerUid,
            country: defaultCountry,
            actor: { uid: actor.uid, fullName: actor.fullName, email: actor.email },
          });
          invited.push(created);
          existingByEmail.set(row.email, 'invited');
          orgByEmail.set(row.email, orgPerson);
          allOrgRows.push(orgPerson);
        } catch (rowErr) {
          rowErrors.push({
            rowNumber: row.rowNumber,
            email: row.email,
            raw: row.email,
            error: rowErr instanceof Error ? rowErr.message : 'Failed to invite row.',
          });
        }
      }

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: 'user.bulk_invited',
        resourceType: 'user',
        resourceId: 'bulk',
        details: {
          oldValue: null,
          newValue: {
            role,
            defaultTeam,
            invitedCount: invited.length,
            skippedCount: skipped.length,
            errorCount: rowErrors.length,
          },
        },
      });

      const freshOrgDirectory = await loadVisibleOrgDirectory();
      res.status(201).json({
        invited,
        skipped,
        invalid: rowErrors.map((e) => `Row ${e.rowNumber}: ${e.error}`),
        rowErrors,
        duplicateInBatch: parsed.duplicateCount,
        orgDirectory: freshOrgDirectory,
      });
    } catch (error) {
      console.error('Bulk invite failed:', error);
      res.status(500).json({ error: 'Failed to process bulk invitations.' });
    }
  });

  app.patch('/api/app/admin/users/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const targetId = Number(req.params.id);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_users')) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }

      const [existing] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const validRoles = [...VALID_ROLES] as string[];
      if (req.body.role !== undefined && !validRoles.includes(String(req.body.role))) {
        res.status(400).json({ error: 'Invalid role. Must be one of: admin, sales, presales, delivery.' });
        return;
      }
      const nextRole =
        req.body.role !== undefined && validRoles.includes(String(req.body.role))
          ? String(req.body.role)
          : undefined;

      const rawStatus =
        typeof req.body.status === 'string' ? req.body.status.trim().toLowerCase() : undefined;
      let nextStatus: string | undefined;
      if (rawStatus !== undefined) {
        if (!['active', 'deactivated', 'inactive', 'invited', 'pending'].includes(rawStatus)) {
          res.status(400).json({ error: 'Invalid user status.' });
          return;
        }
        nextStatus = rawStatus === 'inactive' ? 'deactivated' : rawStatus;
      }

      const currentStatus = normalizeUserStatus(existing.status);
      // Approving a pending user when a canonical role is assigned
      const isApprovingPending =
        currentStatus === 'pending' &&
        (nextStatus === 'active' || (nextRole !== undefined && nextStatus === undefined));
      const resolvedStatus = isApprovingPending ? 'active' : nextStatus ?? currentStatus;
      const resolvedRole = nextRole ?? existing.role;

      if (resolvedStatus === 'active' && isPendingRole(resolvedRole)) {
        res.status(400).json({
          error: 'Assign one of the 4 canonical roles (Admin, Presales, Sales, or Delivery) before activating this user.',
        });
        return;
      }

      // Guard: prevent self-deactivation or removing the last active Admin
      const isSelf = existing.id === actor.id;
      if (isSelf && resolvedStatus === 'deactivated') {
        res.status(400).json({ error: 'You cannot deactivate your own Admin account.' });
        return;
      }
      if (
        existing.role === 'admin' &&
        currentStatus === 'active' &&
        (resolvedRole !== 'admin' || resolvedStatus !== 'active')
      ) {
        const activeAdmins = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
        if (activeAdmins.length <= 1) {
          res.status(400).json({
            error: 'At least one active Admin must remain in the workspace.',
          });
          return;
        }
      }

      const allOrgRows = await db.select().from(orgDirectory);
      const matchedOrg =
        allOrgRows.find((r) => r.userUid && r.userUid === existing.uid) ||
        allOrgRows.find((r) => normalizeEmail(r.email) === normalizeEmail(existing.email)) ||
        null;

      const isDeactivating =
        resolvedStatus === 'deactivated' && currentStatus !== 'deactivated';

      let reassignment: {
        directReports: Array<{ uid: string; fullName: string }>;
        newManager: { uid: string; fullName: string } | null;
      } = { directReports: [], newManager: null };

      if (isDeactivating && matchedOrg) {
        const check = validateDeactivationReassignment({
          actorRole: actor.role,
          targetUid: matchedOrg.uid,
          reassignReportsToUid:
            typeof req.body?.reassignReportsToUid === 'string'
              ? req.body.reassignReportsToUid
              : undefined,
          orgPeople: allOrgRows,
        });
        if (!check.ok) {
          res.status(check.status).json({
            error: check.error,
            code: check.code,
            directReports: check.directReports,
          });
          return;
        }
        reassignment = {
          directReports: check.directReports.map((r) => ({ uid: r.uid, fullName: r.fullName })),
          newManager: check.newManager
            ? { uid: check.newManager.uid, fullName: check.newManager.fullName }
            : null,
        };
      }

      const teamProvided = req.body.team !== undefined || req.body.department !== undefined;
      const managerProvided =
        req.body.managerUid !== undefined || req.body.isTopOfOrg !== undefined;

      let nextDepartment = existing.department;
      let nextManagerUid = existing.managerUid;
      let nextManagerName: string | null =
        allOrgRows.find((p) => p.uid === existing.managerUid)?.fullName ?? null;

      if (teamProvided || managerProvided) {
        const candidateTeam =
          typeof req.body.team === 'string'
            ? req.body.team
            : typeof req.body.department === 'string'
              ? req.body.department
              : existing.department;
        const candidateManagerUid =
          req.body.isTopOfOrg === true
            ? ''
            : typeof req.body.managerUid === 'string'
              ? req.body.managerUid
              : matchedOrg?.managerUid ?? existing.managerUid;
        const isTopOfOrg =
          req.body.isTopOfOrg === true || (managerProvided && candidateManagerUid.trim() === '');

        // When only changing department on pending approval without explicit manager, allow existing/unassigned manager
        const validation = validateTeamAndManagerAssignment({
          actorRole: actor.role,
          targetUid: matchedOrg?.uid ?? existing.uid,
          targetEmail: existing.email,
          team: candidateTeam,
          managerUid: candidateManagerUid,
          isTopOfOrg: isTopOfOrg || (!managerProvided && !candidateManagerUid),
          orgPeople: allOrgRows,
          allowUnassigned: isApprovingPending && !managerProvided,
        });

        if (!validation.ok) {
          res.status(validation.status).json({ error: validation.error, code: validation.code });
          return;
        }

        nextDepartment = validation.normalizedTeam;
        nextManagerUid = validation.normalizedManagerUid;
        nextManagerName = validation.manager?.fullName ?? null;
      }

      const nextPermissions =
        req.body.permissions && typeof req.body.permissions === 'object'
          ? {
              answerModerator: Boolean(req.body.permissions.answerModerator),
              collectionsModerator: Boolean(req.body.permissions.collectionsModerator),
              announcementsModerator: Boolean(req.body.permissions.announcementsModerator),
              verificationModerator: Boolean(req.body.permissions.verificationModerator),
              canAccessInsights: req.body.permissions.canAccessInsights !== false,
            }
          : existing.permissions;

      const nextFullName =
        typeof req.body.fullName === 'string' && req.body.fullName.trim()
          ? req.body.fullName.trim()
          : existing.fullName;
      const nextJobTitle =
        typeof req.body.jobTitle === 'string' && req.body.jobTitle.trim()
          ? req.body.jobTitle.trim()
          : isApprovingPending && existing.jobTitle === 'Pending Approval'
            ? `${getRoleLabel(resolvedRole)} Member`
            : existing.jobTitle;
      const nextCountry =
        typeof req.body.country === 'string' && req.body.country.trim()
          ? req.body.country.trim()
          : existing.country;

      const oldManagerName =
        allOrgRows.find((p) => p.uid === (matchedOrg?.managerUid || existing.managerUid))
          ?.fullName ?? null;
      const now = new Date();

      const { updated, updatedOrg } = await db.transaction(async (tx) => {
        // Reassign direct reports atomically before deactivating manager
        if (isDeactivating && reassignment.directReports.length > 0 && reassignment.newManager) {
          for (const report of reassignment.directReports) {
            await tx
              .update(orgDirectory)
              .set({ managerUid: reassignment.newManager.uid, updatedAt: now })
              .where(eq(orgDirectory.uid, report.uid));

            const reportRow = allOrgRows.find((r) => r.uid === report.uid);
            if (reportRow) {
              await tx
                .update(users)
                .set({ managerUid: reassignment.newManager.uid })
                .where(
                  reportRow.userUid
                    ? or(
                        eq(users.uid, reportRow.userUid),
                        sql`lower(trim(${users.email})) = ${normalizeEmail(reportRow.email)}`,
                      )
                    : sql`lower(trim(${users.email})) = ${normalizeEmail(reportRow.email)}`,
                );
            }
          }
        }

        const [savedUser] = await tx
          .update(users)
          .set({
            fullName: nextFullName,
            role: resolvedRole,
            department: nextDepartment,
            managerUid: nextManagerUid,
            country: nextCountry,
            permissions: nextPermissions,
            status: resolvedStatus,
            joinedAt: isApprovingPending && !existing.joinedAt ? now : existing.joinedAt,
            jobTitle: nextJobTitle,
          })
          .where(eq(users.id, targetId))
          .returning();

        let savedOrg: typeof orgDirectory.$inferSelect | null = null;
        if (matchedOrg) {
          const nextOrgStatus =
            resolvedStatus === 'deactivated'
              ? 'deactivated'
              : resolvedStatus === 'invited'
                ? 'invited'
                : 'active';
          const [orgRow] = await tx
            .update(orgDirectory)
            .set({
              fullName: nextFullName,
              jobTitle: nextJobTitle,
              department: nextDepartment,
              managerUid: nextManagerUid,
              country: nextCountry,
              role: resolvedRole,
              status: nextOrgStatus,
              userUid: savedUser.uid,
              updatedAt: now,
            })
            .where(eq(orgDirectory.id, matchedOrg.id))
            .returning();
          savedOrg = orgRow;
        }

        return { updated: savedUser, updatedOrg: savedOrg };
      });

      if (isApprovingPending) {
        await db.insert(notifications).values({
          recipientUid: updated.uid,
          recipientEmail: updated.email,
          eventType: 'user_approved',
          title: `Welcome to 1CH ATLAS — ${getRoleLabel(updated.role)} access granted`,
          message: `${actor.fullName} approved your account with the ${getRoleLabel(updated.role)} role.`,
          documentId: null,
          channel: 'in_app',
          emailStatus: 'queued',
          targetScreen: 'home',
          isRead: false,
        });
      }

      const auditAction = isApprovingPending
        ? 'user.approved'
        : isDeactivating
          ? 'user.deactivated'
          : resolvedStatus === 'active' && currentStatus === 'deactivated'
            ? 'user.reactivated'
            : teamProvided || managerProvided
              ? 'user.org_assignment_updated'
              : 'user.role_updated';

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: auditAction,
        resourceType: 'user',
        resourceId: String(targetId),
        details: {
          email: updated.email,
          oldValue: {
            fullName: existing.fullName,
            jobTitle: existing.jobTitle,
            role: existing.role,
            department: existing.department,
            managerUid: matchedOrg?.managerUid ?? existing.managerUid,
            managerName: oldManagerName,
            status: existing.status,
          },
          newValue: {
            fullName: updated.fullName,
            jobTitle: updated.jobTitle,
            role: updated.role,
            department: updated.department,
            managerUid: updated.managerUid,
            managerName: nextManagerName,
            status: updated.status,
            reassignedDirectReports: reassignment.directReports.map((r) => r.uid),
            reassignedToManagerUid: reassignment.newManager?.uid ?? null,
          },
        },
      });

      const [freshOrgDirectory, freshUsers] = await Promise.all([
        loadVisibleOrgDirectory(),
        db.select().from(users).orderBy(users.fullName),
      ]);

      res.json({
        user: updated,
        orgPerson: updatedOrg,
        orgDirectory: freshOrgDirectory,
        users: freshUsers.filter((u) => u.uid !== 'demo-test-admin' || actor.uid === 'demo-test-admin'),
        approved: isApprovingPending,
      });
    } catch (error) {
      console.error('Update user failed:', error);
      res.status(500).json({ error: 'Failed to update user.' });
    }
  });

  // Remove user or revoke invitation (Admin only)
  // If an invite is cancelled, removes the org_directory entry ONLY if it was created by the invite
  app.delete('/api/app/admin/users/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const targetId = Number(req.params.id);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_users')) {
        res.status(403).json({ error: 'Administrator privileges required to remove users.' });
        return;
      }

      const [existing] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      if (existing.id === actor.id) {
        res.status(400).json({ error: 'You cannot remove your own Admin account.' });
        return;
      }

      const existingStatus = normalizeUserStatus(existing.status);
      if (existing.role === 'admin' && existingStatus === 'active') {
        const activeAdmins = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
        if (activeAdmins.length <= 1) {
          res.status(400).json({
            error: 'At least one active Admin must remain in the workspace.',
          });
          return;
        }
      }

      let orgDirectoryAction: 'deleted' | 'restored_preexisting' | 'deactivated' | 'none' = 'none';

      const allOrgRowsBeforeDelete = await db.select().from(orgDirectory);
      const matchedOrgPre =
        allOrgRowsBeforeDelete.find((r) => r.userUid && r.userUid === existing.uid) ||
        allOrgRowsBeforeDelete.find((r) => normalizeEmail(r.email) === normalizeEmail(existing.email)) ||
        null;

      if (
        matchedOrgPre &&
        existingStatus !== 'invited' &&
        existingStatus !== 'pending' &&
        normalizeDirectoryStatus(matchedOrgPre.status) !== 'deactivated'
      ) {
        const check = validateDeactivationReassignment({
          actorRole: actor.role,
          targetUid: matchedOrgPre.uid,
          reassignReportsToUid:
            typeof req.body?.reassignReportsToUid === 'string'
              ? req.body.reassignReportsToUid
              : undefined,
          orgPeople: allOrgRowsBeforeDelete,
        });
        if (!check.ok) {
          res.status(check.status).json({
            error: check.error,
            code: check.code,
            directReports: check.directReports,
          });
          return;
        }
      }

      await db.transaction(async (tx) => {
        await tx.delete(users).where(eq(users.id, targetId));

        const matchedOrg = await findOrgDirectoryPersonByEmailOrUserUid(tx, {
          email: existing.email,
          userUid: existing.uid,
        });

        if (matchedOrg) {
          if ((existingStatus === 'invited' || existingStatus === 'pending') && matchedOrg.createdByInvite) {
            await tx.delete(orgDirectory).where(eq(orgDirectory.id, matchedOrg.id));
            orgDirectoryAction = 'deleted';
          } else if (existingStatus === 'invited') {
            await tx
              .update(orgDirectory)
              .set({
                status: 'active',
                userUid: '',
                updatedAt: new Date(),
              })
              .where(eq(orgDirectory.id, matchedOrg.id));
            orgDirectoryAction = 'restored_preexisting';
          } else {
            await tx
              .update(orgDirectory)
              .set({
                status: 'deactivated',
                userUid: '',
                updatedAt: new Date(),
              })
              .where(eq(orgDirectory.id, matchedOrg.id));
            orgDirectoryAction = 'deactivated';
          }
        }
      });

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: existingStatus === 'invited' ? 'user.invite_cancelled' : 'user.removed',
        resourceType: 'user',
        resourceId: String(targetId),
        details: {
          email: existing.email,
          orgDirectoryAction,
          oldValue: {
            fullName: existing.fullName,
            status: existing.status,
            role: existing.role,
            department: existing.department,
            managerUid: existing.managerUid,
          },
          newValue: null,
        },
      });

      const freshOrgDirectory = await loadVisibleOrgDirectory();
      res.json({ deleted: true, id: targetId, orgDirectory: freshOrgDirectory });
    } catch (error) {
      console.error('Remove user failed:', error);
      res.status(500).json({ error: 'Failed to remove user.' });
    }
  });

  app.post('/api/app/admin/categories', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (!hasPermission(actor.role, 'manage_settings')) {
        res.status(403).json({ error: 'Administrator privileges required to manage taxonomy.' });
        return;
      }
      const name = String(req.body.name || '').trim();
      const description = String(req.body.description || '').trim();
      if (!name) {
        res.status(400).json({ error: 'Category name is required.' });
        return;
      }
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

      const rawParentId =
        req.body.parentId !== undefined && req.body.parentId !== null && req.body.parentId !== ''
          ? Number(req.body.parentId)
          : null;
      if (rawParentId !== null && !isPgInt32Id(rawParentId)) {
        res.status(400).json({ error: 'Invalid parent category ID.' });
        return;
      }

      const [created] = await db
        .insert(categories)
        .values({
          name,
          slug: `${slug}-${Date.now().toString().slice(-4)}`,
          description,
          parentId: rawParentId,
          color: String(req.body.color || '#141212'),
        })
        .returning();

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: 'category.created',
        resourceType: 'category',
        resourceId: String(created.id),
        details: { name: created.name },
      });

      res.status(201).json({ category: created });
    } catch (error) {
      console.error('Create category failed:', error);
      res.status(500).json({ error: 'Failed to create category.' });
    }
  });

  app.delete('/api/app/admin/categories/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const catId = Number(req.params.id);
      if (!isPgInt32Id(catId)) {
        res.status(400).json({ error: 'Invalid category ID.' });
        return;
      }
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (actor.role !== 'admin') {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      const deletedRows = await db
        .delete(categories)
        .where(eq(categories.id, catId))
        .returning({ id: categories.id });
      if (deletedRows.length === 0) {
        res.status(404).json({ error: 'Category not found.' });
        return;
      }
      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: 'category.deleted',
        resourceType: 'category',
        resourceId: String(catId),
      });
      res.json({ deleted: true, id: catId });
    } catch (error) {
      console.error('Delete category failed:', error);
      res.status(500).json({ error: 'Failed to delete category.' });
    }
  });

  app.patch('/api/app/admin/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (actor.role !== 'admin') {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }

      const incoming =
        req.body?.settings && typeof req.body.settings === 'object' && !Array.isArray(req.body.settings)
          ? (req.body.settings as Record<string, unknown>)
          : null;
      if (!incoming) {
        res.status(400).json({ error: 'Invalid settings payload.' });
        return;
      }

      const [existingRow] = await db
        .select()
        .from(orgSettings)
        .where(eq(orgSettings.key, 'organization'))
        .limit(1);
      const existingVal =
        existingRow?.value && typeof existingRow.value === 'object'
          ? (existingRow.value as Record<string, unknown>)
          : {};

      const cleanStringArray = (val: unknown, fallback: unknown) =>
        Array.isArray(val)
          ? val
              .map((v) => String(v ?? '').trim().slice(0, 80))
              .filter(Boolean)
              .slice(0, 40)
          : fallback;

      const rawOrgName =
        typeof incoming.organizationName === 'string'
          ? incoming.organizationName.trim().slice(0, 100)
          : undefined;
      const rawCycleDays =
        incoming.defaultReviewCycleDays !== undefined ? Number(incoming.defaultReviewCycleDays) : undefined;
      const safeCycleDays =
        rawCycleDays !== undefined && Number.isFinite(rawCycleDays)
          ? Math.max(7, Math.min(365, Math.round(rawCycleDays)))
          : existingVal.defaultReviewCycleDays ?? 90;

      const sanitizedSettings: Record<string, unknown> = {
        ...existingVal,
        organizationName: rawOrgName || existingVal.organizationName || '1CH ATLAS',
        departments: cleanStringArray(incoming.departments, existingVal.departments),
        countries: cleanStringArray(incoming.countries, existingVal.countries),
        industries: cleanStringArray(incoming.industries, existingVal.industries),
        defaultReviewCycleDays: safeCycleDays,
        enforceSourcePermissions:
          incoming.enforceSourcePermissions !== undefined
            ? Boolean(incoming.enforceSourcePermissions)
            : existingVal.enforceSourcePermissions ?? true,
        enforceApprovalBeforePublish:
          incoming.enforceApprovalBeforePublish !== undefined
            ? Boolean(incoming.enforceApprovalBeforePublish)
            : existingVal.enforceApprovalBeforePublish ?? true,
        aiCitationStrictMode:
          incoming.aiCitationStrictMode !== undefined
            ? Boolean(incoming.aiCitationStrictMode)
            : existingVal.aiCitationStrictMode ?? true,
      };

      const [saved] = await db
        .insert(orgSettings)
        .values({ key: 'organization', value: sanitizedSettings, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: orgSettings.key,
          set: { value: sanitizedSettings, updatedAt: new Date() },
        })
        .returning();

      await writeAuditLog({
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorEmail: actor.email,
        action: 'settings.updated',
        resourceType: 'org_settings',
        resourceId: 'organization',
        details: { updatedKeys: Object.keys(incoming) },
      });

      res.json({ settings: saved.value });
    } catch (error) {
      console.error('Update settings failed:', error);
      res.status(500).json({ error: 'Failed to save organization settings.' });
    }
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Uploaded file exceeds the 25 MB maximum size limit.' });
        return;
      }
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }
    next(err);
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`1CH ATLAS server running on http://0.0.0.0:${PORT}`);
    // Defer binary sync past the initial pre-warm window so health checks & first paint are instant
    setTimeout(() => {
      void syncDocumentBinariesWithPostgres();
    }, 10_000).unref?.();
    startSubscriptionMaintenance();
  });
  // Align Node HTTP keep-alive & request timeouts with GCP Cloud Run / reverse-proxy pools
  // so idle pooled sockets are never closed mid-POST upload (prevents ERR_CONNECTION_RESET).
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 180_000;

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; shutting down 1CH ATLAS server gracefully...`);
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled promise rejection:', reason);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
