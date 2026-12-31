import {
  SessionExpiredError,
  authFetch,
  clearPersonaSessionToken,
  ensureFreshAuthToken,
  getSessionEpoch,
  notifySessionExpired,
  refreshPersonaSession,
} from '../lib/firebase';
import { isTransientUploadFailure } from '../utils/uploadQueue';
import type {
  EnterpriseKnowledgeGraph,
  HubAnalytics,
  HubApprovalAction,
  HubAuditLog,
  HubCategory,
  HubChatMessage,
  HubChatSession,
  HubChatStep,
  HubCollection,
  HubCollectionItem,
  HubConnector,
  HubCustomApp,
  HubDealKit,
  HubDocument,
  HubDocumentComment,
  HubDocumentVersion,
  HubNotification,
  HubOrgPerson,
  HubOrgSettings,
  HubOrgTeamSummary,
  HubPrompt,
  HubPromptInputField,
  HubRolloutMilestone,
  HubSyncLog,
  HubUser,
  HubUserPermissions,
  PreviewSnapshot,
  SourceFreshnessItem,
} from './types';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly directReports?: Array<{
    uid: string;
    fullName: string;
    jobTitle: string;
    department: string;
  }>;
  constructor(
    message: string,
    options: {
      status: number;
      code?: string;
      directReports?: Array<{
        uid: string;
        fullName: string;
        jobTitle: string;
        department: string;
      }>;
    },
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = options.status;
    this.code = options.code;
    this.directReports = options.directReports;
  }
}

export class AccountBlockedError extends Error {
  readonly code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED';
  constructor(
    code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED',
    message: string,
  ) {
    super(message);
    this.name = 'AccountBlockedError';
    this.code = code;
  }
}

type AccountBlockedListener = (
  code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED',
  message: string,
) => void;

const accountBlockedListeners = new Set<AccountBlockedListener>();

export function onAccountStatusBlocked(listener: AccountBlockedListener): () => void {
  accountBlockedListeners.add(listener);
  return () => {
    accountBlockedListeners.delete(listener);
  };
}

function notifyAccountBlocked(
  code: 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED',
  message: string,
) {
  for (const listener of accountBlockedListeners) {
    try {
      listener(code, message);
    } catch {
      // ignore listener errors
    }
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const payload = data as {
      error?: string;
      code?: string;
      directReports?: Array<{
        uid: string;
        fullName: string;
        jobTitle: string;
        department: string;
      }>;
    };
    const msg = payload.error || `Request failed (${res.status})`;
    if (
      payload.code === 'ACCOUNT_DEACTIVATED' ||
      payload.code === 'ACCOUNT_PENDING' ||
      payload.code === 'ACCOUNT_REMOVED'
    ) {
      if (payload.code === 'ACCOUNT_DEACTIVATED' || payload.code === 'ACCOUNT_REMOVED') {
        clearPersonaSessionToken();
      }
      notifyAccountBlocked(payload.code, msg);
      throw new AccountBlockedError(payload.code, msg);
    }
    if (res.status === 401) {
      throw new SessionExpiredError(msg);
    }
    throw new ApiRequestError(msg, {
      status: res.status,
      code: payload.code,
      directReports: payload.directReports,
    });
  }
  return data as T;
}

export interface DemoPersonaOption {
  uid: string;
  email: string;
  fullName: string;
  role: string;
  department: string;
  country: string;
  jobTitle: string;
  badge: string;
  description: string;
}

export interface UploadProgressEvent {
  phase: 'uploading' | 'processing';
  loaded: number;
  total: number;
  percent: number;
}

export interface AiTimings {
  retrievalMs: number;
  contextAssemblyMs: number;
  ttftMs: number;
  generationMs: number;
  totalMs: number;
  model: string;
  contextChars: number;
}

export interface SseCallbacks<TDone, TMeta = unknown> {
  onStatus?: (status: { phase: string; label: string; detail?: string }) => void;
  onMeta?: (meta: TMeta) => void;
  onDelta: (delta: string) => void;
  onDone: (result: TDone) => void;
  onError?: (err: Error) => void;
  signal?: AbortSignal;
}

export async function consumeSseStream<TDone, TMeta = unknown>(
  url: string,
  payload: unknown,
  callbacks: SseCallbacks<TDone, TMeta>,
): Promise<TDone> {
  const postStream = async (bearerToken: string) =>
    fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
      signal: callbacks.signal,
    });

  const token = await ensureFreshAuthToken();
  if (!token) {
    const err = new SessionExpiredError();
    notifySessionExpired();
    callbacks.onError?.(err);
    throw err;
  }
  const startEpoch = getSessionEpoch();

  let res = await postStream(token);
  if (res.status === 401) {
    if (getSessionEpoch() !== startEpoch) {
      const err = new SessionExpiredError();
      callbacks.onError?.(err);
      throw err;
    }
    const refreshed = await refreshPersonaSession(token);
    if (refreshed && getSessionEpoch() === startEpoch) {
      res = await postStream(refreshed);
    }
    if (getSessionEpoch() !== startEpoch) {
      const err = new SessionExpiredError();
      callbacks.onError?.(err);
      throw err;
    }
    if (res.status === 401 || !refreshed) {
      clearPersonaSessionToken();
      const err = new SessionExpiredError();
      notifySessionExpired();
      callbacks.onError?.(err);
      throw err;
    }
  }

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const msg = (errData as { error?: string }).error || `Request failed (${res.status})`;
    const err = new Error(msg);
    callbacks.onError?.(err);
    throw err;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Streaming not supported by browser or response.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';
  let doneResult: TDone | null = null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
          currentEvent = 'message';
          continue;
        }
        if (trimmed.startsWith('event:')) {
          currentEvent = trimmed.slice(6).trim();
        } else if (trimmed.startsWith('data:')) {
          const rawData = trimmed.slice(5).trim();
          try {
            const parsed = JSON.parse(rawData);
            if (currentEvent === 'delta') {
              callbacks.onDelta(parsed.text ?? '');
            } else if (currentEvent === 'status') {
              callbacks.onStatus?.(parsed);
            } else if (currentEvent === 'meta') {
              callbacks.onMeta?.(parsed);
            } else if (currentEvent === 'done') {
              doneResult = parsed as TDone;
              callbacks.onDone(doneResult);
            } else if (currentEvent === 'error') {
              const err = new Error(parsed.error || 'Stream error');
              callbacks.onError?.(err);
              throw err;
            }
          } catch (e) {
            if (currentEvent === 'error' && e instanceof Error) {
              throw e;
            }
          }
        }
      }
    }

    if (buffer.trim()) {
      const trimmed = buffer.trim();
      if (trimmed.startsWith('data:')) {
        try {
          const parsed = JSON.parse(trimmed.slice(5).trim());
          if (currentEvent === 'delta') {
            callbacks.onDelta(parsed.text ?? '');
          } else if (currentEvent === 'done') {
            doneResult = parsed as TDone;
            callbacks.onDone(doneResult);
          }
        } catch {
          // ignore
        }
      }
    }
  } catch (err) {
    if (callbacks.signal?.aborted) {
      return (doneResult ?? {}) as TDone;
    }
    callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
    throw err;
  }

  if (!doneResult) {
    throw new Error('Stream ended without completion signal.');
  }
  return doneResult;
}

export interface MicrosoftAuthStatus {
  configured: boolean;
  tenantId: string;
  redirectUri: string;
  missingVars: string[];
}

export interface DemoAdminStatus {
  enabled: boolean;
  email: string;
  fullName: string;
  role: string;
}

