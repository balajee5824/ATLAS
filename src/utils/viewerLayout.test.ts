import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFitToWidthScale,
  computeScaledDimensions,
  computeExpectedStackHeight,
  auditScrollSpacing,
  sanitizeExcelSheetData,
} from './viewerLayout';

test('computeFitToWidthScale fits widescreen 1280px PPTX cleanly inside pane width', () => {
  const scale = computeFitToWidthScale(900, 1280, 100, 32);
  assert.equal(Number(scale.toFixed(4)), Number(((900 - 32) / 1280).toFixed(4)));
  const zoomed = computeFitToWidthScale(900, 1280, 150, 32);
  assert.equal(Number(zoomed.toFixed(4)), Number((scale * 1.5).toFixed(4)));
});

test('computeScaledDimensions prevents fractional clipping with ceiling rounding', () => {
  const dims = computeScaledDimensions(816, 1056, 0.725);
  assert.equal(dims.width, Math.ceil(816 * 0.725));
  assert.equal(dims.height, Math.ceil(1056 * 0.725));
});

test('auditScrollSpacing passes on a 24-slide deck with tight 20px gaps and zero dead space', () => {
  const slideHeight = 488;
  const gap = 20;
  const padY = 32;
  const rects = Array.from({ length: 24 }, (_, idx) => {
    const top = 16 + idx * (slideHeight + gap);
    return { top, bottom: top + slideHeight, height: slideHeight };
  });
  const expectedH = computeExpectedStackHeight(
    rects.map((r) => r.height),
    gap,
    padY,
  );
  const audit = auditScrollSpacing({
    itemRects: rects,
    containerScrollHeight: expectedH,
    expectedGapPx: gap,
    verticalPaddingPx: padY,
  });

  assert.equal(audit.ok, true);
  assert.equal(audit.itemCount, 24);
  assert.equal(audit.maxGapPx, 20);
  assert.equal(audit.trailingBlankPx, 0);
  assert.deepEqual(audit.issues, []);
});

test('auditScrollSpacing catches unscaled transform overflow dead space at bottom', () => {
  const slideHeight = 488;
  const gap = 20;
  const padY = 32;
  const rects = Array.from({ length: 24 }, (_, idx) => {
    const top = 16 + idx * (slideHeight + gap);
    return { top, bottom: top + slideHeight, height: slideHeight };
  });
  // Simulate unscaled 720px slides leaking 5,500px below scaled stack
  const inflatedScrollHeight = 24 * 720 + 23 * 24 + padY;
  const audit = auditScrollSpacing({
    itemRects: rects,
    containerScrollHeight: inflatedScrollHeight,
    expectedGapPx: gap,
    verticalPaddingPx: padY,
  });

  assert.equal(audit.ok, false);
  assert.ok(audit.trailingBlankPx > 4000);
  assert.ok(audit.issues.some((i) => i.includes('exceeds sum of rendered items')));
});

test('auditScrollSpacing catches excessive blank gap between individual slides', () => {
  const rects = [
    { top: 16, bottom: 504, height: 488 },
    { top: 920, bottom: 1408, height: 488 },
  ];
  const audit = auditScrollSpacing({
    itemRects: rects,
    containerScrollHeight: 1424,
    expectedGapPx: 20,
    verticalPaddingPx: 32,
  });

  assert.equal(audit.ok, false);
  assert.equal(audit.maxGapPx, 416);
  assert.ok(audit.issues.some((i) => i.includes('Excessive blank gap')));
});

test('sanitizeExcelSheetData trims trailing blank rows, excessive spacer gaps, and empty trailing columns', () => {
  const raw = [
    ['', '', ''],
    ['Service', 'Cost', '', '', ''],
    ['AWS EC2', '$120', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
    ['AWS RDS', '$90', ''],
    ['', '', '', ''],
    ['', '', ''],
  ];

  const clean = sanitizeExcelSheetData(raw);
  assert.deepEqual(clean.headers, ['Service', 'Cost']);
  assert.equal(clean.rows.length, 3);
  assert.deepEqual(clean.rows[0], ['AWS EC2', '$120']);
  assert.deepEqual(clean.rows[1], ['', '']);
  assert.deepEqual(clean.rows[2], ['AWS RDS', '$90']);
});

test('auditScrollSpacing catches trailing empty void on multi-page Word document stack', () => {
  const rects = [
    { top: 16, bottom: 630, height: 614 },
    { top: 650, bottom: 1210, height: 560 },
  ];
  const expected = computeExpectedStackHeight(
    rects.map((r) => r.height),
    20,
    32,
  );
  const tightAudit = auditScrollSpacing({
    itemRects: rects,
    containerScrollHeight: expected,
    expectedGapPx: 20,
    verticalPaddingPx: 32,
  });
  assert.equal(tightAudit.ok, true);

  const bloatedAudit = auditScrollSpacing({
    itemRects: rects,
    containerScrollHeight: expected + 420,
    expectedGapPx: 20,
    verticalPaddingPx: 32,
  });
  assert.equal(bloatedAudit.ok, false);
  assert.equal(bloatedAudit.trailingBlankPx, 420);
});

