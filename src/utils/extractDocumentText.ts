import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

export interface ExtractedDocumentText {
  text: string;
  pageCount: number;
  pageUnit: 'Slide' | 'Page' | 'Sheet';
  hasSpeakerNotes?: boolean;
  hasCharts?: boolean;
  embeddedMediaCount?: number;
}

export interface ExtractedChartSummary {
  chartFile: string;
  title: string;
  series: Array<{
    name: string;
    categories: string[];
    values: string[];
  }>;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\u00A0/g, ' ');
}

export function isOle2Binary(data: ArrayBuffer | Uint8Array): boolean {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < 8) return false;
  return (
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

/**
 * Best-effort printable text extractor for legacy binary OLE2 (.doc / .ppt) files.
 */
export function extractOle2ReadableText(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const segments: string[] = [];
  const seen = new Set<string>();

  // Scan ASCII/Latin-1 printable runs >= 12 chars
  let current = '';
  const flushCurrent = () => {
    if (current.length >= 16) {
      const cleaned = current.replace(/\s+/g, ' ').trim();
      if (
        cleaned.length >= 12 &&
        /[a-zA-Z]{3,}/.test(cleaned) &&
        !/^(Root Entry|WordDocument|PowerPoint Document|SummaryInformation|DocumentSummaryInformation|Microsoft|Times New Roman|Arial|Calibri)$/i.test(
          cleaned,
        )
      ) {
        if (!seen.has(cleaned)) {
          seen.add(cleaned);
          segments.push(cleaned);
        }
      }
    }
    current = '';
  };

  for (let i = 0; i < Math.min(bytes.length, 4_000_000); i++) {
    const b = bytes[i];
    if ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13) {
      current += String.fromCharCode(b);
    } else {
      flushCurrent();
    }
  }
  flushCurrent();

  return segments.slice(0, 600).join('\n').trim();
}

/**
 * Extracts all readable paragraphs from an Office Open XML part containing DrawingML `<a:p>` / `<a:t>` nodes
 * (used for PPTX slides, slide tables, SmartArt diagrams, Word textboxes, and speaker notes).
 */
function extractDrawingMlParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) || [];

  for (const pXml of pMatches) {
    const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
    const runs: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = tRegex.exec(pXml)) !== null) {
      const decoded = decodeXmlEntities(m[1]);
      if (decoded) runs.push(decoded);
    }
    const line = runs.join('').replace(/\s+/g, ' ').trim();
    if (line) {
      paragraphs.push(line);
    }
  }

  return paragraphs;
}

/**
 * Extracts structured row lines (`cell1 | cell2 | ...`) from DrawingML `<a:tbl>` tables inside slides.
 */
function extractDrawingMlTableRows(xml: string): string[] {
  const rows: string[] = [];
  const tblMatches = xml.match(/<a:tbl\b[^>]*>[\s\S]*?<\/a:tbl>/g) || [];
  for (const tblXml of tblMatches) {
    const trMatches = tblXml.match(/<a:tr\b[^>]*>[\s\S]*?<\/a:tr>/g) || [];
    for (const trXml of trMatches) {
      const tcMatches = trXml.match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g) || [];
      const cells = tcMatches.map((tc) => extractDrawingMlParagraphs(tc).join(' ').trim());
      if (cells.some((c) => c.length > 0)) {
        rows.push(cells.join(' | '));
      }
    }
  }
  return rows;
}

/**
 * Extracts chart title, series names, categories, and values from an OOXML `chart*.xml` part.
 */
