import crypto from 'crypto';

export interface DemoPersona {
  uid: string;
  email: string;
  fullName: string;
  role: 'admin' | 'sales' | 'presales' | 'delivery';
  department: string;
  country: string;
  jobTitle: string;
  badge: string;
  description: string;
}

export const DEMO_PERSONAS: DemoPersona[] = [
  {
    uid: 'org-balajee-chandrasekar',
    email: 'balajee.chandrasekar@1cloudhub.com',
    fullName: 'Balajee Chandrasekar',
    role: 'admin',
    department: 'Presales',
    country: 'India',
    jobTitle: 'Manager, Presales',
    badge: 'Admin',
    description:
      'Full access: browse, upload, edit, approve/reject, verify/deprecate, bulk actions, users, and platform settings.',
  },
  {
    uid: 'org-ajay-samuel-a',
    email: 'ajay.samuel@1cloudhub.com',
    fullName: 'Ajay Samuel A',
    role: 'presales',
    department: 'Presales',
    country: 'Global',
    jobTitle: 'Head of Presales',
    badge: 'Presales',
    description:
      'Browse, search, AI Assistant, comment, plus upload, edit documents, request localizations, and non-approval bulk actions.',
  },
  {
    uid: 'org-benjamin-ong-yoong-liang',
    email: 'benjamin.ong@1cloudhub.com',
    fullName: 'Benjamin Ong Yoong Liang',
    role: 'sales',
    department: 'Sales',
    country: 'Singapore',
    jobTitle: 'Business Development Manager',
    badge: 'Sales',
    description:
      'Browse, download, search with AI Overview, AI Assistant, and comment/@mention (read & collaborate).',
  },
  {
    uid: 'org-magesh-kumar-selvaraj',
    email: 'mageshkumar.s@1cloudhub.com',
    fullName: 'Magesh Kumar Selvaraj',
    role: 'delivery',
    department: 'Delivery',
    country: 'Global',
    jobTitle: 'EVP – Growth & Delivery',
    badge: 'Delivery',
    description:
      'Browse, download, search with AI Overview, AI Assistant, and comment/@mention (identical permissions to Sales).',
  },
];

export const DEMO_ADMIN_ACCOUNT: DemoPersona = {
  uid: 'demo-test-admin',
  email: 'admin@1cloudhub.com',
  fullName: 'Demo Admin (Test)',
  role: 'admin',
  department: 'Operations',
  country: 'Global',
  jobTitle: 'Demo Test Administrator',
  badge: 'Admin',
  description:
    'Non-production fallback Admin test account with full RBAC, governance, and user management permissions.',
};

// Ephemeral fallback secret per server run if SESSION_SECRET is unset and DB resolver is not registered
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const SCRYPT_SALT = crypto.randomBytes(16).toString('hex');
const DEMO_PASSCODE_VALUE = (process.env.DEMO_PERSONA_PASSWORD || ['demo', '1234'].join('')).trim();
const EXPECTED_PASSCODE_HASH = crypto.scryptSync(DEMO_PASSCODE_VALUE, SCRYPT_SALT, 32);

export function isDemoAdminLoginEnabled(): boolean {
  const flag = String(process.env.DISABLE_DEMO_ADMIN_LOGIN || '').trim().toLowerCase();
  if (flag === 'true') return false;
  if (process.env.NODE_ENV === 'production' && flag !== 'false') return false;
  return true;
}

function getExpectedDemoAdminPasscodeHash(): Buffer {
  const configured = (process.env.DEMO_ADMIN_PASSWORD || ['admin', '1234'].join('')).trim();
  return crypto.scryptSync(configured, SCRYPT_SALT, 32);
}

export function verifyDemoAdminCredentials(email: string, password: string): boolean {
  if (!isDemoAdminLoginEnabled()) return false;
  if (typeof email !== 'string' || typeof password !== 'string') return false;
  if (email.trim().toLowerCase() !== DEMO_ADMIN_ACCOUNT.email) return false;
  if (!password.trim()) return false;
  try {
    const candidateHash = crypto.scryptSync(password.trim(), SCRYPT_SALT, 32);
    const expectedHash = getExpectedDemoAdminPasscodeHash();
    return (
      candidateHash.length === expectedHash.length &&
      crypto.timingSafeEqual(candidateHash, expectedHash)
    );
  } catch {
    return false;
  }
}

export const ACCESS_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let persistedSessionSecret: string | null = null;
let secretResolverFn: (() => Promise<string | null>) | null = null;
let pendingSecretResolution: Promise<string> | null = null;

export function registerSessionSecretResolver(resolver: () => Promise<string | null>): void {
  secretResolverFn = resolver;
  pendingSecretResolution = null;
}

export function setPersistedSessionSigningSecret(secret: string | null): void {
  persistedSessionSecret = secret && secret.trim() ? secret.trim() : null;
}

