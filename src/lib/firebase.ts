// Client auth session helper backed by in-memory Persona Bearer token (never persisted to localStorage)
let inMemoryPersonaToken: string | null = null;
let inMemoryRefreshToken: string | null = null;
let inMemoryTokenExpiresAt: number | null = null;
let sessionEpoch = 0;
let explicitlyLoggedOut = false;

let authInitPromise: Promise<unknown> | null = null;
let inFlightRefreshPromise: Promise<{ token: string; user?: unknown } | null> | null = null;
let inFlightRefreshEpoch = -1;

const sessionExpiredListeners = new Set<() => void>();

export function getSessionEpoch(): number {
  return sessionEpoch;
}

export class SessionExpiredError extends Error {
  readonly isSessionExpired = true;
  constructor(message = 'Your session expired, please sign in again.') {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

export function isSessionExpiredError(err: unknown): err is SessionExpiredError {
  return (
    err instanceof SessionExpiredError ||
    Boolean(
      err &&
        typeof err === 'object' &&
        'isSessionExpired' in err &&
        (err as { isSessionExpired?: unknown }).isSessionExpired === true,
    )
  );
}

export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

export function notifySessionExpired(): void {
  for (const listener of sessionExpiredListeners) {
    try {
      listener();
    } catch {
      // ignore listener failures
    }
  }
}

function decodeTokenExpiryMs(token: string): number | null {
  if (!token || !token.startsWith('persona.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const jsonStr =
      typeof atob === 'function'
        ? atob(normalized + pad)
        : Buffer.from(parts[1], 'base64url').toString('utf8');
    const parsed = JSON.parse(jsonStr) as { exp?: unknown };
    return typeof parsed.exp === 'number' ? parsed.exp : null;
  } catch {
    return null;
  }
}

function commitSessionTokens(session: {
  token: string | null;
  refreshToken?: string | null;
  expiresAt?: number | null;
}): void {
  const cleanToken = session.token ? session.token.trim() : null;
  inMemoryPersonaToken = cleanToken || null;
  if (session.refreshToken !== undefined) {
    inMemoryRefreshToken = session.refreshToken ? session.refreshToken.trim() : null;
  }
  if (!cleanToken) {
    inMemoryTokenExpiresAt = null;
  } else if (typeof session.expiresAt === 'number') {
    inMemoryTokenExpiresAt = session.expiresAt;
  } else {
    inMemoryTokenExpiresAt = decodeTokenExpiryMs(cleanToken);
  }
}

export function setPersonaSession(session: {
  token: string | null;
  refreshToken?: string | null;
  expiresAt?: number | null;
}): void {
  const cleanToken = session.token ? session.token.trim() : null;
  sessionEpoch += 1;
  authInitPromise = null;
  inFlightRefreshPromise = null;
  inFlightRefreshEpoch = -1;
  explicitlyLoggedOut = !cleanToken;
  commitSessionTokens(session);
}

export function setPersonaSessionToken(token: string | null): void {
  setPersonaSession({ token });
}

function clearSessionTokensOnly(): void {
  inMemoryPersonaToken = null;
  inMemoryRefreshToken = null;
  inMemoryTokenExpiresAt = null;
}

export function clearPersonaSessionToken(): void {
  sessionEpoch += 1;
  authInitPromise = null;
  inFlightRefreshPromise = null;
  inFlightRefreshEpoch = -1;
  clearSessionTokensOnly();
}

async function performRefreshRequest(
  expectedEpoch: number,
): Promise<{ token: string; user?: unknown } | null> {
  if (explicitlyLoggedOut || expectedEpoch !== sessionEpoch) {
    return null;
  }
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': '1CH-Atlas',
    };
    const tokenSnapshot = inMemoryPersonaToken;
    const refreshSnapshot = inMemoryRefreshToken;
    if (tokenSnapshot) {
      headers.Authorization = `Bearer ${tokenSnapshot}`;
    }
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        refreshToken: refreshSnapshot || undefined,
      }),
    });
    if (expectedEpoch !== sessionEpoch || explicitlyLoggedOut) {
      return null;
    }
    if (!res.ok) {
      if (res.status === 401) {
        clearSessionTokensOnly();
      }
      return null;
    }
    const data = (await res.json()) as {
      token?: string;
      refreshToken?: string;
      expiresAt?: number;
      user?: unknown;
    };
    if (expectedEpoch !== sessionEpoch || explicitlyLoggedOut) {
      return null;
    }
    if (!data?.token) return null;
    commitSessionTokens({
      token: data.token,
      refreshToken: data.refreshToken ?? refreshSnapshot,
      expiresAt: data.expiresAt ?? null,
    });
    return { token: data.token, user: data.user };
  } catch {
    return null;
  }
}

export async function refreshPersonaSession(
  failedToken?: string | null,
): Promise<string | null> {
  if (explicitlyLoggedOut) {
    return null;
  }
  if (failedToken && inMemoryPersonaToken && inMemoryPersonaToken !== failedToken) {
    return inMemoryPersonaToken;
  }
  const currentEpoch = sessionEpoch;
  if (!inFlightRefreshPromise || inFlightRefreshEpoch !== currentEpoch) {
    inFlightRefreshEpoch = currentEpoch;
    const promise = performRefreshRequest(currentEpoch).finally(() => {
      if (inFlightRefreshPromise === promise) {
        inFlightRefreshPromise = null;
        inFlightRefreshEpoch = -1;
      }
    });
    inFlightRefreshPromise = promise;
  }
  const result = await inFlightRefreshPromise;
  if (currentEpoch !== sessionEpoch || explicitlyLoggedOut) {
    return null;
  }
  return result?.token ?? null;
}

