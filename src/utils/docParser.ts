import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  extractDocxFullText,
  extractPptxFullText,
  extractSpreadsheetFullText,
} from './extractDocumentText';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedDocResult {
  title: string;
  content: string;
  docType: string;
  mimeType: string;
  sheets?: Array<{ name: string; headers: string[]; rows: string[][] }>;
  htmlContent?: string;
  slides?: Array<{ slideNumber: number; title: string; bullets: string[] }>;
}

export async function extractPdfFullTextBrowser(arrayBuffer: ArrayBuffer): Promise<{ text: string; pageCount: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer.slice(0)) });
  try {
    const pdfDoc = await loadingTask.promise;
    const chunks: string[] = [];
    const maxPages = Math.min(pdfDoc.numPages, 120);
    for (let p = 1; p <= maxPages; p++) {
      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) {
        chunks.push(`[Page ${p}]\n${pageText}`);
      }
    }
    return { text: chunks.join('\n\n'), pageCount: pdfDoc.numPages };
  } finally {
    loadingTask.destroy().catch(() => {});
  }
}

export async function parseUploadedFileContent(file: File): Promise<ParsedDocResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const title = file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');

  if (ext === 'docx') {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const [extracted, htmlRes] = await Promise.all([
        extractDocxFullText(arrayBuffer),
        mammoth.convertToHtml({ arrayBuffer }).catch(() => ({ value: '' })),
      ]);
      return {
        title,
        content: extracted.text || `# ${title}\n\n[Word Document: ${file.name}]`,
        docType: 'quote_template',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        htmlContent: htmlRes.value || undefined,
      };
    } catch {
      return {
        title,
        content: `# ${title}\n\n[Word Document: ${file.name}]`,
        docType: 'quote_template',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      };
    }
  }

  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
      const sheets: Array<{ name: string; headers: string[]; rows: string[][] }> = [];

      for (const sheetName of workbook.SheetNames) {
        const worksheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
          header: 1,
          raw: false,
          defval: '',
        });
        const nonEmptyRows = jsonData.filter(
          (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== ''),
        );
        const rawHeaders = (nonEmptyRows[0] as unknown[]) || ['Column A', 'Column B', 'Column C'];
        const headers = rawHeaders.map((h, i) => {
          const val = String(h ?? '').trim();
          return val || `Col ${i + 1}`;
        });
        const rows = nonEmptyRows
          .slice(1, 500)
          .map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? '')) : []));

        sheets.push({
          name: sheetName,
          headers: headers.length ? headers : ['Item', 'Value', 'Status'],
          rows,
        });
      }

      const fullExtracted = extractSpreadsheetFullText(arrayBuffer);

      return {
        title,
        content: fullExtracted.text || `# Spreadsheet Workbook: ${file.name}`,
        docType: 'spreadsheet',
        mimeType:
          ext === 'csv'
            ? 'text/csv'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sheets,
      };
    } catch {
      return {
        title,
        content: `# Spreadsheet: ${file.name}`,
        docType: 'spreadsheet',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    }
  }

  if (ext === 'pdf') {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const extracted = await extractPdfFullTextBrowser(arrayBuffer);
      return {
        title,
        content: extracted.text || `# ${title}\n\n[PDF Document: ${file.name}] (${extracted.pageCount} pages)`,
        docType: 'case_study',
        mimeType: 'application/pdf',
      };
    } catch (err) {
      console.warn('PDF text extraction error:', err);
      return {
        title,
        content: `# ${title}\n\n[PDF Document: ${file.name}]`,
        docType: 'case_study',
        mimeType: 'application/pdf',
      };
    }
  }

  if (ext === 'pptx' || ext === 'ppt') {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const extracted = await extractPptxFullText(arrayBuffer);
      return {
        title,
        content:
          extracted.text ||
          `# ${title}\n\n[Presentation Document: ${file.name}] (${extracted.pageCount} slides)`,
        docType: 'presentation',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      };
    } catch (err) {
      console.warn('PPTX parsing error:', err);
      return {
        title,
        content: `# ${title}\n\n[Presentation Document: ${file.name}]`,
        docType: 'presentation',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      };
    }
  }

  // Fallback text/markdown
  try {
    const text = await file.text();
    return {
      title,
      content: text || `[Uploaded file: ${file.name}]`,
      docType: 'pitch_deck',
      mimeType: file.type || 'text/plain',
    };
  } catch {
    return {
      title,
      content: `[Uploaded file: ${file.name}]`,
      docType: 'pitch_deck',
      mimeType: file.type || 'text/plain',
    };
  }
}
