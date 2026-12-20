import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { ensureSessionSigningSecret, inspectPersonaToken } from '../lib/personaAuth.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { normalizeUserStatus } from '../db/repository.ts';
import { isPendingRole } from '../utils/rbac.ts';

export interface AuthUserPayload {
  uid: string;
  email?: string;
  name?: string;
  role?: string;
}

export interface AuthRequest extends Request {
  user?: AuthUserPayload | DecodedIdToken;
}

export class TokenAuthError extends Error {
  readonly code: 'TOKEN_MISSING' | 'TOKEN_EXPIRED' | 'TOKEN_INVALID';
  constructor(code: 'TOKEN_MISSING' | 'TOKEN_EXPIRED' | 'TOKEN_INVALID', message: string) {
    super(message);
    this.name = 'TokenAuthError';
    this.code = code;
  }
}

function hasFirebaseIdTokenHeader(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return false;
  }
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      alg?: unknown;
      kid?: unknown;
    };
    return (
      typeof header.kid === 'string' &&
      header.kid.trim().length > 0 &&
      header.alg === 'RS256'
    );
  } catch {
    return false;
  }
}

export async function verifyBearerToken(token: string): Promise<AuthUserPayload | DecodedIdToken> {
  await ensureSessionSigningSecret();
  if (token.startsWith('persona.')) {
    const inspected = inspectPersonaToken(token);
    if (inspected.valid) {
      return {
        uid: inspected.payload.uid,
        email: inspected.payload.email,
        name: inspected.payload.name,
        role: inspected.payload.role,
      };
    }
    if (inspected.reason === 'expired') {
      throw new TokenAuthError('TOKEN_EXPIRED', 'Your session expired, please sign in again.');
    }
    throw new TokenAuthError('TOKEN_INVALID', 'Your session expired, please sign in again.');
  }
  if (!hasFirebaseIdTokenHeader(token)) {
    throw new TokenAuthError('TOKEN_INVALID', 'Your session expired, please sign in again.');
  }
  return adminAuth.verifyIdToken(token);
}

async function authenticateBearer(
  req: AuthRequest,
  res: Response,
): Promise<AuthUserPayload | DecodedIdToken | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Your session expired, please sign in again.',
      code: 'TOKEN_MISSING',
    });
    return null;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      error: 'Your session expired, please sign in again.',
      code: 'TOKEN_MISSING',
    });
    return null;
  }

  try {
    return await verifyBearerToken(token);
  } catch (error) {
    if (error instanceof TokenAuthError) {
      res.status(401).json({ error: error.message, code: error.code });
      return null;
    }
    const firebaseCode =
      typeof (error as { code?: unknown })?.code === 'string'
        ? (error as { code: string }).code
        : '';
    if (firebaseCode === 'auth/id-token-expired' || firebaseCode === 'auth/id-token-revoked') {
      res.status(401).json({
        error: 'Your session expired, please sign in again.',
        code: 'TOKEN_EXPIRED',
      });
      return null;
    }
    if (firebaseCode.startsWith('auth/')) {
      res.status(401).json({
        error: 'Your session expired, please sign in again.',
        code: 'TOKEN_INVALID',
      });
      return null;
    }
    console.error('Error verifying session token:', error);
    res.status(401).json({
      error: 'Your session expired, please sign in again.',
      code: 'TOKEN_INVALID',
    });
    return null;
  }
}

/**
 * Verifies bearer token AND checks that the user has not been deactivated or deleted,
 * while still allowing `pending` users to poll their onboarding approval status.
 */
export const requireAuthenticatedIdentity = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const verified = await authenticateBearer(req, res);
  if (!verified) return;

  try {
    const [dbUser] = await db
      .select({ id: users.id, status: users.status, role: users.role })
      .from(users)
      .where(eq(users.uid, verified.uid))
      .limit(1);

    if (!dbUser) {
      res.status(401).json({
        error: 'Your account is no longer active. Please contact an administrator.',
        code: 'ACCOUNT_REMOVED',
      });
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

    req.user = verified;
    next();
  } catch (error) {
    console.error('Account status check failed:', error);
    res.status(500).json({ error: 'Unable to verify account status.' });
  }
};

/**
 * Full workspace API guard: enforces valid token + active account + assigned role
 * on EVERY request so deactivating or removing a user takes effect immediately.
 */
export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const verified = await authenticateBearer(req, res);
  if (!verified) return;

  try {
    const [dbUser] = await db
      .select({ id: users.id, status: users.status, role: users.role })
      .from(users)
      .where(eq(users.uid, verified.uid))
      .limit(1);

    if (!dbUser) {
      res.status(401).json({
        error: 'Your account is no longer active. Please contact an administrator.',
        code: 'ACCOUNT_REMOVED',
      });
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

    if (status === 'pending' || status === 'invited' || isPendingRole(dbUser.role)) {
      res.status(403).json({
        error: 'Your account is awaiting admin approval and role assignment.',
        code: 'ACCOUNT_PENDING',
      });
      return;
    }

    req.user = verified;
    next();
  } catch (error) {
    console.error('Workspace auth check failed:', error);
    res.status(500).json({ error: 'Unable to verify account status.' });
  }
};
