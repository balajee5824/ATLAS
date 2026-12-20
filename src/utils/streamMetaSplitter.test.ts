import test from 'node:test';
import assert from 'node:assert/strict';
import { MetaStreamSplitter } from './streamMetaSplitter';

test('MetaStreamSplitter streams prose tokens immediately and strips split delimiter cleanly', () => {
  const splitter = new MetaStreamSplitter();
  const chunks = [
    'The governance policy requires ',
    'formal review [SOURCE #4].',
    '\n---AT',
    'LAS_ME',
    'TA---\n{"confidence":"verified","citedSourceIds":[4],"followUpSuggestions":["Next?"]}',
  ];
  const deltas: string[] = [];

  for (const c of chunks) {
    splitter.push(c, (d) => deltas.push(d));
  }
  const result = splitter.finish((d) => deltas.push(d));

  const visibleCombined = deltas.join('');
  assert.equal(visibleCombined.trim(), 'The governance policy requires formal review [SOURCE #4].');
  assert.ok(!visibleCombined.includes('ATLAS_META'));
  assert.ok(!visibleCombined.includes('followUpSuggestions'));
  assert.ok(result.fullRawText.includes('---ATLAS_META---'));
  assert.equal(deltas.length >= 2, true, 'Should stream multiple incremental deltas before completion');
});

test('MetaStreamSplitter preserves normal markdown hyphens and bullet lists', () => {
  const splitter = new MetaStreamSplitter();
  const chunks = [
    'Overview:\n',
    '- Item one — verified\n',
    '- Item two\n',
    '---ATLAS_META---\n{"confidence":"verified"}',
  ];
  const deltas: string[] = [];
  for (const c of chunks) {
    splitter.push(c, (d) => deltas.push(d));
  }
  const result = splitter.finish((d) => deltas.push(d));
  assert.equal(result.visibleText, 'Overview:\n- Item one — verified\n- Item two');
});

test('MetaStreamSplitter flushes trailing text when no delimiter is emitted', () => {
  const splitter = new MetaStreamSplitter();
  const deltas: string[] = [];
  splitter.push('Simple summary without delimiter.', (d) => deltas.push(d));
  const res = splitter.finish((d) => deltas.push(d));
  assert.equal(deltas.join(''), 'Simple summary without delimiter.');
  assert.equal(res.visibleText, 'Simple summary without delimiter.');
});
