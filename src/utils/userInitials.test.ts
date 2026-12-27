import test from 'node:test';
import assert from 'node:assert/strict';
import { computeUserInitials } from './userInitials';

test('computeUserInitials strips parenthetical suffixes like (Test)', () => {
  assert.equal(computeUserInitials('Demo Admin (Test)'), 'DA');
  assert.equal(computeUserInitials('Priya Nair (Sales - SG)'), 'PN');
});

test('computeUserInitials handles standard multi-word and single-word names', () => {
  assert.equal(computeUserInitials('Sridhar Mani Rao'), 'SR');
  assert.equal(computeUserInitials('Iyda Mol'), 'IM');
  assert.equal(computeUserInitials('Alex'), 'AL');
});

test('computeUserInitials handles punctuation, parenthetical-only, and empty values safely', () => {
  assert.equal(computeUserInitials('(Test)'), 'TE');
  assert.equal(computeUserInitials('  ---  '), '1C');
  assert.equal(computeUserInitials('', 'GR'), 'GR');
  assert.equal(computeUserInitials(null), '1C');
  assert.equal(computeUserInitials(undefined, 'AD'), 'AD');
});