export function parseOoxmlChartXml(chartXml: string, chartFile = 'chart.xml'): ExtractedChartSummary {
  const titleBlock = chartXml.match(/<c:title\b[^>]*>[\s\S]*?<\/c:title>/)?.[0] || '';
  const titleLines = titleBlock
    ? [
        ...extractDrawingMlParagraphs(titleBlock),
        ...((titleBlock.match(/<c:v\b[^>]*>([\s\S]*?)<\/c:v>/g) || []).map((v) =>
          decodeXmlEntities(v.replace(/<\/?c:v\b[^>]*>/g, '')).trim(),
        )),
      ].filter(Boolean)
    : [];
  const title = Array.from(new Set(titleLines)).join(' ').trim() || 'Embedded Chart';

  const series: ExtractedChartSummary['series'] = [];
  const serMatches = chartXml.match(/<c:ser\b[^>]*>[\s\S]*?<\/c:ser>/g) || [];
  for (const serXml of serMatches) {
    const txBlock = serXml.match(/<c:tx\b[^>]*>[\s\S]*?<\/c:tx>/)?.[0] || '';
    const txVal = txBlock.match(/<c:v\b[^>]*>([\s\S]*?)<\/c:v>/)?.[1];
    const name = txVal ? decodeXmlEntities(txVal).trim() : `Series ${series.length + 1}`;

    const catBlock = serXml.match(/<c:cat\b[^>]*>[\s\S]*?<\/c:cat>/)?.[0] || '';
    const categories = (catBlock.match(/<c:v\b[^>]*>([\s\S]*?)<\/c:v>/g) || [])
      .map((m) => decodeXmlEntities(m.replace(/<\/?c:v\b[^>]*>/g, '')).trim())
      .filter(Boolean)
      .slice(0, 30);

    const valBlock =
      serXml.match(/<c:val\b[^>]*>[\s\S]*?<\/c:val>/)?.[0] ||
      serXml.match(/<c:yVal\b[^>]*>[\s\S]*?<\/c:yVal>/)?.[0] ||
      '';
    const values = (valBlock.match(/<c:v\b[^>]*>([\s\S]*?)<\/c:v>/g) || [])
      .map((m) => decodeXmlEntities(m.replace(/<\/?c:v\b[^>]*>/g, '')).trim())
      .filter(Boolean)
      .slice(0, 30);

    series.push({ name, categories, values });
  }

  return { chartFile, title, series };
}

function formatChartSummaryLines(chart: ExtractedChartSummary): string[] {
  const lines: string[] = [`[Chart: ${chart.title}]`];
  for (const s of chart.series.slice(0, 12)) {
    if (s.categories.length > 0 && s.values.length > 0) {
      const pairs = s.categories
        .slice(0, 12)
        .map((c, idx) => `${c}: ${s.values[idx] ?? ''}`)
        .join(', ');
      lines.push(`${s.name} -> ${pairs}`);
    } else if (s.values.length > 0) {
      lines.push(`${s.name}: ${s.values.slice(0, 12).join(', ')}`);
    } else {
      lines.push(s.name);
    }
  }
  return lines;
}

/**
 * Extracts readable paragraphs from WordprocessingML `<w:p>` / `<w:t>` nodes as a fallback or supplement.
 */
function extractWordXmlParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [];
  for (const pXml of pMatches) {
    const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    const runs: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = tRegex.exec(pXml)) !== null) {
      const decoded = decodeXmlEntities(m[1]);
      if (decoded) runs.push(decoded);
    }
    const line = runs.join('').replace(/\s+/g, ' ').trim();
    if (line) paragraphs.push(line);
  }
  return paragraphs;
}

