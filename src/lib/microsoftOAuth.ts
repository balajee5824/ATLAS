import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;

export const OAUTH_STATE_COOKIE_NAME = 'oauth_state_nonce';
export const MICROSOFT_CALLBACK_PATH = '/auth/callback';
export const MICROSOFT_SCOPES = 'openid profile email User.Read';

export interface PendingOAuthState {
  nonceHash: string;
  codeVerifier: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __1chMsOAuthStates?: Map<string, PendingOAuthState>;
};

const pendingStates = (globalStore.__1chMsOAuthStates ??= new Map());

export function getAppUrl(): string {
  const raw = (process.env['APP_URL'] || 'http://localhost:3000').trim();
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function getMicrosoftRedirectUri(): string {
  return `${getAppUrl()}${MICROSOFT_CALLBACK_PATH}`;
}

export function getMicrosoftOAuthConfig(): {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  configured: boolean;
  missingVars: string[];
  redirectUri: string;
} {
  const tenantId = (process.env['MS_GRAPH_TENANT_ID'] || 'common').trim() || 'common';
  const clientId = (process.env['MS_GRAPH_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['MS_GRAPH_CLIENT_SECRET'] || '').trim();
  const missingVars: string[] = [];
  if (!clientId) missingVars.push('MS_GRAPH_CLIENT_ID');
  if (!clientSecret) missingVars.push('MS_GRAPH_CLIENT_SECRET');
  return {
    tenantId,
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
    missingVars,
    redirectUri: getMicrosoftRedirectUri(),
  };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function sha256Base64Url(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('base64url');
}

export function createMicrosoftOAuthState(): {
  state: string;
  nonce: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = sha256Base64Url(codeVerifier);

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, nonce, codeChallenge };
}

/**
 * Validates and consumes a single-use CSRF state + browser-bound nonce cookie in constant time.
 * Returns the PKCE codeVerifier if valid, or null otherwise.
 */
export function consumeMicrosoftOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { codeVerifier: string } | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return null;
  }

  return { codeVerifier: entry.codeVerifier };
}

export function buildMicrosoftAuthorizeUrl(params: {
  tenantId: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const safeTenant = encodeURIComponent(params.tenantId || 'common');
  const query = new URLSearchParams({
    client_id: params.clientId,
    response_type: 'code',
    redirect_uri: params.redirectUri,
    response_mode: 'query',
    scope: MICROSOFT_SCOPES,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `https://login.microsoftonline.com/${safeTenant}/oauth2/v2.0/authorize?${query.toString()}`;
}

export function getMicrosoftTokenEndpoint(tenantId: string): string {
  const safeTenant = encodeURIComponent(tenantId || 'common');
  return `https://login.microsoftonline.com/${safeTenant}/oauth2/v2.0/token`;
}

export interface MicrosoftUserProfile {
  microsoftId: string;
  email: string;
  fullName: string;
  department?: string;
  jobTitle?: string;
  officeLocation?: string;
}

/**
 * Extracts verified identity claims from an OIDC id_token JWT payload
 * (used only after direct HTTPS token exchange with login.microsoftonline.com).
 */
export function decodeIdTokenClaims(idToken?: string): Record<string, unknown> | null {
  if (!idToken || typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function extractMicrosoftProfile(
  graphMe: Record<string, unknown> | null,
  idTokenClaims: Record<string, unknown> | null,
): MicrosoftUserProfile | null {
  const rawEmail =
    (typeof graphMe?.mail === 'string' && graphMe.mail.trim()) ||
    (typeof graphMe?.userPrincipalName === 'string' && graphMe.userPrincipalName.trim()) ||
    (typeof idTokenClaims?.email === 'string' && idTokenClaims.email.trim()) ||
    (typeof idTokenClaims?.preferred_username === 'string' &&
      idTokenClaims.preferred_username.trim()) ||
    '';

  const email = rawEmail.toLowerCase();
  if (!email || !email.includes('@')) return null;

  const rawId =
    (typeof graphMe?.id === 'string' && graphMe.id.trim()) ||
    (typeof idTokenClaims?.oid === 'string' && idTokenClaims.oid.trim()) ||
    (typeof idTokenClaims?.sub === 'string' && idTokenClaims.sub.trim()) ||
    sha256Hex(email).slice(0, 24);

  const rawName =
    (typeof graphMe?.displayName === 'string' && graphMe.displayName.trim()) ||
    (typeof idTokenClaims?.name === 'string' && idTokenClaims.name.trim()) ||
    email.split('@')[0];

  return {
    microsoftId: rawId,
    email,
    fullName: rawName,
    department: typeof graphMe?.department === 'string' ? graphMe.department.trim() || undefined : undefined,
    jobTitle: typeof graphMe?.jobTitle === 'string' ? graphMe.jobTitle.trim() || undefined : undefined,
    officeLocation:
      typeof graphMe?.officeLocation === 'string'
        ? graphMe.officeLocation.trim() || undefined
        : undefined,
  };
}

/**
 * Renders the minimal popup callback HTML that posts same-origin completion
 * back to the opener iframe and closes the popup (no tokens or secrets in payload).
 */
export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Microsoft authentication failed.' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeText = success
    ? 'Authentication successful. Returning to 1CH ATLAS...'
    : 'Authentication could not be completed. You may close this window and try again.';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>1CH ATLAS — Microsoft Sign-In</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #F8F9FA; color: #0F172A; }
      .card { background: #fff; border: 1px solid #E2E8F0; border-radius: 16px; padding: 24px 28px; max-width: 380px; text-align: center; box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08); }
      h1 { font-size: 16px; margin: 0 0 8px; }
      p { font-size: 13px; color: #475569; margin: 0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>1CH ATLAS</h1>
      <p>${safeText}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
            window.close();
            return;
          }
        } catch (e) {}
        if (msg.type === 'OAUTH_AUTH_SUCCESS') {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}
