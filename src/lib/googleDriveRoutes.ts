import type { Express, RequestHandler } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { connectorSyncLogs, connectors, documents, users } from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { buildPublicRealtimeInfo, getProviderRealtimeState, syncEventHub } from './realtimeSyncEngine.ts';
import { generateEmbedding } from './gemini.ts';

interface GoogleDriveRouteDeps {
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

interface IndexableDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
  modifiedTime?: string | null;
  webViewLink?: string;
  content?: string;
}

const SAFE_DRIVE_FILE_ID = /^[a-zA-Z0-9_-]{4,128}$/;
const MAX_CONTENT_BYTES = 1024 * 1024;

function validateSafeGoogleDriveUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'docs.google.com' || host.endsWith('.google.com')) {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

async function computeDriveEmbedding(text: string): Promise<number[]> {
  try {
    return await generateEmbedding(text.slice(0, 4000), 2200);
  } catch {
    return [];
  }
}

async function upsertGoogleDriveDocumentInAtlas(params: {
  file: IndexableDriveFile;
  dbUser: typeof users.$inferSelect;
  invalidateDocumentCache: () => void;
}) {
  const { file, dbUser, invalidateDocumentCache } = params;
  const assetKey = `gdrive:${file.id}`;
  const safeUrl = validateSafeGoogleDriveUrl(file.webViewLink || '');
  const now = new Date();
  const title = (file.name || file.id).replace(/\.[^.]+$/, '').trim() || file.name || file.id;
  const content = (file.content || '').slice(0, MAX_CONTENT_BYTES);
  const summaryText = content.trim()
    ? content.trim().slice(0, 260)
    : `Google Drive file: ${file.name}`;
  const indexedContent = content.trim() || `${file.name} (Google Drive file)`;
  const embedding = await computeDriveEmbedding(`${title}\n${file.name}\n${indexedContent}`);
  const fileSize = Number(file.size || Buffer.byteLength(indexedContent, 'utf8')) || 0;

  const [existing] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.sourceApp, 'google_drive'), eq(documents.assetKey, assetKey)))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(documents)
      .set({
        title,
        fileName: file.name,
        mimeType: file.mimeType || existing.mimeType,
        fileSize,
        sourceUrl: safeUrl || existing.sourceUrl,
        summary: summaryText,
        content: indexedContent,
        ...(embedding.length > 0 ? { embedding } : {}),
        updatedAt: now,
        extractedMetadata: {
          ...(existing.extractedMetadata || {}),
          googleDriveFileId: file.id,
          googleDriveModifiedTime: file.modifiedTime || now.toISOString(),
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
      fileName: file.name,
      mimeType: file.mimeType || 'text/plain',
      fileSize,
      folder: '/Google Drive',
      sourceApp: 'google_drive',
      sourceUrl: safeUrl,
      country: dbUser.country || 'Global',
      industry: 'Cross-Industry',
      department: dbUser.department || 'Operations',
      docType: 'guide',
      ownerUid: dbUser.uid,
      ownerName: dbUser.fullName,
      ownerTeam: dbUser.department || 'Operations',
      status: 'published',
      accessLevel: 'public',
      allowedDepartments: [],
      tags: ['google-drive', 'live-sync'],
      summary: summaryText,
      content: indexedContent,
      embedding,
      assetKey,
      lastPublishedAt: now,
      extractedMetadata: {
        googleDriveFileId: file.id,
        googleDriveModifiedTime: file.modifiedTime || now.toISOString(),
        syncedVia: 'google_oauth',
      },
    })
    .returning();
  invalidateDocumentCache();
  syncEventHub.broadcastDocumentUpserted(created);
  return { doc: created, outcome: 'added' as const };
}

