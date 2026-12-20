import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findBestCitationPassage } from './citationMatch.ts';

describe('findBestCitationPassage', () => {
  const sampleDoc = [
    '# 1CloudHub ASEAN Cloud Migration Playbook',
    'Overview of regional AWS competencies and delivery hubs.',
    '## Security & Compliance Controls',
    'All banking workloads enforce AES-256 encryption at rest with AWS KMS customer-managed keys and MAS TRM audit logging.',
    '## Commercial Terms',
    'Standard discovery engagements run 4 weeks with fixed milestone billing.',
  ].join('\n');

  it('matches exact excerpt phrase to the right paragraph index', () => {
    const match = findBestCitationPassage(sampleDoc, {
      excerpt: 'All banking workloads enforce AES-256 encryption at rest with AWS KMS customer-managed keys',
      query: 'encryption requirements for banks',
    });
    assert.ok(match);
    assert.equal(match.paragraphIndex, 3);
    assert.ok(match.score >= 100);
    assert.ok(match.matchedTerms.includes('encryption'));
  });

  it('falls back cleanly to query tokens when excerpt is empty', () => {
    const match = findBestCitationPassage(sampleDoc, {
      query: 'How long do discovery engagements run and what is billing?',
    });
    assert.ok(match);
    assert.equal(match.paragraphIndex, 5);
    assert.ok(match.matchedTerms.includes('discovery'));
  });

  it('returns null when citation has no query or excerpt', () => {
    assert.equal(findBestCitationPassage(sampleDoc, {}), null);
    assert.equal(findBestCitationPassage('', { query: 'test' }), null);
  });
});
