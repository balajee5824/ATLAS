import JSZip from 'jszip';
import type { SlideVisualPreview } from './deckAssembly';

/**
 * Pure OOXML PowerPoint (.pptx) Slide Layout Parser.
 *
 * Extracts exact slide geometry (backgrounds, theme color schemes, shapes, gradients,
 * embedded media images, tables, and rich styled text runs) in native 96-DPI pixel
 * coordinates so an HTML5 <canvas> renderer can paint crisp, faithful slide thumbnails
 * with zero third-party CSS or DOM-mounting fragility.
 */

const EMU_PER_PX = 9525; // 914400 EMU/inch ÷ 96 px/inch
const DEFAULT_SLIDE_W = 1280;
const DEFAULT_SLIDE_H = 720;

export interface SlideGradientStop {
  pos: number; // 0..1
  color: string;
}

export type SlideFill =
  | { kind: 'solid'; color: string }
  | { kind: 'linear'; angleDeg: number; stops: SlideGradientStop[] }
  | { kind: 'image'; dataUrl: string };

export interface SlideTextRun {
  text: string;
  fontSizePx: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
}

export interface SlideParagraph {
  align: 'left' | 'center' | 'right' | 'justify';
  bullet: string | null;
  lineHeightRatio: number;
  spaceBeforePx: number;
  spaceAfterPx: number;
  runs: SlideTextRun[];
}

export interface SlideShapeElement {
  kind: 'shape';
  x: number;
  y: number;
  w: number;
  h: number;
  rotDeg: number;
  geom: 'rect' | 'roundRect' | 'ellipse' | 'line' | 'triangle' | 'rightArrow';
  cornerRadiusRatio: number;
  fill: SlideFill | null;
  strokeColor: string | null;
  strokeWidthPx: number;
  anchor: 'top' | 'middle' | 'bottom';
  padL: number;
  padT: number;
  padR: number;
  padB: number;
  paragraphs: SlideParagraph[];
}

export interface SlideImageElement {
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  rotDeg: number;
  dataUrl: string;
}

export interface SlideTableCell {
  colSpan: number;
  rowSpan: number;
  fill: string | null;
  borderColor: string | null;
  paragraphs: SlideParagraph[];
}

export interface SlideTableElement {
  kind: 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  colWidths: number[];
  rowHeights: number[];
  rows: SlideTableCell[][];
}

export type SlideVisualElement = SlideShapeElement | SlideImageElement | SlideTableElement;

export interface ParsedSlideLayout {
  slideNumber: number;
  width: number;
  height: number;
  background: SlideFill;
  isDarkBackground: boolean;
  elements: SlideVisualElement[];
}

