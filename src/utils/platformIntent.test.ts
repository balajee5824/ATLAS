import test from 'node:test';
import assert from 'node:assert/strict';
import { ABOUT_1CH_ATLAS_DESCRIPTION, isPlatformIdentityQuestion } from './platformIntent.ts';

test('isPlatformIdentityQuestion detects direct platform-identity queries', () => {
  const positiveQueries = [
    'What is 1CH ATLAS and how does it help with content governance?',
    'What is 1CH ATLAS?',
    'What does this platform do?',
    'What can I do here?',
    'How does 1CH ATLAS work?',
    'Tell me about 1CH ATLAS',
    'Explain this platform',
    'What features does 1CH ATLAS have?',
    'How can this platform help with document governance?',
    'What is this app?',
    'Who is 1CH ATLAS for?',
    '1CH ATLAS?',
  ];

  for (const q of positiveQueries) {
    assert.equal(
      isPlatformIdentityQuestion(q),
      true,
      `Expected platform identity match for: "${q}"`,
    );
  }
});

test('isPlatformIdentityQuestion does NOT intercept regular company document or operational queries', () => {
  const negativeQueries = [
    'What are the mandatory stages in our content governance approval workflow?',
    'Summarize the key milestones and deliverables in the 1CloudHub Q4 quarterly goals and AWS migration documents.',
    'Draft a brief internal memo reminding department owners about the quarterly 90-day document review cycle.',
    'What is our Q4 1CH ATLAS adoption target?',
    'Who owns the 1CH ATLAS rollout in Singapore?',
    'Find documents about governance approvals',
    'Compare our AWS migration playbooks for Banking & Finance',
    'What is our NDA approval policy for Malaysia?',
    'Show me the latest pitch deck for Singapore',
    'What are the key SLA clauses in the Credesoft AWS report?',
  ];

  for (const q of negativeQueries) {
    assert.equal(
      isPlatformIdentityQuestion(q),
      false,
      `Expected normal document retrieval for: "${q}"`,
    );
  }
});

test('ABOUT_1CH_ATLAS_DESCRIPTION covers core platform and governance capabilities', () => {
  assert.ok(ABOUT_1CH_ATLAS_DESCRIPTION.includes('1CH ATLAS'));
  assert.ok(ABOUT_1CH_ATLAS_DESCRIPTION.includes('Draft -> In Review -> Approved -> Published'));
  assert.ok(ABOUT_1CH_ATLAS_DESCRIPTION.includes('90-Day Quarterly Review'));
  assert.ok(ABOUT_1CH_ATLAS_DESCRIPTION.includes('Accountable Owner'));
});
