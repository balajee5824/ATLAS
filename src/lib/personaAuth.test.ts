import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_ADMIN_ACCOUNT,
  ensureSessionSigningSecret,
  inspectPersonaRefreshToken,
  inspectPersonaToken,
  isDemoAdminLoginEnabled,
  registerSessionSecretResolver,
  setPersistedSessionSigningSecret,
  signPersonaRefreshToken,
  signPersonaTokenWithExpiry,
  verifyDemoAdminCredentials,
} from './personaAuth.ts';

describe('personaAuth token signing, rotation, and persistent secret verification', () => {
  const persona = {
    uid: 'org-balajee-chandrasekar',
    email: 'balajee.chandrasekar@1cloudhub.com',
    fullName: 'Balajee Chandrasekar',
    role: 'admin',
  };

  it('verifies tokens signed before a simulated server restart using persisted secret resolver', async () => {
    const dbBackedSecret = 'persisted-db-secret-0123456789abcdef';
    registerSessionSecretResolver(async () => dbBackedSecret);
    await ensureSessionSigningSecret();

    const { token } = signPersonaTokenWithExpiry(persona, 60_000);
    assert.equal(inspectPersonaToken(token).valid, true);

    // Simulate a server process restart clearing in-memory cached secret
    setPersistedSessionSigningSecret(null);
    await ensureSessionSigningSecret();

    const afterRestart = inspectPersonaToken(token);
    assert.equal(afterRestart.valid, true);
    if (afterRestart.valid) {
      assert.equal(afterRestart.payload.uid, persona.uid);
      assert.equal(afterRestart.payload.role, 'admin');
    }
  });

  it('distinguishes expired tokens from invalid signatures and wrong token types', async () => {
    setPersistedSessionSigningSecret('test-secret-xyz');
    const { token: expiredToken } = signPersonaTokenWithExpiry(persona, -1000);
    const expiredResult = inspectPersonaToken(expiredToken);
    assert.equal(expiredResult.valid, false);
    if (!expiredResult.valid) {
      assert.equal(expiredResult.reason, 'expired');
    }

    const { token: validToken } = signPersonaTokenWithExpiry(persona, 60_000);
    const tampered = `${validToken.slice(0, -4)}zzzz`;
    const tamperedResult = inspectPersonaToken(tampered);
    assert.equal(tamperedResult.valid, false);
    if (!tamperedResult.valid) {
      assert.equal(tamperedResult.reason, 'invalid_signature');
    }

    const { refreshToken } = signPersonaRefreshToken(persona, 60_000);
    assert.equal(inspectPersonaRefreshToken(refreshToken).valid, true);
    assert.equal(inspectPersonaToken(refreshToken).valid, false);
    assert.equal(inspectPersonaRefreshToken(validToken).valid, false);
  });

  it('verifies Demo Admin fallback credentials and honors DISABLE_DEMO_ADMIN_LOGIN kill-switch', () => {
    const prevDisable = process.env.DISABLE_DEMO_ADMIN_LOGIN;
    const prevPassword = process.env.DEMO_ADMIN_PASSWORD;
    try {
      delete process.env.DISABLE_DEMO_ADMIN_LOGIN;
      delete process.env.DEMO_ADMIN_PASSWORD;

      assert.equal(DEMO_ADMIN_ACCOUNT.email, 'admin@1cloudhub.com');
      assert.equal(DEMO_ADMIN_ACCOUNT.role, 'admin');
      assert.equal(isDemoAdminLoginEnabled(), true);
      assert.equal(verifyDemoAdminCredentials('admin@1cloudhub.com', 'admin1234'), true);
      assert.equal(verifyDemoAdminCredentials('ADMIN@1CLOUDHUB.COM', 'admin1234'), true);
      assert.equal(verifyDemoAdminCredentials('admin@1cloudhub.com', 'wrongpass'), false);
      assert.equal(verifyDemoAdminCredentials('other@1cloudhub.com', 'admin1234'), false);

      process.env.DEMO_ADMIN_PASSWORD = 'custom-qa-password';
      assert.equal(verifyDemoAdminCredentials('admin@1cloudhub.com', 'admin1234'), false);
      assert.equal(verifyDemoAdminCredentials('admin@1cloudhub.com', 'custom-qa-password'), true);

      process.env.DISABLE_DEMO_ADMIN_LOGIN = 'true';
      assert.equal(isDemoAdminLoginEnabled(), false);
      assert.equal(verifyDemoAdminCredentials('admin@1cloudhub.com', 'custom-qa-password'), false);

      // Fail-closed in production when DISABLE_DEMO_ADMIN_LOGIN is unset
      const prevNodeEnv = process.env.NODE_ENV;
      try {
        delete process.env.DISABLE_DEMO_ADMIN_LOGIN;
        process.env.NODE_ENV = 'production';
        assert.equal(isDemoAdminLoginEnabled(), false);
        assert.equal(verifyDemoAdminCredentials('admin@1cloudhub.com', 'custom-qa-password'), false);
      } finally {
        if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = prevNodeEnv;
      }
    } finally {
      if (prevDisable === undefined) delete process.env.DISABLE_DEMO_ADMIN_LOGIN;
      else process.env.DISABLE_DEMO_ADMIN_LOGIN = prevDisable;
      if (prevPassword === undefined) delete process.env.DEMO_ADMIN_PASSWORD;
      else process.env.DEMO_ADMIN_PASSWORD = prevPassword;
    }
  });
});
