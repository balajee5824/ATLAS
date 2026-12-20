import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAndRankCommands,
  scoreCommandItem,
  type CommandPaletteItem,
} from './commandPalette.ts';

const SAMPLE_ITEMS: CommandPaletteItem[] = [
  {
    id: 'action-assemble',
    category: 'action',
    title: 'Assemble Proposal Deck',
    subtitle: 'Combine verified slides from source decks',
    keywords: ['pptx', 'pitch', 'presales'],
    priority: 100,
  },
  {
    id: 'screen-verification',
    category: 'screen',
    title: 'Verification Hub',
    subtitle: 'Verify currency and renew stale assets',
    keywords: ['freshness', 'audit'],
    priority: 70,
  },
  {
    id: 'doc-healthcare',
    category: 'document',
    title: 'Healthcare Cloud Migration Deck',
    subtitle: 'hc_migration_v2.pptx · Presales · Singapore',
    keywords: ['bfsi', 'case study', 'aws'],
    priority: 18,
  },
  {
    id: 'doc-security',
    category: 'document',
    title: 'Zero Trust Security Brief',
    subtitle: 'security_brief.pdf · Delivery',
    keywords: ['compliance', 'iso27001'],
    priority: 10,
  },
  {
    id: 'person-raj',
    category: 'person',
    title: 'Rajesh Sharma',
    subtitle: 'Principal Architect · Presales · Singapore',
    keywords: ['rajesh@1cloudhub.com'],
    priority: 12,
  },
];

test('scoreCommandItem ranks exact/prefix title matches above keyword matches', () => {
  const prefixScore = scoreCommandItem(SAMPLE_ITEMS[0], 'assemble');
  const keywordScore = scoreCommandItem(SAMPLE_ITEMS[2], 'aws');
  assert.ok(prefixScore > keywordScore, 'Prefix title match should outrank keyword-only match');
});

test('filterAndRankCommands supports multi-token matching across title and subtitle', () => {
  const results = filterAndRankCommands(SAMPLE_ITEMS, 'presales singapore');
  const ids = results.map((r) => r.id);
  assert.ok(ids.includes('doc-healthcare'));
  assert.ok(ids.includes('person-raj'));
  assert.ok(!ids.includes('doc-security'));
});

test('filterAndRankCommands returns empty list when no tokens match', () => {
  const results = filterAndRankCommands(SAMPLE_ITEMS, 'quantum-foobar-xyz');
  assert.equal(results.length, 0);
});

test('filterAndRankCommands prioritizes actions over lower categories on empty query', () => {
  const results = filterAndRankCommands(SAMPLE_ITEMS, '');
  assert.equal(results[0].category, 'action');
});