async function markGoogleDriveConnectorConnected(params: {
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
    .where(eq(connectors.provider, 'google_drive'))
    .limit(1);
  if (!conn) return null;

  const now = new Date();
  const nextCount = Math.max(params.indexedCount, 0);
  await db
    .update(connectors)
    .set({
      status: 'connected',
      isConfigured: true,
      lastError: null,
      lastSyncAt: now,
      indexedItemsCount: nextCount > 0 ? nextCount : conn.indexedItemsCount,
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

  const rtState = await getProviderRealtimeState('google_drive');
  syncEventHub.broadcastStatus({
    provider: 'google_drive',
    connectorId: conn.id,
    status: 'connected',
    lastSyncAt: now.toISOString(),
    indexedItemsCount: nextCount > 0 ? nextCount : conn.indexedItemsCount,
    realtime: buildPublicRealtimeInfo('google_drive', rtState),
  });

  return syncLog;
}

export function registerGoogleDriveRoutes(app: Express, deps: GoogleDriveRouteDeps): void {
  const { requireAuth, getOrCreateUser, writeAuditLog, invalidateDocumentCache } = deps;

  // Marks the Google Drive connector as connected when a user completes client-side Google Sign-In
  app.post('/api/app/google-drive/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const connected = Boolean(req.body?.connected);
      const [conn] = await db
        .select()
        .from(connectors)
        .where(eq(connectors.provider, 'google_drive'))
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
        const rtState = await getProviderRealtimeState('google_drive');
        syncEventHub.broadcastStatus({
          provider: 'google_drive',
          connectorId: conn.id,
          status: connected ? 'connected' : 'not_configured',
          lastSyncAt: conn.lastSyncAt ? conn.lastSyncAt.toISOString() : null,
          indexedItemsCount: conn.indexedItemsCount,
          realtime: buildPublicRealtimeInfo('google_drive', rtState),
        });
      }
      res.json({ ok: true, connected });
    } catch (error) {
      console.error('Update Google Drive status failed:', error);
      res.status(500).json({ error: 'Unable to update Google Drive connector status.' });
    }
  });

  // Indexes one or more real Google Drive files sent from the authenticated client into PostgreSQL Search
  app.post('/api/app/google-drive/index', requireAuth, async (req: AuthRequest, res) => {
    const startedAt = Date.now();
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];
      const writeLog = Boolean(req.body?.writeLog ?? true);
      const actionLabel =
        typeof req.body?.actionLabel === 'string' ? req.body.actionLabel.trim().slice(0, 80) : 'sync';
      const totalCount =
        typeof req.body?.totalDriveCount === 'number' && Number.isFinite(req.body.totalDriveCount)
          ? Math.max(0, Math.floor(req.body.totalDriveCount))
          : 0;

      const validFiles: IndexableDriveFile[] = rawFiles
        .slice(0, 30)
        .filter((f: unknown): f is IndexableDriveFile => {
          if (!f || typeof f !== 'object') return false;
          const item = f as Partial<IndexableDriveFile>;
          return (
            typeof item.id === 'string' &&
            SAFE_DRIVE_FILE_ID.test(item.id) &&
            typeof item.name === 'string' &&
            item.name.trim().length > 0
          );
        })
        .map((f: IndexableDriveFile) => ({
          id: f.id.trim(),
          name: f.name.trim().slice(0, 240),
          mimeType: typeof f.mimeType === 'string' ? f.mimeType.slice(0, 140) : 'text/plain',
          size: typeof f.size === 'number' && Number.isFinite(f.size) ? Math.max(0, Math.floor(f.size)) : 0,
          modifiedTime: typeof f.modifiedTime === 'string' ? f.modifiedTime : null,
          webViewLink: typeof f.webViewLink === 'string' ? f.webViewLink : '',
          content: typeof f.content === 'string' ? f.content.slice(0, MAX_CONTENT_BYTES) : '',
        }));

      let added = 0;
      let updated = 0;
      const indexedIds: number[] = [];
      for (const file of validFiles) {
        const result = await upsertGoogleDriveDocumentInAtlas({
          file,
          dbUser,
          invalidateDocumentCache,
        });
        indexedIds.push(result.doc.id);
        if (result.outcome === 'added') added += 1;
        else updated += 1;
      }

      const syncLog = await markGoogleDriveConnectorConnected({
        indexedCount: totalCount,
        added,
        updated,
        deleted: 0,
        durationMs: Date.now() - startedAt,
        writeLog,
        message:
          actionLabel === 'create' && validFiles[0]
            ? `Created "${validFiles[0].name}" in Google Drive and indexed in ATLAS Search.`
            : actionLabel === 'update' && validFiles[0]
              ? `Updated "${validFiles[0].name}" in Google Drive and refreshed ATLAS Search.`
              : `Synced ${validFiles.length} live Google Drive file(s) (${added} added, ${updated} updated) via Google sign-in.`,
      });

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: `google_drive.${actionLabel}`,
        resourceType: 'connector',
        resourceId: validFiles[0]?.id || 'google_drive',
        details: { synced: validFiles.length, added, updated },
      });

      res.json({
        synced: validFiles.length,
        added,
        updated,
        documentIds: indexedIds,
        syncLog,
      });
    } catch (error) {
      console.error('Google Drive index failed:', error);
      res.status(500).json({ error: 'Failed to index Google Drive files into ATLAS Search.' });
    }
  });

  // Removes a deleted Google Drive file immediately from PostgreSQL Search and broadcasts via SSE
  app.delete('/api/app/google-drive/index/:fileId', requireAuth, async (req: AuthRequest, res) => {
    const fileId = String(req.params.fileId || '').trim();
    if (!SAFE_DRIVE_FILE_ID.test(fileId)) {
      res.status(400).json({ error: 'Invalid Google Drive file ID.' });
      return;
    }
    try {
      const dbUser = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const assetKey = `gdrive:${fileId}`;
      const deleted = await db
        .delete(documents)
        .where(and(eq(documents.sourceApp, 'google_drive'), eq(documents.assetKey, assetKey)))
        .returning({ id: documents.id, fileName: documents.fileName });

      if (deleted.length > 0) {
        invalidateDocumentCache();
        for (const row of deleted) {
          syncEventHub.broadcastDocumentRemoved({
            documentId: row.id,
            sourceApp: 'google_drive',
            reason: 'deleted',
          });
        }
      }

      await markGoogleDriveConnectorConnected({
        indexedCount: 0,
        added: 0,
        updated: 0,
        deleted: deleted.length,
        durationMs: 0,
        writeLog: true,
        message: `Deleted "${deleted[0]?.fileName || fileId}" from Google Drive and removed it from ATLAS Search.`,
      });

      await writeAuditLog({
        actorUid: dbUser.uid,
        actorName: dbUser.fullName,
        actorEmail: dbUser.email,
        action: 'google_drive.delete',
        resourceType: 'connector',
        resourceId: fileId,
        details: { removedFromIndex: deleted.length > 0 },
      });

      res.json({ deleted: true, id: fileId, removedFromIndex: deleted.length > 0 });
    } catch (error) {
      console.error('Google Drive index delete failed:', error);
      res.status(500).json({ error: 'Failed to remove Google Drive file from ATLAS Search.' });
    }
  });
}