export interface ParsedPresentationLayout {
  width: number;
  height: number;
  slides: ParsedSlideLayout[];
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

interface ThemeColors {
  colors: Record<string, string>;
  majorFont: string;
  minorFont: string;
}

const DEFAULT_THEME_COLORS: Record<string, string> = {
  dk1: '#0A1F3D',
  lt1: '#FFFFFF',
  dk2: '#1E293B',
  lt2: '#F1F5F9',
  accent1: '#0568AD',
  accent2: '#3EC1EE',
  accent3: '#7AC143',
  accent4: '#C9922E',
  accent5: '#F7941D',
  accent6: '#4A576B',
  hlink: '#0568AD',
  folHlink: '#0A1F3D',
  bg1: '#FFFFFF',
  tx1: '#0A1F3D',
  bg2: '#F1F5F9',
  tx2: '#1E293B',
};

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Lightweight, zero-dependency XML tree parser (works identically in browser & Node).
 */
function parseXmlTree(xml: string): XmlNode {
  const root: XmlNode = { tag: '__root__', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];

  const tokenRegex = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([A-Za-z0-9_.:-]+)\s*>|<([A-Za-z0-9_.:-]+)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(xml)) !== null) {
    const cdata = match[1];
    const closeTag = match[2];
    const openTag = match[3];
    const rawAttrs = match[4];
    const selfClosing = match[5] === '/';
    const textChunk = match[6];

    const current = stack[stack.length - 1];

    if (cdata !== undefined) {
      current.text += cdata;
      continue;
    }

    if (textChunk !== undefined) {
      if (textChunk) current.text += decodeXmlEntities(textChunk);
      continue;
    }

    if (closeTag !== undefined) {
      // Pop back to matching tag (defensive against malformed XML)
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === closeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (openTag !== undefined) {
      const attrs: Record<string, string> = {};
      if (rawAttrs) {
        const attrRegex = /([A-Za-z0-9_.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let am: RegExpExecArray | null;
        while ((am = attrRegex.exec(rawAttrs)) !== null) {
          attrs[am[1]] = decodeXmlEntities(am[2] ?? am[3] ?? '');
        }
      }
      const node: XmlNode = { tag: openTag, attrs, children: [], text: '' };
      current.children.push(node);
      if (!selfClosing) {
        stack.push(node);
      }
    }
  }

  return root;
}

function localName(tag: string): string {
  const idx = tag.indexOf(':');
  return idx >= 0 ? tag.slice(idx + 1) : tag;
}

function findChild(node: XmlNode | null | undefined, name: string): XmlNode | undefined {
  if (!node) return undefined;
  return node.children.find((c) => localName(c.tag) === name);
}

function findChildren(node: XmlNode | null | undefined, name: string): XmlNode[] {
  if (!node) return [];
  return node.children.filter((c) => localName(c.tag) === name);
}

function findDescendant(node: XmlNode | null | undefined, name: string): XmlNode | undefined {
  if (!node) return undefined;
  for (const child of node.children) {
    if (localName(child.tag) === name) return child;
    const nested = findDescendant(child, name);
    if (nested) return nested;
  }
  return undefined;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return [15, 23, 42];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function isDarkColorString(color: string | null | undefined): boolean {
  if (!color) return false;
  const rgbaMatch = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  let r = 255;
  let g = 255;
  let b = 255;
  if (rgbaMatch) {
    r = Number(rgbaMatch[1]);
    g = Number(rgbaMatch[2]);
    b = Number(rgbaMatch[3]);
  } else if (/^#?[0-9a-f]{6}$/i.test(color.trim())) {
    [r, g, b] = parseHexRgb(color.trim());
  } else {
    return false;
  }
  return 0.299 * r + 0.587 * g + 0.114 * b < 132;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function resolveColorNode(colorParent: XmlNode | undefined, theme: ThemeColors): string | null {
  if (!colorParent) return null;
  const srgb = findChild(colorParent, 'srgbClr');
  const scheme = findChild(colorParent, 'schemeClr');
  const sys = findChild(colorParent, 'sysClr');
  const prst = findChild(colorParent, 'prstClr');

  const node = srgb || scheme || sys || prst;
  if (!node) return null;

  let baseHex = '#0A1F3D';
  if (srgb && /^[0-9a-f]{6}$/i.test(srgb.attrs.val || '')) {
    baseHex = `#${srgb.attrs.val}`;
  } else if (scheme) {
    const key = scheme.attrs.val || '';
    baseHex = theme.colors[key] || DEFAULT_THEME_COLORS[key] || '#0A1F3D';
  } else if (sys && /^[0-9a-f]{6}$/i.test(sys.attrs.lastClr || '')) {
    baseHex = `#${sys.attrs.lastClr}`;
  } else if (prst) {
    const map: Record<string, string> = {
      white: '#FFFFFF',
      black: '#000000',
      red: '#DC2626',
      blue: '#2563EB',
      green: '#16A34A',
      gray: '#64748B',
      grey: '#64748B',
    };
    baseHex = map[(prst.attrs.val || '').toLowerCase()] || '#0A1F3D';
  }

  let [r, g, b] = parseHexRgb(baseHex);
  let alpha = 1;

  for (const mod of node.children) {
    const mName = localName(mod.tag);
    const valNum = Number(mod.attrs.val || 0) / 100000;
    if (mName === 'alpha') {
      alpha = Math.max(0, Math.min(1, valNum));
    } else if (mName === 'tint') {
      r = Math.round(r * valNum + 255 * (1 - valNum));
      g = Math.round(g * valNum + 255 * (1 - valNum));
      b = Math.round(b * valNum + 255 * (1 - valNum));
    } else if (mName === 'shade') {
      r = Math.round(r * valNum);
      g = Math.round(g * valNum);
      b = Math.round(b * valNum);
    } else if (mName === 'lumMod' || mName === 'lumOff') {
      const [h, s, l] = rgbToHsl(r, g, b);
      const nextL =
        mName === 'lumMod'
          ? Math.max(0, Math.min(1, l * valNum))
          : Math.max(0, Math.min(1, l + valNum));
      [r, g, b] = hslToRgb(h, s, nextL);
    }
  }

  if (alpha < 0.995) {
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
  }
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function parseRelsMap(relsXml: string | null | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!relsXml) return map;
  const regex = /<Relationship\b([^>]*?)\/?>(?:<\/Relationship>)?/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(relsXml)) !== null) {
    const attrs = m[1];
    const id = attrs.match(/\bId="([^"]+)"/)?.[1];
    const target = attrs.match(/\bTarget="([^"]+)"/)?.[1];
    const external = /\bTargetMode="External"/i.test(attrs);
    if (id && target && !external) {
      map.set(id, target);
    }
  }
  return map;
}

function resolveZipPath(fromPart: string, target: string): string {
  if (target.startsWith('/')) return target.replace(/^\/+/, '');
  const parts = fromPart.split('/');
  parts.pop(); // remove filename
  for (const seg of target.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function getRelsZipPath(partPath: string): string {
  const idx = partPath.lastIndexOf('/');
  if (idx < 0) return `_rels/${partPath}.rels`;
  return `${partPath.slice(0, idx)}/_rels/${partPath.slice(idx + 1)}.rels`;
}

function inferImageMime(zipPath: string): string {
  const lower = zipPath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/png';
}

function parseThemeXml(themeXml: string | null | undefined, masterXml?: string | null): ThemeColors {
  const colors: Record<string, string> = { ...DEFAULT_THEME_COLORS };
  let majorFont = 'Poppins, Inter, Arial, sans-serif';
  let minorFont = 'Arial, Helvetica, sans-serif';

  if (themeXml) {
    const tree = parseXmlTree(themeXml);
    const clrScheme = findDescendant(tree, 'clrScheme');
    if (clrScheme) {
      for (const entry of clrScheme.children) {
        const key = localName(entry.tag);
        const srgb = findChild(entry, 'srgbClr');
        const sys = findChild(entry, 'sysClr');
        if (srgb && /^[0-9a-f]{6}$/i.test(srgb.attrs.val || '')) {
          colors[key] = `#${srgb.attrs.val}`;
        } else if (sys && /^[0-9a-f]{6}$/i.test(sys.attrs.lastClr || '')) {
          colors[key] = `#${sys.attrs.lastClr}`;
        }
      }
    }
    const fontScheme = findDescendant(tree, 'fontScheme');
    if (fontScheme) {
      const maj = findChild(findChild(fontScheme, 'majorFont'), 'latin')?.attrs.typeface;
      const min = findChild(findChild(fontScheme, 'minorFont'), 'latin')?.attrs.typeface;
      if (maj) majorFont = maj;
      if (min) minorFont = min;
    }
  }

  // Apply bg1/tx1/bg2/tx2 aliases from slideMaster clrMap (or standard defaults)
  let bg1Key = 'lt1';
  let tx1Key = 'dk1';
  let bg2Key = 'lt2';
  let tx2Key = 'dk2';
  if (masterXml) {
    const clrMapMatch = masterXml.match(/<p:clrMap\b([^>]*)/);
    if (clrMapMatch) {
      const attrs = clrMapMatch[1];
      bg1Key = attrs.match(/\bbg1="([^"]+)"/)?.[1] || bg1Key;
      tx1Key = attrs.match(/\btx1="([^"]+)"/)?.[1] || tx1Key;
      bg2Key = attrs.match(/\bbg2="([^"]+)"/)?.[1] || bg2Key;
      tx2Key = attrs.match(/\btx2="([^"]+)"/)?.[1] || tx2Key;
    }
  }
  colors.bg1 = colors[bg1Key] || colors.lt1;
  colors.tx1 = colors[tx1Key] || colors.dk1;
  colors.bg2 = colors[bg2Key] || colors.lt2;
  colors.tx2 = colors[tx2Key] || colors.dk2;

  return { colors, majorFont, minorFont };
}

