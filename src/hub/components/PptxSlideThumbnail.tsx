import React, { useEffect, useMemo, useRef } from 'react';
import { authFetch, isSessionExpiredError } from '../../lib/firebase';
import type { SlideVisualPreview } from '../../utils/deckAssembly';
import {
  buildFallbackSlideLayout,
  parsePptxPresentationLayouts,
  type ParsedPresentationLayout,
  type ParsedSlideLayout,
  type SlideFill,
  type SlideParagraph,
  type SlideShapeElement,
  type SlideTableElement,
  type SlideTextRun,
} from '../../utils/pptxSlideLayout';

// ---------------------------------------------------------------------------
// Module-level deck layout cache + bounded concurrency fetch/parse queue
// ---------------------------------------------------------------------------

interface CachedDeckLayout {
  documentId: number;
  presentation: ParsedPresentationLayout;
  lastUsedAt: number;
}

const MAX_CACHED_DECKS = 18;
const MAX_CONCURRENT_LOADS = 3;

const parsedDeckCache = new Map<number, CachedDeckLayout>();
const pendingDeckPromises = new Map<number, Promise<ParsedPresentationLayout | null>>();
const failedDeckCache = new Set<number>();
let cacheGeneration = 0;

let activeLoadCount = 0;
const loadWaitQueue: Array<() => void> = [];

export function clearPptxThumbnailCache(): void {
  cacheGeneration += 1;
  parsedDeckCache.clear();
  pendingDeckPromises.clear();
  failedDeckCache.clear();
  decodedImageCache.clear();
  inflightImageCache.clear();
}

function acquireLoadSlot(): Promise<void> {
  if (activeLoadCount < MAX_CONCURRENT_LOADS) {
    activeLoadCount += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    loadWaitQueue.push(() => {
      activeLoadCount += 1;
      resolve();
    });
  });
}

function releaseLoadSlot() {
  activeLoadCount = Math.max(0, activeLoadCount - 1);
  const next = loadWaitQueue.shift();
  if (next) next();
}

function evictOldestDeckIfNeeded() {
  if (parsedDeckCache.size <= MAX_CACHED_DECKS) return;
  let oldestDocId: number | null = null;
  let oldestAt = Infinity;
  for (const [docId, entry] of parsedDeckCache.entries()) {
    if (entry.lastUsedAt < oldestAt) {
      oldestAt = entry.lastUsedAt;
      oldestDocId = docId;
    }
  }
  if (oldestDocId !== null) {
    parsedDeckCache.delete(oldestDocId);
  }
}

function getCachedParsedSlide(documentId: number, sourceIndex: number): ParsedSlideLayout | null {
  const entry = parsedDeckCache.get(documentId);
  if (!entry) return null;
  entry.lastUsedAt = Date.now();
  const slides = entry.presentation.slides;
  if (slides.length === 0) return null;
  const target =
    slides.find((s) => s.slideNumber === sourceIndex) ??
    slides[Math.max(0, Math.min(slides.length - 1, sourceIndex - 1))];
  return target && target.elements.length > 0 ? target : null;
}