function resolveZipRelativePath(baseDir: string, target: string): string {
  const cleanTarget = target.replace(/^\/+/, '');
  if (target.startsWith('/')) return cleanTarget;
  const parts = baseDir.split('/').filter(Boolean);
  for (const seg of cleanTarget.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

/**
 * Full-deck PPTX extractor: reads every slide in numeric order (titles, body shapes, tables,
 * embedded charts, SmartArt diagrams) plus any linked speaker notes (`notesSlide*.xml`).
 */
export async function extractPptxFullText(data: ArrayBuffer | Uint8Array): Promise<ExtractedDocumentText> {
  const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (isOle2Binary(uint8)) {
    const legacyText = extractOle2ReadableText(uint8);
    return {
      text: legacyText,
      pageCount: 1,
      pageUnit: 'Slide',
    };
  }

  const zip = await JSZip.loadAsync(uint8);

  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const match = path.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return match ? { path, num: Number(match[1]) } : null;
    })
    .filter((entry): entry is { path: string; num: number } => entry !== null)
    .sort((a, b) => a.num - b.num);

  const mediaFiles = Object.keys(zip.files).filter((p) => /^ppt\/media\//i.test(p));
  const slideBlocks: string[] = [];
  let hasSpeakerNotes = false;
  let hasCharts = false;

  for (const slide of slideEntries) {
    const slideFile = zip.file(slide.path);
    if (!slideFile) continue;

    const slideXml = await slideFile.async('string');
    const slideLines = extractDrawingMlParagraphs(slideXml);
    const tableLines = extractDrawingMlTableRows(slideXml);

    const relsPath = `ppt/slides/_rels/slide${slide.num}.xml.rels`;
    const relsFile = zip.file(relsPath);
    const diagramLines: string[] = [];
    const chartLines: string[] = [];
    let notesLines: string[] = [];

    if (relsFile) {
      const relsXml = await relsFile.async('string');
      const relRegex = /<Relationship\b[^>]*>/g;
      let relMatch: RegExpExecArray | null;
      while ((relMatch = relRegex.exec(relsXml)) !== null) {
        const tag = relMatch[0];
        const typeMatch = tag.match(/\bType="([^"]+)"/);
        const targetMatch = tag.match(/\bTarget="([^"]+)"/);
        if (!typeMatch || !targetMatch) continue;
        const relType = typeMatch[1];
        const relTarget = targetMatch[1];

        if (relType.includes('notesSlide')) {
          const notesPath = resolveZipRelativePath('ppt/slides', relTarget);
          const notesFile = zip.file(notesPath);
          if (notesFile) {
            const notesXml = await notesFile.async('string');
            const cleanedNotesXml = notesXml.replace(/<a:fld\b[^>]*type="slidenum"[^>]*>[\s\S]*?<\/a:fld>/g, '');
            const extractedNotes = extractDrawingMlParagraphs(cleanedNotesXml).filter(
              (line) => !/^\d+$/.test(line),
            );
            if (extractedNotes.length > 0) {
              notesLines = extractedNotes;
              hasSpeakerNotes = true;
            }
          }
        } else if (relType.includes('diagramData')) {
          const diagramPath = resolveZipRelativePath('ppt/slides', relTarget);
          const diagramFile = zip.file(diagramPath);
          if (diagramFile) {
            const diagramXml = await diagramFile.async('string');
            diagramLines.push(...extractDrawingMlParagraphs(diagramXml));
          }
        } else if (relType.includes('/chart')) {
          const chartPath = resolveZipRelativePath('ppt/slides', relTarget);
          const chartFile = zip.file(chartPath);
          if (chartFile) {
            hasCharts = true;
            const chartXml = await chartFile.async('string');
            chartLines.push(...formatChartSummaryLines(parseOoxmlChartXml(chartXml, chartPath)));
          }
        }
      }
    } else {
      const fallbackNotes = zip.file(`ppt/notesSlides/notesSlide${slide.num}.xml`);
      if (fallbackNotes) {
        const notesXml = await fallbackNotes.async('string');
        const cleanedNotesXml = notesXml.replace(/<a:fld\b[^>]*type="slidenum"[^>]*>[\s\S]*?<\/a:fld>/g, '');
        const extractedNotes = extractDrawingMlParagraphs(cleanedNotesXml).filter((line) => !/^\d+$/.test(line));
        if (extractedNotes.length > 0) {
          notesLines = extractedNotes;
          hasSpeakerNotes = true;
        }
      }
    }

    const combinedBody: string[] = [];
    const seenOnSlide = new Set<string>();
    for (const line of [...slideLines, ...tableLines, ...diagramLines, ...chartLines]) {
      if (!seenOnSlide.has(line)) {
        seenOnSlide.add(line);
        combinedBody.push(line);
      }
    }

    const parts: string[] = [`[Slide ${slide.num}]`];
    if (combinedBody.length > 0) {
      parts.push(combinedBody.join('\n'));
    } else {
      parts.push('(Visual / graphic slide)');
    }
    if (notesLines.length > 0) {
      parts.push(`[Speaker Notes — Slide ${slide.num}]\n${notesLines.join('\n')}`);
    }

    slideBlocks.push(parts.join('\n'));
  }

  return {
    text: slideBlocks.join('\n\n'),
    pageCount: slideEntries.length,
    pageUnit: 'Slide',
    hasSpeakerNotes,
    hasCharts,
    embeddedMediaCount: mediaFiles.length,
  };
}