async function resolveFill(
  containerNode: XmlNode | undefined,
  theme: ThemeColors,
  partPath: string,
  rels: Map<string, string>,
  loadMediaDataUrl: (zipPath: string) => Promise<string | null>,
): Promise<SlideFill | null> {
  if (!containerNode) return null;
  if (findChild(containerNode, 'noFill')) return null;

  const solidFill = findChild(containerNode, 'solidFill');
  if (solidFill) {
    const color = resolveColorNode(solidFill, theme);
    if (color) return { kind: 'solid', color };
  }

  const gradFill = findChild(containerNode, 'gradFill');
  if (gradFill) {
    const gsLst = findChild(gradFill, 'gsLst');
    const stops: SlideGradientStop[] = [];
    for (const gs of findChildren(gsLst, 'gs')) {
      const pos = Math.max(0, Math.min(1, Number(gs.attrs.pos || 0) / 100000));
      const color = resolveColorNode(gs, theme);
      if (color) stops.push({ pos, color });
    }
    stops.sort((a, b) => a.pos - b.pos);
    const lin = findChild(gradFill, 'lin');
    const angleDeg = lin ? Number(lin.attrs.ang || 0) / 60000 : 90;
    if (stops.length > 0) {
      return { kind: 'linear', angleDeg, stops };
    }
  }

  const blipFill = findChild(containerNode, 'blipFill');
  if (blipFill) {
    const blip = findChild(blipFill, 'blip');
    const rId = blip?.attrs['r:embed'] || blip?.attrs.embed;
    if (rId && rels.has(rId)) {
      const mediaPath = resolveZipPath(partPath, rels.get(rId)!);
      const dataUrl = await loadMediaDataUrl(mediaPath);
      if (dataUrl) return { kind: 'image', dataUrl };
    }
  }

  return null;
}

async function resolveBackground(
  rootNode: XmlNode | undefined,
  theme: ThemeColors,
  partPath: string,
  rels: Map<string, string>,
  loadMediaDataUrl: (zipPath: string) => Promise<string | null>,
): Promise<SlideFill | null> {
  const cSld = findDescendant(rootNode, 'cSld');
  const bg = findChild(cSld, 'bg');
  if (!bg) return null;

  const bgPr = findChild(bg, 'bgPr');
  if (bgPr) {
    const fill = await resolveFill(bgPr, theme, partPath, rels, loadMediaDataUrl);
    if (fill) return fill;
  }

  const bgRef = findChild(bg, 'bgRef');
  if (bgRef) {
    const color = resolveColorNode(bgRef, theme);
    if (color) return { kind: 'solid', color };
  }

  return null;
}

function mapPresetGeom(prst: string | undefined): SlideShapeElement['geom'] {
  const p = (prst || 'rect').toLowerCase();
  if (p === 'roundrect' || p === 'snip2samerect' || p === 'round1rect' || p === 'round2samerect') {
    return 'roundRect';
  }
  if (p === 'ellipse' || p === 'oval' || p === 'donut') return 'ellipse';
  if (p === 'line' || p === 'straightconnector1') return 'line';
  if (p === 'triangle' || p === 'rttriangle') return 'triangle';
  if (p === 'rightarrow' || p === 'chevron' || p === 'homeplate') return 'rightArrow';
  return 'rect';
}

function parseParagraphs(
  txBody: XmlNode | undefined,
  theme: ThemeColors,
  defaultTextColor: string,
  defaultFontSizePx: number,
  defaultBold = false,
): SlideParagraph[] {
  if (!txBody) return [];
  const paragraphs: SlideParagraph[] = [];

  for (const pNode of findChildren(txBody, 'p')) {
    const pPr = findChild(pNode, 'pPr');
    const algnAttr = pPr?.attrs.algn;
    const align: SlideParagraph['align'] =
      algnAttr === 'ctr'
        ? 'center'
        : algnAttr === 'r'
          ? 'right'
          : algnAttr === 'just'
            ? 'justify'
            : 'left';

    const hasBuNone = Boolean(findChild(pPr, 'buNone'));
    const buChar = findChild(pPr, 'buChar')?.attrs.char;
    const hasAutoNum = Boolean(findChild(pPr, 'buAutoNum'));
    const bullet = hasBuNone ? null : buChar || (hasAutoNum ? '•' : null);

    const lnSpcPct = findChild(findChild(pPr, 'lnSpc'), 'spcPct')?.attrs.val;
    const lineHeightRatio = lnSpcPct
      ? Math.max(0.85, Math.min(2.0, Number(lnSpcPct) / 100000))
      : 1.22;

    const spcBefPts = findChild(findChild(pPr, 'spcBef'), 'spcPts')?.attrs.val;
    const spcAftPts = findChild(findChild(pPr, 'spcAft'), 'spcPts')?.attrs.val;
    const spaceBeforePx = spcBefPts ? (Number(spcBefPts) / 100) * 1.333 : 0;
    const spaceAfterPx = spcAftPts ? (Number(spcAftPts) / 100) * 1.333 : 4;

    const defRPr = findChild(pPr, 'defRPr');
    const runs: SlideTextRun[] = [];

    for (const child of pNode.children) {
      const cName = localName(child.tag);
      if (cName === 'br') {
        runs.push({
          text: '\n',
          fontSizePx: defaultFontSizePx,
          fontFamily: theme.minorFont,
          bold: defaultBold,
          italic: false,
          underline: false,
          color: defaultTextColor,
        });
        continue;
      }
      if (cName !== 'r' && cName !== 'fld') continue;
      const tNode = findChild(child, 't');
      const text = tNode?.text ?? '';
      if (!text) continue;

      const rPr = findChild(child, 'rPr') || defRPr;
      const szRaw = rPr?.attrs.sz ?? defRPr?.attrs.sz;
      const fontSizePx = szRaw ? Math.max(7, (Number(szRaw) / 100) * 1.3333) : defaultFontSizePx;
      const bold = rPr?.attrs.b === '1' || rPr?.attrs.b === 'true' || (rPr?.attrs.b === undefined && defaultBold);
      const italic = rPr?.attrs.i === '1' || rPr?.attrs.i === 'true';
      const underline = Boolean(rPr?.attrs.u && rPr.attrs.u !== 'none');

      const fillColor =
        resolveColorNode(findChild(rPr, 'solidFill'), theme) ||
        resolveColorNode(findChild(defRPr, 'solidFill'), theme) ||
        defaultTextColor;

      const latinTypeface =
        findChild(rPr, 'latin')?.attrs.typeface ||
        findChild(defRPr, 'latin')?.attrs.typeface;
      const resolvedFont =
        !latinTypeface || latinTypeface === '+mn-lt'
          ? theme.minorFont
          : latinTypeface === '+mj-lt'
            ? theme.majorFont
            : latinTypeface;

      runs.push({
        text,
        fontSizePx,
        fontFamily: resolvedFont,
        bold,
        italic,
        underline,
        color: fillColor,
      });
    }

    if (runs.length > 0) {
      paragraphs.push({
        align,
        bullet,
        lineHeightRatio,
        spaceBeforePx,
        spaceAfterPx,
        runs,
      });
    }
  }

  return paragraphs;
}