async function loadParsedPptxDeck(documentId: number): Promise<ParsedPresentationLayout | null> {
  const cached = parsedDeckCache.get(documentId);
  if (cached) {
    cached.lastUsedAt = Date.now();
    return cached.presentation;
  }
  if (failedDeckCache.has(documentId)) return null;

  const inflight = pendingDeckPromises.get(documentId);
  if (inflight) return inflight;

  const startGeneration = cacheGeneration;
  const promise = (async (): Promise<ParsedPresentationLayout | null> => {
    if (typeof window === 'undefined') return null;
    await acquireLoadSlot();
    try {
      if (startGeneration !== cacheGeneration) return null;
      const rawUrl = `/api/documents/${encodeURIComponent(String(documentId))}/raw-file`;
      const res = await authFetch(rawUrl, { cache: 'no-store' });
      if (startGeneration !== cacheGeneration) return null;
      if (!res.ok) {
        if (res.status === 404) {
          failedDeckCache.add(documentId);
        }
        return null;
      }
      if (res.headers.get('X-Atlas-Text-Fallback') === '1') {
        failedDeckCache.add(documentId);
        return null;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (startGeneration !== cacheGeneration) return null;
      if (bytes.byteLength === 0) {
        failedDeckCache.add(documentId);
        return null;
      }
      const parsed = await parsePptxPresentationLayouts(bytes);
      if (startGeneration !== cacheGeneration) return null;
      if (!parsed || parsed.slides.length === 0) {
        failedDeckCache.add(documentId);
        return null;
      }
      parsedDeckCache.set(documentId, {
        documentId,
        presentation: parsed,
        lastUsedAt: Date.now(),
      });
      evictOldestDeckIfNeeded();
      return parsed;
    } catch (err) {
      // Do not permanently blacklist decks on transient auth/network errors so re-login recovers cleanly.
      if (!isSessionExpiredError(err) && startGeneration === cacheGeneration) {
        // Leave out of failedDeckCache so reopening retries automatically.
      }
      return null;
    } finally {
      releaseLoadSlot();
      if (startGeneration === cacheGeneration) {
        pendingDeckPromises.delete(documentId);
      }
    }
  })();

  pendingDeckPromises.set(documentId, promise);
  return promise;
}

// ---------------------------------------------------------------------------
// Module-level decoded HTMLImageElement cache (zero-flicker across slides)
// ---------------------------------------------------------------------------

const MAX_CACHED_IMAGES = 140;
const decodedImageCache = new Map<string, HTMLImageElement>();
const inflightImageCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImageElement(dataUrl: string): Promise<HTMLImageElement | null> {
  const ready = decodedImageCache.get(dataUrl);
  if (ready) return Promise.resolve(ready);

  const pending = inflightImageCache.get(dataUrl);
  if (pending) return pending;

  const p = new Promise<HTMLImageElement | null>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (decodedImageCache.size >= MAX_CACHED_IMAGES) {
        const firstKey = decodedImageCache.keys().next().value;
        if (firstKey) decodedImageCache.delete(firstKey);
      }
      decodedImageCache.set(dataUrl, img);
      inflightImageCache.delete(dataUrl);
      resolve(img);
    };
    img.onerror = () => {
      inflightImageCache.delete(dataUrl);
      resolve(null);
    };
    img.src = dataUrl;
  });

  inflightImageCache.set(dataUrl, p);
  return p;
}

function collectSlideImageUrls(layout: ParsedSlideLayout): string[] {
  const urls = new Set<string>();
  if (layout.background.kind === 'image') urls.add(layout.background.dataUrl);
  for (const el of layout.elements) {
    if (el.kind === 'image') {
      urls.add(el.dataUrl);
    } else if (el.kind === 'shape' && el.fill?.kind === 'image') {
      urls.add(el.fill.dataUrl);
    }
  }
  return Array.from(urls);
}

// ---------------------------------------------------------------------------
// Pure HTML5 Canvas 2D OOXML Slide Renderer
// ---------------------------------------------------------------------------

function buildFontString(run: SlideTextRun): string {
  const style = run.italic ? 'italic ' : '';
  const weight = run.bold ? '700 ' : '400 ';
  const family = run.fontFamily.includes(',')
    ? run.fontFamily
    : `"${run.fontFamily.replace(/"/g, '')}", Inter, Arial, sans-serif`;
  return `${style}${weight}${Math.max(7, Math.round(run.fontSizePx * 10) / 10)}px ${family}`;
}

function createLinearGradientForBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  angleDeg: number,
  stops: Array<{ pos: number; color: string }>,
): CanvasGradient {
  const rad = (angleDeg * Math.PI) / 180;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const halfLen = (Math.abs(w * dx) + Math.abs(h * dy)) / 2 || 1;
  const grad = ctx.createLinearGradient(
    cx - dx * halfLen,
    cy - dy * halfLen,
    cx + dx * halfLen,
    cy + dy * halfLen,
  );
  for (const stop of stops) {
    grad.addColorStop(Math.max(0, Math.min(1, stop.pos)), stop.color);
  }
  return grad;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  if (!img.naturalWidth || !img.naturalHeight || w <= 0 || h <= 0) return;
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function applyFillToCurrentPath(
  ctx: CanvasRenderingContext2D,
  fill: SlideFill,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  if (fill.kind === 'solid') {
    ctx.fillStyle = fill.color;
    ctx.fill();
  } else if (fill.kind === 'linear') {
    ctx.fillStyle = createLinearGradientForBox(ctx, x, y, w, h, fill.angleDeg, fill.stops);
    ctx.fill();
  } else if (fill.kind === 'image') {
    const img = decodedImageCache.get(fill.dataUrl);
    if (img) {
      ctx.save();
      ctx.clip();
      drawCoverImage(ctx, img, x, y, w, h);
      ctx.restore();
    }
  }
}

function traceShapePath(ctx: CanvasRenderingContext2D, el: SlideShapeElement) {
  const { x, y, w, h, geom, cornerRadiusRatio } = el;
  ctx.beginPath();

  if (geom === 'line') {
    if (h <= 2) {
      ctx.moveTo(x, y + h / 2);
      ctx.lineTo(x + w, y + h / 2);
    } else if (w <= 2) {
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w / 2, y + h);
    } else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y + h);
    }
    return;
  }

  if (geom === 'ellipse') {
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }

  if (geom === 'triangle') {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    return;
  }

  if (geom === 'rightArrow') {
    const headW = Math.min(w * 0.35, h * 0.7);
    const shaftH = h * 0.48;
    const shaftY = y + (h - shaftH) / 2;
    ctx.moveTo(x, shaftY);
    ctx.lineTo(x + w - headW, shaftY);
    ctx.lineTo(x + w - headW, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - headW, y + h);
    ctx.lineTo(x + w - headW, shaftY + shaftH);
    ctx.lineTo(x, shaftY + shaftH);
    ctx.closePath();
    return;
  }

  if (geom === 'roundRect') {
    const r = Math.max(0, Math.min(w / 2, h / 2, Math.min(w, h) * cornerRadiusRatio));
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    return;
  }

  ctx.rect(x, y, w, h);
}

interface MeasuredRunSegment {
  text: string;
  run: SlideTextRun;
  width: number;
}

interface MeasuredTextLine {
  segments: MeasuredRunSegment[];
  width: number;
  maxFontSize: number;
  lineHeight: number;
  align: SlideParagraph['align'];
  indentX: number;
}

function layoutParagraphLines(
  ctx: CanvasRenderingContext2D,
  paragraphs: SlideParagraph[],
  maxWidth: number,
): { lines: MeasuredTextLine[]; totalHeight: number } {
  const safeMaxW = Math.max(24, maxWidth);
  const lines: MeasuredTextLine[] = [];
  let totalHeight = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx];
    if (para.runs.length === 0) continue;

    if (pIdx > 0 && para.spaceBeforePx > 0) {
      totalHeight += para.spaceBeforePx;
    }

    const firstRun = para.runs[0];
    let bulletIndent = 0;
    const rawRuns: SlideTextRun[] = [];
    if (para.bullet) {
      const bulletText = `${para.bullet} `;
      ctx.font = buildFontString(firstRun);
      bulletIndent = Math.min(safeMaxW * 0.2, ctx.measureText(bulletText).width);
      rawRuns.push({ ...firstRun, text: bulletText });
    }
    rawRuns.push(...para.runs);

    let currentSegments: MeasuredRunSegment[] = [];
    let currentW = 0;
    let currentMaxFont = firstRun.fontSizePx;
    let isFirstLineOfPara = true;

    const flushLine = () => {
      // Trim trailing whitespace on wrapped lines so right/center alignment stays accurate
      while (
        currentSegments.length > 0 &&
        /^\s+$/.test(currentSegments[currentSegments.length - 1].text)
      ) {
        const popped = currentSegments.pop()!;
        currentW = Math.max(0, currentW - popped.width);
      }
      const lineHeight = Math.max(10, currentMaxFont * para.lineHeightRatio);
      const indentX = !isFirstLineOfPara && bulletIndent > 0 ? bulletIndent : 0;
      lines.push({
        segments: currentSegments,
        width: currentW,
        maxFontSize: currentMaxFont,
        lineHeight,
        align: para.align,
        indentX,
      });
      totalHeight += lineHeight;
      currentSegments = [];
      currentW = 0;
      currentMaxFont = firstRun.fontSizePx;
      isFirstLineOfPara = false;
    };

    for (const run of rawRuns) {
      if (run.text === '\n') {
        flushLine();
        continue;
      }

      ctx.font = buildFontString(run);
      // Split preserving spaces and newlines
      const tokens = run.text.split(/(\n|\s+)/).filter((t) => t.length > 0);

      for (const token of tokens) {
        if (token === '\n') {
          flushLine();
          continue;
        }

        const isSpace = /^\s+$/.test(token);
        if (isSpace && currentSegments.length === 0) {
          continue; // Never start a wrapped line with stray spaces
        }

        const tokenW = ctx.measureText(token).width;
        const availableW =
          safeMaxW - (!isFirstLineOfPara && bulletIndent > 0 ? bulletIndent : 0);

        if (currentSegments.length > 0 && !isSpace && currentW + tokenW > availableW + 1) {
          flushLine();
        }

        // If a single word itself exceeds the box width, break it safely by character
        const nextAvailW =
          safeMaxW - (!isFirstLineOfPara && bulletIndent > 0 ? bulletIndent : 0);
        if (currentSegments.length === 0 && !isSpace && tokenW > nextAvailW && token.length > 2) {
          let chunk = '';
          let chunkW = 0;
          for (const ch of token) {
            const chW = ctx.measureText(ch).width;
            if (chunk && chunkW + chW > nextAvailW) {
              currentSegments.push({ text: chunk, run, width: chunkW });
              currentW = chunkW;
              currentMaxFont = Math.max(currentMaxFont, run.fontSizePx);
              flushLine();
              chunk = ch;
              chunkW = chW;
            } else {
              chunk += ch;
              chunkW += chW;
            }
          }
          if (chunk) {
            currentSegments.push({ text: chunk, run, width: chunkW });
            currentW += chunkW;
            currentMaxFont = Math.max(currentMaxFont, run.fontSizePx);
          }
          continue;
        }

        currentSegments.push({ text: token, run, width: tokenW });
        currentW += tokenW;
        currentMaxFont = Math.max(currentMaxFont, run.fontSizePx);
      }
    }

    if (currentSegments.length > 0) {
      flushLine();
    }

    if (pIdx < paragraphs.length - 1 && para.spaceAfterPx > 0) {
      totalHeight += para.spaceAfterPx;
      // Attach paragraph spacing to the last emitted line so renderer advances cleanly
      if (lines.length > 0) {
        lines[lines.length - 1].lineHeight += para.spaceAfterPx;
      }
    }
  }

  return { lines, totalHeight };
}

