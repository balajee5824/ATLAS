import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  FilePlus2,
  FileText,
  LogOut,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { getAuthToken } from '../../lib/firebase';
import {
  GoogleSignInButton,
  disconnectGoogleDrive,
  getGoogleDriveAccessToken,
  initGoogleDriveAuth,
  signInWithGoogleDrive,
} from '../../lib/googleDriveAuth';

interface DriveFileRow {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string | null;
  webViewLink: string;
  createdByApp: boolean;
  isTextReadable: boolean;
  isTextEditable: boolean;
}

interface GoogleDriveLivePanelProps {
  previewMode: boolean;
  onRequireSignIn: () => void;
  onSynced?: () => void;
  onOpenSearch?: () => void;
  onConnectionChange?: (connected: boolean) => void;
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const MAX_CONTENT_BYTES = 1024 * 1024;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDriveDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function isReadableTextMime(mimeType: string, name: string): boolean {
  const m = (mimeType || '').toLowerCase();
  const n = (name || '').toLowerCase();
  return (
    m.startsWith('text/') ||
    m === 'application/json' ||
    m === 'application/xml' ||
    m === 'application/csv' ||
    m === 'application/vnd.google-apps.document' ||
    m === 'application/vnd.google-apps.spreadsheet' ||
    m === 'application/vnd.google-apps.presentation' ||
    /\.(txt|md|markdown|csv|json|xml|log|yaml|yml)$/i.test(n)
  );
}

function isGoogleWorkspaceNativeDoc(mimeType: string): boolean {
  return (
    mimeType === 'application/vnd.google-apps.document' ||
    mimeType === 'application/vnd.google-apps.spreadsheet' ||
    mimeType === 'application/vnd.google-apps.presentation'
  );
}

function formatGoogleErrorMessage(status: number, bodyText: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    detail = parsed?.error?.message || '';
  } catch {
    detail = bodyText.slice(0, 200);
  }
  if (status === 401) {
    return 'Your Google Drive session expired. Please click Sign in with Google again.';
  }
  if (status === 403) {
    if (/insufficient|permission|does not have|appNotAuthorized/i.test(detail)) {
      return 'Google Drive denied write access for this file. Pre-existing Drive files are read-only here for safety — create a file from ATLAS to test Edit and Delete.';
    }
    return detail || 'Google Drive denied access to this file.';
  }
  if (status === 404) {
    return 'File not found in Google Drive.';
  }
  return detail || `Google Drive request failed (${status}).`;
}