export interface HubDeckDraftSlideRef {
  candidateId: string;
  documentId: number;
  sourceKind: 'pptx_slide' | 'doc_section';
  sourceIndex: number;
  title: string;
  fileName: string;
  slideType: string;
  sourceVersion?: number;
}

export interface HubDeckDraftRecord {
  id: string;
  name: string;
  requestText: string;
  includeStandardTitle: boolean;
  isTemplate: boolean;
  isShared: boolean;
  autoUpdateToLatest?: boolean;
  tags: string[];
  slides: HubDeckDraftSlideRef[];
  creatorUid: string;
  creatorName: string;
  creatorRole: string;
  createdAt: string;
  updatedAt: string;
}

export const hubApi = {
  async getMicrosoftAuthStatus(): Promise<MicrosoftAuthStatus> {
    const res = await fetch('/api/auth/microsoft/status', {
      credentials: 'include',
    });
    return parseJson<MicrosoftAuthStatus>(res);
  },

  async getMicrosoftAuthUrl(): Promise<{ url: string; redirectUri: string }> {
    const res = await fetch('/api/auth/microsoft/url', {
      credentials: 'include',
    });
    return parseJson<{ url: string; redirectUri: string }>(res);
  },

  async getDemoAdminStatus(): Promise<DemoAdminStatus> {
    const res = await fetch('/api/auth/demo-admin/status', {
      credentials: 'include',
    });
    return parseJson<DemoAdminStatus>(res);
  },

  async demoAdminLogin(payload: {
    email: string;
    password: string;
  }): Promise<{
    token: string;
    refreshToken?: string;
    expiresAt?: number;
    user: HubUser;
    isDemoAdmin?: boolean;
  }> {
    const doPost = () =>
      fetch('/api/auth/demo-admin-login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': '1CH-Atlas',
        },
        body: JSON.stringify(payload),
      });
    let res = await doPost();
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      await new Promise((r) => setTimeout(r, 1500));
      res = await doPost();
    }
    return parseJson(res);
  },

  async getPersonas(): Promise<{ personas: DemoPersonaOption[] }> {
    const res = await fetch('/api/auth/personas');
    return parseJson(res);
  },

  async personaLogin(payload: {
    personaUid?: string;
    email?: string;
    password: string;
  }): Promise<{ token: string; refreshToken?: string; expiresAt?: number; user: HubUser }> {
    const doPost = () =>
      fetch('/api/auth/persona-login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': '1CH-Atlas',
        },
        body: JSON.stringify(payload),
      });
    let res = await doPost();
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      await new Promise((r) => setTimeout(r, 1500));
      res = await doPost();
    }
    return parseJson(res);
  },

  async getPreviewSnapshot(): Promise<PreviewSnapshot> {
    const res = await fetch('/api/preview/snapshot');
    return parseJson<PreviewSnapshot>(res);
  },

  async bootstrap(): Promise<{
    user: HubUser;
    categories: HubCategory[];
    documents: HubDocument[];
    collections?: HubCollection[];
    dealKits?: HubDealKit[];
    connectors: HubConnector[];
    notifications: HubNotification[];
    rolloutMilestones: HubRolloutMilestone[];
    users: HubUser[];
    orgDirectory?: HubOrgPerson[];
    prompts: HubPrompt[];
    customApps: HubCustomApp[];
    settings: HubOrgSettings;
  }> {
    const res = await authFetch('/api/app/bootstrap');
    return parseJson(res);
  },

  async getOrgDirectory(): Promise<{ orgDirectory: HubOrgPerson[] }> {
    const res = await authFetch('/api/app/org-directory');
    return parseJson(res);
  },

  async addOrgPerson(payload: Omit<HubOrgPerson, 'id' | 'uid' | 'photoUrl'> & { uid?: string }): Promise<{ person: HubOrgPerson }> {
    const res = await authFetch('/api/app/org-directory', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async getDocument(id: number): Promise<{
    document: HubDocument;
    versions: HubDocumentVersion[];
    approvals: HubApprovalAction[];
    related: HubDocument[];
    activity?: HubAuditLog[];
    canViewActivity?: boolean;
    comments?: HubDocumentComment[];
  }> {
    const res = await authFetch(`/api/app/documents/${id}`);
    return parseJson(res);
  },

  async getDocumentComments(id: number): Promise<{ comments: HubDocumentComment[] }> {
    const res = await authFetch(`/api/app/documents/${id}/comments`);
    return parseJson(res);
  },

  async createDocumentComment(
    id: number,
    payload: {
      content: string;
      parentCommentId?: number | null;
      mentionedUids?: string[];
      pageNumber?: number | null;
      pageLabel?: string | null;
      quoteText?: string | null;
    },
  ): Promise<{ comment: HubDocumentComment; comments: HubDocumentComment[] }> {
    const res = await authFetch(`/api/app/documents/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateDocumentComment(
    id: number,
    commentId: number,
    payload: { resolved: boolean },
  ): Promise<{ comment: HubDocumentComment; comments: HubDocumentComment[] }> {
    const res = await authFetch(`/api/app/documents/${id}/comments/${commentId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async deleteDocumentComment(
    id: number,
    commentId: number,
  ): Promise<{ deleted: boolean; commentId: number }> {
    const res = await authFetch(`/api/app/documents/${id}/comments/${commentId}`, {
      method: 'DELETE',
    });
    return parseJson(res);
  },

  async getDocumentActivity(id: number): Promise<{
    activity: HubAuditLog[];
    canViewActivity: boolean;
  }> {
    const res = await authFetch(`/api/app/documents/${id}/activity`);
    return parseJson(res);
  },

  async downloadDocument(id: number, fallbackName: string): Promise<void> {
    const res = await authFetch(`/api/app/documents/${id}/download`);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error((data as { error?: string }).error || 'Download failed.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async downloadDocumentVersion(id: number, versionId: number, fallbackName: string): Promise<void> {
    const res = await authFetch(`/api/app/documents/${id}/versions/${versionId}/download`);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error((data as { error?: string }).error || 'Version download failed.');
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^";\n]+)"?/i);
    const downloadName = match?.[1] || fallbackName;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = downloadName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async uploadDocument(
    formData: FormData,
    options?: {
      onProgress?: (progress: UploadProgressEvent) => void;
      signal?: AbortSignal;
    },
  ): Promise<{
    document: HubDocument;
    duplicate: { duplicateOfId: number; duplicateTitle: string; similarity: number } | null;
  }> {
    const cloneUploadFormData = (src: FormData): FormData => {
      const next = new FormData();
      src.forEach((value, key) => {
        if (value instanceof File) {
          next.append(key, value, value.name);
        } else {
          next.append(key, value);
        }
      });
      return next;
    };

    const runFetchFallback = async (
      bearerToken: string,
      allowAuthRetry: boolean,
      uploadEpoch: number,
    ): Promise<{
      document: HubDocument;
      duplicate: { duplicateOfId: number; duplicateTitle: string; similarity: number } | null;
      idempotentReplay?: boolean;
    }> => {
      if (options?.signal?.aborted) {
        throw new Error('Upload was cancelled.');
      }
      options?.onProgress?.({
        phase: 'processing',
        loaded: 0,
        total: 0,
        percent: 95,
      });
      const res = await fetch('/api/app/documents/upload', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
        body: cloneUploadFormData(formData),
        signal: options?.signal,
      });

      if (res.status === 401 && allowAuthRetry) {
        if (getSessionEpoch() !== uploadEpoch) throw new SessionExpiredError();
        const refreshed = await refreshPersonaSession(bearerToken);
        if (refreshed && getSessionEpoch() === uploadEpoch) {
          return runFetchFallback(refreshed, false, uploadEpoch);
        }
        if (getSessionEpoch() === uploadEpoch) {
          clearPersonaSessionToken();
          notifySessionExpired();
        }
        throw new SessionExpiredError();
      }
      if (res.status === 401) {
        if (getSessionEpoch() === uploadEpoch) {
          clearPersonaSessionToken();
          notifySessionExpired();
        }
        throw new SessionExpiredError();
      }

      const rawText = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        data = {};
      }
      if (res.ok) {
        const docCandidate = data?.document as Partial<HubDocument> | undefined;
        if (!docCandidate || typeof docCandidate !== 'object' || typeof docCandidate.id !== 'number') {
          throw new Error('Server returned an incomplete document response during upload. Please try again.');
        }
        return data as {
          document: HubDocument;
          duplicate: { duplicateOfId: number; duplicateTitle: string; similarity: number } | null;
          idempotentReplay?: boolean;
        };
      }
      const serverMsg =
        typeof data.error === 'string' && data.error.trim()
          ? data.error
          : `Upload failed (HTTP ${res.status}). Please try again.`;
      throw new Error(serverMsg);
    };

    const runUploadAttempt = (
      bearerToken: string,
      allowAuthRetry: boolean,
      transientRetriesRemaining: number,
      uploadEpoch: number,
    ): Promise<{
      document: HubDocument;
      duplicate: { duplicateOfId: number; duplicateTitle: string; similarity: number } | null;
      idempotentReplay?: boolean;
    }> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        let lastLoaded = 0;
        let lastTotal = 0;

        const retryTransient = (statusCode: number, message: string): boolean => {
          if (transientRetriesRemaining <= 0 || options?.signal?.aborted) return false;
          if (!isTransientUploadFailure(statusCode, message)) return false;
          window.setTimeout(() => {
            if (options?.signal?.aborted || getSessionEpoch() !== uploadEpoch) {
              reject(new Error(options?.signal?.aborted ? 'Upload was cancelled.' : 'Session changed during upload.'));
              return;
            }
            runUploadAttempt(bearerToken, allowAuthRetry, transientRetriesRemaining - 1, uploadEpoch).then(
              resolve,
              reject,
            );
          }, 900);
          return true;
        };

        const fallbackToFetchOrReject = (fallbackReason: string, defaultErrorMessage: string) => {
          if (options?.signal?.aborted || getSessionEpoch() !== uploadEpoch) {
            reject(new Error(options?.signal?.aborted ? 'Upload was cancelled.' : 'Session changed during upload.'));
            return;
          }
          console.warn(`XHR upload encountered ${fallbackReason}; retrying via fetch transport.`);
          runFetchFallback(bearerToken, allowAuthRetry, uploadEpoch).then(resolve, (fetchErr) => {
            if (fetchErr instanceof SessionExpiredError) {
              reject(fetchErr);
              return;
            }
            const errMsg =
              fetchErr instanceof Error && fetchErr.message && fetchErr.message !== 'Failed to fetch'
                ? fetchErr.message
                : defaultErrorMessage;
            reject(new Error(errMsg));
          });
        };

        const onAbort = () => {
          try {
            xhr.abort();
          } catch {
            // ignore
          }
        };

        if (options?.signal) {
          if (options.signal.aborted) {
            reject(new Error('Upload cancelled.'));
            return;
          }
          options.signal.addEventListener('abort', onAbort, { once: true });
        }

        const cleanup = () => {
          if (options?.signal) {
            options.signal.removeEventListener('abort', onAbort);
          }
        };

        xhr.open('POST', '/api/app/documents/upload', true);
        xhr.timeout = 180_000;
        xhr.withCredentials = true;
        xhr.setRequestHeader('Authorization', `Bearer ${bearerToken}`);

        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable || event.total <= 0) return;
          lastLoaded = event.loaded;
          lastTotal = event.total;
          const percent = Math.min(
            100,
            Math.max(0, Math.round((event.loaded / event.total) * 100)),
          );
          options?.onProgress?.({
            phase: 'uploading',
            loaded: event.loaded,
            total: event.total,
            percent,
          });
        };

        xhr.upload.onload = () => {
          const finalTotal = lastTotal || lastLoaded;
          options?.onProgress?.({
            phase: 'processing',
            loaded: finalTotal,
            total: finalTotal,
            percent: 100,
          });
        };

        xhr.onload = async () => {
          cleanup();
          if (xhr.status === 401 && allowAuthRetry) {
            if (getSessionEpoch() !== uploadEpoch) {
              reject(new SessionExpiredError());
              return;
            }
            const refreshed = await refreshPersonaSession(bearerToken);
            if (refreshed && getSessionEpoch() === uploadEpoch) {
              runUploadAttempt(refreshed, false, transientRetriesRemaining, uploadEpoch).then(resolve, reject);
              return;
            }
            if (getSessionEpoch() === uploadEpoch) {
              clearPersonaSessionToken();
              notifySessionExpired();
            }
            reject(new SessionExpiredError());
            return;
          }
          if (xhr.status === 401) {
            if (getSessionEpoch() === uploadEpoch) {
              clearPersonaSessionToken();
              notifySessionExpired();
            }
            reject(new SessionExpiredError());
            return;
          }

          let data: Record<string, unknown> = {};
          try {
            data = xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : {};
          } catch {
            data = {};
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            const docCandidate = data?.document as Partial<HubDocument> | undefined;
            if (!docCandidate || typeof docCandidate !== 'object' || typeof docCandidate.id !== 'number') {
              reject(new Error('Server returned an incomplete document response during upload. Please try again.'));
              return;
            }
            resolve(
              data as {
                document: HubDocument;
                duplicate: { duplicateOfId: number; duplicateTitle: string; similarity: number } | null;
                idempotentReplay?: boolean;
              },
            );
            return;
          }
          const serverMsg =
            typeof data.error === 'string' && data.error.trim()
              ? data.error
              : `Upload failed (HTTP ${xhr.status}). Please try again.`;
          if (retryTransient(xhr.status, serverMsg)) {
            return;
          }
          reject(new Error(serverMsg));
        };

        xhr.onerror = () => {
          cleanup();
          const msg = 'Network error during upload. Check your connection and retry.';
          if (retryTransient(0, msg)) return;
          fallbackToFetchOrReject('network error (status 0)', msg);
        };

        xhr.ontimeout = () => {
          cleanup();
          const msg = 'Upload timed out while waiting for the server. Please retry.';
          if (retryTransient(408, msg)) return;
          fallbackToFetchOrReject('timeout', msg);
        };

        xhr.onabort = () => {
          cleanup();
          reject(new Error('Upload was cancelled.'));
        };

        xhr.send(cloneUploadFormData(formData));
      });

    const token = await ensureFreshAuthToken();
    if (!token) {
      notifySessionExpired();
      throw new SessionExpiredError();
    }
    const uploadEpoch = getSessionEpoch();
    return runUploadAttempt(token, true, 1, uploadEpoch);
  },

  async updateDocument(
    id: number,
    payload: Record<string, unknown>,
  ): Promise<{ document: HubDocument }> {
    const res = await authFetch(`/api/app/documents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async replaceDocumentVersion(
    id: number,
    formData: FormData,
    options?: {
      onProgress?: (progress: UploadProgressEvent) => void;
      signal?: AbortSignal;
    },
  ): Promise<{ document: HubDocument; version: HubDocumentVersion }> {
    const cloneReplaceFormData = (src: FormData): FormData => {
      const next = new FormData();
      src.forEach((value, key) => {
        if (value instanceof File) {
          next.append(key, value, value.name);
        } else {
          next.append(key, value);
        }
      });
      return next;
    };

    const runFetchFallback = async (
      bearerToken: string,
      allowAuthRetry: boolean,
      replaceEpoch: number,
    ): Promise<{ document: HubDocument; version: HubDocumentVersion }> => {
      if (options?.signal?.aborted) {
        throw new Error('Upload was cancelled.');
      }
      options?.onProgress?.({
        phase: 'processing',
        loaded: 0,
        total: 0,
        percent: 95,
      });
      const res = await fetch(`/api/app/documents/${id}/replace`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
        body: cloneReplaceFormData(formData),
        signal: options?.signal,
      });
      if (res.status === 401 && allowAuthRetry) {
        if (getSessionEpoch() !== replaceEpoch) throw new SessionExpiredError();
        const refreshed = await refreshPersonaSession(bearerToken);
        if (refreshed && getSessionEpoch() === replaceEpoch) {
          return runFetchFallback(refreshed, false, replaceEpoch);
        }
        if (getSessionEpoch() === replaceEpoch) {
          clearPersonaSessionToken();
          notifySessionExpired();
        }
        throw new SessionExpiredError();
      }
      if (res.status === 401) {
        if (getSessionEpoch() === replaceEpoch) {
          clearPersonaSessionToken();
          notifySessionExpired();
        }
        throw new SessionExpiredError();
      }
      const rawText = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        data = {};
      }
      if (res.ok) {
        const docCandidate = data?.document as Partial<HubDocument> | undefined;
        if (!docCandidate || typeof docCandidate !== 'object' || typeof docCandidate.id !== 'number') {
          throw new Error('Server returned an incomplete document response while uploading the new version. Please try again.');
        }
        return data as { document: HubDocument; version: HubDocumentVersion };
      }
      const serverMsg =
        typeof data.error === 'string' && data.error.trim()
          ? data.error
          : `Version upload failed (HTTP ${res.status}).`;
      throw new Error(serverMsg);
    };

    const runAttempt = (
      bearerToken: string,
      allowAuthRetry: boolean,
      transientRetriesRemaining: number,
      replaceEpoch: number,
    ): Promise<{ document: HubDocument; version: HubDocumentVersion }> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        let lastLoaded = 0;
        let lastTotal = 0;

        const retryTransient = (statusCode: number, message: string): boolean => {
          if (transientRetriesRemaining <= 0 || options?.signal?.aborted) return false;
          if (!isTransientUploadFailure(statusCode, message)) return false;
          window.setTimeout(() => {
            if (options?.signal?.aborted || getSessionEpoch() !== replaceEpoch) {
              reject(new Error(options?.signal?.aborted ? 'Upload was cancelled.' : 'Session changed during upload.'));
              return;
            }
            runAttempt(bearerToken, allowAuthRetry, transientRetriesRemaining - 1, replaceEpoch).then(resolve, reject);
          }, 900);
          return true;
        };

        const fallbackToFetchOrReject = (fallbackReason: string, defaultErrorMessage: string) => {
          if (options?.signal?.aborted || getSessionEpoch() !== replaceEpoch) {
            reject(new Error(options?.signal?.aborted ? 'Upload was cancelled.' : 'Session changed during upload.'));
            return;
          }
          console.warn(`XHR version upload encountered ${fallbackReason}; retrying via fetch transport.`);
          runFetchFallback(bearerToken, allowAuthRetry, replaceEpoch).then(resolve, (fetchErr) => {
            if (fetchErr instanceof SessionExpiredError) {
              reject(fetchErr);
              return;
            }
            const errMsg =
              fetchErr instanceof Error && fetchErr.message && fetchErr.message !== 'Failed to fetch'
                ? fetchErr.message
                : defaultErrorMessage;
            reject(new Error(errMsg));
          });
        };

        const onAbort = () => {
          try {
            xhr.abort();
          } catch {
            // ignore
          }
        };

        if (options?.signal) {
          if (options.signal.aborted) {
            reject(new Error('Upload cancelled.'));
            return;
          }
          options.signal.addEventListener('abort', onAbort, { once: true });
        }

        const cleanup = () => {
          if (options?.signal) {
            options.signal.removeEventListener('abort', onAbort);
          }
        };

        xhr.open('POST', `/api/app/documents/${id}/replace`, true);
        xhr.timeout = 180_000;
        xhr.withCredentials = true;
        xhr.setRequestHeader('Authorization', `Bearer ${bearerToken}`);

        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable || event.total <= 0) return;
          lastLoaded = event.loaded;
          lastTotal = event.total;
          const percent = Math.min(
            100,
            Math.max(0, Math.round((event.loaded / event.total) * 100)),
          );
          options?.onProgress?.({
            phase: 'uploading',
            loaded: event.loaded,
            total: event.total,
            percent,
          });
        };

        xhr.upload.onload = () => {
          const finalTotal = lastTotal || lastLoaded;
          options?.onProgress?.({
            phase: 'processing',
            loaded: finalTotal,
            total: finalTotal,
            percent: 100,
          });
        };

        xhr.onload = async () => {
          cleanup();
          if (xhr.status === 401 && allowAuthRetry) {
            if (getSessionEpoch() !== replaceEpoch) {
              reject(new SessionExpiredError());
              return;
            }
            const refreshed = await refreshPersonaSession(bearerToken);
            if (refreshed && getSessionEpoch() === replaceEpoch) {
              runAttempt(refreshed, false, transientRetriesRemaining, replaceEpoch).then(resolve, reject);
              return;
            }
            if (getSessionEpoch() === replaceEpoch) {
              clearPersonaSessionToken();
              notifySessionExpired();
            }
            reject(new SessionExpiredError());
            return;
          }
          if (xhr.status === 401) {
            if (getSessionEpoch() === replaceEpoch) {
              clearPersonaSessionToken();
              notifySessionExpired();
            }
            reject(new SessionExpiredError());
            return;
          }

          let data: Record<string, unknown> = {};
          try {
            data = xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : {};
          } catch {
            data = {};
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            const docCandidate = data?.document as Partial<HubDocument> | undefined;
            if (!docCandidate || typeof docCandidate !== 'object' || typeof docCandidate.id !== 'number') {
              reject(new Error('Server returned an incomplete document response while uploading the new version. Please try again.'));
              return;
            }
            resolve(data as { document: HubDocument; version: HubDocumentVersion });
            return;
          }
          const serverMsg =
            typeof data.error === 'string' && data.error.trim()
              ? data.error
              : `Version upload failed (HTTP ${xhr.status}).`;
          if (retryTransient(xhr.status, serverMsg)) {
            return;
          }
          reject(new Error(serverMsg));
        };

        xhr.onerror = () => {
          cleanup();
          const msg = 'Network error while uploading new version.';
          if (retryTransient(0, msg)) return;
          fallbackToFetchOrReject('network error (status 0)', msg);
        };

        xhr.ontimeout = () => {
          cleanup();
          const msg = 'Version upload timed out. Please retry.';
          if (retryTransient(408, msg)) return;
          fallbackToFetchOrReject('timeout', msg);
        };

        xhr.onabort = () => {
          cleanup();
          reject(new Error('Upload was cancelled.'));
        };

        xhr.send(cloneReplaceFormData(formData));
      });

    const token = await ensureFreshAuthToken();
    if (!token) {
      notifySessionExpired();
      throw new SessionExpiredError();
    }
    const replaceEpoch = getSessionEpoch();
    return runAttempt(token, true, 1, replaceEpoch);
  },

  async bulkDocumentAction(payload: {
    documentIds: number[];
    action: 'move_collection' | 'add_tag' | 'archive' | 'delete' | 'change_status';
    collectionId?: number;
    tag?: string;
    status?: string;
  }): Promise<{
    action: string;
    updatedCount: number;
    updatedDocuments: HubDocument[];
    deletedIds: number[];
    skipped: Array<{ id: number; title: string; reason: string }>;
    collections?: HubCollection[];
  }> {
    const res = await authFetch('/api/app/documents/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async restoreDocumentVersion(
    id: number,
    versionId: number,
  ): Promise<{ document: HubDocument; version: HubDocumentVersion }> {
    const res = await authFetch(`/api/app/documents/${id}/versions/${versionId}/restore`, {
      method: 'POST',
    });
    return parseJson(res);
  },

  async requestLocalization(
    masterDocId: number,
    payload: { country: string; notes?: string; title?: string },
  ): Promise<{ document: HubDocument; notification: HubNotification }> {
    const res = await authFetch(`/api/app/documents/${masterDocId}/localize`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async governanceAction(
    id: number,
    payload: { action: string; comment?: string; nextReviewDate?: string },
  ): Promise<{
    document: HubDocument;
    approvalAction: HubApprovalAction;
    notification?: HubNotification;
  }> {
    const res = await authFetch(`/api/app/documents/${id}/governance`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async summarizeDocument(
    id: number,
    payload?: {
      documentContext?: string;
      documentTitle?: string;
      fileName?: string;
      pageUnit?: 'Slide' | 'Page' | 'Sheet';
    },
  ): Promise<{ summary: string; confidence: string }> {
    const res = await authFetch(`/api/app/documents/${id}/summarize`, {
      method: 'POST',
      body: payload ? JSON.stringify(payload) : undefined,
    });
    return parseJson(res);
  },

  async summarizeDocumentStream(
    id: number,
    payload: {
      documentContext?: string;
      documentTitle?: string;
      fileName?: string;
      pageUnit?: 'Slide' | 'Page' | 'Sheet';
    } | undefined,
    callbacks: SseCallbacks<{ summary: string; confidence: string; timings?: AiTimings }>,
  ): Promise<{ summary: string; confidence: string; timings?: AiTimings }> {
    return consumeSseStream<{ summary: string; confidence: string; timings?: AiTimings }>(
      `/api/app/documents/${id}/summarize/stream`,
      payload || {},
      callbacks,
    );
  },

  async askDocument(
    id: number,
    payload: {
      question: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      documentContext?: string;
      documentTitle?: string;
      pageUnit?: 'Slide' | 'Page' | 'Sheet';
    },
  ): Promise<{ answer: string; confidence: string; followUpSuggestions: string[] }> {
    const res = await authFetch(`/api/app/documents/${id}/ask`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async askDocumentStream(
    id: number,
    payload: {
      question: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      documentContext?: string;
      documentTitle?: string;
      pageUnit?: 'Slide' | 'Page' | 'Sheet';
    },
    callbacks: SseCallbacks<{
      answer: string;
      confidence: string;
      followUpSuggestions: string[];
      timings?: AiTimings;
    }>,
  ): Promise<{
    answer: string;
    confidence: string;
    followUpSuggestions: string[];
    timings?: AiTimings;
  }> {
    return consumeSseStream<{
      answer: string;
      confidence: string;
      followUpSuggestions: string[];
      timings?: AiTimings;
    }>(`/api/app/documents/${id}/ask/stream`, payload, callbacks);
  },

  async search(payload: {
    query: string;
    filters: Record<string, string | undefined>;
    includeAiSynthesis?: boolean;
  }): Promise<{
    results: HubDocument[];
    latencyMs: number;
    total: number;
    synthesis: {
      answer: string;
      confidence: string;
      citedSourceIds: number[];
      citations?: Array<{
        documentId: number;
        title: string;
        sourceApp: string;
        sourceUrl: string;
        status: string;
      }>;
    } | null;
    synthesisError?: string | null;
  }> {
    const res = await authFetch('/api/app/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async searchOverviewStream(
    payload: {
      query: string;
      filters?: Record<string, string | undefined>;
      documentIds?: number[];
    },
    callbacks: SseCallbacks<{
      answer: string;
      confidence: string;
      citedSourceIds: number[];
      citations?: Array<{
        documentId: number;
        title: string;
        sourceApp: string;
        sourceUrl: string;
        status: string;
      }>;
      timings?: AiTimings;
    }>,
  ): Promise<{
    answer: string;
    confidence: string;
    citedSourceIds: number[];
    citations?: Array<{
      documentId: number;
      title: string;
      sourceApp: string;
      sourceUrl: string;
      status: string;
    }>;
    timings?: AiTimings;
  }> {
    return consumeSseStream<{
      answer: string;
      confidence: string;
      citedSourceIds: number[];
      citations?: Array<{
        documentId: number;
        title: string;
        sourceApp: string;
        sourceUrl: string;
        status: string;
      }>;
      timings?: AiTimings;
    }>('/api/app/search/overview/stream', payload, callbacks);
  },

  async getChatSessions(): Promise<{ sessions: HubChatSession[] }> {
    const res = await authFetch('/api/app/assistant/sessions');
    return parseJson(res);
  },

  async getChatMessages(
    sessionId: number,
  ): Promise<{ session: HubChatSession; messages: HubChatMessage[] }> {
    const res = await authFetch(`/api/app/assistant/sessions/${sessionId}/messages`);
    return parseJson(res);
  },

  async renameChatSession(
    sessionId: number,
    title: string,
  ): Promise<{ session: HubChatSession }> {
    const res = await authFetch(`/api/app/assistant/sessions/${sessionId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    return parseJson(res);
  },

  async deleteChatSession(sessionId: number): Promise<{ deleted: boolean; id: number }> {
    const res = await authFetch(`/api/app/assistant/sessions/${sessionId}`, {
      method: 'DELETE',
    });
    return parseJson(res);
  },

  async askAssistant(payload: {
    question: string;
    sessionId?: number | null;
    mode: 'qa' | 'summarize' | 'compare' | 'draft';
    sourceApp?: string;
    knowledgeScope?: 'company' | 'world';
    appId?: number | null;
    promptId?: number | null;
    attachedFileName?: string;
    attachedFileContent?: string;
  }): Promise<{ sessionId: number; session?: HubChatSession; message: HubChatMessage }> {
    const res = await authFetch('/api/app/assistant/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async askAssistantStream(
    payload: {
      question: string;
      sessionId?: number | null;
      mode: 'qa' | 'summarize' | 'compare' | 'draft';
      sourceApp?: string;
      knowledgeScope?: 'company' | 'world';
      appId?: number | null;
      promptId?: number | null;
      attachedFileName?: string;
      attachedFileContent?: string;
    },
    callbacks: SseCallbacks<
      {
        sessionId: number;
        session?: HubChatSession;
        message: HubChatMessage;
        timings?: AiTimings;
      },
      { sessionId: number; steps?: HubChatStep[]; graphEntities?: string[]; conflictSummary?: string }
    >,
  ): Promise<{ sessionId: number; session?: HubChatSession; message: HubChatMessage; timings?: AiTimings }> {
    return consumeSseStream<
      {
        sessionId: number;
        session?: HubChatSession;
        message: HubChatMessage;
        timings?: AiTimings;
      },
      { sessionId: number; steps?: HubChatStep[]; graphEntities?: string[]; conflictSummary?: string }
    >('/api/app/assistant/ask/stream', payload, callbacks);
  },

  async getKnowledgeGraph(params?: {
    q?: string;
    sourceApp?: string;
    focusDocId?: number | null;
  }): Promise<{ graph: EnterpriseKnowledgeGraph }> {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.sourceApp && params.sourceApp !== 'all') sp.set('sourceApp', params.sourceApp);
    if (params?.focusDocId) sp.set('focusDocId', String(params.focusDocId));
    const qs = sp.toString();
    const res = await authFetch(`/api/app/knowledge-graph${qs ? `?${qs}` : ''}`);
    return parseJson(res);
  },

  async getPrompts(): Promise<{ prompts: HubPrompt[] }> {
    const res = await authFetch('/api/app/prompts');
    return parseJson(res);
  },

  async createPrompt(payload: {
    title: string;
    description: string;
    promptTemplate: string;
    goal?: string;
    steps?: string[];
    inputFields?: HubPromptInputField[];
    category?: string;
    department?: string;
    isShared?: boolean;
  }): Promise<{ prompt: HubPrompt }> {
    const res = await authFetch('/api/app/prompts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updatePrompt(
    id: number,
    payload: { isFavorite?: boolean; incrementUsage?: boolean; isShared?: boolean },
  ): Promise<{ prompt: HubPrompt }> {
    const res = await authFetch(`/api/app/prompts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async getApps(): Promise<{ customApps: HubCustomApp[] }> {
    const res = await authFetch('/api/app/apps');
    return parseJson(res);
  },

  async createApp(payload: {
    name: string;
    description: string;
    iconKey?: string;
    iconColor?: string;
    instructions: string;
    useCompanyKnowledge?: boolean;
    useWorldKnowledge?: boolean;
    starterPrompts?: string[];
  }): Promise<{ customApp: HubCustomApp }> {
    const res = await authFetch('/api/app/apps', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async getConnectors(): Promise<{ connectors: HubConnector[]; syncLogs: HubSyncLog[] }> {
    const res = await authFetch('/api/app/connectors');
    return parseJson(res);
  },

  async updateConnector(
    id: number,
    payload: {
      selectedScopes?: string[];
      syncFrequency?: string;
      respectSourcePermissions?: boolean;
      legacyReadOnly?: boolean;
      action?: 'pause' | 'disconnect' | 'reconnect';
    },
  ): Promise<{ connector: HubConnector }> {
    const res = await authFetch(`/api/app/connectors/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async syncConnector(
    id: number,
    triggerType?: 'initial' | 'delta_recovery' | 'manual',
  ): Promise<{ syncLog: HubSyncLog }> {
    const res = await authFetch(`/api/app/connectors/${id}/sync`, {
      method: 'POST',
      body: JSON.stringify({ triggerType: triggerType ?? 'manual' }),
    });
    return parseJson(res);
  },

  async subscribeConnectorWebhook(
    id: number,
  ): Promise<{
    subscription: {
      status: string;
      subscriptionId: string | null;
      expiresAt: string | null;
      message: string;
    };
    connector: HubConnector;
  }> {
    const res = await authFetch(`/api/app/connectors/${id}/subscribe`, {
      method: 'POST',
    });
    return parseJson(res);
  },

  async reconcileConnector(id: number): Promise<{ syncLog: HubSyncLog }> {
    const res = await authFetch(`/api/app/connectors/${id}/reconcile`, {
      method: 'POST',
    });
    return parseJson(res);
  },

  async getSyncFreshness(): Promise<{
    sources: SourceFreshnessItem[];
    activeClients: number;
    serverTime: string;
  }> {
    const res = await authFetch('/api/app/sync/freshness');
    return parseJson(res);
  },

  async subscribeSyncStream(
    handlers: {
      onConnected?: () => void;
      onStatus?: (payload: {
        provider: string;
        connectorId: number;
        status: string;
        lastSyncAt: string | null;
        indexedItemsCount: number;
        realtime: HubConnector['realtime'];
      }) => void;
      onDocumentUpserted?: (payload: {
        document: HubDocument;
        sourceApp: string;
        ts: string;
      }) => void;
      onDocumentRemoved?: (payload: {
        documentId: number;
        sourceApp: string;
        reason: string;
        ts: string;
      }) => void;
    },
    signal: AbortSignal,
  ): Promise<void> {
    const res = await authFetch('/api/app/sync/stream', {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
      signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`Live sync stream unavailable (HTTP ${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        let eventName = 'message';
        let dataLine = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine);
          if (eventName === 'sync:connected') handlers.onConnected?.();
          else if (eventName === 'sync:status') handlers.onStatus?.(parsed);
          else if (eventName === 'sync:document_upserted') handlers.onDocumentUpserted?.(parsed);
          else if (eventName === 'sync:document_removed') handlers.onDocumentRemoved?.(parsed);
        } catch {
          // ignore malformed SSE chunk
        }
      }
    }
  },

  async triageMigrationDocument(
    docId: number,
    payload: {
      migrationStatus: string;
      ownerName?: string;
      categoryId?: number | null;
      subcategory?: string;
      tags?: string[];
    },
  ): Promise<{ document: HubDocument }> {
    const res = await authFetch(`/api/app/migration/${docId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async getGovernance(): Promise<{
    documents: HubDocument[];
    approvalActions: HubApprovalAction[];
    documentVersions: HubDocumentVersion[];
    notifications: HubNotification[];
  }> {
    const res = await authFetch('/api/app/governance');
    return parseJson(res);
  },

  async getNotifications(): Promise<{ notifications: HubNotification[] }> {
    const res = await authFetch('/api/app/notifications');
    return parseJson(res);
  },

  async markNotificationRead(id: number): Promise<{ notification: HubNotification }> {
    const res = await authFetch(`/api/app/notifications/${id}/read`, { method: 'PATCH' });
    return parseJson(res);
  },

  async markAllNotificationsRead(): Promise<{ notifications: HubNotification[] }> {
    const res = await authFetch('/api/app/notifications/mark-all-read', { method: 'POST' });
    return parseJson(res);
  },

  async dismissNotification(id: number): Promise<{ dismissed: boolean; id: number }> {
    const res = await authFetch(`/api/app/notifications/${id}`, { method: 'DELETE' });
    return parseJson(res);
  },

  async triggerReviewEscalations(): Promise<{ createdCount: number; notifications: HubNotification[] }> {
    const res = await authFetch('/api/app/notifications/check-reviews', { method: 'POST' });
    return parseJson(res);
  },

  async getAnalytics(): Promise<HubAnalytics> {
    const res = await authFetch('/api/app/analytics');
    return parseJson(res);
  },

  async getAdmin(): Promise<{
    users: HubUser[];
    categories: HubCategory[];
    auditLogs: HubAuditLog[];
    rolloutMilestones: HubRolloutMilestone[];
    settings: HubOrgSettings;
  }> {
    const res = await authFetch('/api/app/admin');
    return parseJson(res);
  },

  async getOnboardingStatus(): Promise<{
    user: HubUser;
    status: string;
    onboardingSummary: string;
    allowedCapabilities: Array<{ key: string; label: string; note?: string }>;
    needsWelcome: boolean;
  }> {
    const res = await authFetch('/api/app/onboarding/me');
    return parseJson(res);
  },

  async completeOnboarding(): Promise<{ user: HubUser }> {
    const res = await authFetch('/api/app/onboarding/complete', {
      method: 'POST',
    });
    return parseJson(res);
  },

  async getOrgTeams(): Promise<{ teams: HubOrgTeamSummary[] }> {
    const res = await authFetch('/api/app/org-teams');
    return parseJson(res);
  },

  async createOrgTeam(payload: {
    name: string;
    leadUid?: string;
  }): Promise<{ team: { name: string; leadUid?: string }; teams: HubOrgTeamSummary[] }> {
    const res = await authFetch('/api/app/org-teams', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateOrgPerson(
    uid: string,
    payload: {
      fullName?: string;
      jobTitle?: string;
      team?: string;
      department?: string;
      managerUid?: string;
      isTopOfOrg?: boolean;
      status?: 'active' | 'deactivated';
      reassignReportsToUid?: string;
    },
  ): Promise<{
    person: HubOrgPerson;
    user: HubUser | null;
    orgDirectory: HubOrgPerson[];
    users: HubUser[];
  }> {
    const res = await authFetch(`/api/app/org-directory/${encodeURIComponent(uid)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async runOrgDirectoryBackfill(): Promise<{
    insertedCount: number;
    linkedCount: number;
    skippedCount: number;
    orgDirectory: HubOrgPerson[];
  }> {
    const res = await authFetch('/api/app/admin/org-directory/backfill', {
      method: 'POST',
    });
    return parseJson(res);
  },

  async inviteUser(payload: {
    email: string;
    role: string;
    fullName: string;
    jobTitle: string;
    team: string;
    department?: string;
    managerUid?: string;
    isTopOfOrg?: boolean;
    country?: string;
  }): Promise<{
    user: HubUser;
    orgPerson?: HubOrgPerson;
    orgDirectory?: HubOrgPerson[];
    confirmationMessage?: string;
  }> {
    const res = await authFetch('/api/app/admin/users/invite', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async bulkInviteUsers(payload: {
    rawInput: string;
    role: string;
    team?: string;
    department?: string;
    defaultManagerUid?: string;
    defaultTopOfOrg?: boolean;
    country?: string;
  }): Promise<{
    invited: HubUser[];
    skipped: Array<{ rowNumber?: number; email: string; reason: string }>;
    invalid: string[];
    rowErrors?: Array<{ rowNumber: number; email?: string; raw: string; error: string }>;
    duplicateInBatch: number;
    orgDirectory?: HubOrgPerson[];
  }> {
    const res = await authFetch('/api/app/admin/users/bulk-invite', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateUser(
    id: number,
    payload: {
      fullName?: string;
      jobTitle?: string;
      role?: string;
      team?: string;
      department?: string;
      managerUid?: string;
      isTopOfOrg?: boolean;
      country?: string;
      status?: string;
      reassignReportsToUid?: string;
      permissions?: HubUserPermissions;
    },
  ): Promise<{
    user: HubUser;
    orgPerson?: HubOrgPerson | null;
    orgDirectory?: HubOrgPerson[];
    users?: HubUser[];
    approved?: boolean;
  }> {
    const res = await authFetch(`/api/app/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async deleteUser(id: number): Promise<{
    deleted: boolean;
    id: number;
    orgDirectory?: HubOrgPerson[];
  }> {
    const res = await authFetch(`/api/app/admin/users/${id}`, {
      method: 'DELETE',
    });
    return parseJson(res);
  },

  async verifyDocument(
    id: number,
    payload: {
      action: 'verify' | 'deprecate' | 'request' | 'toggle_sticky';
      reminderPeriod?: string;
      reason?: string;
      hideStickyTab?: boolean;
    },
  ): Promise<{ document: HubDocument }> {
    const res = await authFetch(`/api/app/documents/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async bulkVerifyDocuments(payload: {
    documentIds: number[];
    reminderPeriod?: string;
  }): Promise<{ updatedCount: number; verifiedUntil: string; documents: HubDocument[] }> {
    const res = await authFetch('/api/app/verification/bulk-verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async sendVerificationReminders(payload?: {
    documentIds?: number[];
    force?: boolean;
    note?: string;
  }): Promise<{
    remindersSent: number;
    remindedDocIds?: number[];
    notifications?: HubNotification[];
    documentCount: number;
    message: string;
  }> {
    const res = await authFetch('/api/app/verification/send-reminders', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
    return parseJson(res);
  },

  async getStalenessReminders(): Promise<{ lastRemindedByDocId: Record<number, string> }> {
    const res = await authFetch('/api/app/governance/staleness-reminders');
    return parseJson(res);
  },

  async getDealKits(): Promise<{ dealKits: HubDealKit[] }> {
    const res = await authFetch('/api/app/deal-kits');
    return parseJson(res);
  },

  async createDealKit(payload: {
    name: string;
    description?: string;
    stage?: string;
    audience?: string;
    documentIds: number[];
    isShared?: boolean;
  }): Promise<{ dealKit: HubDealKit }> {
    const res = await authFetch('/api/app/deal-kits', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async deleteDealKit(id: number): Promise<{ deleted: boolean }> {
    const res = await authFetch(`/api/app/deal-kits/${id}`, {
      method: 'DELETE',
    });
    return parseJson(res);
  },

  async getCollections(): Promise<{ collections: HubCollection[] }> {
    const res = await authFetch('/api/app/collections');
    return parseJson(res);
  },

  async createCollection(payload: {
    name: string;
    emoji?: string;
    description?: string;
  }): Promise<{ collection: HubCollection }> {
    const res = await authFetch('/api/app/collections', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateCollection(
    id: number,
    payload: {
      name?: string;
      emoji?: string;
      description?: string;
      isPinned?: boolean;
      creatorUid?: string;
      creatorName?: string;
    },
  ): Promise<{ collection: HubCollection }> {
    const res = await authFetch(`/api/app/collections/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async deleteCollection(id: number): Promise<{ deleted: boolean }> {
    const res = await authFetch(`/api/app/collections/${id}`, {
      method: 'DELETE',
    });
    return parseJson(res);
  },

  async addCollectionItem(
    collectionId: number,
    payload: {
      documentId?: number | null;
      childCollectionId?: number | null;
      title: string;
      url?: string;
      sourceApp?: string;
      fileName?: string;
      description?: string;
    },
  ): Promise<{ item: HubCollectionItem }> {
    const res = await authFetch(`/api/app/collections/${collectionId}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateCollectionItem(
    collectionId: number,
    itemId: number,
    payload: { description?: string; direction?: 'up' | 'down' },
  ): Promise<{ items: HubCollectionItem[] }> {
    const res = await authFetch(`/api/app/collections/${collectionId}/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async deleteCollectionItem(collectionId: number, itemId: number): Promise<{ deleted: boolean }> {
    const res = await authFetch(`/api/app/collections/${collectionId}/items/${itemId}`, {
      method: 'DELETE',
    });
    return parseJson(res);
  },

  async createCategory(payload: {
    name: string;
    description: string;
    color?: string;
  }): Promise<{ category: HubCategory }> {
    const res = await authFetch('/api/app/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async deleteCategory(id: number): Promise<{ deleted: boolean }> {
    const res = await authFetch(`/api/app/admin/categories/${id}`, {
      method: 'DELETE',
    });
    return parseJson(res);
  },

  async updateSettings(settings: HubOrgSettings): Promise<{ settings: HubOrgSettings }> {
    const res = await authFetch('/api/app/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({ settings }),
    });
    return parseJson(res);
  },

  async updateRolloutMilestone(
    id: number,
    payload: { status?: string; progressPct?: number },
  ): Promise<{ milestone: HubRolloutMilestone }> {
    const res = await authFetch(`/api/app/admin/rollout/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async searchDeckAssemblyCandidates(request: string): Promise<{
    request: string;
    candidates: Array<{
      candidateId: string;
      documentId: number;
      documentTitle: string;
      fileName: string;
      sourceKind: 'pptx_slide' | 'doc_section';
      sourceIndex: number;
      totalSourceItems: number;
      title: string;
      verbatimLines: string[];
      excerpt: string;
      slideType:
        | 'title'
        | 'agenda'
        | 'context'
        | 'solution'
        | 'case_study'
        | 'commercials'
        | 'next_steps'
        | 'untagged';
      version: number;
      status: string;
      verificationStatus: string;
      governanceLabel: 'Verified' | 'Approved';
      lastVerifiedOrUpdatedAt: string;
      department: string;
      serviceLine: string;
      industry: string;
      relevanceScore: number;
      matchedTerms: string[];
      recommendedForDeck?: boolean;
      selectionReason?: string;
      visualPreview?: {
        backgroundColor?: string | null;
        accentColor?: string | null;
        textColor?: string | null;
        fontFamily?: string | null;
        shapeCount: number;
        imageCount: number;
        hasCustomTheme: boolean;
      };
    }>;
    recommendedIds: string[];
    sourceBreakdown: Array<{
      documentId: number;
      documentTitle: string;
      fileName: string;
      sourceKind: 'pptx_slide' | 'doc_section';
      deckRole:
        | 'general_pitch'
        | 'case_studies_industry'
        | 'case_studies_offering'
        | 'solution_deck'
        | 'document';
      deckRoleLabel: string;
      recommendedCount: number;
      totalMatchedCount: number;
    }>;
    gaps: Array<{
      requestedTopic: string;
      reason: string;
      excludedMatches?: Array<{
        documentId: number;
        title: string;
        exclusionReason: string;
      }>;
    }>;
    excludedSummary: {
      totalExcluded: number;
      staleCount: number;
      pendingCount: number;
      archivedOrDeprecatedCount: number;
    };
    targetSlideRange: { min: number; max: number } | null;
    hasSourceTitleSlide: boolean;
  }> {
    const res = await authFetch('/api/app/deck-assembly/search', {
      method: 'POST',
      body: JSON.stringify({ request }),
    });
    return parseJson(res);
  },

  async getDeckAssemblyCatalog(): Promise<{
    candidates: Array<{
      candidateId: string;
      documentId: number;
      documentTitle: string;
      fileName: string;
      sourceKind: 'pptx_slide' | 'doc_section';
      sourceIndex: number;
      totalSourceItems: number;
      title: string;
      verbatimLines: string[];
      excerpt: string;
      slideType:
        | 'title'
        | 'agenda'
        | 'context'
        | 'solution'
        | 'case_study'
        | 'commercials'
        | 'next_steps'
        | 'untagged';
      version: number;
      status: string;
      verificationStatus: string;
      governanceLabel: 'Verified' | 'Approved';
      lastVerifiedOrUpdatedAt: string;
      department: string;
      serviceLine: string;
      industry: string;
      relevanceScore: number;
      matchedTerms: string[];
      visualPreview?: {
        backgroundColor?: string | null;
        accentColor?: string | null;
        textColor?: string | null;
        fontFamily?: string | null;
        shapeCount: number;
        imageCount: number;
        hasCustomTheme: boolean;
      };
    }>;
    sourceDocuments: Array<{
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
    }>;
    excludedSummary: {
      totalExcluded: number;
      staleCount: number;
      pendingCount: number;
      archivedOrDeprecatedCount: number;
    };
  }> {
    const res = await authFetch('/api/app/deck-assembly/catalog');
    return parseJson(res);
  },

  async getDeckAssemblyHistory(): Promise<{
    history: Array<{
      id: number;
      assemblyId: string;
      fileName: string;
      requestText: string;
      slideCount: number;
      usedStandardTitleSlide: boolean;
      sourceDocuments: Array<{
        documentId: number;
        title: string;
        fileName: string;
        version: number;
        governanceLabel: string;
      }>;
      assembledAt: string;
      downloadable: boolean;
    }>;
  }> {
    const res = await authFetch('/api/app/deck-assembly/history');
    return parseJson(res);
  },

  async assembleDeck(payload: {
    requestText: string;
    selectedCandidates: Array<{
      candidateId: string;
      documentId: number;
      sourceKind: 'pptx_slide' | 'doc_section';
      sourceIndex: number;
    }>;
    orderMode?: 'recommended' | 'source' | 'custom';
    includeStandardTitleSlideIfMissing?: boolean;
  }): Promise<{
    assemblyId: string;
    fileName: string;
    slideCount: number;
    usedStandardTitleSlide: boolean;
    manifest: Array<{
      outputSlideNumber: number;
      title: string;
      sourceKind: 'pptx_slide' | 'doc_section' | 'standard_title_template';
      documentId: number | null;
      documentTitle: string;
      fileName: string;
      sourceSlideOrSection: string;
      version: number | null;
      governanceStatus: string;
      slideType: string;
      speakerNotesTraceability: string;
    }>;
    sourceDocuments: Array<{
      documentId: number;
      title: string;
      fileName: string;
      version: number;
      governanceLabel: string;
    }>;
    requesterName: string;
    requesterRole: string;
    assembledAt: string;
    downloadUrl: string;
  }> {
    const res = await authFetch('/api/app/deck-assembly/assemble', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async downloadAssembledDeckBlob(assemblyId: string): Promise<Blob> {
    const res = await authFetch(`/api/app/deck-assembly/download/${encodeURIComponent(assemblyId)}`);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error((errData as { error?: string }).error || `Download failed (${res.status})`);
    }
    return res.blob();
  },

  async getDeckDrafts(): Promise<{ drafts: HubDeckDraftRecord[] }> {
    const res = await authFetch('/api/app/deck-assembly/drafts');
    return parseJson(res);
  },

  async saveDeckDraft(payload: {
    name: string;
    requestText?: string;
    includeStandardTitle?: boolean;
    isTemplate?: boolean;
    isShared?: boolean;
    autoUpdateToLatest?: boolean;
    tags?: string[];
    slides: HubDeckDraftSlideRef[];
  }): Promise<{ draft: HubDeckDraftRecord }> {
    const res = await authFetch('/api/app/deck-assembly/drafts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateDeckDraft(
    draftId: string,
    payload: {
      name?: string;
      requestText?: string;
      includeStandardTitle?: boolean;
      isTemplate?: boolean;
      isShared?: boolean;
      autoUpdateToLatest?: boolean;
      slides?: HubDeckDraftSlideRef[];
    },
  ): Promise<{ draft: HubDeckDraftRecord }> {
    const res = await authFetch(`/api/app/deck-assembly/drafts/${encodeURIComponent(draftId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async deleteDeckDraft(draftId: string): Promise<{ deleted: boolean; id: string }> {
    const res = await authFetch(`/api/app/deck-assembly/drafts/${encodeURIComponent(draftId)}`, {
      method: 'DELETE',
    });
    return parseJson(res);
  },

  async getSlideBookmarks(): Promise<{ bookmarkedIds: string[] }> {
    const res = await authFetch('/api/app/deck-assembly/bookmarks');
    return parseJson(res);
  },

  async toggleSlideBookmark(
    candidateId: string,
  ): Promise<{ bookmarked: boolean; bookmarkedIds: string[] }> {
    const res = await authFetch('/api/app/deck-assembly/bookmarks/toggle', {
      method: 'POST',
      body: JSON.stringify({ candidateId }),
    });
    return parseJson(res);
  },
};
