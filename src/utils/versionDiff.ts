export interface ComparableVersionSnapshot {
  id: number;
  versionNumber: number;
  title: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  status: string;
  summary?: string;
  content: string;
  changeNote?: string;
  changedByName?: string;
  createdAt?: string;
}

export interface DiffRow {
  kind: 'equal' | 'removed' | 'added' | 'modified';
  leftLineNumber: number | null;
  rightLineNumber: number | null;
  leftText: string;
  rightText: string;
}

export interface MetadataChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface VersionDiffResult {
  rows: DiffRow[];
  metadataChanges: MetadataChange[];
  stats: {
    addedLines: number;
    removedLines: number;
    modifiedLines: number;
    unchangedLines: number;
  };
  truncated: boolean;
}

const MAX_LCS_LINES = 600;

function normalizeLines(text: string): string[] {
  const normalized = (text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) return [];
  return normalized.split('\n');
}

function formatBytes(size?: number): string {
  const n = Number(size || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Computes a deterministic line-level side-by-side diff between two document versions.
 * Uses classic LCS dynamic programming up to MAX_LCS_LINES per side and pairs adjacent
 * removed/added runs into clean side-by-side rows.
 */
export function computeVersionDiff(
  left: ComparableVersionSnapshot,
  right: ComparableVersionSnapshot,
): VersionDiffResult {
  const rawLeftLines = normalizeLines(left.content || '');
  const rawRightLines = normalizeLines(right.content || '');

  const truncated = rawLeftLines.length > MAX_LCS_LINES || rawRightLines.length > MAX_LCS_LINES;
  const leftLines = rawLeftLines.slice(0, MAX_LCS_LINES);
  const rightLines = rawRightLines.slice(0, MAX_LCS_LINES);

  const m = leftLines.length;
  const n = rightLines.length;

  // Build LCS table (flat Int32Array for memory & speed efficiency)
  const stride = n + 1;
  const dp = new Int32Array((m + 1) * stride);
  for (let i = m - 1; i >= 0; i--) {
    const rowOffset = i * stride;
    const nextRowOffset = (i + 1) * stride;
    const lineI = leftLines[i];
    for (let j = n - 1; j >= 0; j--) {
      if (lineI === rightLines[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + (j + 1)] + 1;
      } else {
        const down = dp[nextRowOffset + j];
        const across = dp[rowOffset + (j + 1)];
        dp[rowOffset + j] = down >= across ? down : across;
      }
    }
  }

  // Backtrack into raw operations
  type Op = { type: 'equal' | 'remove' | 'add'; leftIdx?: number; rightIdx?: number; text: string };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (leftLines[i] === rightLines[j]) {
      ops.push({ type: 'equal', leftIdx: i + 1, rightIdx: j + 1, text: leftLines[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      ops.push({ type: 'remove', leftIdx: i + 1, text: leftLines[i] });
      i++;
    } else {
      ops.push({ type: 'add', rightIdx: j + 1, text: rightLines[j] });
      j++;
    }
  }
  while (i < m) {
    ops.push({ type: 'remove', leftIdx: i + 1, text: leftLines[i] });
    i++;
  }
  while (j < n) {
    ops.push({ type: 'add', rightIdx: j + 1, text: rightLines[j] });
    j++;
  }

  // Pair contiguous remove + add blocks into aligned side-by-side rows
  const rows: DiffRow[] = [];
  let addedLines = 0;
  let removedLines = 0;
  let modifiedLines = 0;
  let unchangedLines = 0;

  let k = 0;
  while (k < ops.length) {
    const op = ops[k];
    if (op.type === 'equal') {
      rows.push({
        kind: 'equal',
        leftLineNumber: op.leftIdx ?? null,
        rightLineNumber: op.rightIdx ?? null,
        leftText: op.text,
        rightText: op.text,
      });
      unchangedLines += 1;
      k += 1;
      continue;
    }

    const removedBatch: Op[] = [];
    const addedBatch: Op[] = [];
    while (k < ops.length && ops[k].type !== 'equal') {
      if (ops[k].type === 'remove') removedBatch.push(ops[k]);
      else addedBatch.push(ops[k]);
      k += 1;
    }

    const pairCount = Math.max(removedBatch.length, addedBatch.length);
    for (let p = 0; p < pairCount; p++) {
      const rem = removedBatch[p];
      const add = addedBatch[p];
      if (rem && add) {
        rows.push({
          kind: 'modified',
          leftLineNumber: rem.leftIdx ?? null,
          rightLineNumber: add.rightIdx ?? null,
          leftText: rem.text,
          rightText: add.text,
        });
        modifiedLines += 1;
      } else if (rem) {
        rows.push({
          kind: 'removed',
          leftLineNumber: rem.leftIdx ?? null,
          rightLineNumber: null,
          leftText: rem.text,
          rightText: '',
        });
        removedLines += 1;
      } else if (add) {
        rows.push({
          kind: 'added',
          leftLineNumber: null,
          rightLineNumber: add.rightIdx ?? null,
          leftText: '',
          rightText: add.text,
        });
        addedLines += 1;
      }
    }
  }

  const metadataChanges: MetadataChange[] = [];
  if ((left.title || '').trim() !== (right.title || '').trim()) {
    metadataChanges.push({
      field: 'title',
      label: 'Title',
      before: left.title || '—',
      after: right.title || '—',
    });
  }
  if ((left.fileName || '').trim() !== (right.fileName || '').trim()) {
    metadataChanges.push({
      field: 'fileName',
      label: 'File Name',
      before: left.fileName || '—',
      after: right.fileName || '—',
    });
  }
  if ((left.status || '').trim() !== (right.status || '').trim()) {
    metadataChanges.push({
      field: 'status',
      label: 'Status',
      before: left.status || '—',
      after: right.status || '—',
    });
  }
  if ((left.fileSize || 0) !== (right.fileSize || 0)) {
    metadataChanges.push({
      field: 'fileSize',
      label: 'File Size',
      before: formatBytes(left.fileSize),
      after: formatBytes(right.fileSize),
    });
  }
  if ((left.summary || '').trim() !== (right.summary || '').trim()) {
    metadataChanges.push({
      field: 'summary',
      label: 'Summary',
      before: left.summary || '—',
      after: right.summary || '—',
    });
  }

  return {
    rows,
    metadataChanges,
    stats: {
      addedLines,
      removedLines,
      modifiedLines,
      unchangedLines,
    },
    truncated,
  };
}
