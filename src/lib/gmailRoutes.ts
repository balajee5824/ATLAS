import type { Express, RequestHandler } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { connectorSyncLogs, connectors, documents, users } from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { buildPublicRealtimeInfo, getProviderRealtimeState, syncEventHub } from './realtimeSyncEngine.ts';
import { generateEmbedding } from './gemini.ts';

interface GmailRouteDeps {
  requireAuth: RequestHandler;
  getOrCreateUser: (
    uid: string,
    email: string,
    name?: string,
  ) => Promise<typeof users.$inferSelect>;
  writeAuditLog: (entry: {
    actorUid: string;
    actorName: string;
    actorEmail: string;
    action: string;
    resourceType: string;
    resourceId: string;
    details?: Record<string, unknown>;
  }) => Promise<void>;
  invalidateDocumentCache: () => void;
}

interface IndexableGmailMessage {
  id: string;
  threadId?: string;
  subject: string;
  from?: string;
  to?: string;
  date?: string;
  snippet?: string;
  body?: string;
  isDraft?: boolean;
  webViewLink?: string;
}

const SAFE_GMAIL_ID = /^[a-zA-Z0-9_-]{4,128}$/;
const MAX_BODY_CHARS = 250_000;

function validateSafeGmailUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (parsed.hostname.toLowerCase() === 'mail.google.com') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

async function computeGmailEmbedding(text: string): Promise<number[]> {
  try {
    return await generateEmbedding(text.slice(0, 4000), 2200);
  } catch {
    return [];
  }
}

async function upsertGmailMessageInAtlas(params: {
  msg: IndexableGmailMessage;
  dbUser: typeof users.$inferSelect;
  invalidateDocumentCache: () => void;
}) {
  const { msg, dbUser, invalidateDocumentCache } = params;
  const assetKey = `gmail:${msg.id}`;
  const now = new Date();
  const title = (msg.subject || '(No Subject)').trim().slice(0, 200);
  const fileName = `${title.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 80) || msg.id}.eml.txt`;
  const contentParts = [
    `Subject: ${title}`,
    msg.from ? `From: ${msg.from}` : '',
    msg.to ? `To: ${msg.to}` : '',
    msg.date ? `Date: ${msg.date}` : '',
    '',
    (msg.body || msg.snippet || '').slice(0, MAX_BODY_CHARS),
  ].filter((line, idx) => line !== '' || idx === 4);
  const indexedContent = contentParts.join('\n').trim();
  const summaryText = (msg.snippet || msg.body || title).trim().slice(0, 260);
  const safeUrl =
    validateSafeGmailUrl(msg.webViewLink || '') ||
    `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(msg.id)}`;
  const embedding = await computeGmailEmbedding(`${title}\n${indexedContent}`);
  const fileSize = Buffer.byteLength(indexedContent, 'utf8');

  const [existing] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.sourceApp, 'gmail'), eq(documents.assetKey, assetKey)))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(documents)
      .set({
        title,
        fileName,
        fileSize,
        sourceUrl: safeUrl,
        summary: summaryText,
        content: indexedContent,
        ...(embedding.length > 0 ? { embedding } : {}),
        status: msg.isDraft ? 'draft' : 'published',
        updatedAt: now,
        extractedMetadata: {
          ...(existing.extractedMetadata || {}),
          gmailMessageId: msg.id,
          gmailThreadId: msg.threadId || '',
          from: msg.from || '',
          to: msg.to || '',
          date: msg.date || '',
          syncedVia: 'google_oauth',
        },
      })
      .where(eq(documents.id, existing.id))
      .returning();
    invalidateDocumentCache();
    syncEventHub.broadcastDocumentUpserted(updated);
    return { doc: updated, outcome: 'updated' as const };
  }

  const [created] = await db
    .insert(documents)
    .values({
      title,
      fileName,
      mimeType: 'text/plain',
      fileSize,
      folder: msg.isDraft ? '/Gmail/Drafts' : '/Gmail/Inbox',
      sourceApp: 'gmail',
      sourceUrl: safeUrl,
      country: dbUser.country || 'Global',
      industry: 'Cross-Industry',
      department: dbUser.department || 'Operations',
      docType: 'guide',
      ownerUid: dbUser.uid,
      ownerName: dbUser.fullName,
      ownerTeam: dbUser.department || 'Operations',
      status: msg.isDraft ? 'draft' : 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['gmail', 'live-sync', ...(msg.isDraft ? ['draft'] : [])],
      summary: summaryText,
      content: indexedContent,
      embedding,
      assetKey,
      lastPublishedAt: msg.isDraft ? null : now,
      extractedMetadata: {
        gmailMessageId: msg.id,
        gmailThreadId: msg.threadId || '',
        from: msg.from || '',
        to: msg.to || '',
        date: msg.date || '',
        syncedVia: 'google_oauth',
      },
    })
    .returning();
  invalidateDocumentCache();
  syncEventHub.broadcastDocumentUpserted(created);
  return { doc: created, outcome: 'added' as const };
}

