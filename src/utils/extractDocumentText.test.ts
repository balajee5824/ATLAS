import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  extractExcelVisualsMetadata,
  extractFullTextFromBuffer,
  extractOle2ReadableText,
  extractPptxFullText,
  extractSpreadsheetFullText,
  isOle2Binary,
  isPlaceholderExtractedContent,
  parseOoxmlChartXml,
} from './extractDocumentText.ts';
import { extractPdfFullTextServer } from './serverPdfExtractor.ts';

test('extractPdfFullTextServer deterministically extracts text across sample PDF pages', async () => {
  const samplePdf = fs.readFileSync(
    path.resolve(process.cwd(), 'public/assets/sample-docs/1CH-CS-ASEAN-Bank-Migration-v2.pdf'),
  );
  const extracted = await extractPdfFullTextServer(samplePdf);
  assert.equal(extracted.pageUnit, 'Page');
  assert.ok(extracted.pageCount >= 1);
  assert.ok(extracted.text.length > 200, 'Expected full extracted text from sample PDF');
  assert.equal(isPlaceholderExtractedContent(extracted.text), false);
});

test('extractPptxFullText extracts slides, tables, speaker notes, and embedded charts', async () => {
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide1.xml',
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp><p:txBody><a:p><a:r><a:t>Q4 Cloud Modernization Overview</a:t></a:r></a:p></p:txBody></p:sp>
        <p:graphicFrame><a:graphic><a:graphicData><a:tbl>
          <a:tr><a:tc><a:txBody><a:p><a:r><a:t>Region</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>Savings</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
          <a:tr><a:tc><a:txBody><a:p><a:r><a:t>APAC</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>42%</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
        </a:tbl></a:graphicData></a:graphic></p:graphicFrame>
      </p:spTree></p:cSld>
    </p:sld>`,
  );
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/>
    </Relationships>`,
  );
  zip.file(
    'ppt/notesSlides/notesSlide1.xml',
    `<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Mention verified FinOps benchmark to CFO.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
    </p:notes>`,
  );
  zip.file(
    'ppt/charts/chart1.xml',
    `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <c:chart>
        <c:title><c:tx><c:rich><a:p><a:r><a:t>Quarterly ARR Growth</a:t></a:r></a:p></c:rich></c:tx></c:title>
        <c:plotArea><c:barChart><c:ser>
          <c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>ARR ($M)</c:v></c:pt></c:strCache></c:strRef></c:tx>
          <c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>Q1</c:v></c:pt><c:pt idx="1"><c:v>Q2</c:v></c:pt></c:strCache></c:strRef></c:cat>
          <c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>12.4</c:v></c:pt><c:pt idx="1"><c:v>18.9</c:v></c:pt></c:numCache></c:numRef></c:val>
        </c:ser></c:barChart></c:plotArea>
      </c:chart>
    </c:chartSpace>`,
  );

  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  const parsed = await extractPptxFullText(buf);
  assert.equal(parsed.pageCount, 1);
  assert.equal(parsed.hasSpeakerNotes, true);
  assert.equal(parsed.hasCharts, true);
  assert.match(parsed.text, /Q4 Cloud Modernization Overview/);
  assert.match(parsed.text, /Region \| Savings/);
  assert.match(parsed.text, /APAC \| 42%/);
  assert.match(parsed.text, /Quarterly ARR Growth/);
  assert.match(parsed.text, /ARR \(\$M\) -> Q1: 12\.4, Q2: 18\.9/);
  assert.match(parsed.text, /Mention verified FinOps benchmark to CFO/);
});

test('extractSpreadsheetFullText preserves formatted currency/percentages and extractExcelVisualsMetadata extracts charts', async () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Service', 'DiscountRate', 'AnnualFee'],
    ['AWS Managed FinOps', 0.25, 48500],
  ]);
  ws['B2'].z = '0%';
  ws['C2'].z = '$#,##0';
  XLSX.utils.book_append_sheet(wb, ws, 'Pricing');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  // Inject an OOXML chart into the xlsx zip to verify chart & drawing metadata extraction
  const zip = await JSZip.loadAsync(xlsxBuf);
  zip.file(
    'xl/charts/chart1.xml',
    `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <c:chart>
        <c:title><c:tx><c:rich><a:p><a:r><a:t>Cloud Spend Reduction</a:t></a:r></a:p></c:rich></c:tx></c:title>
        <c:plotArea><c:lineChart><c:ser>
          <c:tx><c:v>Baseline Savings</c:v></c:tx>
          <c:cat><c:v>2025</c:v><c:v>2026</c:v></c:cat>
          <c:val><c:v>31000</c:v><c:v>54000</c:v></c:val>
        </c:ser></c:lineChart></c:plotArea>
      </c:chart>
    </c:chartSpace>`,
  );
  const augmentedBuf = await zip.generateAsync({ type: 'nodebuffer' });

  const sheetParsed = extractSpreadsheetFullText(augmentedBuf);
  assert.match(sheetParsed.text, /25%/);
  assert.match(sheetParsed.text, /\$48,500/);

  const visuals = await extractExcelVisualsMetadata(augmentedBuf);
  assert.equal(visuals.charts.length, 1);
  assert.equal(visuals.charts[0].title, 'Cloud Spend Reduction');

  const fullExtracted = await extractFullTextFromBuffer(
    augmentedBuf,
    'commercial-pricing.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  assert.ok(fullExtracted);
  assert.equal(fullExtracted.hasCharts, true);
  assert.match(fullExtracted.text, /Cloud Spend Reduction/);
});

test('OLE2 legacy binary detection and OOXML chart parser handle edge cases safely', () => {
  const oleBytes = Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.from('  Enterprise Financial Audit Summary Report 2026 Verified Confidential  ', 'ascii'),
  ]);
  assert.equal(isOle2Binary(oleBytes), true);
  assert.match(extractOle2ReadableText(oleBytes), /Enterprise Financial Audit Summary Report/);

  const chart = parseOoxmlChartXml(
    `<c:chart><c:title><c:v>SLA Compliance</c:v></c:title><c:ser><c:tx><c:v>Uptime</c:v></c:tx><c:val><c:v>99.99</c:v></c:val></c:ser></c:chart>`,
    'chart1.xml',
  );
  assert.equal(chart.title, 'SLA Compliance');
  assert.equal(chart.series[0]?.name, 'Uptime');
  assert.deepEqual(chart.series[0]?.values, ['99.99']);
});
