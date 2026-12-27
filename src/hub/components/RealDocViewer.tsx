import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Search,
  StickyNote,
  ZoomIn,
  ZoomOut,
  ExternalLink,
  Maximize2,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import * as XLSX from 'xlsx';
import * as docxPreview from 'docx-preview';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import DOMPurify from 'dompurify';
import type { HubDocument } from '../types';
import { getDemoFileData } from '../lib/demoStorage';
import { authFetch, isSessionExpiredError } from '../../lib/firebase';
import { PptxViewer } from '@meshesha/pptxjs';
import '@meshesha/pptxjs/style.css';
import { GleanLogoMark } from './GleanBrand';
import { DocumentChatPanel } from './DocumentChatPanel';
import { DocumentAnnotationsPanel } from './DocumentAnnotationsPanel';
import {
  extractExcelVisualsMetadata,
  extractOle2ReadableText,
  extractPptxFullText,
  extractSpreadsheetFullText,
  isOle2Binary,
  type ExtractedChartSummary,
} from '../../utils/extractDocumentText';
import { computeFitToWidthScale, sanitizeExcelSheetData } from '../../utils/viewerLayout';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({ pdfDoc, pageNumber, targetWidth }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number>(11 / 8.5);
  const [rendering, setRendering] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      setRendering(true);
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
        }
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1 });
        if (baseVp.width > 0 && baseVp.height > 0) {
          setAspectRatio(baseVp.height / baseVp.width);
        }

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const safeTargetW = Math.max(240, targetWidth);
        const cssScale = safeTargetW / baseVp.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: cssScale * dpr });

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);

        const renderTask = page.render({ canvas, canvasContext: ctx, viewport });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
      } catch (err) {
        if (!cancelled && !(err instanceof Error && err.name === 'RenderingCancelledException')) {
          console.warn(`PDF page ${pageNumber} render error:`, err);
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }, 40);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, targetWidth]);

  const cssWidth = Math.max(240, Math.floor(targetWidth));
  const cssHeight = Math.max(100, Math.floor(cssWidth * aspectRatio));

  return (
    <div
      data-pdf-page={pageNumber}
      style={{ width: `${cssWidth}px`, height: `${cssHeight}px` }}
      className="bg-white rounded-lg shadow-[0_4px_20px_rgba(15,23,42,0.10)] border border-slate-200 overflow-hidden relative shrink-0"
    >
      <canvas
        ref={canvasRef}
        style={{ width: `${cssWidth}px`, height: `${cssHeight}px` }}
        className="block"
      />
      {rendering && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-white/40">
          <span className="p-2 rounded-full bg-white/90 shadow-sm border border-slate-200">
            <Loader2 className="w-4 h-4 animate-spin text-[#2F55FA]" />
          </span>
        </div>
      )}
    </div>
  );
};

export interface RealDocVersionOverride {
  versionId: number;
  versionNumber: number;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  content: string;
  title: string;
}

interface RealDocViewerProps {
  document: HubDocument;
  versionOverride?: RealDocVersionOverride | null;
  previewMode?: boolean;
  sessionVersion?: number;
  initialChatOpen?: boolean;
  autoSummarize?: boolean;
  embedded?: boolean;
  onExpandFullscreen?: () => void;
  onRequireSignIn?: () => void;
  onClose?: () => void;
  onDownload: () => void;
}

const SAMPLE_EXCEL_URL = '/assets/sample-docs/1CH-Commercial-Quotation-Template-v2.xlsx';

