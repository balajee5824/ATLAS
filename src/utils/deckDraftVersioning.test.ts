import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeDraftVersionDrift } from './deckDraftVersioning.ts';
import { buildCsvDocument, escapeCsvCell } from './csvExport.ts';

test('analyzeDraftVersionDrift detects outdated, missing, and current slides', () => {
  const result = analyzeDraftVersionDrift(
    [
      {
        candidateId: 'doc-1-slide-1',
        documentId: 1,
        title: 'Company Intro',
        fileName: 'Master.pptx',
        sourceVersion: 1,
      },
      {
        candidateId: 'doc-2-slide-3',
        documentId: 2,
        title: 'Healthcare Case Study',
        fileName: 'Cases.pptx',
        sourceVersion: 2,
      },
      {
        candidateId: 'doc-3-slide-2',
        documentId: 3,
        title: 'Retired Slide',
        fileName: 'Old.pptx',
        sourceVersion: 1,
      },
      {
        candidateId: 'doc-4-slide-1',
        documentId: 4,
        title: 'Legacy Draft Slide Without Version',
        fileName: 'Legacy.pptx',
      },
    ],
    [
      { candidateId: 'doc-1-slide-1', version: 2 }, // outdated
      { candidateId: 'doc-2-slide-3', version: 2 }, // current
      { candidateId: 'doc-4-slide-1', version: 3 }, // backwards-compat: no saved version => treated as current
    ],
  );

  assert.equal(result.totalSlides, 4);
  assert.equal(result.outdatedCount, 1);
  assert.equal(result.missingCount, 1);
  assert.equal(result.upToDateCount, 2);
  assert.equal(result.hasDrift, true);
  assert.equal(result.details[0].status, 'outdated');
  assert.equal(result.details[0].savedVersion, 1);
  assert.equal(result.details[0].currentVersion, 2);
  assert.equal(result.details[1].status, 'current');
  assert.equal(result.details[2].status, 'missing');
  assert.equal(result.details[3].status, 'current');
});

test('escapeCsvCell neutralizes spreadsheet formula injection and handles quoting', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(escapeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(escapeCsvCell('-10+20'), "'-10+20");
  assert.equal(escapeCsvCell('@HYPERLINK("http://x")'), "\"'@HYPERLINK(\"\"http://x\"\")\"");
  assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
  assert.equal(escapeCsvCell('Simple Value'), 'Simple Value');
  assert.equal(escapeCsvCell(null), '');
});

test('buildCsvDocument produces RFC-4180 CRLF output', () => {
  const csv = buildCsvDocument(
    ['Section', 'Value'],
    [
      ['KPI', '=1+1'],
      ['Gap', 'Healthcare, APAC'],
    ],
  );
  assert.equal(csv, 'Section,Value\r\nKPI,\'=1+1\r\nGap,"Healthcare, APAC"\r\n');
});