export const GoogleDriveLivePanel: React.FC<GoogleDriveLivePanelProps> = ({
  previewMode,
  onRequireSignIn,
  onSynced,
  onOpenSearch,
  onConnectionChange,
}) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [files, setFiles] = useState<DriveFileRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

  const [newName, setNewName] = useState('');
  const [newContent, setNewContent] = useState('');

  const [viewingFile, setViewingFile] = useState<{
    name: string;
    content: string;
    webViewLink: string;
    isTextReadable: boolean;
  } | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  const [editingFile, setEditingFile] = useState<{
    id: string;
    originalName: string;
    name: string;
    mimeType: string;
    content: string;
    isTextEditable: boolean;
  } | null>(null);
  const [confirmEditOpen, setConfirmEditOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingFile, setDeletingFile] = useState<DriveFileRow | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const getValidGoogleToken = useCallback(
    (explicitToken?: string): string => {
      const token = explicitToken || driveToken || getGoogleDriveAccessToken();
      if (!token) {
        setAuthExpired(true);
        onConnectionChange?.(false);
        throw new Error('Please sign in with Google to connect your Google Drive.');
      }
      return token;
    },
    [driveToken, onConnectionChange],
  );

  const callAtlasApi = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const atlasToken = await getAuthToken();
      if (!atlasToken) {
        onRequireSignIn();
        return null;
      }
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${atlasToken}`);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(path, { ...init, headers });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || `ATLAS sync failed (${res.status}).`);
      }
      return res.json().catch(() => ({}));
    },
    [onRequireSignIn],
  );

  const callGoogleDrive = useCallback(
    async (url: string, init: RequestInit = {}, explicitToken?: string): Promise<Response> => {
      const token = getValidGoogleToken(explicitToken);
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401) {
        setAuthExpired(true);
        setDriveToken(null);
        onConnectionChange?.(false);
      }
      return res;
    },
    [getValidGoogleToken, onConnectionChange],
  );

  const fetchDriveFileText = useCallback(
    async (file: { id: string; name: string; mimeType: string }, explicitToken?: string): Promise<string> => {
      if (!isReadableTextMime(file.mimeType, file.name)) return '';
      let url: string;
      if (file.mimeType === 'application/vnd.google-apps.document') {
        url = `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=text%2Fplain`;
      } else if (file.mimeType === 'application/vnd.google-apps.spreadsheet') {
        url = `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=text%2Fcsv`;
      } else if (file.mimeType === 'application/vnd.google-apps.presentation') {
        url = `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}/export?mimeType=text%2Fplain`;
      } else {
        url = `${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}?alt=media`;
      }
      const res = await callGoogleDrive(url, { method: 'GET' }, explicitToken);
      if (!res.ok) return '';
      const text = await res.text();
      return text.slice(0, MAX_CONTENT_BYTES);
    },
    [callGoogleDrive],
  );

  const loadFiles = useCallback(
    async (explicitToken?: string, queryText?: string) => {
      const tokenToUse = explicitToken || driveToken || getGoogleDriveAccessToken();
      if (!tokenToUse) return;
      setLoadingFiles(true);
      setAuthExpired(false);
      try {
        const q = (queryText ?? searchQuery).trim();
        const escaped = q.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const driveQuery = escaped
          ? `trashed = false and name contains '${escaped}'`
          : 'trashed = false';
        const url =
          `${DRIVE_API_BASE}/files?` +
          new URLSearchParams({
            q: driveQuery,
            pageSize: '40',
            orderBy: 'modifiedTime desc',
            fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink,trashed,appProperties)',
          }).toString();

        const res = await callGoogleDrive(url, { method: 'GET' }, tokenToUse);
        if (!res.ok) {
          throw new Error(formatGoogleErrorMessage(res.status, await res.text()));
        }
        const payload = (await res.json()) as {
          files?: Array<{
            id: string;
            name: string;
            mimeType: string;
            size?: string;
            modifiedTime?: string;
            webViewLink?: string;
            trashed?: boolean;
            appProperties?: Record<string, string>;
          }>;
        };
        const rows: DriveFileRow[] = (payload.files ?? [])
          .filter((f) => !f.trashed && f.mimeType !== 'application/vnd.google-apps.folder')
          .map((f) => ({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            size: Number(f.size || 0),
            modifiedTime: f.modifiedTime || null,
            webViewLink: f.webViewLink || '',
            createdByApp: f.appProperties?.atlasManaged === '1',
            isTextReadable: isReadableTextMime(f.mimeType, f.name),
            isTextEditable:
              !isGoogleWorkspaceNativeDoc(f.mimeType) && isReadableTextMime(f.mimeType, f.name),
          }));
        setFiles(rows);
      } catch (err) {
        setNotice({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Unable to load Google Drive files.',
        });
      } finally {
        setLoadingFiles(false);
      }
    },
    [callGoogleDrive, driveToken, searchQuery],
  );

  useEffect(() => {
    const unsubscribe = initGoogleDriveAuth(
      (user, accessToken) => {
        setGoogleUser(user);
        setDriveToken(accessToken);
        setAuthExpired(false);
        setIsCheckingAuth(false);
        onConnectionChange?.(true);
        void loadFiles(accessToken, '');
      },
      () => {
        setGoogleUser(null);
        setDriveToken(null);
        setFiles([]);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnect = async () => {
    if (previewMode) {
      onRequireSignIn();
      return;
    }
    setIsSigningIn(true);
    setNotice(null);
    try {
      const { user, accessToken } = await signInWithGoogleDrive();
      setGoogleUser(user);
      setDriveToken(accessToken);
      setAuthExpired(false);
      onConnectionChange?.(true);
      await callAtlasApi('/api/app/google-drive/status', {
        method: 'POST',
        body: JSON.stringify({ connected: true }),
      }).catch(() => null);
      onSynced?.();
      setNotice({
        tone: 'ok',
        text: `Connected Google Drive as ${user.email || user.displayName || 'Google User'}.`,
      });
      await loadFiles(accessToken, '');
    } catch (err) {
      setNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Google sign-in was cancelled or blocked. Please allow pop-ups and try again.',
      });
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleDrive();
    setGoogleUser(null);
    setDriveToken(null);
    setFiles([]);
    onConnectionChange?.(false);
    await callAtlasApi('/api/app/google-drive/status', {
      method: 'POST',
      body: JSON.stringify({ connected: false }),
    }).catch(() => null);
    onSynced?.();
    setNotice({ tone: 'info', text: 'Disconnected Google Drive.' });
  };

  const handleSyncToAtlas = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const targetFiles = files.slice(0, 25);
      const payloadFiles = [];
      for (const f of targetFiles) {
        const content = await fetchDriveFileText(f);
        payloadFiles.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          size: f.size,
          modifiedTime: f.modifiedTime,
          webViewLink: f.webViewLink,
          content,
        });
      }
      const res = (await callAtlasApi('/api/app/google-drive/index', {
        method: 'POST',
        body: JSON.stringify({
          files: payloadFiles,
          totalDriveCount: files.length,
          actionLabel: 'sync',
          writeLog: true,
        }),
      })) as { synced: number; added: number; updated: number };
      setNotice({
        tone: 'ok',
        text: `Synced ${res.synced} file(s) from Google Drive into ATLAS Search (${res.added} added, ${res.updated} updated).`,
      });
      onSynced?.();
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Google Drive sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setNotice({ tone: 'err', text: 'Please enter a file name before creating.' });
      return;
    }
    setCreating(true);
    setNotice(null);
    try {
      const finalName = trimmedName.includes('.') ? trimmedName : `${trimmedName}.txt`;
      const mimeType = finalName.endsWith('.json') ? 'application/json' : 'text/plain';
      const boundary = `atlas_gdrive_${Date.now()}`;
      const metadata = {
        name: finalName,
        mimeType,
        appProperties: { atlasManaged: '1' },
      };
      const multipartBody =
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
        `${newContent}\r\n` +
        `--${boundary}--`;

      const createRes = await callGoogleDrive(
        `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink,appProperties`,
        {
          method: 'POST',
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body: multipartBody,
        },
      );
      if (!createRes.ok) {
        throw new Error(formatGoogleErrorMessage(createRes.status, await createRes.text()));
      }
      const created = (await createRes.json()) as {
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        modifiedTime?: string;
        webViewLink?: string;
      };

      await callAtlasApi('/api/app/google-drive/index', {
        method: 'POST',
        body: JSON.stringify({
          files: [
            {
              id: created.id,
              name: created.name,
              mimeType: created.mimeType,
              size: Number(created.size || newContent.length),
              modifiedTime: created.modifiedTime || null,
              webViewLink: created.webViewLink || '',
              content: newContent,
            },
          ],
          totalDriveCount: files.length + 1,
          actionLabel: 'create',
          writeLog: true,
        }),
      });

      setNewName('');
      setNewContent('');
      setNotice({
        tone: 'ok',
        text: `Created "${created.name}" in Google Drive and indexed it in ATLAS Search.`,
      });
      await loadFiles();
      onSynced?.();
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to create file in Google Drive.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleOpenView = async (file: DriveFileRow) => {
    setViewLoading(true);
    setViewingFile({
      name: file.name,
      content: '',
      webViewLink: file.webViewLink,
      isTextReadable: file.isTextReadable,
    });
    try {
      const content = await fetchDriveFileText(file);
      setViewingFile({
        name: file.name,
        content,
        webViewLink: file.webViewLink,
        isTextReadable: file.isTextReadable,
      });
    } catch (err) {
      setViewingFile(null);
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to read file from Google Drive.',
      });
    } finally {
      setViewLoading(false);
    }
  };

  const handleOpenEdit = async (file: DriveFileRow) => {
    setNotice(null);
    let content = '';
    if (file.isTextEditable) {
      content = await fetchDriveFileText(file).catch(() => '');
    }
    setEditingFile({
      id: file.id,
      originalName: file.name,
      name: file.name,
      mimeType: file.mimeType,
      content,
      isTextEditable: file.isTextEditable,
    });
    setConfirmEditOpen(false);
  };

  const handleConfirmUpdate = async () => {
    if (!editingFile) return;
    setSavingEdit(true);
    setNotice(null);
    try {
      const nextName = editingFile.name.trim();
      const metaRes = await callGoogleDrive(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(editingFile.id)}?fields=id,name,mimeType,size,modifiedTime,webViewLink,appProperties`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: nextName }),
        },
      );
      if (!metaRes.ok) {
        throw new Error(formatGoogleErrorMessage(metaRes.status, await metaRes.text()));
      }
      let latest = (await metaRes.json()) as {
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        modifiedTime?: string;
        webViewLink?: string;
      };

      if (editingFile.isTextEditable) {
        const mediaRes = await callGoogleDrive(
          `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(editingFile.id)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime,webViewLink,appProperties`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': editingFile.mimeType || 'text/plain; charset=UTF-8' },
            body: editingFile.content,
          },
        );
        if (!mediaRes.ok) {
          throw new Error(formatGoogleErrorMessage(mediaRes.status, await mediaRes.text()));
        }
        latest = await mediaRes.json();
      }

      await callAtlasApi('/api/app/google-drive/index', {
        method: 'POST',
        body: JSON.stringify({
          files: [
            {
              id: latest.id,
              name: latest.name,
              mimeType: latest.mimeType,
              size: Number(latest.size || editingFile.content.length),
              modifiedTime: latest.modifiedTime || null,
              webViewLink: latest.webViewLink || '',
              content: editingFile.isTextEditable ? editingFile.content : '',
            },
          ],
          totalDriveCount: files.length,
          actionLabel: 'update',
          writeLog: true,
        }),
      });

      setNotice({
        tone: 'ok',
        text: `Updated "${latest.name}" in Google Drive and refreshed ATLAS Search.`,
      });
      setEditingFile(null);
      setConfirmEditOpen(false);
      await loadFiles();
      onSynced?.();
    } catch (err) {
      setConfirmEditOpen(false);
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to update file in Google Drive.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingFile) return;
    setDeletingBusy(true);
    setNotice(null);
    try {
      const delRes = await callGoogleDrive(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(deletingFile.id)}`,
        { method: 'DELETE' },
      );
      if (!delRes.ok && delRes.status !== 204) {
        throw new Error(formatGoogleErrorMessage(delRes.status, await delRes.text()));
      }
      await callAtlasApi(`/api/app/google-drive/index/${encodeURIComponent(deletingFile.id)}`, {
        method: 'DELETE',
      });
      setNotice({
        tone: 'ok',
        text: `Deleted "${deletingFile.name}" from Google Drive and removed it from ATLAS Search.`,
      });
      setDeletingFile(null);
      await loadFiles();
      onSynced?.();
    } catch (err) {
      setDeletingFile(null);
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete file from Google Drive.',
      });
    } finally {
      setDeletingBusy(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="p-5 rounded-xl border border-black/10 bg-[#f8f6f5] text-xs text-neutral-500 flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        <span>Checking Google Drive connection...</span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-black/10 bg-[#f8f6f5] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-black">Live Google Drive Testing (CRUD &amp; Sync)</h3>
          <p className="text-xs text-neutral-600 mt-0.5 leading-relaxed">
            Connect your Google account to browse your real Drive files, sync them into ATLAS Search,
            and create, rename, edit, or delete test files right here. Existing Drive files remain
            read-only for safety; files you create in ATLAS support full Edit and Delete.
          </p>
        </div>
        {googleUser && driveToken && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingFiles}
              onClick={() => void loadFiles()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white text-xs font-medium text-black hover:bg-[#f4f2f1] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncToAtlas()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black text-white text-xs font-medium hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing…' : 'Sync to ATLAS Search'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white text-xs font-medium text-neutral-700 hover:text-black hover:bg-[#f4f2f1] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div
          className={`flex items-start gap-2 px-3.5 py-2.5 rounded-lg border text-xs ${
            notice.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.tone === 'err'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-white border-black/10 text-neutral-700'
          }`}
        >
          {notice.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          )}
          <span className="flex-1">{notice.text}</span>
          {notice.tone === 'ok' && onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              className="font-medium underline whitespace-nowrap cursor-pointer"
            >
              Open Search →
            </button>
          )}
        </div>
      )}

      {!googleUser || !driveToken || authExpired ? (
        <div className="bg-white rounded-xl border border-black/10 p-6 flex flex-col items-center text-center gap-3">
          <p className="text-sm font-medium text-black">
            {authExpired
              ? 'Your Google Drive connection expired — reconnect to continue'
              : 'Connect your Google Drive account'}
          </p>
          <p className="text-xs text-neutral-500 max-w-md leading-relaxed">
            Your access token is kept only in browser memory for this session and cleared as soon as
            you disconnect or close the tab. No fake or demo files are displayed.
          </p>
          <GoogleSignInButton
            onClick={() => void handleConnect()}
            disabled={isSigningIn}
            label={isSigningIn ? 'Opening Google Sign-In…' : 'Sign in with Google'}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-[11px] text-neutral-600">
            Connected as{' '}
            <span className="font-medium text-black">
              {googleUser.email || googleUser.displayName}
            </span>
          </div>

          <form
            onSubmit={handleCreate}
            className="bg-white rounded-xl border border-black/10 p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-medium text-black">
              <FilePlus2 className="w-4 h-4 text-[#ea7a3c]" />
              <span>Create a Test File in Google Drive</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="File name (e.g., atlas-test.txt)"
                className="px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white focus:outline-none focus:border-black"
              />
              <input
                type="text"
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="File content (searchable in ATLAS immediately)"
                className="md:col-span-2 px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white focus:outline-none focus:border-black"
              />
            </div>
            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-black text-white text-xs font-medium hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>{creating ? 'Creating…' : 'Create in Google Drive'}</span>
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-black/10 overflow-hidden">
            <div className="p-3 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-black">
                Google Drive Files ({files.length})
              </span>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadFiles(undefined, searchQuery);
                }}
                className="flex items-center gap-1.5"
              >
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by file name…"
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-black/15 text-xs text-black bg-white focus:outline-none focus:border-black w-48"
                  />
                </div>
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg border border-black/15 text-xs font-medium text-black hover:bg-[#f4f2f1] cursor-pointer"
                >
                  Filter
                </button>
              </form>
            </div>

            {loadingFiles ? (
              <div className="p-4 space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-9 rounded-lg bg-[#f4f2f1] animate-pulse" />
                ))}
              </div>
            ) : files.length === 0 ? (
              <div className="p-6 text-center text-xs text-neutral-500">
                No matching files found in Google Drive. Create a test file above to try Create, Read,
                Update, and Delete.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#faf8f7] text-neutral-500 border-b border-black/10">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Name</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Size</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Modified</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/5">
                    {files.map((file) => (
                      <tr key={file.id} className="hover:bg-[#faf8f7]">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                            <span className="font-medium text-black truncate max-w-[240px]">
                              {file.name}
                            </span>
                            {file.createdByApp && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                ATLAS Test File
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-neutral-600 tabular-nums whitespace-nowrap">
                          {formatBytes(file.size)}
                        </td>
                        <td className="py-2.5 px-3 text-neutral-500 whitespace-nowrap">
                          {formatDriveDate(file.modifiedTime)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleOpenView(file)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-black/15 text-[11px] text-black hover:bg-[#f4f2f1] cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleOpenEdit(file)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-black/15 text-[11px] text-black hover:bg-[#f4f2f1] cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingFile(file)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 text-[11px] text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {viewingFile && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-black/10 max-w-2xl w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-black/10">
              <h4 className="text-sm font-medium text-black truncate">{viewingFile.name}</h4>
              <button
                type="button"
                onClick={() => setViewingFile(null)}
                className="p-1 rounded-lg hover:bg-[#f4f2f1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {viewLoading ? (
              <div className="py-8 text-center text-xs text-neutral-500">
                Loading content from Google Drive…
              </div>
            ) : viewingFile.isTextReadable ? (
              <pre className="p-3 rounded-xl bg-[#f8f6f5] border border-black/10 text-xs text-black whitespace-pre-wrap max-h-80 overflow-y-auto font-sans">
                {viewingFile.content || '(Empty file)'}
              </pre>
            ) : (
              <p className="text-xs text-neutral-600">
                This file format cannot be previewed as plain text. Use the link below to open it
                in Google Drive.
              </p>
            )}
            <div className="flex items-center justify-between pt-2">
              {viewingFile.webViewLink ? (
                <a
                  href={viewingFile.webViewLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-black underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open in Google Drive</span>
                </a>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setViewingFile(null)}
                className="px-3.5 py-1.5 rounded-lg bg-black text-white text-xs font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {editingFile && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-black/10 max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-black/10">
              <h4 className="text-sm font-medium text-black">
                {confirmEditOpen ? 'Confirm Google Drive Update' : 'Edit Google Drive File'}
              </h4>
              <button
                type="button"
                onClick={() => {
                  setEditingFile(null);
                  setConfirmEditOpen(false);
                }}
                className="p-1 rounded-lg hover:bg-[#f4f2f1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!confirmEditOpen ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                    File Name
                  </label>
                  <input
                    type="text"
                    value={editingFile.name}
                    onChange={(e) =>
                      setEditingFile((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black focus:outline-none focus:border-black"
                  />
                </div>
                {editingFile.isTextEditable ? (
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                      Content
                    </label>
                    <textarea
                      rows={5}
                      value={editingFile.content}
                      onChange={(e) =>
                        setEditingFile((prev) =>
                          prev ? { ...prev, content: e.target.value } : prev,
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black focus:outline-none focus:border-black"
                    />
                  </div>
                ) : (
                  <p className="text-[11px] text-neutral-500">
                    Only the file name can be edited for this file type.
                  </p>
                )}
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingFile(null)}
                    className="px-3 py-1.5 rounded-lg border border-black/15 text-xs font-medium text-black cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!editingFile.name.trim()}
                    onClick={() => setConfirmEditOpen(true)}
                    className="px-4 py-1.5 rounded-lg bg-black text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    Review &amp; Save
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-neutral-700 leading-relaxed">
                  Are you sure you want to update{' '}
                  <strong className="text-black">&ldquo;{editingFile.originalName}&rdquo;</strong> in
                  Google Drive
                  {editingFile.name.trim() !== editingFile.originalName
                    ? ` (renaming to "${editingFile.name.trim()}")`
                    : ''}
                  {editingFile.isTextEditable ? ' and overwrite its contents' : ''}? This will also
                  update the indexed version in ATLAS Search.
                </p>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => setConfirmEditOpen(false)}
                    className="px-3 py-1.5 rounded-lg border border-black/15 text-xs font-medium text-black cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => void handleConfirmUpdate()}
                    className="px-4 py-1.5 rounded-lg bg-black text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    {savingEdit ? 'Updating…' : 'Confirm Update'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {deletingFile && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-black/10 max-w-md w-full p-5 space-y-4 shadow-xl">
            <h4 className="text-sm font-medium text-black">Delete Google Drive File?</h4>
            <p className="text-xs text-neutral-700 leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <strong className="text-black">&ldquo;{deletingFile.name}&rdquo;</strong> from Google
              Drive and remove it from ATLAS Search? This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingFile(null)}
                className="px-3 py-1.5 rounded-lg border border-black/15 text-xs font-medium text-black cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 cursor-pointer disabled:opacity-50"
              >
                {deletingBusy ? 'Deleting…' : 'Delete File'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