export const RealDocViewer: React.FC<RealDocViewerProps> = ({
  document: doc,
  versionOverride = null,
  previewMode = false,
  sessionVersion = 0,
  initialChatOpen = false,
  autoSummarize = false,
  embedded = false,
  onExpandFullscreen,
  onRequireSignIn,
  onClose,
  onDownload,
}) => {
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(100);
  const [chatOpen, setChatOpen] = useState<boolean>(initialChatOpen);
  const [annotationsOpen, setAnnotationsOpen] = useState<boolean>(false);
  const pinchStateRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const zoomRef = useRef<number>(100);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const handleStageTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStateRef.current = {
        startDist: Math.hypot(dx, dy) || 1,
        startZoom: zoomRef.current,
      };
    }
  };

  const handleStageTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStateRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0) {
        const nextZoom = Math.round(
          Math.max(50, Math.min(250, pinchStateRef.current.startZoom * (dist / pinchStateRef.current.startDist))),
        );
        setZoom(nextZoom);
      }
    }
  };

  const handleStageTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current = null;
    }
  };

  const [loading, setLoading] = useState<boolean>(true);
  const [loadingStage, setLoadingStage] = useState<string>('Preparing document...');
  const [parseError, setParseError] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorNeedsAuth, setErrorNeedsAuth] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const lastSessionVersionRef = useRef<number>(sessionVersion);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [docxBuffer, setDocxBuffer] = useState<ArrayBuffer | null>(null);
  const [sourceBuffer, setSourceBuffer] = useState<ArrayBuffer | null>(null);
  const [extractedContext, setExtractedContext] = useState<string>('');
  const [textContent, setTextContent] = useState<string>('');
  const [forceTextFallback, setForceTextFallback] = useState<boolean>(false);
  const [originalFileMissing, setOriginalFileMissing] = useState<boolean>(false);

  // Specific renderers state
  const [nativeSlideSize, setNativeSlideSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 540,
  });
  const [nativeDocxSize, setNativeDocxSize] = useState<{ width: number; height: number }>({
    width: 816,
    height: 1056,
  });
  const [excelSheets, setExcelSheets] = useState<Array<{ name: string; headers: string[]; rows: string[][] }>>([]);
  const [excelVisuals, setExcelVisuals] = useState<{
    charts: ExtractedChartSummary[];
    drawingTexts: string[];
    comments: string[];
  } | null>(null);
  const [pptxParsedSlides, setPptxParsedSlides] = useState<Array<{ num: number; text: string; notes: string }>>([]);
  const [pptxRenderFallback, setPptxRenderFallback] = useState<boolean>(false);
  const [showSpeakerNotes, setShowSpeakerNotes] = useState<boolean>(false);
  const [activeSheet, setActiveSheet] = useState<number>(0);
  const [sheetSearch, setSheetSearch] = useState<string>('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  const viewerRootRef = useRef<HTMLDivElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const pdfScrollRef = useRef<HTMLDivElement>(null);
  const docxScrollRef = useRef<HTMLDivElement>(null);
  const pptxScrollRef = useRef<HTMLDivElement>(null);
  const docxContainerRef = useRef<HTMLDivElement>(null);
  const docxRenderedDocIdRef = useRef<string | null>(null);
  const pptxContainerRef = useRef<HTMLDivElement>(null);
  const programmaticScrollUntilRef = useRef<number>(0);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 620,
  });
  const [scrollViewportWidth, setScrollViewportWidth] = useState<number>(0);

  const effectiveFileName = versionOverride?.fileName || doc.fileName || doc.title || '';
  const effectiveMimeType = versionOverride?.mimeType || doc.mimeType || '';
  const effectiveTitle = versionOverride?.title || doc.title || '';
  const effectiveContent = versionOverride?.content ?? doc.content ?? '';
  const versionKey = `${doc.id}-v${versionOverride?.versionId ?? doc.currentVersion}`;
  const rawExt = effectiveFileName.split('.').pop()?.toLowerCase() || '';

  const isImage =
    ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(rawExt) ||
    effectiveMimeType.startsWith('image/');

  const fileFormat = useMemo<'image' | 'pdf' | 'excel' | 'word' | 'ppt' | 'text'>(() => {
    if (isImage) return 'image';
    if (rawExt === 'pdf') return 'pdf';
    if (rawExt === 'xlsx' || rawExt === 'xls' || rawExt === 'csv') return 'excel';
    if (rawExt === 'docx' || rawExt === 'doc') return 'word';
    if (rawExt === 'pptx' || rawExt === 'ppt') return 'ppt';
    if (['txt', 'md', 'markdown', 'json', 'log'].includes(rawExt)) return 'text';

    if (effectiveMimeType.includes('pdf')) return 'pdf';
    if (effectiveMimeType.includes('sheet') || effectiveMimeType.includes('excel')) return 'excel';
    if (effectiveMimeType.includes('word') || effectiveMimeType.includes('wordprocessingml')) return 'word';
    if (effectiveMimeType.includes('presentation') || effectiveMimeType.includes('powerpoint')) return 'ppt';
    if (effectiveMimeType.includes('text/plain') || effectiveMimeType.includes('text/markdown')) return 'text';

    if (doc.docType === 'case_study') return 'pdf';
    if (doc.docType === 'spreadsheet') return 'excel';
    if (doc.docType === 'presentation' || doc.docType === 'pitch_deck' || doc.tags?.includes('deck')) return 'ppt';
    if (!effectiveFileName.includes('.')) return 'text';
    return 'word';
  }, [rawExt, effectiveMimeType, doc.docType, doc.tags, isImage, effectiveFileName]);

  const pageUnit: 'Slide' | 'Page' | 'Sheet' | 'Image' =
    fileFormat === 'ppt' ? 'Slide' : fileFormat === 'excel' ? 'Sheet' : fileFormat === 'image' ? 'Image' : 'Page';

  const isServerDoc = useMemo(() => {
    return Number.isInteger(doc.id) && doc.id > 0 && doc.id <= 2147483647;
  }, [doc.id]);

  const rawFileUrl = useMemo(() => {
    if (versionOverride?.versionId) {
      return `/api/documents/${doc.id}/versions/${versionOverride.versionId}/raw-file`;
    }
    return `/api/documents/${doc.id}/raw-file`;
  }, [doc.id, versionOverride?.versionId]);

  const [effectiveFileUrl, setEffectiveFileUrl] = useState<string>('');
  const activeBlobUrlRef = useRef<string | null>(null);

  // Revoke active blob URL when unmounting or when document/version changes
  useEffect(() => {
    return () => {
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
    };
  }, [versionKey]);

  useEffect(() => {
    setCurrentPage(1);
    setTotalPages(1);
    setZoom(100);
    setScrollViewportWidth(0);
    setNativeSlideSize({ width: 960, height: 540 });
    setNativeDocxSize({ width: 816, height: 1056 });
    setExtractedContext('');
    setTextContent('');
    setForceTextFallback(false);
    setOriginalFileMissing(false);
    setDocxBuffer(null);
    setSourceBuffer(null);
    setExcelSheets([]);
    setExcelVisuals(null);
    setPptxParsedSlides([]);
    setPptxRenderFallback(false);
    setShowSpeakerNotes(false);
    setActiveSheet(0);
    setSheetSearch('');
    setImageUrl(null);
    setParseError(false);
    setErrorMessage(null);
    setErrorNeedsAuth(false);
    setEffectiveFileUrl('');
    docxRenderedDocIdRef.current = null;
    if (initialChatOpen) {
      setChatOpen(true);
    }
  }, [versionKey, initialChatOpen]);

  // Reclaim PDF.js worker/document memory when switching documents or unmounting
  useEffect(() => {
    const activePdf = pdfDoc;
    return () => {
      if (activePdf) {
        const destroyFn = (activePdf as unknown as { destroy?: () => Promise<void> }).destroy;
        if (typeof destroyFn === 'function') {
          destroyFn.call(activePdf).catch(() => {});
        } else {
          activePdf.cleanup?.();
        }
      }
    };
  }, [pdfDoc]);

  useEffect(() => {
    if (sessionVersion !== lastSessionVersionRef.current) {
      lastSessionVersionRef.current = sessionVersion;
      if (parseError || errorNeedsAuth) {
        setReloadNonce((n) => n + 1);
      }
    }
  }, [sessionVersion, parseError, errorNeedsAuth]);

  const getRenderedPptxSlides = useCallback((): HTMLElement[] => {
    const container = pptxContainerRef.current;
    if (!container) return [];
    const wraps = Array.from(container.querySelectorAll<HTMLElement>('.pptxjs-slide-wrap'));
    if (wraps.length > 0) return wraps;
    return Array.from(container.querySelectorAll<HTMLElement>('.slide'));
  }, []);

  useEffect(() => {
    if (loading || forceTextFallback || pptxRenderFallback || fileFormat !== 'ppt' || !pptxContainerRef.current) return;
    if (!sourceBuffer || sourceBuffer.byteLength === 0) return;

    if (isOle2Binary(sourceBuffer)) {
      const legacyText = extractOle2ReadableText(sourceBuffer);
      setTextContent(legacyText || effectiveContent);
      setExtractedContext((prev) => prev || legacyText || effectiveContent);
      setForceTextFallback(true);
      return;
    }

    let active = true;
    let reportedError = false;
    const container = pptxContainerRef.current;
    container.innerHTML = '';

    const viewer = new PptxViewer(container, {
      mode: 'list',
      scale: 'fit',
      keyboard: false,
      showProgress: false,
    });

    // RealDocViewer drives fit-to-width scaling via --atlas-pptx-scale and a RAF-scheduled ResizeObserver
    (viewer as unknown as { resizeObserver?: { disconnect?: () => void } }).resizeObserver?.disconnect?.();

    const handleRenderFailure = (err: unknown) => {
      if (!active || reportedError) return;
      reportedError = true;
      console.warn('pptxjs render warning, checking extracted fallback:', err);
      if (pptxParsedSlides.length > 0 || (effectiveContent && effectiveContent.trim().length > 40)) {
        setPptxRenderFallback(true);
        return;
      }
      setParseError(true);
      setErrorMessage(err instanceof Error ? err.message : 'Failed to render PowerPoint presentation.');
    };

    viewer.on('error', ({ error }) => {
      handleRenderFailure(error);
    });

    viewer.on('load', ({ presentation }) => {
      if (!active) return;
      const w = presentation?.width || 960;
      const h = presentation?.height || 540;
      setNativeSlideSize({ width: w, height: h });

      const renderedSlides = getRenderedPptxSlides();
      const count = presentation?.slides?.length || renderedSlides.length;
      if (count > 0) {
        setTotalPages(count);
      } else if (pptxParsedSlides.length > 0) {
        setPptxRenderFallback(true);
      }

      // Populate AI Q&A context from rendered slides only if full XML slide+notes extraction wasn't already loaded
      if (renderedSlides.length > 0) {
        setExtractedContext((prev) => {
          if (prev && prev.length > 100) return prev;
          const texts: string[] = [];
          renderedSlides.forEach((el, idx) => {
            const text = (el.innerText || '').trim();
            if (text) texts.push(`[Slide ${idx + 1}]\n${text}`);
          });
          return texts.length > 0 ? texts.join('\n\n') : prev;
        });
      }
    });

    // Load directly from an in-memory ArrayBuffer copy so pptxjs never fetches a revokable blob: URL
    viewer.load(sourceBuffer.slice(0)).catch(handleRenderFailure);

    return () => {
      active = false;
      try {
        viewer.destroy();
      } catch {
        // ignore teardown error
      }
      container.innerHTML = '';
    };
  }, [loading, forceTextFallback, pptxRenderFallback, fileFormat, versionKey, sourceBuffer, pptxParsedSlides.length, effectiveContent, getRenderedPptxSlides]);

  // Sync rendered PPTX slide dimensions & count as pptxjs appends slides naturally
  useEffect(() => {
    if (loading || fileFormat !== 'ppt' || !pptxContainerRef.current) return;
    const host = pptxContainerRef.current;
    const syncSlideMetrics = () => {
      const renderedSlides = getRenderedPptxSlides();
      if (renderedSlides.length > 0) {
        setTotalPages((prev) => (prev !== renderedSlides.length ? renderedSlides.length : prev));
      }
      let nativeW = 0;
      let nativeH = 0;
      renderedSlides.forEach((wrap) => {
        const inlineW = parseFloat(wrap.style.getPropertyValue('--pptx-w'));
        const inlineH = parseFloat(wrap.style.getPropertyValue('--pptx-h'));
        const innerSlide = wrap.querySelector<HTMLElement>(':scope > .slide');
        const slideW = inlineW > 0 ? inlineW : innerSlide?.offsetWidth || 0;
        const slideH = inlineH > 0 ? inlineH : innerSlide?.offsetHeight || 0;
        if (slideW > 0 && !(inlineW > 0)) {
          wrap.style.setProperty('--pptx-w', `${slideW}px`);
        }
        if (slideH > 0 && !(inlineH > 0)) {
          wrap.style.setProperty('--pptx-h', `${slideH}px`);
        }
        if (slideW > nativeW) nativeW = slideW;
        if (slideH > nativeH) nativeH = slideH;
      });
      if (nativeW > 0 && nativeH > 0) {
        setNativeSlideSize((prev) =>
          Math.abs(prev.width - nativeW) > 1 || Math.abs(prev.height - nativeH) > 1
            ? { width: nativeW, height: nativeH }
            : prev,
        );
      }
    };
    let rafId: number | null = null;
    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncSlideMetrics();
      });
    };
    syncSlideMetrics();
    const mutationObserver =
      typeof MutationObserver !== 'undefined' ? new MutationObserver(scheduleSync) : null;
    mutationObserver?.observe(host, { childList: true, subtree: true });
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleSync) : null;
    resizeObserver?.observe(host);
    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [loading, fileFormat, versionKey, getRenderedPptxSlides]);

  // Normalize minimal DOCX archives missing _rels/.rels so docx-preview never crashes,
  // clean empty trailing pages/paragraphs, and wrap each section in a tight CSS-scaled frame.
  useEffect(() => {
    let active = true;
    if (loading || forceTextFallback || fileFormat !== 'word' || !docxContainerRef.current || !docxBuffer) return;
    const renderKey = `${versionKey}:${reloadNonce}`;
    if (docxRenderedDocIdRef.current === renderKey) return;

    if (isOle2Binary(docxBuffer)) {
      const legacyText = extractOle2ReadableText(docxBuffer);
      setTextContent(legacyText || effectiveContent);
      setExtractedContext((prev) => prev || legacyText || effectiveContent);
      setForceTextFallback(true);
      return;
    }

    docxRenderedDocIdRef.current = renderKey;
    const container = docxContainerRef.current;
    let sectionResizeObserver: ResizeObserver | null = null;
    let docxResizeRafId: number | null = null;

    const normalizeDocxArchive = async (rawBuf: ArrayBuffer): Promise<ArrayBuffer> => {
      try {
        const zip = await JSZip.loadAsync(rawBuf.slice(0));
        if (zip.file('word/document.xml') && !zip.file('_rels/.rels')) {
          zip.file(
            '_rels/.rels',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
              '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
              '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
              '</Relationships>',
          );
          return await zip.generateAsync({ type: 'arraybuffer' });
        }
      } catch {
        // Return original buffer if zip inspection fails
      }
      return rawBuf;
    };

    const isNodeVisuallyEmpty = (el: Element): boolean => {
      if (el.querySelector('img, svg, table, canvas, hr, iframe')) return false;
      return (el.textContent || '').replace(/\u00a0/g, ' ').trim().length === 0;
    };

    const syncDocxFrames = () => {
      if (!active || !docxContainerRef.current) return;
      const host = docxContainerRef.current;
      const sections = Array.from(host.querySelectorAll<HTMLElement>('section.docx'));
      let maxSectionW = 0;

      sections.forEach((sec) => {
        const secW = sec.offsetWidth || parseFloat(sec.style.width) || 816;
        const secH = Math.max(sec.offsetHeight || sec.scrollHeight || 120, 80);
        maxSectionW = Math.max(maxSectionW, secW);
        const frame = sec.parentElement?.classList.contains('docx-page-frame')
          ? sec.parentElement
          : null;
        if (frame) {
          frame.style.setProperty('--docx-w', `${secW}px`);
          frame.style.setProperty('--docx-h', `${secH}px`);
        }
      });

      if (maxSectionW > 0) {
        setNativeDocxSize((prev) =>
          Math.abs(prev.width - maxSectionW) > 1
            ? { width: maxSectionW, height: prev.height }
            : prev,
        );
      }
      if (sections.length > 0) {
        setTotalPages((prev) => (prev !== sections.length ? sections.length : prev));
      }
    };

    const cleanupAndFrameDocx = () => {
      if (!active || !docxContainerRef.current) return;
      const host = docxContainerRef.current;
      const wrapper = host.querySelector<HTMLElement>('.docx-wrapper');
      const allSections = Array.from(host.querySelectorAll<HTMLElement>('section.docx'));

      // Remove empty trailing sections (e.g. from trailing page breaks) while keeping at least 1 section
      for (let i = allSections.length - 1; i >= 1; i--) {
        if (isNodeVisuallyEmpty(allSections[i])) {
          allSections[i].remove();
        } else {
          break;
        }
      }

      const keptSections = Array.from(host.querySelectorAll<HTMLElement>('section.docx'));
      keptSections.forEach((sec) => {
        if (!sec.style.width || sec.offsetWidth < 300) {
          sec.style.width = '816px';
        }

        // Clamp excessive 72pt+ vertical margins inside rendered Word pages so page gaps stay compact
        const computedStyle = window.getComputedStyle(sec);
        const padTop = parseFloat(computedStyle.paddingTop) || 0;
        const padBottom = parseFloat(computedStyle.paddingBottom) || 0;
        const padLeft = parseFloat(computedStyle.paddingLeft) || 0;
        const padRight = parseFloat(computedStyle.paddingRight) || 0;
        if (padTop > 48 || padTop < 24) sec.style.paddingTop = '40px';
        if (padBottom > 48 || padBottom < 24) sec.style.paddingBottom = '40px';
        if (padLeft < 36) sec.style.paddingLeft = '52px';
        if (padRight < 36) sec.style.paddingRight = '52px';

        // Clear empty header/footer min-heights injected by docx-preview
        sec.querySelectorAll<HTMLElement>(':scope > header, :scope > footer').forEach((hf) => {
          if (isNodeVisuallyEmpty(hf)) {
            hf.style.display = 'none';
          }
        });

        // Clean empty trailing paragraphs and collapse long consecutive blank paragraph runs
        const article = sec.querySelector<HTMLElement>(':scope > article') || sec;
        const paras = Array.from(article.querySelectorAll<HTMLElement>(':scope > p'));
        for (let i = paras.length - 1; i >= 0; i--) {
          if (isNodeVisuallyEmpty(paras[i])) {
            paras[i].remove();
          } else {
            break;
          }
        }
        let emptyRun = 0;
        Array.from(article.querySelectorAll<HTMLElement>(':scope > p')).forEach((p) => {
          if (isNodeVisuallyEmpty(p)) {
            emptyRun += 1;
            if (emptyRun > 1) p.remove();
          } else {
            emptyRun = 0;
          }
        });

        // Wrap each section.docx inside a tight CSS-variable-scaled .docx-page-frame
        if (!sec.parentElement?.classList.contains('docx-page-frame')) {
          const frame = document.createElement('div');
          frame.className = 'docx-page-frame';
          const parentTarget = sec.parentElement || wrapper || host;
          parentTarget.insertBefore(frame, sec);
          frame.appendChild(sec);
        }
      });

      syncDocxFrames();

      if (typeof ResizeObserver !== 'undefined') {
        sectionResizeObserver?.disconnect();
        sectionResizeObserver = new ResizeObserver(() => {
          if (docxResizeRafId !== null) return;
          docxResizeRafId = window.requestAnimationFrame(() => {
            docxResizeRafId = null;
            syncDocxFrames();
          });
        });
        host.querySelectorAll<HTMLElement>('section.docx').forEach((sec) => {
          sectionResizeObserver?.observe(sec);
        });
      }
    };

    const renderMammothFallback = async (buf: ArrayBuffer) => {
      const result = await mammoth.convertToHtml({ arrayBuffer: buf.slice(0) });
      const escapeFallbackHtml = (text: string) =>
        text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      const rawHtml = result.value?.trim()
        ? DOMPurify.sanitize(result.value, { ADD_DATA_URI_TAGS: ['img'] })
        : `<p>${escapeFallbackHtml(doc.content || doc.title || 'Empty Word document')}</p>`;
      container.innerHTML =
        `<div class="docx-wrapper"><section class="docx" style="width: 816px; padding: 40px 52px;"><article class="docx-mammoth-fallback">${rawHtml}</article></section></div>`;
    };

    const runRender = async () => {
      try {
        container.innerHTML = '';
        const docxOptions = {
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: true,
          breakPages: true,
          renderHeaders: true,
          renderFooters: true,
        };

        try {
          // Render directly first to avoid unnecessary zip cloning/repacking on large DOCX files (e.g. 15-30 MB)
          await docxPreview.renderAsync(docxBuffer, container, undefined, docxOptions);
        } catch (firstErr) {
          if (!active) return;
          try {
            const preparedBuffer = await normalizeDocxArchive(docxBuffer);
            if (!active) return;
            container.innerHTML = '';
            await docxPreview.renderAsync(preparedBuffer, container, undefined, docxOptions);
          } catch (primaryErr) {
            console.warn('docx-preview failed, using mammoth HTML fallback:', firstErr, primaryErr);
            if (!active) return;
            await renderMammothFallback(docxBuffer);
          }
        }

        if (!active) return;
        cleanupAndFrameDocx();
        window.requestAnimationFrame(syncDocxFrames);
      } catch (err) {
        console.error('DOCX render error:', err);
        if (!active) return;
        docxRenderedDocIdRef.current = null;
        setParseError(true);
        setErrorMessage(err instanceof Error ? err.message : 'DOCX rendering failed.');
      }
    };

    runRender();

    return () => {
      active = false;
      docxRenderedDocIdRef.current = null;
      sectionResizeObserver?.disconnect();
      if (docxResizeRafId !== null) window.cancelAnimationFrame(docxResizeRafId);
    };
  }, [loading, forceTextFallback, fileFormat, versionKey, reloadNonce, effectiveContent, effectiveTitle, docxBuffer, doc.content, doc.title]);

  // Observe outer shared viewer frame dimensions (handles window resize & sidebar toggle)
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId: number | null = null;
    const updateSize = () => {
      rafId = null;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setStageSize((prev) => (prev.width !== w || prev.height !== h ? { width: w, height: h } : prev));
      }
    };
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateSize);
    };
    updateSize();
    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [chatOpen]);

  // Observe inner scroll container clientWidth for exact fit-to-width (subtracts vertical scrollbar automatically)
  useEffect(() => {
    const scrollEl =
      fileFormat === 'pdf'
        ? pdfScrollRef.current
        : fileFormat === 'word'
          ? docxScrollRef.current
          : fileFormat === 'ppt'
            ? pptxScrollRef.current
            : null;
    if (!scrollEl || typeof ResizeObserver === 'undefined') return;
    let rafId: number | null = null;
    const updateViewportW = () => {
      rafId = null;
      const cw = scrollEl.clientWidth;
      if (cw > 0) {
        setScrollViewportWidth((prev) => (prev !== cw ? cw : prev));
      }
    };
    const scheduleViewportUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateViewportW);
    };
    updateViewportW();
    const observer = new ResizeObserver(scheduleViewportUpdate);
    observer.observe(scrollEl);
    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [fileFormat, loading, chatOpen, versionKey]);

  // Main direct renderer routing by file extension
  useEffect(() => {
    let active = true;
    let activeLoadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    setLoading(true);
    setParseError(false);
    setErrorMessage(null);
    setErrorNeedsAuth(false);
    setPdfDoc(null);
    setForceTextFallback(false);
    setOriginalFileMissing(false);

    const loadAndRenderDirectly = async () => {
      try {
        let localBuffer: ArrayBuffer | null = null;
        let fileUrl = '';
        let serverSentTextFallback = false;

        if (isServerDoc && !previewMode) {
          // 1. Server-persisted document or historical version (authenticated via Bearer + silent refresh)
          fileUrl = rawFileUrl;
          const fetchPath = versionOverride?.versionId
            ? `/api/documents/${doc.id}/versions/${versionOverride.versionId}/raw-file`
            : `/api/documents/${doc.id}/raw-file`;
          let res: Response;
          try {
            res = await authFetch(fetchPath, {
              cache: 'no-store',
            });
          } catch (fetchErr) {
            if (isSessionExpiredError(fetchErr)) {
              if (active) {
                setErrorNeedsAuth(true);
                setParseError(true);
                setErrorMessage('Your session expired. Sign in again to open and render this file.');
                setLoading(false);
              }
              return;
            }
            throw new Error('Unable to reach server to load this file. Check your connection and retry.');
          }
          if (res.ok) {
            if (res.headers.get('X-Atlas-Text-Fallback') === '1') {
              const fallbackText = await res.text();
              const isMissingBinary = res.headers.get('X-Atlas-Original-File-Missing') === '1';
              if (active) {
                setForceTextFallback(true);
                setOriginalFileMissing(isMissingBinary);
                setTextContent(fallbackText || effectiveContent);
                setExtractedContext(fallbackText || effectiveContent);
                setTotalPages(1);
                setCurrentPage(1);
                setEffectiveFileUrl('');
                setLoading(false);
              }
              return;
            }
            const responseMime = (res.headers.get('content-type') || '').split(';')[0].trim();
            localBuffer = await res.arrayBuffer();
            if (!active) return;
            if (localBuffer && localBuffer.byteLength > 0) {
              const resolvedMime =
                (responseMime && responseMime !== 'application/octet-stream' ? responseMime : '') ||
                effectiveMimeType ||
                (fileFormat === 'ppt'
                  ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
                  : fileFormat === 'word'
                    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                    : fileFormat === 'excel'
                      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                      : fileFormat === 'pdf'
                        ? 'application/pdf'
                        : fileFormat === 'text'
                          ? 'text/plain; charset=utf-8'
                          : fileFormat === 'image'
                            ? 'image/png'
                            : 'application/octet-stream');
              const blob = new Blob([localBuffer], { type: resolvedMime });
              if (activeBlobUrlRef.current) {
                URL.revokeObjectURL(activeBlobUrlRef.current);
              }
              fileUrl = URL.createObjectURL(blob);
              activeBlobUrlRef.current = fileUrl;
            }
          } else if (res.status === 403) {
            const errBody = await res.json().catch(() => ({}));
            const msg =
              typeof (errBody as { error?: unknown }).error === 'string'
                ? (errBody as { error: string }).error
                : 'You do not have permission to view this document or version.';
            throw new Error(msg);
          } else if (versionOverride) {
            serverSentTextFallback = true;
          } else {
            throw new Error(`Unable to load file from server (HTTP ${res.status}). Please retry or download the file.`);
          }
        } else if (!versionOverride) {
          // 2. Preview-mode or client-only demo document: read from IndexedDB (demo_files) or public sample assets
          const demoItem = await getDemoFileData(doc.id);
          localBuffer = demoItem?.fileBuffer ?? null;

          if (!localBuffer || localBuffer.byteLength === 0) {
            // Fallback to sample document if not found in local IndexedDB
            let samplePath = '/assets/sample-docs/1CH-Master-Company-Pitch-Deck-v4.pptx';
            if (fileFormat === 'excel') samplePath = '/assets/sample-docs/1CH-Commercial-Quotation-Template-v2.xlsx';
            else if (fileFormat === 'word') samplePath = '/assets/sample-docs/1CH-Standard-Mutual-NDA-2026-v3.docx';
            else if (fileFormat === 'pdf') samplePath = '/assets/sample-docs/1CH-CS-ASEAN-Bank-Migration-v2.pdf';
            else if (fileFormat === 'ppt') {
              samplePath = /Gen.*AI|AWS/i.test(effectiveTitle)
                ? '/assets/sample-docs/Gen-AI-Led-Transformation-on-AWS.pptx'
                : '/assets/sample-docs/1CH-Master-Company-Pitch-Deck-v4.pptx';
            }
            const sampleRes = await fetch(samplePath).catch(() => null);
            if (!active) return;
            if (sampleRes && sampleRes.ok) {
              localBuffer = await sampleRes.arrayBuffer();
              if (!active) return;
            }
          }

          if (localBuffer && localBuffer.byteLength > 0) {
            const mimeType = effectiveMimeType || (
              fileFormat === 'ppt' ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' :
              fileFormat === 'word' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' :
              fileFormat === 'excel' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' :
              fileFormat === 'pdf' ? 'application/pdf' :
              fileFormat === 'text' ? 'text/plain; charset=utf-8' :
              fileFormat === 'image' ? 'image/png' : 'application/octet-stream'
            );
            const blob = new Blob([localBuffer], { type: mimeType });
            if (activeBlobUrlRef.current) {
              URL.revokeObjectURL(activeBlobUrlRef.current);
            }
            fileUrl = URL.createObjectURL(blob);
            activeBlobUrlRef.current = fileUrl;
          }
        } else {
          serverSentTextFallback = true;
        }

        if (serverSentTextFallback) {
          if (active) {
            setForceTextFallback(true);
            setTextContent(effectiveContent);
            setExtractedContext(effectiveContent);
            setTotalPages(1);
            setCurrentPage(1);
            setEffectiveFileUrl(fileUrl.startsWith('blob:') ? fileUrl : '');
            setLoading(false);
          }
          return;
        }

        if (active) {
          setEffectiveFileUrl(fileUrl.startsWith('blob:') ? fileUrl : '');
          if (localBuffer) {
            setSourceBuffer(localBuffer);
          }
        }

        // 0. Plain Text / Markdown Renderer
        if (fileFormat === 'text') {
          setLoadingStage('Loading text document...');
          const decoded =
            localBuffer && localBuffer.byteLength > 0
              ? new TextDecoder().decode(localBuffer)
              : effectiveContent;
          if (active) {
            setTextContent(decoded || effectiveContent);
            setExtractedContext(decoded || effectiveContent);
            setTotalPages(1);
            setCurrentPage(1);
            setLoading(false);
          }
          return;
        }

        // 1. Image Renderer
        if (fileFormat === 'image') {
          setLoadingStage('Loading image...');
          if (!fileUrl) {
            throw new Error('Image binary is unavailable on the server. Please retry or upload a new version.');
          }
          if (active) {
            setImageUrl(fileUrl);
            setTotalPages(1);
            setCurrentPage(1);
            setExtractedContext(`[Image Asset: ${effectiveTitle}]`);
            setLoading(false);
          }
          return;
        }

        // 2. PPTX Renderer using PptxViewer (loaded directly from in-memory ArrayBuffer)
        if (fileFormat === 'ppt') {
          setLoadingStage('Loading PowerPoint presentation...');
          let pptBuf = localBuffer;
          if (!pptBuf || pptBuf.byteLength === 0) {
            if (!isServerDoc || previewMode) {
              const sampleName = /Gen.*AI|AWS/i.test(doc.title)
                ? 'Gen-AI-Led-Transformation-on-AWS.pptx'
                : '1CH-Master-Company-Pitch-Deck-v4.pptx';
              const sampleRes = await fetch(`/assets/sample-docs/${sampleName}`).catch(() => null);
              if (!active) return;
              if (sampleRes && sampleRes.ok) {
                pptBuf = await sampleRes.arrayBuffer();
                if (!active) return;
              }
              if (pptBuf && pptBuf.byteLength > 0 && active) {
                setSourceBuffer(pptBuf);
              }
            }
          }

          if (!pptBuf || pptBuf.byteLength === 0) {
            if (effectiveContent && effectiveContent.trim().length > 20) {
              if (active) {
                setForceTextFallback(true);
                setOriginalFileMissing(true);
                setTextContent(effectiveContent);
                setExtractedContext(effectiveContent);
                setTotalPages(1);
                setCurrentPage(1);
                setLoading(false);
              }
              return;
            }
            throw new Error('PowerPoint source file is empty or missing.');
          }

          // Extract full text of every slide + speaker notes from the PPTX zip immediately
          let fullDeckText = '';
          let extractedSlideCount = 1;
          const parsedSlideEntries: Array<{ num: number; text: string; notes: string }> = [];
          if (pptBuf && pptBuf.byteLength > 0) {
            try {
              const parsedDeck = await extractPptxFullText(pptBuf);
              if (parsedDeck.text) {
                fullDeckText = parsedDeck.text;
                const blocks = fullDeckText.split(/\n{2,}(?=\[Slide \d+\])/);
                blocks.forEach((blk, idx) => {
                  const slideMatch = blk.match(/^\[Slide (\d+)\]\n?([\s\S]*)$/);
                  if (!slideMatch) return;
                  const num = Number(slideMatch[1]) || idx + 1;
                  const bodyAndNotes = slideMatch[2] || '';
                  const notesSplit = bodyAndNotes.split(/\n\[Speaker Notes — Slide \d+\]\n?/);
                  parsedSlideEntries.push({
                    num,
                    text: (notesSplit[0] || '').trim(),
                    notes: (notesSplit[1] || '').trim(),
                  });
                });
              }
              if (parsedDeck.pageCount > 0) extractedSlideCount = parsedDeck.pageCount;
            } catch (err) {
              console.warn('PPTX full-text extraction fallback:', err);
            }
          }

          if (active) {
            if (fullDeckText) setExtractedContext(fullDeckText);
            setPptxParsedSlides(parsedSlideEntries);
            setTotalPages(extractedSlideCount);
            setCurrentPage(1);
            setLoading(false);
          }
          return;
        }

        // 3. XLSX Renderer using SheetJS + chart/drawing/comment extraction
        if (fileFormat === 'excel') {
          setLoadingStage('Parsing spreadsheet workbook...');
          let xlBuf = localBuffer;
          if (!xlBuf || xlBuf.byteLength === 0) {
            if (!isServerDoc || previewMode) {
              const sampleRes = await fetch(SAMPLE_EXCEL_URL).catch(() => null);
              if (sampleRes && sampleRes.ok) {
                xlBuf = await sampleRes.arrayBuffer();
              }
              if (active && xlBuf) setSourceBuffer(xlBuf);
            }
          }
          if (!xlBuf || xlBuf.byteLength === 0) {
            if (effectiveContent && effectiveContent.trim().length > 20) {
              if (active) {
                setForceTextFallback(true);
                setOriginalFileMissing(true);
                setTextContent(effectiveContent);
                setExtractedContext(effectiveContent);
                setTotalPages(1);
                setCurrentPage(1);
                setLoading(false);
              }
              return;
            }
            throw new Error('Spreadsheet source file is empty or missing.');
          }

          const wb = XLSX.read(xlBuf, { type: 'array', cellDates: true });
          const sheets: Array<{ name: string; headers: string[]; rows: string[][] }> = [];
          const contextParts: string[] = [];

          for (const sName of wb.SheetNames) {
            const ws = wb.Sheets[sName];
            const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
              header: 1,
              raw: false,
              defval: '',
            });
            const { headers, rows: bodyRows } = sanitizeExcelSheetData(rawRows);
            sheets.push({
              name: sName,
              headers,
              rows: bodyRows,
            });
            contextParts.push(
              `[Sheet ${sheets.length}: ${sName}]\n${headers.join(' | ')}\n${bodyRows
                .slice(0, 60)
                .map((r) => r.join(' | '))
                .join('\n')}`,
            );
          }

          if (sheets.length === 0) {
            throw new Error('No worksheets found in spreadsheet.');
          }

          const visuals = await extractExcelVisualsMetadata(xlBuf).catch(() => ({
            charts: [],
            drawingTexts: [],
            comments: [],
          }));
          if (!active) return;

          setExcelSheets(sheets);
          setExcelVisuals(visuals);
          setTotalPages(sheets.length);
          setActiveSheet(0);
          const fullSheetText = extractSpreadsheetFullText(xlBuf).text;
          setExtractedContext(fullSheetText || contextParts.join('\n\n'));
          setLoading(false);
          return;
        }

        // 4. DOCX Renderer using docx-preview (mounted via dedicated effect once loading completes)
        if (fileFormat === 'word') {
          setLoadingStage('Rendering DOCX document...');
          let docBuf = localBuffer;
          if (!docBuf || docBuf.byteLength === 0) {
            if (!isServerDoc || previewMode) {
              const sampleRes = await fetch('/assets/sample-docs/1CH-Standard-Mutual-NDA-2026-v3.docx').catch(() => null);
              if (sampleRes && sampleRes.ok) {
                docBuf = await sampleRes.arrayBuffer();
              }
              if (active && docBuf) setSourceBuffer(docBuf);
            }
          }
          if (!docBuf || docBuf.byteLength === 0) {
            if (effectiveContent && effectiveContent.trim().length > 20) {
              if (active) {
                setForceTextFallback(true);
                setOriginalFileMissing(true);
                setTextContent(effectiveContent);
                setExtractedContext(effectiveContent);
                setTotalPages(1);
                setCurrentPage(1);
                setLoading(false);
              }
              return;
            }
            throw new Error('Word document source file is empty or missing.');
          }

          const preExtractedText = (effectiveContent || doc.content || '').trim();
          const shouldSkipBlockingMammoth =
            embedded || (preExtractedText.length > 80 && !isOle2Binary(docBuf));
          const rawText = isOle2Binary(docBuf)
            ? { value: extractOle2ReadableText(docBuf) || preExtractedText || doc.title }
            : shouldSkipBlockingMammoth
              ? { value: preExtractedText || doc.title }
              : await mammoth
                  .extractRawText({ arrayBuffer: docBuf })
                  .catch(() => ({ value: preExtractedText || doc.title }));

          if (active) {
            setDocxBuffer(docBuf);
            setTotalPages(1);
            setCurrentPage(1);
            setExtractedContext(rawText.value || preExtractedText || doc.title);
            setLoading(false);
          }
          return;
        }

        // 5. PDF Renderer using pdfjs-dist
        setLoadingStage('Rendering PDF pages...');
        let pdfBytes = localBuffer;
        if (!pdfBytes || pdfBytes.byteLength === 0) {
          if (!isServerDoc || previewMode) {
            const res = await fetch('/assets/sample-docs/1CH-CS-ASEAN-Bank-Migration-v2.pdf').catch(() => null);
            if (res && res.ok) {
              pdfBytes = await res.arrayBuffer();
            }
            if (active && pdfBytes) setSourceBuffer(pdfBytes);
          }
        }
        if (!pdfBytes || pdfBytes.byteLength === 0) {
          if (effectiveContent && effectiveContent.trim().length > 20) {
            if (active) {
              setForceTextFallback(true);
              setOriginalFileMissing(true);
              setTextContent(effectiveContent);
              setExtractedContext(effectiveContent);
              setTotalPages(1);
              setCurrentPage(1);
              setLoading(false);
            }
            return;
          }
          throw new Error('PDF source file is empty or missing.');
        }

        activeLoadingTask = pdfjsLib.getDocument({ data: new Uint8Array(pdfBytes.slice(0)) });
        const loadedPdfProxy = await activeLoadingTask.promise;
        if (!active) {
          activeLoadingTask.destroy().catch(() => {});
          return;
        }

        setPdfDoc(loadedPdfProxy);
        setTotalPages(loadedPdfProxy.numPages);
        setCurrentPage(1);
        setLoading(false);

        const textChunks: string[] = [];
        for (let p = 1; p <= Math.min(loadedPdfProxy.numPages, 120); p++) {
          if (!active) break;
          const page = await loadedPdfProxy.getPage(p);
          const textContent = await page.getTextContent();
          const pageText = textContent.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (pageText) textChunks.push(`[Page ${p}]\n${pageText}`);
        }
        if (active) {
          setExtractedContext(textChunks.join('\n\n') || doc.content || doc.title);
        }
      } catch (err) {
        if (active) {
          console.warn('Document render error:', err);
          setParseError(true);
          setErrorMessage(err instanceof Error ? err.message : 'File parsing failed.');
          setLoading(false);
        }
      }
    };

    loadAndRenderDirectly();

    return () => {
      active = false;
      if (activeLoadingTask) {
        activeLoadingTask.destroy().catch(() => {});
      }
    };
  }, [versionKey, isServerDoc, previewMode, rawFileUrl, versionOverride?.versionId, fileFormat, effectiveContent, effectiveTitle, effectiveMimeType, doc.id, reloadNonce]);

  const goToPage = useCallback(
    (target: number) => {
      const slides = fileFormat === 'ppt' ? getRenderedPptxSlides() : [];
      const effectiveTotal = fileFormat === 'ppt' && slides.length > 0 ? slides.length : totalPages;
      if (effectiveTotal <= 0) return;
      const clamped = Math.min(Math.max(1, Math.round(target)), effectiveTotal);
      setCurrentPage(clamped);

      if (fileFormat === 'ppt') {
        const targetEl = slides[clamped - 1];
        if (targetEl) {
          programmaticScrollUntilRef.current = Date.now() + 500;
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else if (fileFormat === 'pdf') {
        const pageEl = pdfScrollRef.current?.querySelector<HTMLElement>(`[data-pdf-page="${clamped}"]`);
        pageEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (fileFormat === 'word') {
        const frames = docxContainerRef.current?.querySelectorAll<HTMLElement>('.docx-page-frame');
        const target = frames?.length
          ? frames[clamped - 1]
          : docxContainerRef.current?.querySelectorAll<HTMLElement>('section.docx')?.[clamped - 1];
        if (target) {
          programmaticScrollUntilRef.current = Date.now() + 500;
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    },
    [fileFormat, totalPages, getRenderedPptxSlides],
  );

  // Sync current slide indicator while scrolling through naturally rendered PPTX slides
  const handlePptxScroll = useCallback(() => {
    if (Date.now() < programmaticScrollUntilRef.current) return;
    const container = pptxScrollRef.current;
    if (!container) return;
    const slides = getRenderedPptxSlides();
    if (!slides.length) return;
    const containerTop = container.getBoundingClientRect().top;
    let bestSlide = 1;
    let bestDist = Infinity;
    slides.forEach((el, idx) => {
      const rect = el.getBoundingClientRect();
      const dist = Math.abs(rect.top - containerTop - 16);
      if (dist < bestDist) {
        bestDist = dist;
        bestSlide = idx + 1;
      }
    });
    setCurrentPage((prev) => (prev !== bestSlide ? bestSlide : prev));
  }, [getRenderedPptxSlides]);

  // Sync current page indicator while scrolling multi-page DOCX documents vertically
  const handleDocxScroll = useCallback(() => {
    if (Date.now() < programmaticScrollUntilRef.current) return;
    const scrollEl = docxScrollRef.current;
    const host = docxContainerRef.current;
    if (!scrollEl || !host) return;
    const frames = host.querySelectorAll<HTMLElement>('.docx-page-frame');
    const sections = frames.length ? frames : host.querySelectorAll<HTMLElement>('section.docx');
    if (!sections.length) return;
    const containerTop = scrollEl.getBoundingClientRect().top;
    let bestPage = 1;
    let bestDist = Infinity;
    sections.forEach((el, idx) => {
      const rect = el.getBoundingClientRect();
      const dist = Math.abs(rect.top - containerTop - 16);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = idx + 1;
      }
    });
    setCurrentPage((prev) => (prev !== bestPage ? bestPage : prev));
  }, []);

  // Sync current page indicator while scrolling multi-page PDFs vertically
  const handlePdfScroll = useCallback(() => {
    const container = pdfScrollRef.current;
    if (!container) return;
    const pageEls = container.querySelectorAll<HTMLElement>('[data-pdf-page]');
    if (!pageEls.length) return;
    const containerTop = container.getBoundingClientRect().top;
    let bestPage = 1;
    let bestDist = Infinity;
    pageEls.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const dist = Math.abs(rect.top - containerTop - 24);
      if (dist < bestDist) {
        bestDist = dist;
        const p = Number(el.getAttribute('data-pdf-page'));
        if (p > 0) bestPage = p;
      }
    });
    setCurrentPage((prev) => (prev !== bestPage ? bestPage : prev));
  }, []);

  // Exact fit-to-width target width & scales (recalculated automatically on container resize or drawer toggle)
  const pdfTargetWidth = useMemo(() => {
    const baseWidth = scrollViewportWidth > 0 ? scrollViewportWidth : stageSize.width;
    const availW = Math.max(240, baseWidth - 32);
    return availW * (zoom / 100);
  }, [scrollViewportWidth, stageSize.width, zoom]);

  const docxScale = useMemo(() => {
    if (fileFormat !== 'word') return 1;
    const baseWidth = scrollViewportWidth > 0 ? scrollViewportWidth : stageSize.width;
    return computeFitToWidthScale(baseWidth, nativeDocxSize.width || 816, zoom, 32);
  }, [fileFormat, scrollViewportWidth, stageSize.width, nativeDocxSize.width, zoom]);

  // Per-slide fit-to-width scale applied via CSS variable so every slide wrapper sizes tightly in normal flow
  const pptxScaleRatio = useMemo(() => {
    if (fileFormat !== 'ppt') return 1;
    const baseWidth = scrollViewportWidth > 0 ? scrollViewportWidth : stageSize.width;
    return computeFitToWidthScale(baseWidth, nativeSlideSize.width || 960, zoom, 32);
  }, [fileFormat, scrollViewportWidth, stageSize.width, nativeSlideSize.width, zoom]);

  // Slide navigation and Escape-to-close keyboard shortcuts in full-screen modal (PDF & DOCX use native vertical scrolling)
  useEffect(() => {
    if (embedded) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) {
        e.preventDefault();
        onClose();
        return;
      }
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (fileFormat === 'ppt') {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          e.preventDefault();
          goToPage(currentPage + 1);
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          goToPage(currentPage - 1);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [embedded, fileFormat, currentPage, goToPage, onClose]);

  const handleDownload = () => {
    // Always route server-backed documents and historical versions through onDownload so download audit events & counts are recorded
    if (isServerDoc && !previewMode) {
      onDownload();
      return;
    }
    if (sourceBuffer) {
      const blob = new Blob([sourceBuffer], { type: effectiveMimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = effectiveFileName || `${effectiveTitle}.${rawExt || 'bin'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return;
    }
    onDownload();
  };

  const filteredExcelRows = useMemo(() => {
    const sheet = excelSheets[activeSheet];
    if (!sheet) return [];
    const q = sheetSearch.trim().toLowerCase();
    if (!q) return sheet.rows;
    return sheet.rows.filter((r) => r.some((c) => c.toLowerCase().includes(q)));
  }, [excelSheets, activeSheet, sheetSearch]);

  const viewerNode = (
    <div
      ref={viewerRootRef}
      data-testid={embedded ? 'inline-document-viewer' : 'fullscreen-document-viewer'}
      className={
        embedded
          ? 'w-full h-[760px] min-h-[520px] max-h-[82vh] bg-[#F3F4F6] flex flex-col overflow-hidden'
          : 'atlas-app-shell workspace-theme fixed inset-0 z-50 bg-[#F3F4F6] flex flex-col animate-in fade-in duration-150 overflow-hidden'
      }
    >
      {/* Top Header Bar */}
      {embedded ? (
        <div className="min-h-11 px-3.5 py-2 bg-slate-50/95 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 z-10">
          <div className="flex items-center gap-2 shrink-0">
            {fileFormat === 'ppt' && totalPages > 0 && (
              <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage <= 1}
                  className="p-1 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  title="Previous Slide"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <div className="px-2 font-medium text-slate-700 whitespace-nowrap tabular-nums">
                  {currentPage} / {totalPages} {totalPages === 1 ? 'Slide' : 'Slides'}
                </div>
                <button
                  type="button"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage >= totalPages}
                  className="p-1 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  title="Next Slide"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {(fileFormat === 'pdf' || fileFormat === 'word') && totalPages > 0 && (
              <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-xs">
                {totalPages > 1 && (
                  <button
                    type="button"
                    onClick={() => goToPage(currentPage - 1)}
                    disabled={currentPage <= 1}
                    className="p-1 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    title="Previous Page"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                <div className="px-2 font-medium text-slate-700 whitespace-nowrap tabular-nums">
                  Page {currentPage} of {totalPages}
                </div>
                {totalPages > 1 && (
                  <button
                    type="button"
                    onClick={() => goToPage(currentPage + 1)}
                    disabled={currentPage >= totalPages}
                    className="p-1 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    title="Next Page"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {fileFormat === 'excel' && totalPages > 0 && (
              <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 tabular-nums">
                {totalPages} {totalPages === 1 ? 'Sheet' : 'Sheets'}
              </span>
            )}

            {(fileFormat === 'image' || fileFormat === 'text') && (
              <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700">
                {fileFormat === 'image' ? 'Image Preview' : 'Document Preview'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(fileFormat === 'pdf' || fileFormat === 'ppt' || fileFormat === 'word') && (
              <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(50, z - 15))}
                  className="p-1 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(100)}
                  className="text-xs font-medium text-slate-700 px-1.5 py-0.5 rounded hover:bg-slate-100 tabular-nums cursor-pointer"
                  title="Reset to Fit Width"
                >
                  {zoom}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(250, z + 15))}
                  className="p-1 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {fileFormat === 'ppt' && pptxParsedSlides.some((s) => s.notes) && (
              <button
                type="button"
                onClick={() => setShowSpeakerNotes((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  showSpeakerNotes
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
                title="Toggle PowerPoint speaker notes"
              >
                <StickyNote className="w-3.5 h-3.5 text-amber-600" />
                <span className="hidden sm:inline">Notes</span>
              </button>
            )}

            {onExpandFullscreen && (
              <button
                type="button"
                onClick={onExpandFullscreen}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                title="Open full-screen viewer with AI Q&A and Annotations"
              >
                <Maximize2 className="w-3.5 h-3.5 text-[#5B5BF5]" />
                <span>Full Screen</span>
              </button>
            )}
          </div>
        </div>
      ) : (
      <header className="min-h-14 pt-[env(safe-area-inset-top)] py-2 sm:py-0 px-2.5 sm:px-4 atlas-topbar-glass border-b border-slate-200/80 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 shrink-0 z-20">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onClose?.()}
            aria-label="Close document viewer"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer flex items-center gap-1 text-xs font-medium shrink-0"
            title="Back to library"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Back</span>
          </button>

          <div className="h-5 w-px bg-slate-200 shrink-0" />

          <div className="flex items-center gap-2 shrink-0">
            <GleanLogoMark className="w-5 h-5" />
            <span className="hidden md:inline text-xs font-semibold tracking-tight text-slate-900 whitespace-nowrap">
              1CH ATLAS · Client-Side Viewer
            </span>
          </div>

          <div className="h-5 w-px bg-slate-200 hidden md:block shrink-0" />

          <h1
            title={effectiveFileName || effectiveTitle}
            className="text-sm font-medium text-slate-800 truncate min-w-0"
          >
            {effectiveFileName || effectiveTitle}
          </h1>

          {versionOverride && (
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-semibold shrink-0 whitespace-nowrap">
              Snapshot v{versionOverride.versionNumber}
            </span>
          )}
        </div>

        {/* Toolbar Pagination & Format Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* PPTX: scroll-to-slide navigation */}
          {fileFormat === 'ppt' && totalPages > 0 && (
            <div className="flex items-center bg-slate-100 rounded-lg p-0.5 text-xs">
              <button
                type="button"
                onClick={() => goToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                aria-label={`Previous ${pageUnit}`}
                className="p-1 rounded text-slate-600 hover:bg-white disabled:opacity-40 cursor-pointer"
                title={`Previous ${pageUnit}`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="px-2 font-medium text-slate-700 whitespace-nowrap tabular-nums">
                {currentPage} / {totalPages} {totalPages === 1 ? pageUnit : `${pageUnit}s`}
              </div>
              <button
                type="button"
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
                aria-label={`Next ${pageUnit}`}
                className="p-1 rounded text-slate-600 hover:bg-white disabled:opacity-40 cursor-pointer"
                title={`Next ${pageUnit}`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* PDF & DOCX: scroll-synced Page counter (continuous vertical flow, never labeled Slide) */}
          {(fileFormat === 'pdf' || fileFormat === 'word') && totalPages > 0 && (
            <div className="px-2.5 py-1 bg-slate-100 rounded-lg text-xs font-medium text-slate-700 whitespace-nowrap tabular-nums">
              Page {currentPage} of {totalPages}
            </div>
          )}

          {/* Zoom controls for scalable formats (PPTX, PDF, DOCX); excluded for Excel */}
          {(fileFormat === 'pdf' || fileFormat === 'ppt' || fileFormat === 'word') && (
            <div className="flex items-center gap-0.5 sm:gap-1 bg-slate-100 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(50, z - 15))}
                aria-label="Zoom Out"
                className="p-1.5 rounded text-slate-600 hover:bg-white cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(100)}
                aria-label="Reset zoom to 100%"
                className="text-xs font-medium text-slate-700 px-1.5 py-0.5 rounded hover:bg-white tabular-nums cursor-pointer"
                title="Reset to Fit Width"
              >
                {zoom}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(250, z + 15))}
                aria-label="Zoom In"
                className="p-1.5 rounded text-slate-600 hover:bg-white cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {fileFormat === 'ppt' && pptxParsedSlides.some((s) => s.notes) && (
            <button
              type="button"
              onClick={() => setShowSpeakerNotes((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                showSpeakerNotes
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Toggle PowerPoint speaker notes"
            >
              <StickyNote className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden md:inline">Speaker Notes</span>
            </button>
          )}
          <button
            type="button"
            data-testid="viewer-annotations-toggle"
            onClick={() => {
              setAnnotationsOpen((prev) => {
                const next = !prev;
                if (next) setChatOpen(false);
                return next;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              annotationsOpen
                ? 'bg-[#EEF0FF] border-[#4C4CDE]/40 text-[#4C4CDE]'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5 text-[#4C4CDE]" />
            <span className="hidden md:inline">Annotations</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setChatOpen((o) => {
                const next = !o;
                if (next) setAnnotationsOpen(false);
                return next;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              chatOpen
                ? 'bg-[#EEF2FF] border-[#2F55FA]/40 text-[#2F55FA]'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#2F55FA]" />
            <span className="hidden sm:inline">AI Q&amp;A</span>
          </button>

          {effectiveFileUrl.startsWith('blob:') ? (
            <a
              href={effectiveFileUrl}
              target="_blank"
              rel="noopener noreferrer"
              download={doc.fileName || `${doc.title}.${rawExt || 'bin'}`}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <span>Raw File</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={handleDownload}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <span>Raw File</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2F55FA] hover:bg-[#2344D8] text-white text-xs font-medium cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Download</span>
          </button>
        </div>
      </header>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex overflow-hidden relative min-h-0">
        {/* Shared Fixed-Height Viewer Frame: matches flex workspace height cleanly without clipping */}
        <div
          ref={stageContainerRef}
          onTouchStart={handleStageTouchStart}
          onTouchMove={handleStageTouchMove}
          onTouchEnd={handleStageTouchEnd}
          onTouchCancel={handleStageTouchEnd}
          style={{ touchAction: 'pan-x pan-y' }}
          className="flex-1 h-full min-w-0 min-h-0 overflow-hidden flex flex-col bg-slate-100 relative"
        >
          {loading ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-center">
              <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#2F55FA]" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-800">{loadingStage}</p>
                <p className="text-xs text-slate-500">Rendering directly in browser via client-side library.</p>
              </div>
            </div>
          ) : parseError ? (
            <div className="w-full h-full flex items-center justify-center p-4">
              <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                  <AlertCircle className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold text-slate-900">
                    {errorNeedsAuth ? 'Session expired' : "This file couldn't be rendered"}
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {errorMessage || 'The file is corrupted or uses unsupported features.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {errorNeedsAuth && onRequireSignIn ? (
                    <button
                      type="button"
                      onClick={onRequireSignIn}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2F55FA] text-white text-xs font-medium cursor-pointer shadow-xs"
                    >
                      <span>Sign in to view</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setReloadNonce((n) => n + 1)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
                      >
                        <span>Retry</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownload}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2F55FA] text-white text-xs font-medium cursor-pointer shadow-xs"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download it to view</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : fileFormat === 'text' || forceTextFallback ? (
            <div className="w-full h-full overflow-y-auto p-4 sm:p-6">
              <div className="max-w-3xl mx-auto bg-white rounded-xl shadow-[0_4px_24px_rgba(15,23,42,0.08)] border border-slate-200 p-6 sm:p-8 space-y-4">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 text-xs text-slate-500">
                  <span className="font-medium text-slate-800 truncate">
                    {effectiveFileName || effectiveTitle}
                  </span>
                  <span className="shrink-0 font-mono text-[11px]">
                    {versionOverride ? `Version v${versionOverride.versionNumber}` : `v${doc.currentVersion}`}
                  </span>
                </div>
                {originalFileMissing && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5 leading-relaxed">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      The original uploaded binary file is no longer available on this server disk.
                      Showing the indexed text content below — upload a new version to restore full
                      native file preview and download.
                    </span>
                  </div>
                )}
                <pre className="whitespace-pre-wrap font-sans text-sm text-slate-700 leading-relaxed break-words">
                  {textContent || effectiveContent || 'No textual content available for this version.'}
                </pre>
              </div>
            </div>
          ) : fileFormat === 'image' ? (
            <div className="w-full h-full overflow-hidden flex items-center justify-center p-4">
              <div className="bg-white rounded-xl shadow-[0_4px_24px_rgba(15,23,42,0.08)] border border-slate-200 overflow-hidden p-4 max-w-full max-h-full flex items-center justify-center">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={effectiveTitle}
                    className={
                      embedded
                        ? 'max-w-full max-h-full object-contain rounded-lg'
                        : 'max-w-full max-h-[calc(100vh-7.5rem)] object-contain rounded-lg'
                    }
                  />
                ) : (
                  <p className="text-xs text-slate-500 p-6">Image preview unavailable.</p>
                )}
              </div>
            </div>
          ) : fileFormat === 'ppt' ? (
            <div
              ref={pptxScrollRef}
              onScroll={handlePptxScroll}
              className={`w-full h-full flex flex-col py-4 px-4 ${
                zoom > 100 ? 'overflow-auto' : 'overflow-y-auto overflow-x-hidden'
              }`}
            >
              <style>{`
                .pptx-fit-host {
                  width: 100%;
                  min-height: 0;
                  margin: 0;
                  padding: 0;
                }
                .pptx-fit-host .pptxjs-viewer,
                .pptx-fit-host .pptxjs-stage {
                  width: 100% !important;
                  min-height: 0 !important;
                  height: auto !important;
                  margin: 0 !important;
                  padding: 0 !important;
                }
                .pptx-fit-host .pptxjs-toolbar,
                .pptx-fit-host .pptxjs-progress {
                  display: none !important;
                }
                .pptx-fit-host .pptxjs-slides {
                  display: flex !important;
                  flex-direction: column !important;
                  align-items: center !important;
                  gap: 20px !important;
                  padding: 0 !important;
                  margin: 0 auto !important;
                  min-height: 0 !important;
                  width: max-content !important;
                  min-width: 100% !important;
                }
                .pptx-fit-host .pptxjs-slide-wrap {
                  position: relative !important;
                  width: calc(var(--pptx-w, 960px) * var(--atlas-pptx-scale, 1)) !important;
                  height: calc(var(--pptx-h, 540px) * var(--atlas-pptx-scale, 1)) !important;
                  min-height: 0 !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  flex: none !important;
                  overflow: hidden !important;
                  border-radius: 6px !important;
                  box-shadow: 0 4px 20px rgba(15, 23, 42, 0.12) !important;
                  background: #ffffff !important;
                  scroll-margin-top: 16px;
                }
                .pptx-fit-host .pptxjs-slide-wrap > .slide {
                  position: absolute !important;
                  top: 0 !important;
                  left: 0 !important;
                  margin: 0 !important;
                  transform: scale(var(--atlas-pptx-scale, 1)) !important;
                  transform-origin: 0 0 !important;
                  box-shadow: none !important;
                  border-radius: 0 !important;
                }
              `}</style>
              {pptxRenderFallback ? (
                <div className="max-w-4xl mx-auto w-full space-y-4">
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Rendering structured slide reader view from extracted presentation content.
                  </div>
                  {(pptxParsedSlides.length > 0
                    ? pptxParsedSlides
                    : [{ num: 1, text: extractedContext || effectiveContent, notes: '' }]
                  ).map((sl) => (
                    <div
                      key={sl.num}
                      className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 space-y-3"
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Slide {sl.num}
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 leading-relaxed break-words">
                        {sl.text || '(Visual slide)'}
                      </pre>
                      {sl.notes && (
                        <div className="pt-3 border-t border-slate-100 text-xs text-amber-900 bg-amber-50/70 rounded-lg p-3">
                          <span className="font-semibold">Speaker Notes: </span>
                          {sl.notes}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <div
                    ref={pptxContainerRef}
                    className="pptx-fit-host shrink-0"
                    style={{ '--atlas-pptx-scale': String(pptxScaleRatio) } as React.CSSProperties}
                  />
                  {showSpeakerNotes && pptxParsedSlides.some((s) => s.notes) && (
                    <div className="max-w-3xl mx-auto w-full mt-4 bg-amber-50/90 border border-amber-200 rounded-xl p-4 space-y-2 shrink-0">
                      <div className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                        <StickyNote className="w-3.5 h-3.5 text-amber-700" />
                        <span>Slide {currentPage} Speaker Notes</span>
                      </div>
                      <p className="text-xs text-amber-900 whitespace-pre-wrap leading-relaxed">
                        {pptxParsedSlides.find((s) => s.num === currentPage)?.notes ||
                          'No speaker notes on this slide.'}
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : fileFormat === 'word' ? (
            <div
              ref={docxScrollRef}
              onScroll={handleDocxScroll}
              className={`w-full h-full flex flex-col py-4 px-4 ${
                zoom > 100 ? 'overflow-auto' : 'overflow-y-auto overflow-x-hidden'
              }`}
            >
              <style>{`
                .docx-fit-host {
                  width: 100%;
                  min-height: 0;
                  margin: 0;
                  padding: 0;
                }
                .docx-fit-host img,
                .docx-fit-host svg {
                  max-width: 100%;
                  height: auto;
                }
                .docx-fit-host .docx-wrapper {
                  background: transparent !important;
                  padding: 0 !important;
                  margin: 0 auto !important;
                  display: flex !important;
                  flex-direction: column !important;
                  align-items: center !important;
                  gap: 20px !important;
                  width: max-content !important;
                  min-width: 100% !important;
                  min-height: 0 !important;
                }
                .docx-fit-host .docx-page-frame {
                  position: relative !important;
                  width: calc(var(--docx-w, 816px) * var(--atlas-docx-scale, 1)) !important;
                  height: calc(var(--docx-h, 680px) * var(--atlas-docx-scale, 1)) !important;
                  min-height: 0 !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  flex: none !important;
                  overflow: hidden !important;
                  border-radius: 6px !important;
                  box-shadow: 0 4px 20px rgba(15, 23, 42, 0.10) !important;
                  border: 1px solid #e2e8f0 !important;
                  background: #ffffff !important;
                  scroll-margin-top: 16px;
                }
                .docx-fit-host .docx-page-frame > section.docx {
                  position: absolute !important;
                  top: 0 !important;
                  left: 0 !important;
                  margin: 0 !important;
                  min-height: 0 !important;
                  height: auto !important;
                  box-sizing: border-box !important;
                  background: #ffffff !important;
                  box-shadow: none !important;
                  border: none !important;
                  border-radius: 0 !important;
                  transform: scale(var(--atlas-docx-scale, 1)) !important;
                  transform-origin: 0 0 !important;
                }
                .docx-fit-host .docx-page-frame > section.docx > article {
                  margin-bottom: 0 !important;
                }
                .docx-fit-host .docx-mammoth-fallback {
                  font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
                  color: #1e293b;
                  line-height: 1.65;
                  font-size: 14px;
                }
                .docx-fit-host .docx-mammoth-fallback h1,
                .docx-fit-host .docx-mammoth-fallback h2,
                .docx-fit-host .docx-mammoth-fallback h3 {
                  color: #0f172a;
                  font-weight: 700;
                  margin: 14px 0 6px;
                }
                .docx-fit-host .docx-mammoth-fallback p {
                  margin: 0 0 10px;
                }
                .docx-fit-host .docx-mammoth-fallback table {
                  width: 100%;
                  border-collapse: collapse;
                  margin: 12px 0;
                }
                .docx-fit-host .docx-mammoth-fallback th,
                .docx-fit-host .docx-mammoth-fallback td {
                  border: 1px solid #cbd5e1;
                  padding: 6px 10px;
                }
              `}</style>
              <div
                ref={docxContainerRef}
                className="docx-fit-host shrink-0"
                style={{ '--atlas-docx-scale': String(docxScale) } as React.CSSProperties}
              />
            </div>
          ) : fileFormat === 'excel' ? (
            <div className="w-full h-full overflow-hidden p-3 sm:p-4 flex flex-col items-stretch justify-start">
              <div
                data-excel-card="true"
                className="w-full h-auto max-h-full bg-white rounded-xl shadow-[0_4px_24px_rgba(15,23,42,0.08)] border border-slate-200 overflow-hidden flex flex-col min-h-0 min-w-0"
              >
                {/* Excel Toolbar */}
                <div className="shrink-0 px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 overflow-x-auto">
                    {excelSheets.map((sh, sIdx) => (
                      <button
                        key={sIdx}
                        type="button"
                        onClick={() => setActiveSheet(sIdx)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                          activeSheet === sIdx
                            ? 'bg-[#2F55FA] text-white shadow-xs'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {sh.name}
                      </button>
                    ))}
                  </div>

                  <div className="relative shrink-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={sheetSearch}
                      onChange={(e) => setSheetSearch(e.target.value)}
                      placeholder="Search rows..."
                      className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white w-48 text-slate-800"
                    />
                  </div>
                </div>

                {/* Workbook Embedded Charts, Callouts & Notes Summary */}
                {excelVisuals &&
                  (excelVisuals.charts.length > 0 ||
                    excelVisuals.drawingTexts.length > 0 ||
                    excelVisuals.comments.length > 0) && (
                    <div className="shrink-0 px-4 py-2.5 bg-indigo-50/50 border-b border-indigo-100 flex flex-wrap items-start gap-3 text-[11px] text-slate-700 max-h-36 overflow-y-auto">
                      {excelVisuals.charts.map((ch, idx) => (
                        <div
                          key={`${ch.chartFile}-${idx}`}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-indigo-200/80 space-y-0.5 max-w-sm"
                        >
                          <div className="font-semibold text-indigo-950 flex items-center gap-1">
                            <BarChart3 className="w-3.5 h-3.5 text-[#5B5BF5] shrink-0" />
                            <span>{ch.title}</span>
                          </div>
                          {ch.series.slice(0, 3).map((s, sIdx) => (
                            <div key={sIdx} className="text-[10px] text-slate-600 truncate">
                              <span className="font-medium">{s.name}:</span>{' '}
                              {s.categories.length > 0
                                ? s.categories
                                    .slice(0, 4)
                                    .map((c, ci) => `${c} (${s.values[ci] ?? ''})`)
                                    .join(', ')
                                : s.values.slice(0, 5).join(', ')}
                            </div>
                          ))}
                        </div>
                      ))}
                      {excelVisuals.drawingTexts.length > 0 && (
                        <div className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[10px] text-slate-700 max-w-sm">
                          <span className="font-semibold text-slate-900">Workbook Callouts: </span>
                          {excelVisuals.drawingTexts.slice(0, 4).join(' · ')}
                        </div>
                      )}
                      {excelVisuals.comments.length > 0 && (
                        <div className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 text-[10px] text-amber-900 max-w-sm">
                          <span className="font-semibold">Cell Comments: </span>
                          {excelVisuals.comments.slice(0, 3).join(' · ')}
                        </div>
                      )}
                    </div>
                  )}

                {/* Excel Grid: real unscaled cell sizes with independent horizontal & vertical scrollbars */}
                <div data-excel-scroll="true" className="min-h-0 min-w-0 overflow-auto relative">
                  <table className="w-max min-w-full text-left text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 z-20 bg-slate-100 text-slate-700">
                      <tr>
                        <th className="sticky left-0 z-30 bg-slate-100 py-2.5 px-3 font-bold w-12 min-w-[48px] text-center border-r border-b border-slate-200">
                          #
                        </th>
                        {excelSheets[activeSheet]?.headers.map((h: string, hIdx: number) => (
                          <th
                            key={hIdx}
                            className="py-2.5 px-3.5 font-semibold whitespace-nowrap min-w-[140px] border-r border-b border-slate-200 bg-slate-100"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredExcelRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={(excelSheets[activeSheet]?.headers.length || 1) + 1}
                            className="py-6 px-4 text-center text-xs text-slate-500"
                          >
                            {sheetSearch.trim()
                              ? `No rows match "${sheetSearch.trim()}".`
                              : 'This worksheet contains no data rows.'}
                          </td>
                        </tr>
                      ) : (
                        filteredExcelRows.map((row: string[], rIdx: number) => (
                          <tr key={rIdx} className="hover:bg-slate-50">
                            <td className="sticky left-0 z-10 bg-slate-50 py-2 px-3 text-slate-400 font-mono text-[11px] text-center border-r border-b border-slate-200">
                              {rIdx + 1}
                            </td>
                            {row.map((cell: string, cIdx: number) => (
                              <td
                                key={cIdx}
                                className="py-2 px-3.5 text-slate-700 whitespace-nowrap min-w-[140px] border-r border-b border-slate-100"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div
              ref={pdfScrollRef}
              onScroll={handlePdfScroll}
              className={`w-full h-full flex flex-col gap-4 py-4 px-4 ${
                zoom > 100 ? 'overflow-auto' : 'overflow-y-auto overflow-x-hidden'
              }`}
            >
              {pdfDoc &&
                Array.from({ length: pdfDoc.numPages }, (_, idx) => (
                  <div key={`${doc.id}-page-${idx + 1}`} className="mx-auto shrink-0">
                    <PdfPageCanvas
                      pdfDoc={pdfDoc}
                      pageNumber={idx + 1}
                      targetWidth={pdfTargetWidth}
                    />
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* AI Assistant & Q&A Panel (Full-screen overlay on mobile, side rail on ≥640px) */}
        {!embedded && chatOpen && (
          <div className="fixed inset-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:p-0 sm:static sm:w-[360px] md:w-[390px] xl:w-[420px] h-full min-h-0 shrink-0 bg-white shadow-xl flex flex-col z-30 min-w-0">
            <DocumentChatPanel
              document={doc}
              fileFormat={fileFormat === 'image' || fileFormat === 'text' ? 'word' : fileFormat}
              totalPages={totalPages || 1}
              extractedContext={extractedContext}
              extractingContext={false}
              previewMode={previewMode}
              autoSummarize={autoSummarize}
              onJumpToPage={goToPage}
              onRequireSignIn={onRequireSignIn || (() => {})}
              onClose={() => setChatOpen(false)}
            />
          </div>
        )}

        {/* In-Document Annotations & @Mentions Panel (Full-screen overlay on mobile, side rail on ≥640px) */}
        {!embedded && annotationsOpen && (
          <div className="fixed inset-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:p-0 sm:static sm:w-[360px] md:w-[380px] xl:w-[400px] h-full min-h-0 shrink-0 bg-white shadow-xl flex flex-col z-30 min-w-0">
            <DocumentAnnotationsPanel
              document={doc}
              fileFormat={fileFormat}
              currentPage={currentPage}
              totalPages={totalPages || 1}
              previewMode={previewMode}
              onJumpToPage={goToPage}
              onRequireSignIn={onRequireSignIn || (() => {})}
              onClose={() => setAnnotationsOpen(false)}
            />
          </div>
        )}
      </div>
    </div>
  );

  if (embedded) return viewerNode;
  return typeof document !== 'undefined' ? createPortal(viewerNode, document.body) : viewerNode;
};
