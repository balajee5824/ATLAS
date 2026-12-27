import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  LogOut,
  Mail,
  MailCheck,
  MailOpen,
  RefreshCw,
  Search,
  Send,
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

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

interface GmailMessageRow {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  body: string;
  isUnread: boolean;
  isDraft: boolean;
  webViewLink: string;
}

interface GmailLivePanelProps {
  previewMode: boolean;
  onRequireSignIn: () => void;
  onSynced?: () => void;
  onOpenSearch?: () => void;
  onConnectionChange?: (connected: boolean) => void;
}

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

function getHeaderValue(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const needle = name.toLowerCase();
  return headers.find((h) => h.name.toLowerCase() === needle)?.value || '';
}

function decodeBase64UrlUtf8(encoded: string): string {
  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const binary = atob(normalized + pad);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64UrlUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function extractPlainBody(payload?: GmailPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data);
  }
  if (payload.parts) {
    for (const part of payload.parts) {
      const found = extractPlainBody(part);
      if (found) return found;
    }
  }
  if (payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

function formatGmailError(status: number, bodyText: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    detail = parsed?.error?.message || '';
  } catch {
    detail = bodyText.slice(0, 200);
  }
  if (status === 401) {
    return 'Your Google session expired. Please click Sign in with Google again.';
  }
  if (status === 403 && /insufficient|scope/i.test(detail)) {
    return 'Please click Disconnect and Sign in with Google again so Gmail permission is granted.';
  }
  return detail || `Gmail request failed (${status}).`;
}

