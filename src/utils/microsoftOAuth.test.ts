import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMicrosoftAuthorizeUrl,
  consumeMicrosoftOAuthState,
  createMicrosoftOAuthState,
  decodeIdTokenClaims,
  extractMicrosoftProfile,
  renderOAuthCallbackHtml,
} from '../lib/microsoftOAuth';

test('Microsoft OAuth state creation enforces browser-bound nonce and single-use consumption', () => {
  const { state, nonce, codeChallenge } = createMicrosoftOAuthState();
  assert.ok(state.length >= 64);
  assert.ok(nonce.length >= 64);
  assert.ok(codeChallenge.length >= 32);

  // Wrong nonce must fail AND consume state
  const bad = consumeMicrosoftOAuthState(state, 'wrong-nonce');
  assert.equal(bad, null);

  // Replaying consumed state with correct nonce must fail (single-use)
  const replay = consumeMicrosoftOAuthState(state, nonce);
  assert.equal(replay, null);

  // Fresh state + matching nonce succeeds once and returns PKCE verifier
  const fresh = createMicrosoftOAuthState();
  const ok = consumeMicrosoftOAuthState(fresh.state, fresh.nonce);
  assert.ok(ok && ok.codeVerifier.length > 20);

  // Second attempt on same state fails
  assert.equal(consumeMicrosoftOAuthState(fresh.state, fresh.nonce), null);
});

test('Microsoft authorize URL includes PKCE S256, select_account prompt, and APP_URL redirect_uri', () => {
  const url = buildMicrosoftAuthorizeUrl({
    tenantId: 'organizations',
    clientId: 'test-client-id',
    redirectUri: 'https://example.run.app/auth/callback',
    state: 'abc123',
    codeChallenge: 'chal456',
  });
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://login.microsoftonline.com');
  assert.equal(parsed.pathname, '/organizations/oauth2/v2.0/authorize');
  assert.equal(parsed.searchParams.get('client_id'), 'test-client-id');
  assert.equal(parsed.searchParams.get('redirect_uri'), 'https://example.run.app/auth/callback');
  assert.equal(parsed.searchParams.get('code_challenge'), 'chal456');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('prompt'), 'select_account');
  assert.ok(parsed.searchParams.get('scope')?.includes('User.Read'));
});

test('extractMicrosoftProfile resolves email and name from Graph /me with id_token fallback', () => {
  const fromGraph = extractMicrosoftProfile(
    {
      id: 'oid-123',
      mail: 'Jane.Doe@1CloudHub.com',
      displayName: 'Jane Doe',
      department: 'Presales',
      jobTitle: 'Solutions Architect',
    },
    null,
  );
  assert.equal(fromGraph?.microsoftId, 'oid-123');
  assert.equal(fromGraph?.email, 'jane.doe@1cloudhub.com');
  assert.equal(fromGraph?.fullName, 'Jane Doe');
  assert.equal(fromGraph?.department, 'Presales');

  const payloadB64 = Buffer.from(
    JSON.stringify({ oid: 'oid-999', preferred_username: 'Sam.Lee@1cloudhub.com', name: 'Sam Lee' }),
    'utf8',
  ).toString('base64url');
  const claims = decodeIdTokenClaims(`hdr.${payloadB64}.sig`);
  const fromClaims = extractMicrosoftProfile(null, claims);
  assert.equal(fromClaims?.microsoftId, 'oid-999');
  assert.equal(fromClaims?.email, 'sam.lee@1cloudhub.com');
  assert.equal(fromClaims?.fullName, 'Sam Lee');
});

test('renderOAuthCallbackHtml escapes script tags and posts strictly to window.location.origin', () => {
  const html = renderOAuthCallbackHtml(false, '</script><script>alert(1)</script>');
  assert.ok(!html.includes('</script><script>alert(1)</script>'));
  assert.ok(html.includes('window.location.origin'));
  assert.ok(html.includes('OAUTH_AUTH_ERROR'));

  const okHtml = renderOAuthCallbackHtml(true);
  assert.ok(okHtml.includes('OAUTH_AUTH_SUCCESS'));
  assert.ok(okHtml.includes('window.location.origin'));
});
