import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildExternalAssetKey,
  extractAdfText,
  formatLastSyncedRelative,
  getRealtimeSyncProfile,
  isSafeExternalApiBaseUrl,
  isScopeGoverned,
  mapSourcePermissionsToAccess,
  normalizeSyncFrequency,
  recordEventIdIdempotent,
  resolveMicrosoftGraphProvider,
  shouldRenewSubscription,
  stripHtmlToPlainText,
  verifyAtlassianHmacSignature,
  verifyGraphClientState,
  verifySlackSignature,
} from './realtimeSync.ts';

test('getRealtimeSyncProfile returns webhook + delta profiles for all 7 core sources', () => {
  for (const provider of [
    'sharepoint',
    'onedrive',
    'outlook',
    'teams',
    'slack',
    'jira',
    'confluence',
  ]) {
    const profile = getRealtimeSyncProfile(provider);
    assert.equal(profile.supportsWebhooks, true, `${provider} should support webhooks`);
    assert.equal(profile.supportsDeltaQuery, true, `${provider} should support delta recovery`);
    assert.ok(profile.webhookPath?.startsWith('/api/webhooks/'), `${provider} needs webhook path`);
  }
});

test('verifySlackSignature validates valid HMAC and rejects tampered or stale timestamps', () => {
  const secret = 'test-slack-signing-secret';
  const body = JSON.stringify({ event: { type: 'file_change', file_id: 'F123' } });
  const now = 1_760_000_000;
  const sig = `v0=${crypto.createHmac('sha256', secret).update(`v0:${now}:${body}`).digest('hex')}`;

  assert.equal(
    verifySlackSignature({
      rawBody: body,
      signingSecret: secret,
      timestampHeader: String(now),
      signatureHeader: sig,
      nowEpochSec: now + 30,
    }),
    true,
  );
  // Stale replay (> 5 min)
  assert.equal(
    verifySlackSignature({
      rawBody: body,
      signingSecret: secret,
      timestampHeader: String(now),
      signatureHeader: sig,
      nowEpochSec: now + 600,
    }),
    false,
  );
  // Tampered payload
  assert.equal(
    verifySlackSignature({
      rawBody: `${body} `,
      signingSecret: secret,
      timestampHeader: String(now),
      signatureHeader: sig,
      nowEpochSec: now,
    }),
    false,
  );
});

test('verifyAtlassianHmacSignature supports sha256= prefix and rejects mismatch', () => {
  const secret = 'test-atlassian-secret';
  const raw = '{"webhookEvent":"page_updated"}';
  const hex = crypto.createHmac('sha256', secret).update(raw).digest('hex');

  assert.equal(
    verifyAtlassianHmacSignature({ rawBody: raw, secret, signatureHeader: `sha256=${hex}` }),
    true,
  );
  assert.equal(
    verifyAtlassianHmacSignature({ rawBody: raw, secret, signatureHeader: hex }),
    true,
  );
  assert.equal(
    verifyAtlassianHmacSignature({ rawBody: raw, secret, signatureHeader: 'sha256=deadbeef' }),
    false,
  );
});

test('verifyGraphClientState performs constant-time match', () => {
  assert.equal(verifyGraphClientState('abc123', 'abc123'), true);
  assert.equal(verifyGraphClientState('abc123', 'abc124'), false);
  assert.equal(verifyGraphClientState('', 'abc123'), false);
});

test('isScopeGoverned enforces approved scopes strictly', () => {
  assert.equal(
    isScopeGoverned({
      itemPathOrScope: '/sites/Sales/Shared Documents/Pitch.pptx',
      selectedScopes: ['Sales Library'],
    }),
    true,
  );
  assert.equal(
    isScopeGoverned({
      itemPathOrScope: '/sites/HR-Private/Salaries.xlsx',
      selectedScopes: ['Sales Library', 'Legal Site'],
    }),
    false,
  );
  assert.equal(
    isScopeGoverned({
      itemPathOrScope: '/channels/deal-desk-apac',
      selectedScopes: ['#deal-desk'],
    }),
    true,
  );
  assert.equal(
    isScopeGoverned({
      itemPathOrScope: '/Confluence/ENG/Runbook.html',
      selectedScopes: ['SPACE: ENG (Engineering Wiki)', 'SPACE: OPS (Runbooks)'],
    }),
    true,
  );
  assert.equal(
    isScopeGoverned({
      itemPathOrScope: '/Confluence/PERSONAL/Notes.html',
      selectedScopes: ['SPACE: ENG (Engineering Wiki)'],
    }),
    false,
  );
  assert.equal(
    isScopeGoverned({
      itemPathOrScope: '/Jira/ENGAGING/Task.md',
      selectedScopes: ['SPACE: ENG (Engineering Wiki)'],
    }),
    false,
  );
  assert.equal(
    isScopeGoverned({
      itemPathOrScope: '/anything',
      selectedScopes: [],
    }),
    false,
  );
});

