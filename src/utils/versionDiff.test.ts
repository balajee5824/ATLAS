import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeVersionDiff, type ComparableVersionSnapshot } from './versionDiff.ts';

function makeSnap(overrides: Partial<ComparableVersionSnapshot>): ComparableVersionSnapshot {
  return {
    id: 1,
    versionNumber: 1,
    title: 'Cloud Pricing Overview',
    fileName: 'pricing-v1.md',
    fileSize: 1200,
    status: 'draft',
    summary: 'Initial pricing guide',
    content: '',
    ...overrides,
  };
}

describe('computeVersionDiff', () => {
  it('identifies unchanged content with zero diffs', () => {
    const v1 = makeSnap({ versionNumber: 1, content: 'Line 1\nLine 2\nLine 3' });
    const v2 = makeSnap({ id: 2, versionNumber: 2, content: 'Line 1\nLine 2\nLine 3' });
    const diff = computeVersionDiff(v1, v2);
    assert.equal(diff.stats.unchangedLines, 3);
    assert.equal(diff.stats.addedLines, 0);
    assert.equal(diff.stats.removedLines, 0);
    assert.equal(diff.stats.modifiedLines, 0);
    assert.equal(diff.metadataChanges.length, 0);
  });

  it('detects added, removed, and modified lines side by side', () => {
    const v1 = makeSnap({
      versionNumber: 1,
      content: 'Header\nOld SLA: 99.5%\nLegacy line\nFooter',
    });
    const v2 = makeSnap({
      id: 2,
      versionNumber: 2,
      content: 'Header\nNew SLA: 99.95%\nAdded APAC clause\nExtra line\nFooter',
    });
    const diff = computeVersionDiff(v1, v2);
    assert.equal(diff.stats.unchangedLines, 2); // Header + Footer
    assert.equal(diff.stats.modifiedLines, 2); // 2 removed paired with 2 added
    assert.equal(diff.stats.addedLines, 1); // 3rd added line unpaired
    assert.equal(diff.stats.removedLines, 0);
    assert.equal(diff.rows[0].kind, 'equal');
    assert.equal(diff.rows[0].leftText, 'Header');
    assert.equal(diff.rows[diff.rows.length - 1].kind, 'equal');
    assert.equal(diff.rows[diff.rows.length - 1].rightText, 'Footer');
  });

  it('detects metadata changes (title, fileName, status, fileSize, summary)', () => {
    const v1 = makeSnap({
      versionNumber: 1,
      title: 'APAC Pricing v1',
      fileName: 'apac-v1.pptx',
      fileSize: 1024,
      status: 'draft',
      summary: 'Old summary',
      content: 'Same body',
    });
    const v2 = makeSnap({
      id: 2,
      versionNumber: 2,
      title: 'APAC Pricing v2 (Approved)',
      fileName: 'apac-v2.pptx',
      fileSize: 2048,
      status: 'published',
      summary: 'Updated 2026 summary',
      content: 'Same body',
    });
    const diff = computeVersionDiff(v1, v2);
    const fields = diff.metadataChanges.map((c) => c.field);
    assert.deepEqual(fields, ['title', 'fileName', 'status', 'fileSize', 'summary']);
  });

  it('flags truncation cleanly on very large documents without crashing', () => {
    const bigLeft = Array.from({ length: 700 }, (_, i) => `Row ${i}`).join('\n');
    const bigRight = Array.from({ length: 700 }, (_, i) => `Row ${i}`).join('\n');
    const diff = computeVersionDiff(makeSnap({ content: bigLeft }), makeSnap({ content: bigRight }));
    assert.equal(diff.truncated, true);
    assert.equal(diff.stats.unchangedLines, 600);
  });
});
