import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_UPLOAD_FILE_SIZE_BYTES,
  deriveTitleFromFileName,
  inferDocTypeFromExtension,
  runWithConcurrency,
  summarizeBatchUpload,
  validateUploadFile,
} from './uploadQueue.ts';

test('validateUploadFile validates supported formats, 25MB limit, and non-empty files', () => {
  assert.equal(validateUploadFile({ name: 'deck.pptx', size: 120_000 }).valid, true);
  assert.equal(validateUploadFile({ name: 'report.docx', size: 90_000 }).valid, true);
  assert.equal(validateUploadFile({ name: 'sheet.xlsx', size: 45_000 }).valid, true);
  assert.equal(validateUploadFile({ name: 'brief.pdf', size: 200_000 }).valid, true);

  const badExt = validateUploadFile({ name: 'archive.zip', size: 1000 });
  assert.equal(badExt.valid, false);
  assert.ok(badExt.error?.includes('Unsupported format'));

  const tooBig = validateUploadFile({ name: 'huge.pdf', size: MAX_UPLOAD_FILE_SIZE_BYTES + 1 });
  assert.equal(tooBig.valid, false);
  assert.ok(tooBig.error?.includes('25 MB'));

  const empty = validateUploadFile({ name: 'blank.docx', size: 0 });
  assert.equal(empty.valid, false);
});

test('deriveTitleFromFileName and inferDocTypeFromExtension normalize filenames cleanly', () => {
  assert.equal(deriveTitleFromFileName('Q4_Cloud-Migration_Deck.pptx'), 'Q4 Cloud Migration Deck');
  assert.equal(inferDocTypeFromExtension('pptx'), 'pitch_deck');
  assert.equal(inferDocTypeFromExtension('xlsx'), 'spreadsheet');
  assert.equal(inferDocTypeFromExtension('pdf'), 'case_study');
  assert.equal(inferDocTypeFromExtension('docx'), 'document');
});

test('runWithConcurrency enforces max concurrency and isolates individual failures', async () => {
  const inputs = [1, 2, 3, 4, 5, 6, 7];
  let active = 0;
  let maxObserved = 0;

  const settled = await runWithConcurrency(inputs, 3, async (num) => {
    active++;
    maxObserved = Math.max(maxObserved, active);
    await new Promise((r) => setTimeout(r, 15));
    active--;
    if (num === 3 || num === 5) {
      throw new Error(`boom-${num}`);
    }
    return num * 10;
  });

  assert.equal(maxObserved, 3, 'Should execute up to 3 items concurrently without exceeding limit');
  assert.equal(settled.length, 7);
  assert.deepEqual(
    settled.map((r) => r.status),
    ['fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled'],
  );
  assert.equal(settled[0].status === 'fulfilled' ? settled[0].value : 0, 10);
  assert.equal(settled[6].status === 'fulfilled' ? settled[6].value : 0, 70);
});

test('summarizeBatchUpload reports accurate counts and completion labels', () => {
  const mixed = summarizeBatchUpload([
    { status: 'done' },
    { status: 'done' },
    { status: 'failed' },
    { status: 'done' },
  ]);
  assert.equal(mixed.finished, true);
  assert.equal(mixed.succeeded, 3);
  assert.equal(mixed.failed, 1);
  assert.equal(mixed.label, '3 of 4 files uploaded successfully, 1 failed');

  const allOk = summarizeBatchUpload([
    { status: 'done' },
    { status: 'done' },
    { status: 'done' },
    { status: 'done' },
  ]);
  assert.equal(allOk.finished, true);
  assert.equal(allOk.label, '4 of 4 files uploaded successfully');

  const inProgress = summarizeBatchUpload([
    { status: 'done' },
    { status: 'uploading' },
    { status: 'queued' },
  ]);
  assert.equal(inProgress.finished, false);
  assert.equal(inProgress.inFlight, 1);
  assert.equal(inProgress.queued, 1);
});