interface BoxTransform {
  x: number;
  y: number;
  w: number;
  h: number;
  rotDeg: number;
}

function parseXfrm(xfrm: XmlNode | undefined): BoxTransform | null {
  if (!xfrm) return null;
  const off = findChild(xfrm, 'off');
  const ext = findChild(xfrm, 'ext');
  if (!off || !ext) return null;
  const x = Number(off.attrs.x || 0) / EMU_PER_PX;
  const y = Number(off.attrs.y || 0) / EMU_PER_PX;
  const w = Number(ext.attrs.cx || 0) / EMU_PER_PX;
  const h = Number(ext.attrs.cy || 0) / EMU_PER_PX;
  const rotDeg = xfrm.attrs.rot ? Number(xfrm.attrs.rot) / 60000 : 0;
  return { x, y, w, h, rotDeg };
}

function mapBoxThroughGroup(
  box: BoxTransform,
  groupMap?: {
    gx: number;
    gy: number;
    sx: number;
    sy: number;
    chx: number;
    chy: number;
  },
): BoxTransform {
  if (!groupMap) return box;
  return {
    x: groupMap.gx + (box.x - groupMap.chx) * groupMap.sx,
    y: groupMap.gy + (box.y - groupMap.chy) * groupMap.sy,
    w: box.w * groupMap.sx,
    h: box.h * groupMap.sy,
    rotDeg: box.rotDeg,
  };
}

/**
 * Extracts all visual elements from a `<p:spTree>` or `<p:grpSp>` in exact back-to-front order.
 */