function paintParagraphsInBox(
  ctx: CanvasRenderingContext2D,
  paragraphs: SlideParagraph[],
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  anchor: SlideShapeElement['anchor'],
) {
  if (paragraphs.length === 0 || boxW <= 4 || boxH <= 4) return;

  const { lines, totalHeight } = layoutParagraphLines(ctx, paragraphs, boxW);
  if (lines.length === 0) return;

  let cursorY = boxY;
  if (anchor === 'middle') {
    cursorY = boxY + Math.max(0, (boxH - totalHeight) / 2);
  } else if (anchor === 'bottom') {
    cursorY = boxY + Math.max(0, boxH - totalHeight);
  }

  ctx.save();
  // Soft clip prevents overflowing adjacent cards while avoiding harsh clipping on ascenders/descenders
  ctx.beginPath();
  ctx.rect(boxX - 4, boxY - 4, boxW + 8, boxH + 8);
  ctx.clip();

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  for (const line of lines) {
    const baselineY = cursorY + line.maxFontSize * 0.88;
    if (cursorY > boxY + boxH + 4) break;

    let cursorX = boxX + line.indentX;
    if (line.align === 'center') {
      cursorX = boxX + (boxW - line.width) / 2;
    } else if (line.align === 'right') {
      cursorX = boxX + boxW - line.width;
    }

    for (const seg of line.segments) {
      ctx.font = buildFontString(seg.run);
      ctx.fillStyle = seg.run.color;
      ctx.fillText(seg.text, cursorX, baselineY);

      if (seg.run.underline) {
        const uy = baselineY + Math.max(1, seg.run.fontSizePx * 0.1);
        ctx.strokeStyle = seg.run.color;
        ctx.lineWidth = Math.max(1, seg.run.fontSizePx * 0.06);
        ctx.beginPath();
        ctx.moveTo(cursorX, uy);
        ctx.lineTo(cursorX + seg.width, uy);
        ctx.stroke();
      }

      cursorX += seg.width;
    }

    cursorY += line.lineHeight;
  }

  ctx.restore();
}