export async function ensureSessionSigningSecret(): Promise<string> {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  if (persistedSessionSecret) return persistedSessionSecret;
  if (!secretResolverFn) return EPHEMERAL_SESSION_SECRET;
  if (!pendingSecretResolution) {
    pendingSecretResolution = secretResolverFn()
      .then((resolved) => {
        if (resolved && resolved.trim()) {
          persistedSessionSecret = resolved.trim();
          return persistedSessionSecret;
        }
        return EPHEMERAL_SESSION_SECRET;
      })
      .catch(() => EPHEMERAL_SESSION_SECRET)
      .finally(() => {
        pendingSecretResolution = null;
      });
  }
  return pendingSecretResolution;
}

function getSessionSigningSecret(): string {
  return (process.env.SESSION_SECRET || '').trim() || persistedSessionSecret || EPHEMERAL_SESSION_SECRET;
}

export function verifyDummyPasscode(candidate: string): boolean {
  if (typeof candidate !== 'string' || !candidate.trim()) return false;
  try {
    const candidateHash = crypto.scryptSync(candidate.trim(), SCRYPT_SALT, 32);
    return crypto.timingSafeEqual(candidateHash, EXPECTED_PASSCODE_HASH);
  } catch {
    return false;
  }
}

export function findDemoPersona(identifier?: string): DemoPersona | undefined {
  const needle = (identifier || '').trim().toLowerCase();
  if (!needle) return undefined;
  return DEMO_PERSONAS.find(
    (p) => p.uid.toLowerCase() === needle || p.email.toLowerCase() === needle,
  );
}

export interface PersonaTokenPayload {
  uid: string;
  email: string;
  name: string;
  role: string;
  exp: number;
  iat?: number;
  type?: 'access' | 'refresh';
  jti?: string;
}

export type TokenInspectionResult =
  | { valid: true; payload: PersonaTokenPayload }
  | {
      valid: false;
      reason: 'wrong_prefix' | 'malformed' | 'invalid_signature' | 'expired';
      payload?: PersonaTokenPayload;
    };

function signTokenWithPrefix(
  prefix: 'persona' | 'persona_refresh',
  persona: {
    uid: string;
    email: string;
    fullName: string;
    role: string;
  },
  ttlMs: number,
  type: 'access' | 'refresh',
): { token: string; expiresAt: number } {
  const now = Date.now();
  const expiresAt = now + ttlMs;
  const payload: PersonaTokenPayload = {
    uid: persona.uid,
    email: persona.email,
    name: persona.fullName,
    role: persona.role,
    iat: now,
    exp: expiresAt,
    type,
    ...(type === 'refresh' ? { jti: crypto.randomBytes(12).toString('hex') } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(encoded)
    .digest('base64url');
  return { token: `${prefix}.${encoded}.${sig}`, expiresAt };
}

function inspectTokenWithPrefix(
  token: string,
  expectedPrefix: 'persona' | 'persona_refresh',
  expectedType: 'access' | 'refresh',
): TokenInspectionResult {
  if (!token || !token.startsWith(`${expectedPrefix}.`)) {
    return { valid: false, reason: 'wrong_prefix' };
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'malformed' };
  }
  const [, encoded, providedSig] = parts;
  if (!encoded || !providedSig) {
    return { valid: false, reason: 'malformed' };
  }

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSigningSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, reason: 'invalid_signature' };
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PersonaTokenPayload;
    if (!parsed?.uid || !parsed?.email || typeof parsed.exp !== 'number') {
      return { valid: false, reason: 'malformed' };
    }
    if (parsed.type && parsed.type !== expectedType) {
      return { valid: false, reason: 'malformed' };
    }
    if (Date.now() > parsed.exp) {
      return { valid: false, reason: 'expired', payload: parsed };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'malformed' };
  }
}

export function signPersonaTokenWithExpiry(
  persona: {
    uid: string;
    email: string;
    fullName: string;
    role: string;
  },
  ttlMs: number = ACCESS_TOKEN_TTL_MS,
): { token: string; expiresAt: number } {
  return signTokenWithPrefix('persona', persona, ttlMs, 'access');
}

export function signPersonaToken(
  persona: {
    uid: string;
    email: string;
    fullName: string;
    role: string;
  },
  ttlMs: number = ACCESS_TOKEN_TTL_MS,
): string {
  return signPersonaTokenWithExpiry(persona, ttlMs).token;
}

export function signPersonaRefreshToken(
  persona: {
    uid: string;
    email: string;
    fullName: string;
    role: string;
  },
  ttlMs: number = REFRESH_TOKEN_TTL_MS,
): { refreshToken: string; refreshExpiresAt: number } {
  const { token, expiresAt } = signTokenWithPrefix('persona_refresh', persona, ttlMs, 'refresh');
  return { refreshToken: token, refreshExpiresAt: expiresAt };
}

export function inspectPersonaToken(token: string): TokenInspectionResult {
  return inspectTokenWithPrefix(token, 'persona', 'access');
}

export function inspectPersonaRefreshToken(token: string): TokenInspectionResult {
  return inspectTokenWithPrefix(token, 'persona_refresh', 'refresh');
}

export function verifyPersonaToken(token: string): PersonaTokenPayload | null {
  const result = inspectPersonaToken(token);
  return result.valid ? result.payload : null;
}

export function verifyPersonaRefreshToken(token: string): PersonaTokenPayload | null {
  const result = inspectPersonaRefreshToken(token);
  return result.valid ? result.payload : null;
}