export function restoreSessionOnBoot<TUser = unknown>(options?: {
  force?: boolean;
}): Promise<{
  token: string;
  user: TUser;
} | null> {
  const force = Boolean(options?.force);
  if (force) {
    // Explicit force restore (e.g. completing OAuth popup sign-in) starts a fresh session check
    explicitlyLoggedOut = false;
  } else if (explicitlyLoggedOut || inMemoryPersonaToken) {
    return Promise.resolve(null);
  }
  if (!authInitPromise || force) {
    const startEpoch = force ? ++sessionEpoch : sessionEpoch;
    const reqPromise = (async () => {
      try {
        const res = await fetch('/api/auth/session', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          authenticated?: boolean;
          token?: string;
          refreshToken?: string;
          expiresAt?: number;
          user?: TUser;
        };
        if (startEpoch !== sessionEpoch || explicitlyLoggedOut) {
          return null;
        }
        if (!data?.authenticated || !data.token || !data.user) {
          return null;
        }
        commitSessionTokens({
          token: data.token,
          refreshToken: data.refreshToken ?? null,
          expiresAt: data.expiresAt ?? null,
        });
        return { token: data.token, user: data.user };
      } catch {
        return null;
      }
    })().finally(() => {
      if (authInitPromise === reqPromise) {
        authInitPromise = null;
      }
    });
    authInitPromise = reqPromise;
  }
  return authInitPromise as Promise<{ token: string; user: TUser } | null>;
}

export function syncSessionFromCookie<TUser = unknown>(): Promise<{
  token: string;
  user: TUser;
} | null> {
  return restoreSessionOnBoot<TUser>({ force: true });
}

export async function ensureFreshAuthToken(): Promise<string | null> {
  if (authInitPromise) {
    await authInitPromise.catch(() => null);
  }
  if (explicitlyLoggedOut) {
    return null;
  }
  if (!inMemoryPersonaToken) {
    return refreshPersonaSession();
  }
  if (inMemoryTokenExpiresAt !== null && Date.now() >= inMemoryTokenExpiresAt - 60_000) {
    const startEpoch = sessionEpoch;
    const refreshed = await refreshPersonaSession();
    if (refreshed) return refreshed;
    if (startEpoch !== sessionEpoch || explicitlyLoggedOut) {
      return null;
    }
    if (Date.now() < inMemoryTokenExpiresAt && inMemoryPersonaToken) {
      return inMemoryPersonaToken;
    }
    clearPersonaSessionToken();
    return null;
  }
  return inMemoryPersonaToken;
}

export async function getAuthToken(): Promise<string | null> {
  return ensureFreshAuthToken();
}

export const logOut = async (): Promise<void> => {
  explicitlyLoggedOut = true;
  clearPersonaSessionToken();
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'X-Requested-With': '1CH-Atlas' },
  }).catch(() => null);
};

function createCombinedSignal(externalSignal?: AbortSignal | null): {
  signal: AbortSignal;
  cleanup: () => void;
  wasTimeout: () => boolean;
} {
  const timeoutCtrl = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    timeoutCtrl.abort();
  }, 90000);

  if (!externalSignal) {
    return {
      signal: timeoutCtrl.signal,
      cleanup: () => clearTimeout(timeoutId),
      wasTimeout: () => timedOut,
    };
  }

  const combined = new AbortController();
  const onExternalAbort = () => combined.abort();
  const onTimeoutAbort = () => combined.abort();

  if (externalSignal.aborted || timeoutCtrl.signal.aborted) {
    combined.abort();
  } else {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    timeoutCtrl.signal.addEventListener('abort', onTimeoutAbort, { once: true });
  }

  return {
    signal: combined.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      externalSignal.removeEventListener('abort', onExternalAbort);
      timeoutCtrl.signal.removeEventListener('abort', onTimeoutAbort);
    },
    wasTimeout: () => timedOut && !externalSignal.aborted,
  };
}

async function fetchWithBearer(
  input: string,
  init: RequestInit,
  token: string,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const { signal, cleanup, wasTimeout } = createCombinedSignal(init.signal);
  try {
    const res = await fetch(input, {
      ...init,
      credentials: init.credentials ?? 'same-origin',
      headers,
      signal,
    });
    cleanup();
    return res;
  } catch (err) {
    cleanup();
    if ((err as Error).name === 'AbortError' && wasTimeout()) {
      throw new Error('Request timed out after 90 seconds. Please try again.');
    }
    throw err;
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await ensureFreshAuthToken();
  if (!token) {
    notifySessionExpired();
    throw new SessionExpiredError();
  }
  const startEpoch = sessionEpoch;

  let res = await fetchWithBearer(input, init, token);
  if (res.status === 401) {
    if (sessionEpoch !== startEpoch) {
      throw new SessionExpiredError();
    }
    const refreshed = await refreshPersonaSession(token);
    if (refreshed && sessionEpoch === startEpoch) {
      res = await fetchWithBearer(input, init, refreshed);
    }
    if (sessionEpoch !== startEpoch) {
      throw new SessionExpiredError();
    }
    if (res.status === 401 || !refreshed) {
      clearPersonaSessionToken();
      notifySessionExpired();
      throw new SessionExpiredError();
    }
  }

  return res;
}