function paintShapeElement(ctx: CanvasRenderingContext2D, el: SlideShapeElement) {
  ctx.save();

  if (el.rotDeg) {
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate((el.rotDeg * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }

  if (el.fill || (el.strokeColor && el.strokeWidthPx > 0)) {
    traceShapePath(ctx, el);
    if (el.fill && el.geom !== 'line') {
      applyFillToCurrentPath(ctx, el.fill, el.x, el.y, el.w, el.h);
    }
    if (el.strokeColor && el.strokeWidthPx > 0) {
      ctx.strokeStyle = el.strokeColor;
      ctx.lineWidth = el.strokeWidthPx;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  if (el.paragraphs.length > 0) {
    const innerX = el.x + el.padL;
    const innerY = el.y + el.padT;
    const innerW = Math.max(12, el.w - el.padL - el.padR);
    const innerH = Math.max(12, el.h - el.padT - el.padB);
    paintParagraphsInBox(ctx, el.paragraphs, innerX, innerY, innerW, innerH, el.anchor);
  }

  ctx.restore();
}

function paintTableElement(ctx: CanvasRenderingContext2D, el: SlideTableElement) {
  let rowY = el.y;
  for (let r = 0; r < el.rows.length; r++) {
    const row = el.rows[r];
    const rowH = el.rowHeights[r] ?? 32;
    let colX = el.x;
    let colIdx = 0;

    for (const cell of row) {
      const span = Math.max(1, cell.colSpan);
      let cellW = 0;
      for (let c = 0; c < span; c++) {
        cellW += el.colWidths[colIdx + c] ?? 80;
      }
      const rSpan = Math.max(1, cell.rowSpan);
      let cellH = rowH;
      if (rSpan > 1) {
        cellH = 0;
        for (let k = 0; k < rSpan; k++) {
          cellH += el.rowHeights[r + k] ?? rowH;
        }
      }

      if (cell.fill) {
        ctx.fillStyle = cell.fill;
        ctx.fillRect(colX, rowY, cellW, cellH);
      }
      if (cell.borderColor) {
        ctx.strokeStyle = cell.borderColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(colX + 0.5, rowY + 0.5, Math.max(0, cellW - 1), Math.max(0, cellH - 1));
      }
      if (cell.paragraphs.length > 0) {
        paintParagraphsInBox(
          ctx,
          cell.paragraphs,
          colX + 8,
          rowY + 5,
          Math.max(12, cellW - 16),
          Math.max(12, cellH - 10),
          'middle',
        );
      }

      colX += cellW;
      colIdx += span;
    }

    rowY += rowH;
  }
}

function paintSlideToCanvas(canvas: HTMLCanvasElement, layout: ParsedSlideLayout) {
  const width = Math.max(320, Math.round(layout.width || 1280));
  const height = Math.max(180, Math.round(layout.height || 720));

  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);

  // 1. Paint slide background
  if (layout.background.kind === 'solid') {
    ctx.fillStyle = layout.background.color;
    ctx.fillRect(0, 0, width, height);
  } else if (layout.background.kind === 'linear') {
    ctx.fillStyle = createLinearGradientForBox(
      ctx,
      0,
      0,
      width,
      height,
      layout.background.angleDeg,
      layout.background.stops,
    );
    ctx.fillRect(0, 0, width, height);
  } else if (layout.background.kind === 'image') {
    ctx.fillStyle = layout.isDarkBackground ? '#08172F' : '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    const bgImg = decodedImageCache.get(layout.background.dataUrl);
    if (bgImg) {
      drawCoverImage(ctx, bgImg, 0, 0, width, height);
    }
  }

  // 2. Paint all slide elements in exact OOXML back-to-front order
  for (const el of layout.elements) {
    if (el.kind === 'image') {
      const img = decodedImageCache.get(el.dataUrl);
      if (!img) continue;
      ctx.save();
      if (el.rotDeg) {
        const cx = el.x + el.w / 2;
        const cy = el.y + el.h / 2;
        ctx.translate(cx, cy);
        ctx.rotate((el.rotDeg * Math.PI) / 180);
        ctx.translate(-cx, -cy);
      }
      ctx.drawImage(img, el.x, el.y, el.w, el.h);
      ctx.restore();
    } else if (el.kind === 'shape') {
      paintShapeElement(ctx, el);
    } else if (el.kind === 'table') {
      paintTableElement(ctx, el);
    }
  }
}

// ---------------------------------------------------------------------------
// React Component
// ---------------------------------------------------------------------------

export interface PptxSlideThumbnailProps {
  documentId: number;
  sourceKind: 'pptx_slide' | 'doc_section';
  sourceIndex: number;
  totalSourceItems: number;
  title: string;
  fileName: string;
  verbatimLines: string[];
  excerpt: string;
  visualPreview?: SlideVisualPreview;
  /** Enable live OOXML binary parsing & canvas rendering (recommended inside review modal) */
  enableLiveRender?: boolean;
  className?: string;
}

export const PptxSlideThumbnail: React.FC<PptxSlideThumbnailProps> = ({
  documentId,
  sourceKind,
  sourceIndex,
  totalSourceItems,
  title,
  fileName,
  verbatimLines,
  excerpt,
  visualPreview,
  enableLiveRender = true,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTokenRef = useRef(0);

  // Build deterministic structured fallback layout synchronously so no slide is EVER blank or black
  const fallbackLayout = useMemo(
    () =>
      buildFallbackSlideLayout({
        sourceKind,
        sourceIndex,
        totalSourceItems,
        title,
        fileName,
        verbatimLines,
        excerpt,
        visualPreview,
      }),
    [sourceKind, sourceIndex, totalSourceItems, title, fileName, verbatimLines, excerpt, visualPreview],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const token = ++renderTokenRef.current;
    let cancelled = false;

    const drawLayoutWithImages = (layout: ParsedSlideLayout) => {
      if (cancelled || renderTokenRef.current !== token) return;
      // Phase 1: Immediate synchronous paint (background + shapes + text + already-decoded images)
      paintSlideToCanvas(canvas, layout);

      // Phase 2: Decode any uncached embedded images and repaint cleanly once decoded
      const imageUrls = collectSlideImageUrls(layout).filter((u) => !decodedImageCache.has(u));
      if (imageUrls.length === 0) return;

      Promise.all(imageUrls.map((u) => loadImageElement(u))).then(() => {
        if (cancelled || renderTokenRef.current !== token) return;
        paintSlideToCanvas(canvas, layout);
      });
    };

    // Always render immediately from cached real slide if available, else crisp fallback layout
    const immediateParsed =
      enableLiveRender && sourceKind === 'pptx_slide'
        ? getCachedParsedSlide(documentId, sourceIndex)
        : null;

    if (immediateParsed) {
      drawLayoutWithImages(immediateParsed);
      return () => {
        cancelled = true;
      };
    }

    // Immediate non-blank paint before binary arrives
    drawLayoutWithImages(fallbackLayout);

    if (!enableLiveRender || sourceKind !== 'pptx_slide' || failedDeckCache.has(documentId)) {
      return () => {
        cancelled = true;
      };
    }

    let triggered = false;
    const startFetchAndRender = () => {
      if (triggered || cancelled) return;
      triggered = true;
      loadParsedPptxDeck(documentId).then((pres) => {
        if (cancelled || renderTokenRef.current !== token || !pres) return;
        const target =
          pres.slides.find((s) => s.slideNumber === sourceIndex) ??
          pres.slides[Math.max(0, Math.min(pres.slides.length - 1, sourceIndex - 1))];
        if (target && target.elements.length > 0) {
          drawLayoutWithImages(target);
        }
      });
    };

    // Lazy-load binary only when thumbnail enters (or nears) viewport so 62-deck modals stay instantaneous
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            observer.disconnect();
            startFetchAndRender();
          }
        },
        { rootMargin: '280px' },
      );
      observer.observe(container);
      return () => {
        cancelled = true;
        observer.disconnect();
      };
    }

    startFetchAndRender();
    return () => {
      cancelled = true;
    };
  }, [documentId, sourceKind, sourceIndex, enableLiveRender, fallbackLayout]);

  return (
    <div
      ref={containerRef}
      data-testid={`slide-canvas-frame-${documentId}-${sourceIndex}`}
      className={`relative aspect-[16/9] w-full overflow-hidden rounded-lg border border-slate-200 bg-white select-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        width={1280}
        height={720}
        aria-label={`${title} — ${sourceKind === 'pptx_slide' ? `Slide ${sourceIndex}` : `Section ${sourceIndex}`}`}
        className="w-full h-full block object-contain pointer-events-none"
      />
    </div>
  );
};
