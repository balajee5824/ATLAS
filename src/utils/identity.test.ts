import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateMatchScore, formatLatency, getRiskClassification, generateAuditRecord } from './identity';

test('calculateMatchScore computes accurate cumulative weights', () => {
  const perfect = calculateMatchScore({
    govIdMatch: true,
    nameMatch: true,
    phoneMatch: true,
    dobMatch: true,
  });
  assert.equal(perfect, 100);

  const partial = calculateMatchScore({
    govIdMatch: true,
    nameMatch: false,
    phoneMatch: true,
    dobMatch: false,
  });
  assert.equal(partial, 65);

  const zero = calculateMatchScore({
    govIdMatch: false,
    nameMatch: false,
    phoneMatch: false,
    dobMatch: false,
  });
  assert.equal(zero, 0);
});

test('formatLatency formats millisecond numbers cleanly', () => {
  assert.equal(formatLatency(68.4), '68ms');
  assert.equal(formatLatency(0), '0ms');
  assert.equal(formatLatency(-2), '<1ms');
});

test('getRiskClassification correctly maps confidence tiers', () => {
  assert.equal(getRiskClassification(99.4), 'LOW');
  assert.equal(getRiskClassification(75), 'MEDIUM');
  assert.equal(getRiskClassification(40), 'HIGH');
});

test('generateAuditRecord validates and normalizes entity ids and actions', () => {
  const record = generateAuditRecord(' ID_GRAPH_BR_123 ', ' resolve ');
  assert.equal(record.entityId, 'id_graph_br_123');
  assert.equal(record.action, 'RESOLVE');
  assert.equal(record.valid, true);

  const invalid = generateAuditRecord('', ' ');
  assert.equal(invalid.valid, false);
});
