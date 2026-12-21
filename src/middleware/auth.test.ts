import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureSessionSigningSecret,
  registerSessionSecretResolver,
  signPersonaTokenWithExpiry,
} from '../lib/personaAuth.ts';
import { TokenAuthError, verifyBearerToken } from './auth.ts';

registerSessionSecretResolver(async () => 'test-auth-middleware-secret');

test('verifyBearerToken accepts a valid persona token', async () => {
  await ensureSessionSigningSecret();
  const issued = signPersonaTokenWithExpiry({
    uid: 'org-balajee-chandrasekar',
    email: 'balajee.chandrasekar@1cloudhub.com',
    fullName: 'Balajee Chandrasekar',
    role: 'admin',
  });

  const payload = await verifyBearerToken(issued.token);
  assert.equal(payload.uid, 'org-balajee-chandrasekar');
  assert.equal(payload.name, 'Balajee Chandrasekar');
  assert.equal(payload.role, 'admin');
});

test('verifyBearerToken rejects HS256 JWTs missing a Firebase kid header with TOKEN_INVALID', async () => {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ uid: 'org-balajee-chandrasekar', role: 'admin' })).toString('base64url');
  const forged = `${header}.${body}.bad-signature`;

  await assert.rejects(
    () => verifyBearerToken(forged),
    (err: unknown) =>
      err instanceof TokenAuthError &&
      err.code === 'TOKEN_INVALID',
  );
});

test('verifyBearerToken rejects RS256 JWTs missing a kid claim with TOKEN_INVALID', async () => {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ sub: 'user-123' })).toString('base64url');
  const noKid = `${header}.${body}.sig`;

  await assert.rejects(
    () => verifyBearerToken(noKid),
    (err: unknown) =>
      err instanceof TokenAuthError &&
      err.code === 'TOKEN_INVALID',
  );
});

test('verifyBearerToken rejects malformed tokens and null JSON headers cleanly', async () => {
  const nullHeader = `${Buffer.from('null').toString('base64url')}.e30.c2ln`;

  for (const candidate of ['invalid-token', 'a.b', nullHeader, 'persona.tampered.sig']) {
    await assert.rejects(
      () => verifyBearerToken(candidate),
      (err: unknown) =>
        err instanceof TokenAuthError &&
        err.code === 'TOKEN_INVALID',
    );
  }
});
