import assert from 'node:assert/strict';
import test from 'node:test';
import { getSuggestedPromptsForRole, ROLE_SUGGESTED_PROMPTS } from './rolePrompts';

test('getSuggestedPromptsForRole returns exact role-specific prompt lists', () => {
  const sales = getSuggestedPromptsForRole('sales');
  assert.equal(sales.label, 'Sales');
  assert.equal(sales.prompts.length, 6);
  assert.ok(sales.prompts.every((p) => p.action !== 'assemble-deck'));

  const presales = getSuggestedPromptsForRole('presales');
  assert.equal(presales.label, 'Presales');
  assert.equal(presales.prompts.length, 6);
  const assemblePrompt = presales.prompts[0];
  assert.equal(assemblePrompt.action, 'assemble-deck');
  assert.match(assemblePrompt.text, /Assemble a deck/i);

  const delivery = getSuggestedPromptsForRole('delivery');
  assert.equal(delivery.label, 'Delivery');
  assert.equal(delivery.prompts.length, 5);
  assert.ok(delivery.prompts.some((p) => /SOW sign-off/i.test(p.text)));

  const admin = getSuggestedPromptsForRole('admin');
  assert.equal(admin.label, 'Admin');
  assert.equal(admin.prompts.length, 3);
  assert.ok(admin.prompts.some((p) => /pending verification older than 30 days/i.test(p.text)));
  assert.ok(admin.prompts.some((p) => /zero-result search queries/i.test(p.text)));
});

test('getSuggestedPromptsForRole falls back to Sales prompts for unknown roles', () => {
  const fallback = getSuggestedPromptsForRole('viewer');
  assert.equal(fallback.label, 'Sales');
  assert.deepEqual(fallback.prompts, [...ROLE_SUGGESTED_PROMPTS.sales]);
});