async function extractElementsFromContainer(params: {
  container: XmlNode | undefined;
  theme: ThemeColors;
  slideW: number;
  slideH: number;
  isDarkBg: boolean;
  partPath: string;
  rels: Map<string, string>;
  loadMediaDataUrl: (zipPath: string) => Promise<string | null>;
  skipPlaceholders?: boolean;
  placeholderBoxes?: Map<string, BoxTransform>;
  groupMap?: { gx: number; gy: number; sx: number; sy: number; chx: number; chy: number };
  fallbackStackState?: { nextY: number };
}): Promise<SlideVisualElement[]> {
  const {
    container,
    theme,
    slideW,
    slideH,
    isDarkBg,
    partPath,
    rels,
    loadMediaDataUrl,
    skipPlaceholders = false,
    placeholderBoxes,
    groupMap,
    fallbackStackState = { nextY: 64 },
  } = params;

  if (!container) return [];
  const elements: SlideVisualElement[] = [];

  for (const child of container.children) {
    const tag = localName(child.tag);

    if (tag === 'grpSp') {
      const grpSpPr = findChild(child, 'grpSpPr');
      const xfrm = findChild(grpSpPr, 'xfrm');
      const outer = parseXfrm(xfrm);
      const chOff = findChild(xfrm, 'chOff');
      const chExt = findChild(xfrm, 'chExt');
      let nextGroupMap = groupMap;
      if (outer && chOff && chExt) {
        const chx = Number(chOff.attrs.x || 0) / EMU_PER_PX;
        const chy = Number(chOff.attrs.y || 0) / EMU_PER_PX;
        const chw = Number(chExt.attrs.cx || 0) / EMU_PER_PX || outer.w || 1;
        const chh = Number(chExt.attrs.cy || 0) / EMU_PER_PX || outer.h || 1;
        const mappedOuter = mapBoxThroughGroup(outer, groupMap);
        nextGroupMap = {
          gx: mappedOuter.x,
          gy: mappedOuter.y,
          sx: mappedOuter.w / chw,
          sy: mappedOuter.h / chh,
          chx,
          chy,
        };
      }
      const nested = await extractElementsFromContainer({
        ...params,
        container: child,
        groupMap: nextGroupMap,
        fallbackStackState,
      });
      elements.push(...nested);
      continue;
    }

    if (tag === 'pic') {
      const nvPr = findChild(findChild(child, 'nvPicPr'), 'nvPr');
      if (skipPlaceholders && findChild(nvPr, 'ph')) continue;

      const spPr = findChild(child, 'spPr');
      const rawBox = parseXfrm(findChild(spPr, 'xfrm'));
      if (!rawBox || rawBox.w <= 0 || rawBox.h <= 0) continue;
      const box = mapBoxThroughGroup(rawBox, groupMap);

      const blip = findDescendant(findChild(child, 'blipFill'), 'blip');
      const rId = blip?.attrs['r:embed'] || blip?.attrs.embed;
      if (!rId || !rels.has(rId)) continue;
      const mediaPath = resolveZipPath(partPath, rels.get(rId)!);
      const dataUrl = await loadMediaDataUrl(mediaPath);
      if (!dataUrl) continue;

      elements.push({
        kind: 'image',
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        rotDeg: box.rotDeg,
        dataUrl,
      });
      continue;
    }

    if (tag === 'cxnSp') {
      const spPr = findChild(child, 'spPr');
      const rawBox = parseXfrm(findChild(spPr, 'xfrm'));
      if (!rawBox) continue;
      const box = mapBoxThroughGroup(rawBox, groupMap);
      const ln = findChild(spPr, 'ln');
      const strokeColor =
        resolveColorNode(findChild(ln, 'solidFill'), theme) ||
        (isDarkBg ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.22)');
      const strokeWidthPx = ln?.attrs.w ? Math.max(1, Number(ln.attrs.w) / EMU_PER_PX) : 1.5;

      elements.push({
        kind: 'shape',
        x: box.x,
        y: box.y,
        w: Math.max(1, box.w),
        h: Math.max(1, box.h),
        rotDeg: box.rotDeg,
        geom: 'line',
        cornerRadiusRatio: 0,
        fill: null,
        strokeColor,
        strokeWidthPx,
        anchor: 'top',
        padL: 0,
        padT: 0,
        padR: 0,
        padB: 0,
        paragraphs: [],
      });
      continue;
    }

    if (tag === 'graphicFrame') {
      const xfrm = findChild(child, 'xfrm');
      const rawBox = parseXfrm(xfrm);
      const tbl = findDescendant(child, 'tbl');
      if (!rawBox || !tbl) continue;
      const box = mapBoxThroughGroup(rawBox, groupMap);

      const tblGrid = findChild(tbl, 'tblGrid');
      const rawColWidths = findChildren(tblGrid, 'gridCol').map(
        (c) => Math.max(20, Number(c.attrs.w || 0) / EMU_PER_PX),
      );
      const totalColW = rawColWidths.reduce((a, b) => a + b, 0) || box.w;
      const colScale = totalColW > 0 ? box.w / totalColW : 1;
      const colWidths = rawColWidths.map((w) => w * colScale);

      const trNodes = findChildren(tbl, 'tr');
      const rawRowHeights = trNodes.map((tr) =>
        Math.max(24, Number(tr.attrs.h || 360000) / EMU_PER_PX),
      );
      const totalRowH = rawRowHeights.reduce((a, b) => a + b, 0) || box.h;
      const rowScale = totalRowH > box.h && box.h > 0 ? box.h / totalRowH : 1;
      const rowHeights = rawRowHeights.map((h) => h * rowScale);

      const rows: SlideTableCell[][] = trNodes.map((tr, rIdx) =>
        findChildren(tr, 'tc').map((tc) => {
          const tcPr = findChild(tc, 'tcPr');
          const cellFill = resolveColorNode(findChild(tcPr, 'solidFill'), theme);
          const cellIsDark = cellFill ? isDarkColorString(cellFill) : isDarkBg;
          const borderColor =
            resolveColorNode(findChild(findChild(tcPr, 'lnB'), 'solidFill'), theme) ||
            (isDarkBg ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.14)');
          const defaultColor = cellIsDark ? '#FFFFFF' : '#0F172A';
          const paragraphs = parseParagraphs(
            findChild(tc, 'txBody'),
            theme,
            defaultColor,
            13,
            rIdx === 0,
          );
          return {
            colSpan: Number(tc.attrs.gridSpan || 1),
            rowSpan: Number(tc.attrs.rowSpan || 1),
            fill: cellFill,
            borderColor,
            paragraphs,
          };
        }),
      );

      if (colWidths.length > 0 && rows.length > 0) {
        elements.push({
          kind: 'table',
          x: box.x,
          y: box.y,
          w: box.w,
          h: rowHeights.reduce((a, b) => a + b, 0),
          colWidths,
          rowHeights,
          rows,
        });
      }
      continue;
    }

    if (tag === 'sp') {
      const nvSpPr = findChild(child, 'nvSpPr');
      const nvPr = findChild(nvSpPr, 'nvPr');
      const ph = findChild(nvPr, 'ph');
      const phType = ph?.attrs.type || (ph ? 'body' : undefined);
      const phIdx = ph?.attrs.idx;
      if (skipPlaceholders && ph) continue;

      const spPr = findChild(child, 'spPr');
      let rawBox = parseXfrm(findChild(spPr, 'xfrm'));

      // Inherit placeholder bounds from layout if slide omits <a:xfrm>
      if (!rawBox && placeholderBoxes && ph) {
        rawBox =
          (phIdx ? placeholderBoxes.get(`idx:${phIdx}`) : undefined) ||
          (phType ? placeholderBoxes.get(`type:${phType}`) : undefined) ||
          null;
      }

      const txBody = findChild(child, 'txBody');
      const hasAnyText = Boolean(findDescendant(txBody, 't')?.text?.trim());

      // Synthesize clean standard placeholder bounds for minimal/seeded PPTX files without xfrm
      if (!rawBox) {
        if (!hasAnyText) continue;
        if (phType === 'title' || phType === 'ctrTitle') {
          rawBox = { x: 72, y: 64, w: slideW - 144, h: 120, rotDeg: 0 };
          fallbackStackState.nextY = Math.max(fallbackStackState.nextY, 200);
        } else if (phType === 'subTitle') {
          rawBox = { x: 72, y: 196, w: slideW - 144, h: 80, rotDeg: 0 };
          fallbackStackState.nextY = Math.max(fallbackStackState.nextY, 292);
        } else {
          const y = fallbackStackState.nextY;
          const remainingH = Math.max(120, slideH - y - 56);
          rawBox = { x: 72, y, w: slideW - 144, h: remainingH, rotDeg: 0 };
          fallbackStackState.nextY = Math.min(slideH - 120, y + 140);
        }
      }

      const box = mapBoxThroughGroup(rawBox, groupMap);
      if (box.w <= 0 && box.h <= 0) continue;

      const prstGeom = findChild(spPr, 'prstGeom');
      const geom = mapPresetGeom(prstGeom?.attrs.prst);
      const adjRaw = findChild(findChild(prstGeom, 'avLst'), 'gd')?.attrs.fmla;
      const adjNum = adjRaw?.match(/val\s+(\d+)/)?.[1];
      const cornerRadiusRatio =
        geom === 'roundRect'
          ? Math.max(0.02, Math.min(0.5, adjNum ? Number(adjNum) / 100000 : 0.12))
          : 0;

      const fill = await resolveFill(spPr, theme, partPath, rels, loadMediaDataUrl);

      const ln = findChild(spPr, 'ln');
      const lnNoFill = Boolean(findChild(ln, 'noFill'));
      const strokeColor = ln && !lnNoFill ? resolveColorNode(findChild(ln, 'solidFill'), theme) : null;
      const strokeWidthPx =
        strokeColor && ln?.attrs.w
          ? Math.max(0.75, Number(ln.attrs.w) / EMU_PER_PX)
          : strokeColor
            ? 1
            : 0;

      const bodyPr = findChild(txBody, 'bodyPr');
      const anchorAttr = bodyPr?.attrs.anchor;
      const anchor: SlideShapeElement['anchor'] =
        anchorAttr === 'ctr' ? 'middle' : anchorAttr === 'b' ? 'bottom' : 'top';
      const padL = bodyPr?.attrs.lIns !== undefined ? Number(bodyPr.attrs.lIns) / EMU_PER_PX : 8;
      const padT = bodyPr?.attrs.tIns !== undefined ? Number(bodyPr.attrs.tIns) / EMU_PER_PX : 4;
      const padR = bodyPr?.attrs.rIns !== undefined ? Number(bodyPr.attrs.rIns) / EMU_PER_PX : 8;
      const padB = bodyPr?.attrs.bIns !== undefined ? Number(bodyPr.attrs.bIns) / EMU_PER_PX : 4;

      const shapeBgIsDark =
        fill?.kind === 'solid'
          ? isDarkColorString(fill.color)
          : fill?.kind === 'linear'
            ? isDarkColorString(fill.stops[0]?.color)
            : isDarkBg;

      const defaultTextColor = shapeBgIsDark ? '#FBFCFD' : theme.colors.tx1 || '#0A1F3D';
      const defaultFontSizePx =
        phType === 'title' || phType === 'ctrTitle'
          ? 40
          : phType === 'subTitle'
            ? 22
            : 18;
      const defaultBold = phType === 'title' || phType === 'ctrTitle';

      const paragraphs = parseParagraphs(
        txBody,
        theme,
        defaultTextColor,
        defaultFontSizePx,
        defaultBold,
      );

      // Skip invisible empty shapes with no fill, no border, and no text
      if (!fill && !strokeColor && paragraphs.length === 0) continue;

      elements.push({
        kind: 'shape',
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        rotDeg: box.rotDeg,
        geom,
        cornerRadiusRatio,
        fill,
        strokeColor,
        strokeWidthPx,
        anchor,
        padL,
        padT,
        padR,
        padB,
        paragraphs,
      });
    }
  }

  return elements;
}