/**
 * Full DOCX extractor: uses mammoth plus direct OOXML extraction for headers, footers,
 * footnotes, comments, DrawingML textboxes/SmartArt, and embedded charts.
 */
export async function extractDocxFullText(data: ArrayBuffer | Uint8Array): Promise<ExtractedDocumentText> {
  const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (isOle2Binary(uint8)) {
    const legacyText = extractOle2ReadableText(uint8);
    return {
      text: legacyText,
      pageCount: Math.max(1, Math.ceil(legacyText.length / 2600)),
      pageUnit: 'Page',
    };
  }

  let text = '';
  let hasCharts = false;
  let embeddedMediaCount = 0;

  try {
    const isNodeBuffer = typeof Buffer !== 'undefined' && Buffer.isBuffer(data);
    const mammothInput = isNodeBuffer
      ? { buffer: data as unknown as Buffer }
      : typeof Buffer !== 'undefined' && typeof window === 'undefined'
        ? { buffer: Buffer.from(uint8.buffer, uint8.byteOffset, uint8.byteLength) }
        : { arrayBuffer: uint8.buffer.slice(uint8.byteOffset, uint8.byteOffset + uint8.byteLength) };

    const res = await mammoth.extractRawText(mammothInput as Parameters<typeof mammoth.extractRawText>[0]);
    text = (res.value || '').trim();
  } catch {
    text = '';
  }

  try {
    const zip = await JSZip.loadAsync(uint8);
    embeddedMediaCount = Object.keys(zip.files).filter((p) => /^word\/media\//i.test(p)).length;

    const docXmlFile = zip.file('word/document.xml');
    let docXml = '';
    if (docXmlFile) {
      docXml = await docXmlFile.async('string');
      if (text.length < 40) {
        const paragraphs = extractWordXmlParagraphs(docXml);
        if (paragraphs.length > 0) {
          text = paragraphs.join('\n');
        }
      }
    }

    // Supplement with DrawingML textboxes/shapes inside document.xml, plus headers, footers, diagrams, charts, notes
    const extraBlocks: string[] = [];
    const seenExtra = new Set(
      text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    );

    if (docXml) {
      const drawingLines = extractDrawingMlParagraphs(docXml).filter((l) => !seenExtra.has(l));
      if (drawingLines.length > 0) {
        drawingLines.forEach((l) => seenExtra.add(l));
        extraBlocks.push(`[Document Diagrams & Textboxes]\n${drawingLines.join('\n')}`);
      }
    }

    const headerFooterFiles = Object.keys(zip.files)
      .filter((p) => /^word\/(header|footer|footnotes|endnotes|comments)\d*\.xml$/i.test(p))
      .sort();
    for (const partPath of headerFooterFiles) {
      const f = zip.file(partPath);
      if (!f) continue;
      const xml = await f.async('string');
      const lines = [...extractWordXmlParagraphs(xml), ...extractDrawingMlParagraphs(xml)].filter(
        (l) => l.length > 1 && !seenExtra.has(l),
      );
      if (lines.length > 0) {
        lines.forEach((l) => seenExtra.add(l));
        const label = partPath.replace(/^word\/|\.xml$/gi, '');
        extraBlocks.push(`[${label}]\n${lines.join('\n')}`);
      }
    }

    const diagramFiles = Object.keys(zip.files)
      .filter((p) => /^word\/diagrams\/data\d*\.xml$/i.test(p))
      .sort();
    for (const diagPath of diagramFiles) {
      const f = zip.file(diagPath);
      if (!f) continue;
      const xml = await f.async('string');
      const lines = extractDrawingMlParagraphs(xml).filter((l) => !seenExtra.has(l));
      if (lines.length > 0) {
        lines.forEach((l) => seenExtra.add(l));
        extraBlocks.push(`[SmartArt Diagram]\n${lines.join('\n')}`);
      }
    }

    const chartFiles = Object.keys(zip.files)
      .filter((p) => /^word\/charts\/chart\d+\.xml$/i.test(p))
      .sort();
    for (const chartPath of chartFiles) {
      const f = zip.file(chartPath);
      if (!f) continue;
      hasCharts = true;
      const xml = await f.async('string');
      const lines = formatChartSummaryLines(parseOoxmlChartXml(xml, chartPath));
      if (lines.length > 0) {
        extraBlocks.push(lines.join('\n'));
      }
    }

    if (extraBlocks.length > 0) {
      text = [text, ...extraBlocks].filter(Boolean).join('\n\n');
    }
  } catch {
    // ignore zip supplement errors
  }

  return {
    text: text.trim(),
    pageCount: Math.max(1, Math.ceil(text.length / 2600)),
    pageUnit: 'Page',
    hasCharts,
    embeddedMediaCount,
  };
}

/**
 * Extracts embedded charts and drawing textboxes from `.xlsx` zip archives cleanly.
 */
export async function extractExcelVisualsMetadata(
  data: ArrayBuffer | Uint8Array,
): Promise<{ charts: ExtractedChartSummary[]; drawingTexts: string[]; comments: string[] }> {
  const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  const charts: ExtractedChartSummary[] = [];
  const drawingTexts: string[] = [];
  const comments: string[] = [];

  if (uint8.length < 4 || uint8[0] !== 0x50 || uint8[1] !== 0x4b) {
    return { charts, drawingTexts, comments };
  }

  try {
    const zip = await JSZip.loadAsync(uint8);
    const chartPaths = Object.keys(zip.files)
      .filter((p) => /^xl\/charts\/chart\d+\.xml$/i.test(p))
      .sort();
    for (const cp of chartPaths) {
      const f = zip.file(cp);
      if (!f) continue;
      const xml = await f.async('string');
      charts.push(parseOoxmlChartXml(xml, cp));
    }

    const drawingPaths = Object.keys(zip.files)
      .filter((p) => /^xl\/drawings\/drawing\d+\.xml$/i.test(p))
      .sort();
    for (const dp of drawingPaths) {
      const f = zip.file(dp);
      if (!f) continue;
      const xml = await f.async('string');
      drawingTexts.push(...extractDrawingMlParagraphs(xml));
    }

    const commentPaths = Object.keys(zip.files)
      .filter((p) => /^xl\/comments\d*\.xml$/i.test(p))
      .sort();
    for (const cmp of commentPaths) {
      const f = zip.file(cmp);
      if (!f) continue;
      const xml = await f.async('string');
      const tMatches = xml.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
      for (const m of tMatches) {
        const clean = decodeXmlEntities(m.replace(/<\/?t\b[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
        if (clean) comments.push(clean);
      }
    }
  } catch {
    // ignore zip inspection errors for non-zip spreadsheets (.xls / .csv)
  }

  return { charts, drawingTexts, comments };
}

/**
 * Full XLSX / XLS / CSV extractor across all worksheets with formatted values.
 */
export function extractSpreadsheetFullText(data: ArrayBuffer | Uint8Array): ExtractedDocumentText {
  const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(uint8, { type: 'array', cellDates: true });
  } catch {
    return { text: '', pageCount: 1, pageUnit: 'Sheet' };
  }
  const sheetBlocks: string[] = [];
  let totalChars = 0;
  const MAX_TOTAL_CHARS = 120_000;

  for (let idx = 0; idx < workbook.SheetNames.length; idx++) {
    if (totalChars >= MAX_TOTAL_CHARS) break;
    const sheetName = workbook.SheetNames[idx];
    const ws = workbook.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: false,
      defval: '',
    });
    const lines: string[] = [];

    for (const row of rawRows.slice(0, 1500)) {
      if (!Array.isArray(row)) continue;
      const cells = row.map((c) => String(c ?? '').replace(/\s+/g, ' ').trim());
      if (cells.some((c) => c.length > 0)) {
        while (cells.length > 0 && cells[cells.length - 1] === '') {
          cells.pop();
        }
        const line = cells.join(' | ');
        lines.push(line);
        totalChars += line.length + 1;
        if (totalChars >= MAX_TOTAL_CHARS) break;
      }
    }

    if (lines.length > 0) {
      sheetBlocks.push(`[Sheet ${idx + 1}: ${sheetName}]\n${lines.join('\n')}`);
    }
  }

  return {
    text: sheetBlocks.join('\n\n'),
    pageCount: workbook.SheetNames.length || 1,
    pageUnit: 'Sheet',
  };
}

/**
 * Detects whether stored `documents.content` is a legacy placeholder rather than real extracted text.
 */
export function isPlaceholderExtractedContent(content: string | null | undefined): boolean {
  const trimmed = (content || '').trim();
  if (!trimmed || trimmed.length < 60) return true;
  if (/\[Presentation Document:[^\]]+\]\s*\(\d+\s+slides\)/i.test(trimmed) && trimmed.length < 300) {
    return true;
  }
  if (
    /Executive Summary & Background[\s\S]*Core Multi-Region Architecture[\s\S]*MAS TRM & Regulatory Compliance Sign-off/i.test(
      trimmed,
    ) &&
    trimmed.length < 400
  ) {
    return true;
  }
  if (/^Uploaded file ".*" \(.*, \d+ bytes\)\.?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Unified isomorphic extractor for PPTX/PPT, DOCX/DOC, XLSX/XLS/CSV, and plain text/Markdown/JSON buffers.
 * (PDF uses extractPdfFullTextServer on Node or extractPdfFullTextBrowser in browser.)
 */
export async function extractFullTextFromBuffer(
  data: ArrayBuffer | Uint8Array,
  fileName: string,
  mimeType = '',
): Promise<ExtractedDocumentText | null> {
  const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
  const mime = (mimeType || '').toLowerCase();

  if (ext === 'pptx' || ext === 'ppt' || mime.includes('presentationml') || mime.includes('powerpoint')) {
    return extractPptxFullText(data);
  }
  if (ext === 'docx' || ext === 'doc' || mime.includes('wordprocessingml') || mime.includes('msword')) {
    return extractDocxFullText(data);
  }
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || mime.includes('spreadsheetml') || mime.includes('ms-excel')) {
    const base = extractSpreadsheetFullText(data);
    let baseText = base.text;
    if (!baseText && (ext === 'xlsx' || mime.includes('spreadsheetml'))) {
      try {
        const zip = await JSZip.loadAsync(data);
        const xmlTexts: string[] = [];
        for (const [entryPath, file] of Object.entries(zip.files)) {
          if (file.dir) continue;
          if (/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/i.test(entryPath)) {
            const xml = await file.async('string');
            const stripped = xml
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (stripped) xmlTexts.push(stripped);
          }
        }
        if (xmlTexts.length > 0) {
          baseText = xmlTexts.join('\n').slice(0, 120_000);
        }
      } catch {
        // non-zip or unreadable archive
      }
    }
    const visuals = await extractExcelVisualsMetadata(data);
    const extraParts: string[] = [];
    for (const ch of visuals.charts) {
      extraParts.push(formatChartSummaryLines(ch).join('\n'));
    }
    if (visuals.drawingTexts.length > 0) {
      extraParts.push(`[Workbook Diagrams & Callouts]\n${Array.from(new Set(visuals.drawingTexts)).join('\n')}`);
    }
    if (visuals.comments.length > 0) {
      extraParts.push(`[Workbook Cell Comments]\n${Array.from(new Set(visuals.comments)).join('\n')}`);
    }
    return {
      ...base,
      text: [baseText, ...extraParts].filter(Boolean).join('\n\n'),
      hasCharts: visuals.charts.length > 0,
    };
  }
  if (
    ['md', 'txt', 'csv', 'json', 'eml', 'xml', 'html'].includes(ext) ||
    mime.startsWith('text/') ||
    mime === 'application/json'
  ) {
    const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);
    const text = new TextDecoder('utf-8').decode(uint8).trim();
    return {
      text,
      pageCount: Math.max(1, Math.ceil(text.length / 2600)),
      pageUnit: 'Page',
    };
  }

  return null;
}
