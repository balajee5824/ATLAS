import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

export interface ExtractedDocumentText {
  text: string;
  pageCount: number;
  pageUnit: 'Slide' | 'Page' | 'Sheet';
  hasSpeakerNotes?: boolean;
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

/**
 * Extracts all readable paragraphs from an Office Open XML part containing DrawingML `<a:p>` / `<a:t>` nodes
 * (used for PPTX slides, slide tables, SmartArt diagrams, and speaker notes).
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
 * Extracts readable paragraphs from WordprocessingML `<w:p>` / `<w:t>` nodes as a fallback when mammoth returns empty.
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
 * Full-deck PPTX extractor: reads every slide in numeric order (titles, body shapes, tables, diagrams)
 * plus any linked speaker notes (`notesSlide*.xml`) as one combined document.
 */
export async function extractPptxFullText(data: ArrayBuffer | Uint8Array): Promise<ExtractedDocumentText> {
  const zip = await JSZip.loadAsync(data);

  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const match = path.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return match ? { path, num: Number(match[1]) } : null;
    })
    .filter((entry): entry is { path: string; num: number } => entry !== null)
    .sort((a, b) => a.num - b.num);

  const slideBlocks: string[] = [];
  let hasSpeakerNotes = false;

  for (const slide of slideEntries) {
    const slideFile = zip.file(slide.path);
    if (!slideFile) continue;

    const slideXml = await slideFile.async('string');
    const slideLines = extractDrawingMlParagraphs(slideXml);

    // Also pull linked SmartArt diagram data and speaker notes from the slide's .rels file if present
    const relsPath = `ppt/slides/_rels/slide${slide.num}.xml.rels`;
    const relsFile = zip.file(relsPath);
    const diagramLines: string[] = [];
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
            // Strip pure slide number placeholders (`<a:fld type="slidenum">`)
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
        }
      }
    } else {
      // Fallback: check matching notesSlideN.xml by index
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

    // Deduplicate identical consecutive lines while preserving document order
    const combinedBody: string[] = [];
    const seenOnSlide = new Set<string>();
    for (const line of [...slideLines, ...diagramLines]) {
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
  };
}

/**
 * Full DOCX extractor: uses mammoth (works in Node Buffer and browser ArrayBuffer)
 * with direct Word XML fallback to capture headers, tables, and body paragraphs.
 */
export async function extractDocxFullText(data: ArrayBuffer | Uint8Array): Promise<ExtractedDocumentText> {
  const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  let text = '';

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

  if (text.length < 40) {
    try {
      const zip = await JSZip.loadAsync(uint8);
      const docXmlFile = zip.file('word/document.xml');
      if (docXmlFile) {
        const xml = await docXmlFile.async('string');
        const paragraphs = extractWordXmlParagraphs(xml);
        if (paragraphs.length > 0) {
          text = paragraphs.join('\n');
        }
      }
    } catch {
      // ignore fallback errors
    }
  }

  return {
    text: text.trim(),
    pageCount: Math.max(1, Math.ceil(text.length / 2600)),
    pageUnit: 'Page',
  };
}

/**
 * Full XLSX / XLS / CSV extractor across all worksheets.
 */
export function extractSpreadsheetFullText(data: ArrayBuffer | Uint8Array): ExtractedDocumentText {
  const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  const workbook = XLSX.read(uint8, { type: 'array' });
  const sheetBlocks: string[] = [];

  for (let idx = 0; idx < workbook.SheetNames.length; idx++) {
    const sheetName = workbook.SheetNames[idx];
    const ws = workbook.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    const lines: string[] = [];

    for (const row of rawRows.slice(0, 400)) {
      if (!Array.isArray(row)) continue;
      const cells = row.map((c) => String(c ?? '').replace(/\s+/g, ' ').trim());
      if (cells.some((c) => c.length > 0)) {
        // Trim trailing empty cells
        while (cells.length > 0 && cells[cells.length - 1] === '') {
          cells.pop();
        }
        lines.push(cells.join(' | '));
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
 * Unified isomorphic extractor for PPTX, DOCX, XLSX/XLS, and plain text/Markdown/CSV/JSON buffers.
 * (PDF is handled via pdfjs-dist on client or direct Gemini PDF document input on server.)
 */
export async function extractFullTextFromBuffer(
  data: ArrayBuffer | Uint8Array,
  fileName: string,
  mimeType = '',
): Promise<ExtractedDocumentText | null> {
  const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
  const mime = (mimeType || '').toLowerCase();

  if (ext === 'pptx' || mime.includes('presentationml')) {
    return extractPptxFullText(data);
  }
  if (ext === 'docx' || mime.includes('wordprocessingml')) {
    return extractDocxFullText(data);
  }
  if (ext === 'xlsx' || ext === 'xls' || mime.includes('spreadsheetml') || mime.includes('ms-excel')) {
    return extractSpreadsheetFullText(data);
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
