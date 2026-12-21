import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { ExtractedDocumentText } from './extractDocumentText.ts';

/**
 * Deterministic Node/server-side PDF text extractor using pdfjs-dist legacy build.
 * Extracts text across up to 150 pages without requiring worker threads or LLM calls.
 */
export async function extractPdfFullTextServer(
  data: ArrayBuffer | Uint8Array | Buffer,
): Promise<ExtractedDocumentText> {
  const uint8 =
    data instanceof Uint8Array
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(uint8),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  try {
    const pdfDoc = await loadingTask.promise;
    const chunks: string[] = [];
    const maxPages = Math.min(pdfDoc.numPages, 150);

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

    return {
      text: chunks.join('\n\n'),
      pageCount: pdfDoc.numPages || 1,
      pageUnit: 'Page',
    };
  } catch {
    return {
      text: '',
      pageCount: 1,
      pageUnit: 'Page',
    };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}