async function markGmailConnectorConnected(params: {
  indexedCount: number;
  added: number;
  updated: number;
  deleted: number;
  message: string;
  durationMs: number;
  writeLog: boolean;
}) {
  const [conn] = await db
    .select()
    .from(connectors)
    .where(eq(connectors.provider, 'gmail'))
    .limit(1);
  if (!conn) return null;

  const now = new Date();
  const nextCount = params.indexedCount > 0 ? params.indexedCount : conn.indexedItemsCount;
  await db
    .update(connectors)
    .set({
      status: 'connected',
      isConfigured: true,
      lastError: null,
      lastSyncAt: now,
      indexedItemsCount: nextCount,
      updatedAt: now,
    })
    .where(eq(connectors.id, conn.id));

  let syncLog = null;
  if (params.writeLog) {
    const [inserted] = await db
      .insert(connectorSyncLogs)
      .values({
        connectorId: conn.id,
        connectorName: conn.name,
        status: 'success',
        triggerType: 'manual',
        itemsScanned: params.added + params.updated + params.deleted,
        itemsAdded: params.added,
        itemsUpdated: params.updated,
        itemsDeleted: params.deleted,
        durationMs: params.durationMs,
        message: params.message,
      })
      .returning();
    syncLog = inserted;
  }

  const rtState = await getProviderRealtimeState('gmail');
  syncEventHub.broadcastStatus({
    provider: 'gmail',
    connectorId: conn.id,
    status: 'connected',
    lastSyncAt: now.toISOString(),
    indexedItemsCount: nextCount,
    realtime: buildPublicRealtimeInfo('gmail', rtState),
  });

  return syncLog;
}

