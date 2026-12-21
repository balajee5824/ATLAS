export const MAX_UPLOAD_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export const SUPPORTED_UPLOAD_EXTENSIONS = new Set([
  'docx',
  'doc',
  'pdf',
  'pptx',
  'ppt',
  'xlsx',
  'xls',
  'csv',
  'md',
  'txt',
  'json',
  'png',
  'jpg',
  'jpeg',
  'webp',
]);

export type BatchUploadItemStatus =
  | 'queued'
  | 'uploading'
  | 'processing'
  | 'done'
  | 'failed';

export interface UploadFileDescriptor {
  name: string;
  size: number;
}

export interface FileValidationResult {
  valid: boolean;
  ext: string;
  error?: string;
}

export function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx <= 0 || idx === fileName.length - 1) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

export function validateUploadFile(file: UploadFileDescriptor): FileValidationResult {
  const ext = getFileExtension(file.name);
  if (!ext || !SUPPORTED_UPLOAD_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      ext,
      error: `Unsupported format "${ext ? `.${ext}` : 'unknown'}". Supported: .docx, .doc, .pdf, .pptx, .ppt, .xlsx, .xls, .csv, .md, .txt, .json, .png, .jpg, .webp.`,
    };
  }
  if (file.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      ext,
      error: `File size (${mb} MB) exceeds the 25 MB maximum limit.`,
    };
  }
  if (file.size === 0) {
    return {
      valid: false,
      ext,
      error: 'File is empty (0 bytes).',
    };
  }
  return { valid: true, ext };
}

export function deriveTitleFromFileName(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || fileName
  );
}

export function inferDocTypeFromExtension(ext: string): string {
  const lower = ext.toLowerCase();
  if (lower === 'pptx' || lower === 'ppt') return 'pitch_deck';
  if (lower === 'xlsx' || lower === 'xls' || lower === 'csv') return 'spreadsheet';
  if (lower === 'pdf') return 'case_study';
  return 'document';
}

export function createUploadIdempotencyKey(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
    return `up-${globalThis.crypto.randomUUID()}`;
  }
  return `up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isTransientUploadFailure(status: number, message = ''): boolean {
  if (status === 0 || status === 408 || status === 429 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return /network error|timed out|timeout|econnreset|temporarily unavailable/i.test(message);
}

export interface BatchSummary {
  total: number;
  succeeded: number;
  failed: number;
  inFlight: number;
  queued: number;
  finished: boolean;
  label: string;
}

export function summarizeBatchUpload(
  items: Array<{ status: BatchUploadItemStatus }>,
): BatchSummary {
  const total = items.length;
  let succeeded = 0;
  let failed = 0;
  let inFlight = 0;
  let queued = 0;

  for (const item of items) {
    if (item.status === 'done') succeeded++;
    else if (item.status === 'failed') failed++;
    else if (item.status === 'uploading' || item.status === 'processing') inFlight++;
    else queued++;
  }

  const finished = total > 0 && inFlight === 0 && queued === 0;
  let label = '';
  if (total === 0) {
    label = 'No files selected';
  } else if (!finished) {
    label = `Uploading batch: ${succeeded} of ${total} complete${failed > 0 ? `, ${failed} failed` : ''}`;
  } else if (failed === 0) {
    label =
      total === 1
        ? '1 of 1 file uploaded successfully'
        : `${succeeded} of ${total} files uploaded successfully`;
  } else {
    label = `${succeeded} of ${total} files uploaded successfully, ${failed} failed`;
  }

  return {
    total,
    succeeded,
    failed,
    inFlight,
    queued,
    finished,
    label,
  };
}

/**
 * Runs an async worker over `items` with a bounded concurrency limit and
 * strict failure isolation: a rejection on one item never cancels or blocks
 * any other item in the batch.
 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<Array<PromiseSettledResult<R>>> {
  const limit = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length || 1));
  const results: Array<PromiseSettledResult<R>> = new Array(items.length);
  let nextIndex = 0;

  const runner = async () => {
    while (true) {
      const current = nextIndex++;
      if (current >= items.length) break;
      try {
        const value = await worker(items[current], current);
        results[current] = { status: 'fulfilled', value };
      } catch (reason) {
        results[current] = { status: 'rejected', reason };
      }
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runner()));
  return results;
}