function collectPlaceholderBoxes(spTree: XmlNode | undefined): Map<string, BoxTransform> {
  const map = new Map<string, BoxTransform>();
  if (!spTree) return map;
  for (const sp of findChildren(spTree, 'sp')) {
    const ph = findChild(findChild(findChild(sp, 'nvSpPr'), 'nvPr'), 'ph');
    if (!ph) continue;
    const box = parseXfrm(findChild(findChild(sp, 'spPr'), 'xfrm'));
    if (!box) continue;
    if (ph.attrs.idx) map.set(`idx:${ph.attrs.idx}`, box);
    if (ph.attrs.type) map.set(`type:${ph.attrs.type}`, box);
  }
  return map;
}

/**
 * Parses a complete `.pptx` binary into structured per-slide visual layouts for HTML5 Canvas rendering.
 */
export async function parsePptxPresentationLayouts(
  buffer: Uint8Array | ArrayBuffer,
): Promise<ParsedPresentationLayout> {
  const zip = await JSZip.loadAsync(buffer);

  const presXml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? '';
  const presRelsXml = (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) ?? '';
  const presRels = parseRelsMap(presRelsXml);

  // Slide canvas dimensions
  const sldSzMatch = presXml.match(/<p:sldSz\b([^>]*)/);
  const cxEmu = Number(sldSzMatch?.[1]?.match(/\bcx="(\d+)"/)?.[1] || 0);
  const cyEmu = Number(sldSzMatch?.[1]?.match(/\bcy="(\d+)"/)?.[1] || 0);
  const width = cxEmu > 0 ? Math.round(cxEmu / EMU_PER_PX) : DEFAULT_SLIDE_W;
  const height = cyEmu > 0 ? Math.round(cyEmu / EMU_PER_PX) : DEFAULT_SLIDE_H;

  // Ordered slide paths
  const slidePaths: string[] = [];
  for (const m of presXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)) {
    const target = presRels.get(m[1]);
    if (target) {
      const resolved = resolveZipPath('ppt/presentation.xml', target);
      if (zip.file(resolved)) slidePaths.push(resolved);
    }
  }
  if (slidePaths.length === 0) {
    Object.keys(zip.files)
      .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
        const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
        return na - nb;
      })
      .forEach((f) => slidePaths.push(f));
  }

  // Media data URL cache (a logo reused across 52 slides is encoded once)
  const mediaCache = new Map<string, string | null>();
  const loadMediaDataUrl = async (zipPath: string): Promise<string | null> => {
    if (mediaCache.has(zipPath)) return mediaCache.get(zipPath) ?? null;
    const file = zip.file(zipPath);
    if (!file) {
      mediaCache.set(zipPath, null);
      return null;
    }
    // Skip non-browser raster formats like EMF/WMF
    if (/\.(emf|wmf)$/i.test(zipPath)) {
      mediaCache.set(zipPath, null);
      return null;
    }
    try {
      const b64 = await file.async('base64');
      const dataUrl = `data:${inferImageMime(zipPath)};base64,${b64}`;
      mediaCache.set(zipPath, dataUrl);
      return dataUrl;
    } catch {
      mediaCache.set(zipPath, null);
      return null;
    }
  };

  // Default fallback theme
  const firstThemeFile = Object.keys(zip.files)
    .filter((f) => /^ppt\/theme\/theme\d+\.xml$/.test(f))
    .sort()[0];
  const defaultThemeXml = firstThemeFile
    ? (await zip.file(firstThemeFile)?.async('string')) ?? null
    : null;

  // Cache parsed XML & rels for layouts, masters, and themes
  const xmlTextCache = new Map<string, string>();
  const getXml = async (p: string): Promise<string> => {
    if (xmlTextCache.has(p)) return xmlTextCache.get(p)!;
    const txt = (await zip.file(p)?.async('string')) ?? '';
    xmlTextCache.set(p, txt);
    return txt;
  };

  const slides: ParsedSlideLayout[] = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const slideXml = await getXml(slidePath);
    const slideRels = parseRelsMap(await getXml(getRelsZipPath(slidePath)));

    // Resolve slideLayout -> slideMaster -> theme chain
    let layoutPath: string | null = null;
    let masterPath: string | null = null;
    let themePath: string | null = null;

    for (const target of slideRels.values()) {
      if (/slideLayout\d+\.xml$/i.test(target)) {
        layoutPath = resolveZipPath(slidePath, target);
        break;
      }
    }

    let layoutRels = new Map<string, string>();
    let layoutXml = '';
    if (layoutPath && zip.file(layoutPath)) {
      layoutXml = await getXml(layoutPath);
      layoutRels = parseRelsMap(await getXml(getRelsZipPath(layoutPath)));
      for (const target of layoutRels.values()) {
        if (/slideMaster\d+\.xml$/i.test(target)) {
          masterPath = resolveZipPath(layoutPath, target);
          break;
        }
      }
    }

    let masterRels = new Map<string, string>();
    let masterXml = '';
    if (masterPath && zip.file(masterPath)) {
      masterXml = await getXml(masterPath);
      masterRels = parseRelsMap(await getXml(getRelsZipPath(masterPath)));
      for (const target of masterRels.values()) {
        if (/theme\d+\.xml$/i.test(target)) {
          themePath = resolveZipPath(masterPath, target);
          break;
        }
      }
    }

    const themeXml = themePath && zip.file(themePath) ? await getXml(themePath) : defaultThemeXml;
    const theme = parseThemeXml(themeXml, masterXml);

    const slideTree = parseXmlTree(slideXml);
    const layoutTree = layoutXml ? parseXmlTree(layoutXml) : undefined;
    const masterTree = masterXml ? parseXmlTree(masterXml) : undefined;

    const background: SlideFill =
      (await resolveBackground(slideTree, theme, slidePath, slideRels, loadMediaDataUrl)) ||
      (layoutPath
        ? await resolveBackground(layoutTree, theme, layoutPath, layoutRels, loadMediaDataUrl)
        : null) ||
      (masterPath
        ? await resolveBackground(masterTree, theme, masterPath, masterRels, loadMediaDataUrl)
        : null) || { kind: 'solid', color: '#FFFFFF' };

    const isDarkBackground =
      background.kind === 'solid'
        ? isDarkColorString(background.color)
        : background.kind === 'linear'
          ? isDarkColorString(background.stops[0]?.color)
          : false;

    const masterSpTree = findChild(findDescendant(masterTree, 'cSld'), 'spTree');
    const layoutSpTree = findChild(findDescendant(layoutTree, 'cSld'), 'spTree');
    const slideSpTree = findChild(findDescendant(slideTree, 'cSld'), 'spTree');

    const placeholderBoxes = new Map<string, BoxTransform>([
      ...collectPlaceholderBoxes(masterSpTree),
      ...collectPlaceholderBoxes(layoutSpTree),
    ]);

    const elements: SlideVisualElement[] = [];

    // 1. Decorative non-placeholder shapes/images from slideMaster
    if (masterPath && masterSpTree) {
      elements.push(
        ...(await extractElementsFromContainer({
          container: masterSpTree,
          theme,
          slideW: width,
          slideH: height,
          isDarkBg: isDarkBackground,
          partPath: masterPath,
          rels: masterRels,
          loadMediaDataUrl,
          skipPlaceholders: true,
        })),
      );
    }

    // 2. Decorative non-placeholder shapes/images from slideLayout
    if (layoutPath && layoutSpTree) {
      elements.push(
        ...(await extractElementsFromContainer({
          container: layoutSpTree,
          theme,
          slideW: width,
          slideH: height,
          isDarkBg: isDarkBackground,
          partPath: layoutPath,
          rels: layoutRels,
          loadMediaDataUrl,
          skipPlaceholders: true,
        })),
      );
    }

    // 3. Slide elements in exact paint order
    const slideElements = await extractElementsFromContainer({
      container: slideSpTree,
      theme,
      slideW: width,
      slideH: height,
      isDarkBg: isDarkBackground,
      partPath: slidePath,
      rels: slideRels,
      loadMediaDataUrl,
      skipPlaceholders: false,
      placeholderBoxes,
    });

    // If minimal/synthetic slide had no layout/master styling, add a clean 1CloudHub top stripe bar
    if (!layoutPath && !masterPath && background.kind === 'solid' && background.color === '#FFFFFF') {
      const stripeColors = ['#3EC1EE', '#0568AD', '#7AC143', '#C9922E', '#F7941D'];
      const stripeW = width / stripeColors.length;
      stripeColors.forEach((col, sIdx) => {
        elements.push({
          kind: 'shape',
          x: sIdx * stripeW,
          y: 0,
          w: stripeW + 1,
          h: 8,
          rotDeg: 0,
          geom: 'rect',
          cornerRadiusRatio: 0,
          fill: { kind: 'solid', color: col },
          strokeColor: null,
          strokeWidthPx: 0,
          anchor: 'top',
          padL: 0,
          padT: 0,
          padR: 0,
          padB: 0,
          paragraphs: [],
        });
      });
    }

    elements.push(...slideElements);

    slides.push({
      slideNumber: i + 1,
      width,
      height,
      background,
      isDarkBackground,
      elements,
    });
  }

  return { width, height, slides };
}

