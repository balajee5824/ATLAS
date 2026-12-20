import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SessionExpiredError,
  authFetch,
  clearPersonaSessionToken,
  ensureFreshAuthToken,
  isSessionExpiredError,
  logOut,
  onSessionExpired,
  refreshPersonaSession,
  setPersonaSession,
} from './firebase.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearPersonaSessionToken();
});

describe('client authFetch silent refresh and session-expiry handling', () => {
  it('deduplicates concurrent 401 responses into a single refresh and retries seamlessly', async () => {
    let refreshCalls = 0;
    let govCalls = 0;

    setPersonaSession({
      token: 'persona.old.sig',
      refreshToken: 'persona_refresh.valid.sig',
      expiresAt: Date.now() + 60 * 60 * 1000,
    });

    let expiredEvents = 0;
    const unsubscribe = onSessionExpired(() => {
      expiredEvents += 1;
    });

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/refresh') {
        refreshCalls += 1;
        return new Response(
          JSON.stringify({
            token: 'persona.new.sig',
            refreshToken: 'persona_refresh.rotated.sig',
            expiresAt: Date.now() + 60 * 60 * 1000,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/app/documents/')) {
        govCalls += 1;
        const headers = new Headers(init?.headers);
        const auth = headers.get('Authorization');
        if (auth === 'Bearer persona.old.sig') {
          return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 });
        }
        if (auth === 'Bearer persona.new.sig') {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    try {
      const results = await Promise.all([
        authFetch('/api/app/documents/1/governance', { method: 'POST', body: '{}' }),
        authFetch('/api/app/documents/2/governance', { method: 'POST', body: '{}' }),
        authFetch('/api/app/documents/3/governance', { method: 'POST', body: '{}' }),
      ]);
      assert.equal(results.every((r) => r.status === 200), true);
      assert.equal(refreshCalls, 1);
      assert.equal(govCalls, 6);
      assert.equal(expiredEvents, 0);
    } finally {
      unsubscribe();
    }
  });

  it('proactively refreshes tokens nearing expiration before calling protected routes', async () => {
    let refreshCalls = 0;
    let seenAuthHeader = '';

    setPersonaSession({
      token: 'persona.expiring_soon.sig',
      refreshToken: 'persona_refresh.valid.sig',
      expiresAt: Date.now() + 15_000, // within 60s proactive window
    });

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/refresh') {
        refreshCalls += 1;
        return new Response(
          JSON.stringify({
            token: 'persona.proactive.sig',
            refreshToken: 'persona_refresh.next.sig',
            expiresAt: Date.now() + 60 * 60 * 1000,
          }),
          { status: 200 },
        );
      }
      const headers = new Headers(init?.headers);
      seenAuthHeader = headers.get('Authorization') || '';
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const res = await authFetch('/api/app/governance');
    assert.equal(res.status, 200);
    assert.equal(refreshCalls, 1);
    assert.equal(seenAuthHeader, 'Bearer persona.proactive.sig');
  });

  it('emits SessionExpiredError and notifies listeners when refresh fails with 401', async () => {
    setPersonaSession({
      token: 'persona.stale.sig',
      refreshToken: 'persona_refresh.expired.sig',
      expiresAt: Date.now() + 60 * 60 * 1000,
    });

    let expiredEvents = 0;
    const unsubscribe = onSessionExpired(() => {
      expiredEvents += 1;
    });

    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({ error: 'Your session expired, please sign in again.' }),
        { status: 401 },
      );
    }) as typeof fetch;

    try {
      await assert.rejects(
        () => authFetch('/api/app/documents/1/governance', { method: 'POST', body: '{}' }),
        (err: unknown) =>
          err instanceof SessionExpiredError &&
          isSessionExpiredError(err) &&
          err.message === 'Your session expired, please sign in again.',
      );
      assert.equal(expiredEvents, 1);
    } finally {
      unsubscribe();
    }
  });

  it('does not resurrect a logged-out session when an in-flight refresh finishes after logout', async () => {
    let resolveRefresh!: (res: Response) => void;
    let refreshCalls = 0;

    setPersonaSession({
      token: 'persona.userA.sig',
      refreshToken: 'persona_refresh.userA.sig',
      expiresAt: Date.now() + 60 * 60 * 1000,
    });

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/refresh') {
        refreshCalls += 1;
        return new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      if (url === '/api/auth/logout') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const pendingRefresh = refreshPersonaSession('persona.userA.sig');
    await logOut();

    resolveRefresh(
      new Response(
        JSON.stringify({
          token: 'persona.userA_resurrected.sig',
          refreshToken: 'persona_refresh.userA_resurrected.sig',
          expiresAt: Date.now() + 60 * 60 * 1000,
        }),
        { status: 200 },
      ),
    );

    const refreshResult = await pendingRefresh;
    assert.equal(refreshResult, null);
    assert.equal(await ensureFreshAuthToken(), null);
    assert.equal(refreshCalls, 1);
  });

  it('does not clear a newly signed-in user session when a stale 401 arrives from a previous session', async () => {
    let releaseOldRequest!: (res: Response) => void;
    let markRequestStarted!: () => void;
    const requestStarted = new Promise<void>((resolve) => {
      markRequestStarted = resolve;
    });
    let expiredEvents = 0;
    const unsubscribe = onSessionExpired(() => {
      expiredEvents += 1;
    });

    setPersonaSession({
      token: 'persona.userA.sig',
      refreshToken: 'persona_refresh.userA.sig',
      expiresAt: Date.now() + 60 * 60 * 1000,
    });

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      if (url === '/api/documents/112/raw-file' && headers.get('Authorization') === 'Bearer persona.userA.sig') {
        return new Promise<Response>((resolve) => {
          releaseOldRequest = resolve;
          markRequestStarted();
        });
      }
      if (url === '/api/documents/112/raw-file' && headers.get('Authorization') === 'Bearer persona.userB.sig') {
        return new Response('fresh-bytes', { status: 200 });
      }
      return new Response('{}', { status: 401 });
    }) as typeof fetch;

    try {
      const staleReq = authFetch('/api/documents/112/raw-file');
      await requestStarted;

      // User logs out and immediately signs in as a new user while old request is in flight
      setPersonaSession({
        token: 'persona.userB.sig',
        refreshToken: 'persona_refresh.userB.sig',
        expiresAt: Date.now() + 60 * 60 * 1000,
      });

      releaseOldRequest(new Response(JSON.stringify({ error: 'Expired' }), { status: 401 }));
      await assert.rejects(() => staleReq, (err: unknown) => err instanceof SessionExpiredError);

      // New user's session must remain intact and succeed
      assert.equal(expiredEvents, 0);
      const freshRes = await authFetch('/api/documents/112/raw-file');
      assert.equal(freshRes.status, 200);
      assert.equal(await ensureFreshAuthToken(), 'persona.userB.sig');
    } finally {
      unsubscribe();
    }
  });
});