test('mapSourcePermissionsToAccess mirrors ACLs and fails closed for private/revoked items', () => {
  assert.deepEqual(
    mapSourcePermissionsToAccess({ isDeletedOrRevoked: true, isPublicOrgWide: true }, true),
    {
      accessLevel: 'private',
      allowedDepartments: [],
      sourcePrincipals: [],
      revokedFromSearch: true,
    },
  );
  assert.deepEqual(
    mapSourcePermissionsToAccess({ isPrivate: true, isPublicOrgWide: true }, true),
    {
      accessLevel: 'private',
      allowedDepartments: [],
      sourcePrincipals: [],
      revokedFromSearch: true,
    },
  );
  assert.equal(
    mapSourcePermissionsToAccess({ isPublicOrgWide: true }, true).accessLevel,
    'public',
  );
  const deptAccess = mapSourcePermissionsToAccess(
    { allowedPrincipals: ['SG-Sales-Team', 'Legal-Reviewers'] },
    true,
  );
  assert.equal(deptAccess.accessLevel, 'department');
  assert.deepEqual(deptAccess.allowedDepartments, ['Sales', 'Legal']);

  // Fail closed when no grant is present under enforced ACLs
  assert.equal(mapSourcePermissionsToAccess({}, true).revokedFromSearch, true);
});

test('recordEventIdIdempotent deduplicates retried webhook deliveries', () => {
  const first = recordEventIdIdempotent([], 'evt-1', 3);
  assert.equal(first.duplicate, false);
  const dup = recordEventIdIdempotent(first.nextIds, 'evt-1', 3);
  assert.equal(dup.duplicate, true);
  const s2 = recordEventIdIdempotent(first.nextIds, 'evt-2', 3);
  const s3 = recordEventIdIdempotent(s2.nextIds, 'evt-3', 3);
  const s4 = recordEventIdIdempotent(s3.nextIds, 'evt-4', 3);
  assert.deepEqual(s4.nextIds, ['evt-2', 'evt-3', 'evt-4']);
});

test('helpers: assetKey, html stripping, ADF text, freshness label, URL guard, renewal', () => {
  assert.equal(buildExternalAssetKey('SharePoint', 'item-42'), 'ext:sharepoint:item-42');
  assert.equal(stripHtmlToPlainText('<p>Hello <b>Atlas</b> &amp; team</p>'), 'Hello Atlas & team');
  assert.equal(
    extractAdfText({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cloud migration plan' }] }],
    }),
    'Cloud migration plan',
  );
  assert.equal(formatLastSyncedRelative(new Date(10_000).toISOString(), 12_000), 'Synced just now');
  assert.equal(formatLastSyncedRelative(new Date(10_000).toISOString(), 25_000), 'Synced 15s ago');
  assert.equal(formatLastSyncedRelative(null), 'Not synced yet');

  assert.equal(isSafeExternalApiBaseUrl('https://1cloudhub.atlassian.net'), true);
  assert.equal(isSafeExternalApiBaseUrl('http://1cloudhub.atlassian.net'), false);
  assert.equal(isSafeExternalApiBaseUrl('https://169.254.169.254/latest'), false);
  assert.equal(isSafeExternalApiBaseUrl('https://localhost:8080'), false);

  assert.equal(shouldRenewSubscription(new Date(Date.now() + 10 * 60_000).toISOString()), true);
  assert.equal(shouldRenewSubscription(new Date(Date.now() + 5 * 60 * 60_000).toISOString()), false);
});

test('resolveMicrosoftGraphProvider routes SharePoint, Teams, Outlook, and OneDrive webhooks accurately', () => {
  // Microsoft Graph notifications typically omit leading slashes
  assert.equal(
    resolveMicrosoftGraphProvider({ resource: 'sites/root/drive/root' }),
    'sharepoint',
  );
  assert.equal(
    resolveMicrosoftGraphProvider({ resource: '/sites/contoso.sharepoint.com,abc/drive/root' }),
    'sharepoint',
  );
  assert.equal(
    resolveMicrosoftGraphProvider({ resource: 'teams/getAllMessages' }),
    'teams',
  );
  assert.equal(
    resolveMicrosoftGraphProvider({ resource: "users/123/mailFolders('Inbox')/messages" }),
    'outlook',
  );
  // Subscription ID match takes priority over ambiguous drive resource paths
  assert.equal(
    resolveMicrosoftGraphProvider(
      { subscriptionId: 'sub-sp-99', resource: 'drives/b!xyz/root' },
      { sharepoint: 'sub-sp-99', onedrive: 'sub-od-11' },
    ),
    'sharepoint',
  );
  assert.equal(
    resolveMicrosoftGraphProvider({ resource: 'drives/b!xyz/root' }),
    'onedrive',
  );
});

test('isScopeGoverned supports wildcard * for all accessible SharePoint sites and normalizeSyncFrequency maps legacy values', () => {
  assert.equal(
    isScopeGoverned({
      itemPathOrScope: 'Engineering Hub https://tenant.sharepoint.com/sites/eng',
      selectedScopes: ['*'],
    }),
    true,
  );
  assert.equal(normalizeSyncFrequency('1h'), 'hourly');
  assert.equal(normalizeSyncFrequency('15m'), 'every_15m');
  assert.equal(normalizeSyncFrequency('6h'), 'every_6h');
  assert.equal(normalizeSyncFrequency('24h'), 'daily');
  assert.equal(normalizeSyncFrequency('manual'), 'manual');
  assert.equal(normalizeSyncFrequency(''), 'hourly');
});