/**
 * Generates a crisp structured slide layout for immediate paint while binary loads,
 * or for non-PPTX document sections.
 */
export function buildFallbackSlideLayout(params: {
  sourceKind: 'pptx_slide' | 'doc_section';
  sourceIndex: number;
  totalSourceItems: number;
  title: string;
  fileName: string;
  verbatimLines: string[];
  excerpt: string;
  visualPreview?: SlideVisualPreview;
}): ParsedSlideLayout {
  const width = DEFAULT_SLIDE_W;
  const height = DEFAULT_SLIDE_H;
  const bgColor =
    params.visualPreview?.backgroundColor ||
    (params.sourceKind === 'doc_section' ? '#F8FAFC' : '#FFFFFF');
  const accentColor = params.visualPreview?.accentColor || '#0568AD';
  const dark = isDarkColorString(bgColor);
  const titleColor = dark ? '#FBFCFD' : '#0A1F3D';
  const bodyColor = dark ? '#C9D7E8' : '#475569';
  const mutedColor = dark ? '#8EA2BC' : '#64748B';
  const fontFamily = params.visualPreview?.fontFamily || 'Poppins, Arial, sans-serif';

  const bodyLines = params.verbatimLines
    .filter((l) => l.trim() && l.trim() !== params.title.trim())
    .slice(0, 6);
  if (bodyLines.length === 0 && params.excerpt.trim()) {
    bodyLines.push(params.excerpt.trim());
  }

  const elements: SlideVisualElement[] = [
    // Brand accent top bar
    {
      kind: 'shape',
      x: 0,
      y: 0,
      w: width,
      h: 10,
      rotDeg: 0,
      geom: 'rect',
      cornerRadiusRatio: 0,
      fill: { kind: 'solid', color: accentColor },
      strokeColor: null,
      strokeWidthPx: 0,
      anchor: 'top',
      padL: 0,
      padT: 0,
      padR: 0,
      padB: 0,
      paragraphs: [],
    },
    // Title block
    {
      kind: 'shape',
      x: 72,
      y: 72,
      w: width - 144,
      h: 150,
      rotDeg: 0,
      geom: 'rect',
      cornerRadiusRatio: 0,
      fill: null,
      strokeColor: null,
      strokeWidthPx: 0,
      anchor: 'top',
      padL: 0,
      padT: 0,
      padR: 0,
      padB: 0,
      paragraphs: [
        {
          align: 'left',
          bullet: null,
          lineHeightRatio: 1.18,
          spaceBeforePx: 0,
          spaceAfterPx: 12,
          runs: [
            {
              text: params.title,
              fontSizePx: 42,
              fontFamily,
              bold: true,
              italic: false,
              underline: false,
              color: titleColor,
            },
          ],
        },
      ],
    },
    // Body lines block
    {
      kind: 'shape',
      x: 72,
      y: 236,
      w: width - 144,
      h: 380,
      rotDeg: 0,
      geom: 'rect',
      cornerRadiusRatio: 0,
      fill: null,
      strokeColor: null,
      strokeWidthPx: 0,
      anchor: 'top',
      padL: 0,
      padT: 0,
      padR: 0,
      padB: 0,
      paragraphs: bodyLines.map((line) => ({
        align: 'left' as const,
        bullet: bodyLines.length > 1 ? '•' : null,
        lineHeightRatio: 1.35,
        spaceBeforePx: 0,
        spaceAfterPx: 14,
        runs: [
          {
            text: line,
            fontSizePx: 23,
            fontFamily: 'Arial, sans-serif',
            bold: false,
            italic: false,
            underline: false,
            color: bodyColor,
          },
        ],
      })),
    },
    // Footer bar
    {
      kind: 'shape',
      x: 72,
      y: height - 56,
      w: width - 144,
      h: 36,
      rotDeg: 0,
      geom: 'rect',
      cornerRadiusRatio: 0,
      fill: null,
      strokeColor: null,
      strokeWidthPx: 0,
      anchor: 'middle',
      padL: 0,
      padT: 0,
      padR: 0,
      padB: 0,
      paragraphs: [
        {
          align: 'left',
          bullet: null,
          lineHeightRatio: 1.1,
          spaceBeforePx: 0,
          spaceAfterPx: 0,
          runs: [
            {
              text: `${params.fileName}  ·  ${
                params.sourceKind === 'pptx_slide'
                  ? `Slide ${params.sourceIndex} of ${params.totalSourceItems}`
                  : `Section ${params.sourceIndex} of ${params.totalSourceItems}`
              }`,
              fontSizePx: 16,
              fontFamily: 'Arial, sans-serif',
              bold: false,
              italic: false,
              underline: false,
              color: mutedColor,
            },
          ],
        },
      ],
    },
  ];

  return {
    slideNumber: params.sourceIndex,
    width,
    height,
    background: { kind: 'solid', color: bgColor },
    isDarkBackground: dark,
    elements,
  };
}