export const GmailLivePanel: React.FC<GmailLivePanelProps> = ({
  previewMode,
  onRequireSignIn,
  onSynced,
  onOpenSearch,
  onConnectionChange,
}) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [messages, setMessages] = useState<GmailMessageRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [authExpired, setAuthExpired] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err' | 'info'; text: string } | null>(null);

  // Compose / Create Draft / Send state
  const [toEmail, setToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [sending, setSending] = useState(false);

  // View / Trash modal state
  const [viewingMsg, setViewingMsg] = useState<GmailMessageRow | null>(null);
  const [trashingMsg, setTrashingMsg] = useState<GmailMessageRow | null>(null);
  const [trashingBusy, setTrashingBusy] = useState(false);

  const getValidToken = useCallback(
    (explicit?: string): string => {
      const tok = explicit || accessToken || getGoogleDriveAccessToken();
      if (!tok) {
        setAuthExpired(true);
        onConnectionChange?.(false);
        throw new Error('Please sign in with Google to connect Gmail.');
      }
      return tok;
    },
    [accessToken, onConnectionChange],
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

  const callGmail = useCallback(
    async (url: string, init: RequestInit = {}, explicit?: string): Promise<Response> => {
      const tok = getValidToken(explicit);
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${tok}`);
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401) {
        setAuthExpired(true);
        setAccessToken(null);
        onConnectionChange?.(false);
      }
      return res;
    },
    [getValidToken, onConnectionChange],
  );

  const loadMessages = useCallback(
    async (explicit?: string, queryText?: string) => {
      const tok = explicit || accessToken || getGoogleDriveAccessToken();
      if (!tok) return;
      setLoading(true);
      setAuthExpired(false);
      try {
        const q = (queryText ?? searchQuery).trim();
        const params = new URLSearchParams({ maxResults: '20' });
        if (q) params.set('q', q);

        const listRes = await callGmail(`${GMAIL_API_BASE}/messages?${params.toString()}`, { method: 'GET' }, tok);
        if (!listRes.ok) {
          throw new Error(formatGmailError(listRes.status, await listRes.text()));
        }
        const listData = (await listRes.json()) as {
          messages?: Array<{ id: string; threadId: string }>;
        };
        const ids = (listData.messages ?? []).slice(0, 15);
        const rows: GmailMessageRow[] = [];

        for (const item of ids) {
          const msgRes = await callGmail(
            `${GMAIL_API_BASE}/messages/${encodeURIComponent(item.id)}?format=full`,
            { method: 'GET' },
            tok,
          );
          if (!msgRes.ok) continue;
          const m = (await msgRes.json()) as {
            id: string;
            threadId: string;
            labelIds?: string[];
            snippet?: string;
            payload?: GmailPart & { headers?: GmailHeader[] };
          };
          const headers = m.payload?.headers;
          const labels = m.labelIds ?? [];
          rows.push({
            id: m.id,
            threadId: m.threadId,
            subject: getHeaderValue(headers, 'Subject') || '(No Subject)',
            from: getHeaderValue(headers, 'From'),
            to: getHeaderValue(headers, 'To'),
            date: getHeaderValue(headers, 'Date'),
            snippet: m.snippet || '',
            body: extractPlainBody(m.payload) || m.snippet || '',
            isUnread: labels.includes('UNREAD'),
            isDraft: labels.includes('DRAFT'),
            webViewLink: `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(m.id)}`,
          });
        }
        setMessages(rows);
      } catch (err) {
        setNotice({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Unable to load Gmail messages.',
        });
      } finally {
        setLoading(false);
      }
    },
    [accessToken, callGmail, searchQuery],
  );

  useEffect(() => {
    const unsub = initGoogleDriveAuth(
      (user, tok) => {
        setGoogleUser(user);
        setAccessToken(tok);
        setAuthExpired(false);
        setIsCheckingAuth(false);
        onConnectionChange?.(true);
        void loadMessages(tok, '');
      },
      () => {
        setGoogleUser(null);
        setAccessToken(null);
        setMessages([]);
        setIsCheckingAuth(false);
      },
    );
    return unsub;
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
      const { user, accessToken: tok } = await signInWithGoogleDrive();
      setGoogleUser(user);
      setAccessToken(tok);
      setAuthExpired(false);
      onConnectionChange?.(true);
      await callAtlasApi('/api/app/gmail/status', {
        method: 'POST',
        body: JSON.stringify({ connected: true }),
      }).catch(() => null);
      onSynced?.();
      setNotice({
        tone: 'ok',
        text: `Connected Gmail as ${user.email || user.displayName || 'Google User'}.`,
      });
      await loadMessages(tok, '');
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Google sign-in failed. Please try again.',
      });
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleDrive();
    setGoogleUser(null);
    setAccessToken(null);
    setMessages([]);
    onConnectionChange?.(false);
    await callAtlasApi('/api/app/gmail/status', {
      method: 'POST',
      body: JSON.stringify({ connected: false }),
    }).catch(() => null);
    onSynced?.();
    setNotice({ tone: 'info', text: 'Disconnected Gmail.' });
  };

  const handleSyncToAtlas = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = (await callAtlasApi('/api/app/gmail/index', {
        method: 'POST',
        body: JSON.stringify({
          messages: messages.slice(0, 20),
          totalCount: messages.length,
          actionLabel: 'sync',
        }),
      })) as { synced: number; added: number; updated: number };
      setNotice({
        tone: 'ok',
        text: `Synced ${res.synced} Gmail message(s) into ATLAS Search (${res.added} added, ${res.updated} updated).`,
      });
      onSynced?.();
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Gmail sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const buildRawMimeMessage = (): string => {
    const cleanTo = toEmail.trim();
    const cleanSubject = subject.trim() || 'ATLAS Gmail Test';
    const mime = [
      `To: ${cleanTo}`,
      `Subject: ${cleanSubject}`,
      'Content-Type: text/plain; charset="UTF-8"',
      '',
      body,
    ].join('\r\n');
    return encodeBase64UrlUtf8(mime);
  };

  const handleSaveDraft = async () => {
    if (!subject.trim() && !body.trim()) {
      setNotice({ tone: 'err', text: 'Enter a subject or message body to save a draft.' });
      return;
    }
    setSavingDraft(true);
    setNotice(null);
    try {
      const res = await callGmail(`${GMAIL_API_BASE}/drafts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { raw: buildRawMimeMessage() } }),
      });
      if (!res.ok) {
        throw new Error(formatGmailError(res.status, await res.text()));
      }
      const created = (await res.json()) as { id: string; message?: { id?: string; threadId?: string } };
      const msgId = created.message?.id || created.id;
      await callAtlasApi('/api/app/gmail/index', {
        method: 'POST',
        body: JSON.stringify({
          messages: [
            {
              id: msgId,
              threadId: created.message?.threadId || '',
              subject: subject.trim() || 'ATLAS Gmail Test',
              from: googleUser?.email || '',
              to: toEmail.trim(),
              date: new Date().toUTCString(),
              snippet: body.slice(0, 180),
              body,
              isDraft: true,
            },
          ],
          totalCount: messages.length + 1,
          actionLabel: 'draft_saved',
        }),
      });
      setToEmail('');
      setSubject('');
      setBody('');
      setNotice({ tone: 'ok', text: 'Saved draft in Gmail and indexed it in ATLAS Search.' });
      await loadMessages();
      onSynced?.();
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save draft in Gmail.',
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleConfirmSend = async () => {
    setSending(true);
    setNotice(null);
    try {
      const res = await callGmail(`${GMAIL_API_BASE}/messages/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw: buildRawMimeMessage() }),
      });
      if (!res.ok) {
        throw new Error(formatGmailError(res.status, await res.text()));
      }
      const sent = (await res.json()) as { id: string; threadId?: string };
      await callAtlasApi('/api/app/gmail/index', {
        method: 'POST',
        body: JSON.stringify({
          messages: [
            {
              id: sent.id,
              threadId: sent.threadId || '',
              subject: subject.trim() || 'ATLAS Gmail Test',
              from: googleUser?.email || '',
              to: toEmail.trim(),
              date: new Date().toUTCString(),
              snippet: body.slice(0, 180),
              body,
              isDraft: false,
            },
          ],
          totalCount: messages.length + 1,
          actionLabel: 'send',
        }),
      });
      setConfirmSendOpen(false);
      setToEmail('');
      setSubject('');
      setBody('');
      setNotice({ tone: 'ok', text: 'Email sent via Gmail and indexed in ATLAS Search.' });
      await loadMessages();
      onSynced?.();
    } catch (err) {
      setConfirmSendOpen(false);
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to send email.',
      });
    } finally {
      setSending(false);
    }
  };

  const handleToggleRead = async (msg: GmailMessageRow) => {
    try {
      const payload = msg.isUnread
        ? { removeLabelIds: ['UNREAD'] }
        : { addLabelIds: ['UNREAD'] };
      const res = await callGmail(`${GMAIL_API_BASE}/messages/${encodeURIComponent(msg.id)}/modify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(formatGmailError(res.status, await res.text()));
      }
      setMessages((prev) =>
        prev.map((row) => (row.id === msg.id ? { ...row, isUnread: !row.isUnread } : row)),
      );
      setNotice({
        tone: 'ok',
        text: `Marked "${msg.subject}" as ${msg.isUnread ? 'read' : 'unread'} in Gmail.`,
      });
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to update message status.',
      });
    }
  };

  const handleConfirmTrash = async () => {
    if (!trashingMsg) return;
    setTrashingBusy(true);
    setNotice(null);
    try {
      const res = await callGmail(
        `${GMAIL_API_BASE}/messages/${encodeURIComponent(trashingMsg.id)}/trash`,
        { method: 'POST' },
      );
      if (!res.ok) {
        throw new Error(formatGmailError(res.status, await res.text()));
      }
      await callAtlasApi(`/api/app/gmail/index/${encodeURIComponent(trashingMsg.id)}`, {
        method: 'DELETE',
      });
      setNotice({
        tone: 'ok',
        text: `Moved "${trashingMsg.subject}" to Gmail Trash and removed it from ATLAS Search.`,
      });
      setTrashingMsg(null);
      await loadMessages();
      onSynced?.();
    } catch (err) {
      setTrashingMsg(null);
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to move message to trash.',
      });
    } finally {
      setTrashingBusy(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="p-5 rounded-xl border border-black/10 bg-[#f8f6f5] text-xs text-neutral-500 flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        <span>Checking Gmail connection...</span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-black/10 bg-[#f8f6f5] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-black">Live Gmail Testing (CRUD &amp; Sync)</h3>
          <p className="text-xs text-neutral-600 mt-0.5 leading-relaxed">
            Connect your Google account to browse real Gmail threads, sync them into ATLAS Search,
            save drafts, send test emails, toggle read/unread status, and move messages to Trash.
          </p>
        </div>
        {googleUser && accessToken && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadMessages()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 bg-white text-xs font-medium text-black hover:bg-[#f4f2f1] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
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

      {!googleUser || !accessToken || authExpired ? (
        <div className="bg-white rounded-xl border border-black/10 p-6 flex flex-col items-center text-center gap-3">
          <p className="text-sm font-medium text-black">
            {authExpired
              ? 'Your Gmail connection expired — reconnect to continue'
              : 'Connect your Gmail account'}
          </p>
          <p className="text-xs text-neutral-500 max-w-md leading-relaxed">
            Your access token stays strictly in browser memory for this session and clears when you
            disconnect or close the tab. No fake or demo emails are displayed.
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

          <div className="bg-white rounded-xl border border-black/10 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium text-black">
              <Mail className="w-4 h-4 text-[#ea7a3c]" />
              <span>Create Draft or Send Test Email</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="email"
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
                placeholder="To (e.g., your-email@gmail.com)"
                className="px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white focus:outline-none focus:border-black"
              />
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject (e.g., ATLAS Gmail Test)"
                className="px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white focus:outline-none focus:border-black"
              />
            </div>
            <textarea
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write message text (searchable in ATLAS immediately)…"
              className="w-full px-3 py-2 rounded-lg border border-black/15 text-xs text-black bg-white focus:outline-none focus:border-black"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingDraft || (!subject.trim() && !body.trim())}
                onClick={() => void handleSaveDraft()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-black/15 bg-white text-black text-xs font-medium hover:bg-[#f4f2f1] cursor-pointer disabled:opacity-50"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{savingDraft ? 'Saving…' : 'Save Draft'}</span>
              </button>
              <button
                type="button"
                disabled={!toEmail.trim() || !subject.trim()}
                onClick={() => setConfirmSendOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-black text-white text-xs font-medium hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Email</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-black/10 overflow-hidden">
            <div className="p-3 border-b border-black/10 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-black">
                Gmail Messages ({messages.length})
              </span>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadMessages(undefined, searchQuery);
                }}
                className="flex items-center gap-1.5"
              >
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search Gmail (e.g., from:me)…"
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-black/15 text-xs text-black bg-white focus:outline-none focus:border-black w-52"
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

            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 rounded-lg bg-[#f4f2f1] animate-pulse" />
                ))}
              </div>
            ) : messages.length === 0 ? (
              <div className="p-6 text-center text-xs text-neutral-500">
                No matching Gmail messages found. Save a draft or send a test email above.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#faf8f7] text-neutral-500 border-b border-black/10">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Subject</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">From</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/5">
                    {messages.map((msg) => (
                      <tr key={msg.id} className="hover:bg-[#faf8f7]">
                        <td className="py-2.5 px-3">
                          <div className="min-w-0 max-w-[260px]">
                            <div
                              className={`truncate ${msg.isUnread ? 'font-semibold text-black' : 'font-medium text-neutral-800'}`}
                            >
                              {msg.subject}
                            </div>
                            <div className="text-[11px] text-neutral-500 truncate">
                              {msg.snippet}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-neutral-600 truncate max-w-[160px]">
                          {msg.from || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {msg.isDraft ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              Draft
                            </span>
                          ) : msg.isUnread ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                              Unread
                            </span>
                          ) : (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600 border border-neutral-200">
                              Read
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingMsg(msg)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-black/15 text-[11px] text-black hover:bg-[#f4f2f1] cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleRead(msg)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-black/15 text-[11px] text-black hover:bg-[#f4f2f1] cursor-pointer"
                            >
                              {msg.isUnread ? (
                                <MailCheck className="w-3 h-3" />
                              ) : (
                                <MailOpen className="w-3 h-3" />
                              )}
                              <span>{msg.isUnread ? 'Mark Read' : 'Unread'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setTrashingMsg(msg)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 text-[11px] text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Trash</span>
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

      {viewingMsg && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-black/10 max-w-2xl w-full p-5 space-y-3 shadow-xl">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-black/10">
              <div className="min-w-0">
                <h4 className="text-sm font-medium text-black truncate">{viewingMsg.subject}</h4>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  From: {viewingMsg.from || '—'} · To: {viewingMsg.to || '—'} · {viewingMsg.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingMsg(null)}
                className="p-1 rounded-lg hover:bg-[#f4f2f1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-[#f8f6f5] border border-black/10 text-xs text-black whitespace-pre-wrap max-h-80 overflow-y-auto font-sans">
              {viewingMsg.body || '(Empty message)'}
            </pre>
            <div className="flex items-center justify-between pt-2">
              <a
                href={viewingMsg.webViewLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-black underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open in Gmail</span>
              </a>
              <button
                type="button"
                onClick={() => setViewingMsg(null)}
                className="px-3.5 py-1.5 rounded-lg bg-black text-white text-xs font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmSendOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-black/10 max-w-md w-full p-5 space-y-4 shadow-xl">
            <h4 className="text-sm font-medium text-black">Send Email via Gmail?</h4>
            <p className="text-xs text-neutral-700 leading-relaxed">
              Confirm sending <strong className="text-black">&ldquo;{subject.trim()}&rdquo;</strong>{' '}
              to <strong className="text-black">{toEmail.trim()}</strong>? Once sent, the email will
              also be indexed in ATLAS Search.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => setConfirmSendOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-black/15 text-xs font-medium text-black cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleConfirmSend()}
                className="px-4 py-1.5 rounded-lg bg-black text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {sending ? 'Sending…' : 'Confirm & Send'}
              </button>
            </div>
          </div>
        </div>
      )}

      {trashingMsg && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-black/10 max-w-md w-full p-5 space-y-4 shadow-xl">
            <h4 className="text-sm font-medium text-black">Move Email to Gmail Trash?</h4>
            <p className="text-xs text-neutral-700 leading-relaxed">
              Are you sure you want to move{' '}
              <strong className="text-black">&ldquo;{trashingMsg.subject}&rdquo;</strong> to Gmail
              Trash and remove it from ATLAS Search?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={trashingBusy}
                onClick={() => setTrashingMsg(null)}
                className="px-3 py-1.5 rounded-lg border border-black/15 text-xs font-medium text-black cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={trashingBusy}
                onClick={() => void handleConfirmTrash()}
                className="px-4 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 cursor-pointer disabled:opacity-50"
              >
                {trashingBusy ? 'Moving…' : 'Move to Trash'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