export function registerGmailRoutes(app: Express, deps: GmailRouteDeps): void {
  const { requireAuth, getOrCreateUser, writeAuditLog, invalidateDocumentCache } = deps;

  app.post('/api/app/gmail/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const connected = Boolean(req.body?.connected);
      const [conn] = await db
        .select()
        .from(connectors)
        .where(eq(connectors.provider, 'gmail'))
        .limit(1);
      if (conn) {
        await db
          .update(connectors)
          .set({
            status: connected ? 'connected' : 'not_configured',
            isConfigured: connected,
            lastError: connected ? null : conn.lastError,
            updatedAt: new Date(),
          })
          .where(eq(connectors.id, conn.id));
        const rtState = await getProviderRealtimeState('gmail');
        syncEventHub.broadcastStatus({
          provider: 'gmail',
          connectorId: conn.id,
          status: connected ? 'connected' : 'not_configured',
          lastSyncAt: conn.lastSyncAt ? conn.lastSyncAt.toISOString() : null,
          indexedItemsCount: conn.indexedItemsCount,
          realtime: buildPublicRealtimeInfo('gmail', rtState),
        });
      }
      res.json({ ok: true, connected });
    } catch (error) {
      console.error('Update Gmail status failed:', error);
      res.status(500).json({ error: 'Unable to update Gmail connector status.' });
    }
  });

  app.post('/api/app/gmail/index', requireAuth, async (req: AuthRequest, res) => {
    const startedAt = Date.now();
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      const actionLabel =
        typeof req.body?.actionLabel === 'string' ? req.body.actionLabel.trim().slice(0, 80) : 'sync';
      const totalCount =
        typeof req.body?.totalCount === 'number' && Number.isFinite(req.body.totalCount)
          ? Math.max(0, Math.floor(req.body.totalCount))
          : 0;

      const validMessages: IndexableGmailMessage[] = rawMessages
        .slice(0, 30)
        .filter((m: unknown): m is IndexableGmailMessage => {
          if (!m || typeof m !== 'object') return false;
          const item = m as Partial<IndexableGmailMessage>;
          return typeof item.id === 'string' && SAFE_GMAIL_ID.test(item.id);
        })
        .map((m: IndexableGmailMessage) => ({
          id: m.id.trim(),
          threadId: typeof m.threadId === 'string' ? m.threadId.slice(0, 128) : '',
          subject: typeof m.subject === 'string' ? m.subject.slice(0, 200) : '(No Subject)',
          from: typeof m.from === 'string' ? m.from.slice(0, 200) : '',
          to: typeof m.to === 'string' ? m.to.slice(0, 200) : '',
          date: typeof m.date === 'string' ? m.date.slice(0, 100) : '',
          snippet: typeof m.snippet === 'string' ? m.snippet.slice(0, 500) : '',
          body: typeof m.body === 'string' ? m.body.slice(0, MAX_BODY_CHARS) : '',
          isDraft: Boolean(m.isDraft),
          webViewLink: typeof m.webViewLink === 'string' ? m.webViewLink : '',
        }));

      let added = 0;
      let updated = 0;
      const indexedIds: number[] = [];
      for (const msg of validMessages) {
        const result = await upsertGmailMessageInAtlas({
          msg,
          dbUser,
          invalidateDocumentCache,
        });
        indexedIds.push(result.doc.id);
        if (result.outcome === 'added') added += 1;
        else updated += 1;
      }

      const syncLog = await markGmailConnectorConnected({
        indexedCount: totalCount,
        added,
        updated,
        deleted: 0,
        durationMs: Date.now() - startedAt,
        writeLog: true,
        message:
          actionLabel === 'send' && validMessages[0]
            ? `Sent email "${validMessages[0].subject}" via Gmail and indexed in ATLAS Search.`
            : actionLabel === 'draft_saved' && validMessages[0]
              ? `Saved draft "${validMessages[0].subject}" in Gmail and indexed in ATLAS Search.`
              : `Synced ${validMessages.length} live Gmail message(s) (${added} added, ${updated} updated) via Google sign-in.`,
      });

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: `gmail.${actionLabel}`,
        resourceType: 'connector',
        resourceId: validMessages[0]?.id || 'gmail',
        details: { synced: validMessages.length, added, updated },
      });

      res.json({
        synced: validMessages.length,
        added,
        updated,
        documentIds: indexedIds,
        syncLog,
      });
    } catch (error) {
      console.error('Gmail index failed:', error);
      res.status(500).json({ error: 'Failed to index Gmail messages into ATLAS Search.' });
    }
  });

  app.delete('/api/app/gmail/index/:messageId', requireAuth, async (req: AuthRequest, res) => {
    const messageId = String(req.params.messageId || '').trim();
    if (!SAFE_GMAIL_ID.test(messageId)) {
      res.status(400).json({ error: 'Invalid Gmail message ID.' });
      return;
    }
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const assetKey = `gmail:${messageId}`;
      const deleted = await db
        .delete(documents)
        .where(and(eq(documents.sourceApp, 'gmail'), eq(documents.assetKey, assetKey)))
        .returning({ id: documents.id, title: documents.title });

      if (deleted.length > 0) {
        invalidateDocumentCache();
        for (const row of deleted) {
          syncEventHub.broadcastDocumentRemoved({
            documentId: row.id,
            sourceApp: 'gmail',
            reason: 'deleted',
          });
        }
      }

      await markGmailConnectorConnected({
        indexedCount: 0,
        added: 0,
        updated: 0,
        deleted: deleted.length,
        durationMs: 0,
        writeLog: true,
        message: `Moved "${deleted[0]?.title || messageId}" to Gmail Trash and removed it from ATLAS Search.`,
      });

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'gmail.trash',
        resourceType: 'connector',
        resourceId: messageId,
        details: { removedFromIndex: deleted.length > 0 },
      });

      res.json({ deleted: true, id: messageId, removedFromIndex: deleted.length > 0 });
    } catch (error) {
      console.error('Gmail index delete failed:', error);
      res.status(500).json({ error: 'Failed to remove Gmail message from ATLAS Search.' });
    }
  });
}
