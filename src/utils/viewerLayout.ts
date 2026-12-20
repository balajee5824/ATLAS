export interface ScaledDimensions {
  width: number;
  height: number;
}

export interface VerticalItemRect {
  top: number;
  bottom: number;
  height: number;
}

export interface ScrollSpacingAudit {
  ok: boolean;
  itemCount: number;
  minGapPx: number;
  maxGapPx: number;
  expectedScrollHeight: number;
  actualScrollHeight: number;
  trailingBlankPx: number;
  issues: string[];
}

/**
 * Computes fit-to-width scale factor from scroll container clientWidth and native page/slide width.
 */
export function computeFitToWidthScale(
  viewportWidth: number,
  nativeWidth: number,
  zoomPct = 100,
  horizontalPaddingPx = 32,
): number {
  const safeNativeW = nativeWidth > 0 && Number.isFinite(nativeWidth) ? nativeWidth : 960;
  const availW = Math.max(240, (viewportWidth > 0 ? viewportWidth : safeNativeW) - horizontalPaddingPx);
  const safeZoom = Math.min(300, Math.max(25, Number.isFinite(zoomPct) ? zoomPct : 100));
  return (availW / safeNativeW) * (safeZoom / 100);
}

/**
 * Computes tight ceiling-rounded scaled pixel dimensions for an overflow-hidden wrapper
 * so unscaled child geometry can never leak downward and inflate scrollHeight.
 */
export function computeScaledDimensions(
  nativeWidth: number,
  nativeHeight: number,
  scale: number,
): ScaledDimensions {
  const safeScale = scale > 0 && Number.isFinite(scale) ? scale : 1;
  const safeW = Math.max(1, Number.isFinite(nativeWidth) ? nativeWidth : 1);
  const safeH = Math.max(1, Number.isFinite(nativeHeight) ? nativeHeight : 1);
  return {
    width: Math.ceil(safeW * safeScale),
    height: Math.ceil(safeH * safeScale),
  };
}

/**
 * Computes expected scrollable stack height: sum of rendered item heights + inter-item gaps + vertical padding.
 */
export function computeExpectedStackHeight(
  itemScaledHeights: number[],
  gapPx: number,
  verticalPaddingPx: number,
): number {
  if (itemScaledHeights.length === 0) return Math.max(0, verticalPaddingPx);
  const itemsSum = itemScaledHeights.reduce((acc, h) => acc + Math.max(0, h), 0);
  const gapsSum = Math.max(0, itemScaledHeights.length - 1) * Math.max(0, gapPx);
  return Math.round(itemsSum + gapsSum + Math.max(0, verticalPaddingPx));
}

/**
 * Audits vertical spacing between consecutive slides/pages and trailing blank space at bottom of scroller.
 */
export function auditScrollSpacing(params: {
  itemRects: VerticalItemRect[];
  containerScrollHeight: number;
  expectedGapPx: number;
  verticalPaddingPx: number;
  tolerancePx?: number;
}): ScrollSpacingAudit {
  const tolerance = params.tolerancePx ?? 16;
  const { itemRects, containerScrollHeight, expectedGapPx, verticalPaddingPx } = params;
  const issues: string[] = [];

  if (itemRects.length === 0) {
    return {
      ok: false,
      itemCount: 0,
      minGapPx: 0,
      maxGapPx: 0,
      expectedScrollHeight: verticalPaddingPx,
      actualScrollHeight: containerScrollHeight,
      trailingBlankPx: containerScrollHeight,
      issues: ['No rendered slides or pages found.'],
    };
  }

  const gaps: number[] = [];
  for (let i = 1; i < itemRects.length; i++) {
    const gap = Math.round(itemRects[i].top - itemRects[i - 1].bottom);
    gaps.push(gap);
    if (gap > expectedGapPx + tolerance) {
      issues.push(
        `Excessive blank gap (${gap}px) between item ${i} and item ${i + 1} (expected ~${expectedGapPx}px).`,
      );
    }
    if (gap < -2) {
      issues.push(`Overlapping items detected (${gap}px) between item ${i} and item ${i + 1}.`);
    }
  }

  const expectedScrollHeight = computeExpectedStackHeight(
    itemRects.map((r) => r.height),
    expectedGapPx,
    verticalPaddingPx,
  );
  const trailingBlankPx = Math.round(containerScrollHeight - expectedScrollHeight);

  if (trailingBlankPx > tolerance * 2) {
    issues.push(
      `Scroll container height (${containerScrollHeight}px) exceeds sum of rendered items + gaps (${expectedScrollHeight}px) by ${trailingBlankPx}px.`,
    );
  }
  if (trailingBlankPx < -tolerance * 2) {
    issues.push(
      `Scroll container height (${containerScrollHeight}px) is shorter than rendered content (${expectedScrollHeight}px) by ${Math.abs(trailingBlankPx)}px — content may be clipped.`,
    );
  }

  return {
    ok: issues.length === 0,
    itemCount: itemRects.length,
    minGapPx: gaps.length ? Math.min(...gaps) : 0,
    maxGapPx: gaps.length ? Math.max(...gaps) : 0,
    expectedScrollHeight,
    actualScrollHeight: Math.round(containerScrollHeight),
    trailingBlankPx,
    issues,
  };
}

export interface SanitizedExcelSheet {
  headers: string[];
  rows: string[][];
}

/**
 * Sanitizes parsed SheetJS header:1 rows by trimming leading/trailing completely-empty rows,
 * collapsing consecutive empty spacer runs to at most 1 row, and trimming trailing empty columns.
 */
export function sanitizeExcelSheetData(rawRows: unknown[][]): SanitizedExcelSheet {
  const stringRows = rawRows.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : [],
  );

  // Skip leading completely-empty rows so headers don't fall back to blank Column A/B placeholders
  let startIdx = 0;
  while (startIdx < stringRows.length && stringRows[startIdx].every((c) => c.trim() === '')) {
    startIdx += 1;
  }

  if (startIdx >= stringRows.length) {
    return { headers: ['Column A', 'Column B'], rows: [] };
  }

  const rawHeaders = stringRows[startIdx];
  const candidateBody = stringRows.slice(startIdx + 1, startIdx + 2001);

  // Trim trailing completely-empty rows from bottom of sheet
  let endIdx = candidateBody.length;
  while (endIdx > 0 && candidateBody[endIdx - 1].every((c) => c.trim() === '')) {
    endIdx -= 1;
  }

  // Collapse consecutive empty rows inside the sheet to at most 1 blank row
  const compactedBody: string[][] = [];
  let prevWasBlank = false;
  for (let i = 0; i < endIdx; i++) {
    const r = candidateBody[i];
    const isBlank = r.every((c) => c.trim() === '');
    if (isBlank) {
      if (!prevWasBlank) {
        compactedBody.push(r);
      }
      prevWasBlank = true;
    } else {
      compactedBody.push(r);
      prevWasBlank = false;
    }
  }

  // Compute rightmost non-empty column index across header and compacted body rows
  let lastUsedCol = 0;
  for (let c = rawHeaders.length - 1; c >= 0; c--) {
    if (rawHeaders[c].trim() !== '') {
      lastUsedCol = Math.max(lastUsedCol, c + 1);
      break;
    }
  }
  for (const r of compactedBody) {
    for (let c = r.length - 1; c >= lastUsedCol; c--) {
      if (r[c].trim() !== '') {
        lastUsedCol = c + 1;
        break;
      }
    }
  }

  const colCount = Math.max(lastUsedCol, 2);
  const headers = Array.from({ length: colCount }, (_, idx) => {
    const h = rawHeaders[idx];
    return h && h.trim() !== '' ? h : `Col ${idx + 1}`;
  });
  const rows = compactedBody.map((r) =>
    Array.from({ length: colCount }, (_, idx) => r[idx] ?? ''),
  );

  return { headers, rows };
}

