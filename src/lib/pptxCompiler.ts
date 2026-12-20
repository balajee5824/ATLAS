import path from 'path';
import JSZip from 'jszip';
import type { SlideSectionType, SlideVisualPreview } from '../utils/deckAssembly.ts';

/**
 * Verbatim OOXML PowerPoint (.pptx) Compiler.
 *
 * ZERO-DRIFT GUARANTEE:
 * - Every slide pulled from a source `.pptx` is copied byte-for-byte verbatim (`ppt/slides/slideN.xml`).
 * - Every source deck's `slideMaster`, `slideLayout`, `theme`, and `media/*` assets are deep-cloned
 *   into separate, collision-free parts inside the output `.pptx` so slides from two differently-branded
 *   templates preserve their original fonts, colors, layouts, and backgrounds untouched.
 * - Traceability metadata (source document name, version, governance status, requester, timestamp)
 *   is attached invisibly inside each slide's speaker notes (`ppt/notesSlides/notesSlideN.xml`) and
 *   a hidden `customXml/atlasTraceability.xml` manifest — never visibly on the slide canvas.
 *
 * Phase 2 Enhancement Note:
 * Future versions can parse `customXml/atlasTraceability.xml` when an assembled deck is reopened
 * and compare each slide's `sourceDocId` + `sourceVersion` against the live `documents` table to
 * surface a banner: "This deck includes a slide from a document that has since been updated or deprecated."
 */

const MAX_ZIP_ENTRIES = 2000;
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL_TYPE_SLIDE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide';
const REL_TYPE_SLIDE_LAYOUT =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout';
const REL_TYPE_SLIDE_MASTER =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster';
const REL_TYPE_THEME = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme';
const REL_TYPE_NOTES_SLIDE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide';
const REL_TYPE_OFFICE_DOC =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
const REL_TYPE_CORE_PROPS =
  'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties';
const REL_TYPE_CUSTOM_XML =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml';

export interface ExtractedPptxSlide {
  slideNumber: number;
  slidePath: string;
  title: string;
  verbatimLines: string[];
  excerpt: string;
  visualPreview: SlideVisualPreview;
}

export interface AssemblySlideInput {
  candidateId: string;
  documentId: number;
  documentTitle: string;
  fileName: string;
  version: number;
  status: string;
  verificationStatus: string;
  governanceLabel: 'Verified' | 'Approved';
  lastVerifiedOrUpdatedAt: string;
  slideType: SlideSectionType;
  sourceKind: 'pptx_slide' | 'doc_section';
  sourceIndex: number;
  title: string;
  verbatimLines: string[];
  /** Required when `sourceKind === 'pptx_slide'` */
  sourcePptxBuffer?: Buffer;
}

export interface AssemblePptxOptions {
  requestText: string;
  requesterName: string;
  requesterRole: string;
  assembledAtIso?: string;
  /** Only honored if no source slide has `slideType === 'title'` */
  includeStandardTitleSlideIfMissing?: boolean;
}

export interface AssembledSlideManifestEntry {
  outputSlideNumber: number;
  title: string;
  sourceKind: 'pptx_slide' | 'doc_section' | 'standard_title_template';
  documentId: number | null;
  documentTitle: string;
  fileName: string;
  sourceSlideOrSection: string;
  version: number | null;
  governanceStatus: string;
  slideType: SlideSectionType;
  speakerNotesTraceability: string;
}

export interface AssemblePptxResult {
  buffer: Buffer;
  slideCount: number;
  usedStandardTitleSlide: boolean;
  manifest: AssembledSlideManifestEntry[];
}

interface ParsedRel {
  id: string;
  type: string;
  target: string;
  targetMode?: string;
}

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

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

function assertSafeZipEntries(zip: JSZip): void {
  const keys = Object.keys(zip.files);
  if (keys.length > MAX_ZIP_ENTRIES) {
    throw new Error('PPTX archive exceeds maximum allowed entry count.');
  }
  for (const key of keys) {
    if (key.startsWith('/') || key.includes('..\\') || key.split('/').includes('..')) {
      throw new Error(`Unsafe ZIP entry path rejected: ${key}`);
    }
  }
}

function parseRelsXml(xml: string | null | undefined): ParsedRel[] {
  if (!xml) return [];
  const rels: ParsedRel[] = [];
  const tagRegex = /<Relationship\b([^>]*?)\/?>(?:<\/Relationship>)?/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(xml)) !== null) {
    const attrs = match[1];
    const id = attrs.match(/\bId="([^"]+)"/)?.[1] ?? '';
    const type = attrs.match(/\bType="([^"]+)"/)?.[1] ?? '';
    const target = attrs.match(/\bTarget="([^"]+)"/)?.[1] ?? '';
    const targetMode = attrs.match(/\bTargetMode="([^"]+)"/)?.[1];
    if (id && type && target) {
      rels.push({ id, type, target, targetMode });
    }
  }
  return rels;
}

function buildRelsXml(rels: ParsedRel[]): string {
  const items = rels
    .map((r) => {
      const modeAttr = r.targetMode ? ` TargetMode="${escapeXml(r.targetMode)}"` : '';
      return `  <Relationship Id="${escapeXml(r.id)}" Type="${escapeXml(r.type)}" Target="${escapeXml(r.target)}"${modeAttr}/>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${REL_NS}">\n${items}\n</Relationships>`;
}

function getRelsPathForPart(partPath: string): string {
  const dir = path.posix.dirname(partPath);
  const base = path.posix.basename(partPath);
  return dir === '.' ? `_rels/${base}.rels` : `${dir}/_rels/${base}.rels`;
}

function resolveRelativeTarget(sourcePartPath: string, target: string): string {
  const cleaned = target.replace(/^\/+/, '');
  if (target.startsWith('/')) return cleaned;
  const dir = path.posix.dirname(sourcePartPath);
  return path.posix.normalize(dir === '.' ? cleaned : `${dir}/${cleaned}`);
}

function computeRelativeTarget(fromPartPath: string, toPartPath: string): string {
  const fromDir = path.posix.dirname(fromPartPath);
  return path.posix.relative(fromDir === '.' ? '' : fromDir, toPartPath);
}

function extractParagraphsFromXml(xml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g);
  for (const pm of pMatches) {
    const tRuns = [...pm[1].matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)].map((m) =>
      decodeXmlEntities(m[1]),
    );
    const line = tRuns.join('').replace(/\s+/g, ' ').trim();
    if (line) paragraphs.push(line);
  }
  return paragraphs;
}

function extractTitleFromSlideXml(xml: string, fallbackParagraphs: string[]): string {
  // Look for explicit title or ctrTitle placeholder shape first
  const spMatches = xml.matchAll(/<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/g);
  for (const spm of spMatches) {
    const block = spm[1];
    if (/<p:ph\b[^>]*\btype="(?:title|ctrTitle)"/i.test(block)) {
      const lines = extractParagraphsFromXml(block);
      if (lines.length > 0) return lines.join(' ');
    }
  }
  return fallbackParagraphs[0] || 'Untitled Slide';
}

function extractVisualPreview(slideXml: string, themeXml: string | null): SlideVisualPreview {
  // Slide-level explicit background color
  const bgMatch = slideXml.match(/<p:bg\b[\s\S]*?<a:srgbClr\b[^>]*val="([0-9A-Fa-f]{6})"/);
  const bgColor = bgMatch ? `#${bgMatch[1]}` : null;

  // Theme accent / background fallback
  const themeAccentMatch = themeXml?.match(/<a:accent1\b[\s\S]*?<a:srgbClr\b[^>]*val="([0-9A-Fa-f]{6})"/);
  const slideColorMatch = slideXml.match(/<a:rPr\b[\s\S]*?<a:srgbClr\b[^>]*val="([0-9A-Fa-f]{6})"/);
  const fontMatch =
    slideXml.match(/<a:latin\b[^>]*typeface="([^"]+)"/) ??
    themeXml?.match(/<a:majorFont\b[\s\S]*?<a:latin\b[^>]*typeface="([^"]+)"/);

  const shapeCount = (slideXml.match(/<p:sp\b/g) || []).length;
  const imageCount = (slideXml.match(/<p:pic\b/g) || []).length;

  return {
    backgroundColor: bgColor,
    accentColor: themeAccentMatch ? `#${themeAccentMatch[1]}` : null,
    textColor: slideColorMatch ? `#${slideColorMatch[1]}` : null,
    fontFamily: fontMatch ? fontMatch[1] : null,
    shapeCount,
    imageCount,
    hasCustomTheme: Boolean(themeXml || bgColor),
  };
}

/**
 * Inspects a `.pptx` binary buffer and extracts every slide in exact presentation order,
 * preserving verbatim text and visual styling metadata (zero rewriting).
 */
export async function inspectPptxSlides(buffer: Buffer): Promise<ExtractedPptxSlide[]> {
  const zip = await JSZip.loadAsync(buffer);
  assertSafeZipEntries(zip);

  const presXml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? '';
  const presRelsXml = (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) ?? '';
  const presRels = parseRelsXml(presRelsXml);
  const relById = new Map(presRels.map((r) => [r.id, r]));

  // Resolve ordered slide paths via presentation.xml sldIdLst
  const orderedSlidePaths: string[] = [];
  const sldIdMatches = presXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g);
  for (const m of sldIdMatches) {
    const rel = relById.get(m[1]);
    if (rel && !rel.targetMode) {
      const resolved = resolveRelativeTarget('ppt/presentation.xml', rel.target);
      if (zip.file(resolved)) orderedSlidePaths.push(resolved);
    }
  }

  // Fallback to numeric slide filenames if presentation.xml lacked sldIdLst
  if (orderedSlidePaths.length === 0) {
    const slideFiles = Object.keys(zip.files)
      .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
        const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
        return na - nb;
      });
    orderedSlidePaths.push(...slideFiles);
  }

  const firstThemeFile = Object.keys(zip.files)
    .filter((f) => /^ppt\/theme\/theme\d+\.xml$/.test(f))
    .sort()[0];
  const defaultThemeXml = firstThemeFile
    ? await zip.file(firstThemeFile)?.async('string') ?? null
    : null;

  const slides: ExtractedPptxSlide[] = [];
  for (let i = 0; i < orderedSlidePaths.length; i++) {
    const slidePath = orderedSlidePaths[i];
    const xml = (await zip.file(slidePath)?.async('string')) ?? '';
    const verbatimLines = extractParagraphsFromXml(xml);
    const title = extractTitleFromSlideXml(xml, verbatimLines);
    const bodyLines = verbatimLines.filter((l, idx) => !(idx === 0 && l === title));
    const excerpt = (bodyLines.length > 0 ? bodyLines : verbatimLines).join(' · ').slice(0, 260);
    const visualPreview = extractVisualPreview(xml, defaultThemeXml);

    slides.push({
      slideNumber: i + 1,
      slidePath,
      title,
      verbatimLines,
      excerpt,
      visualPreview,
    });
  }

  return slides;
}

function buildTraceabilityNotesText(params: {
  sourceLabel: string;
  documentTitle: string;
  fileName: string;
  version: number | null;
  governanceStatus: string;
  lastVerifiedOrUpdatedAt: string;
  requesterName: string;
  requesterRole: string;
  assembledAtIso: string;
  existingNotes?: string[];
}): string {
  const lines: string[] = [];
  if (params.existingNotes && params.existingNotes.length > 0) {
    lines.push(...params.existingNotes);
    lines.push('---');
  }
  lines.push('[1CH ATLAS Source Traceability]');
  lines.push(`Source Document: ${params.documentTitle} (${params.fileName})`);
  lines.push(`Source Location: ${params.sourceLabel}`);
  if (params.version !== null) {
    lines.push(`Source Version: v${params.version}`);
  }
  lines.push(`Governance Status: ${params.governanceStatus}`);
  lines.push(`Last Verified / Updated: ${params.lastVerifiedOrUpdatedAt}`);
  lines.push(
    `Assembled By: ${params.requesterName} (${params.requesterRole}) at ${params.assembledAtIso}`,
  );
  return lines.join('\n');
}

function buildNotesSlideXml(notesText: string): string {
  const paragraphs = notesText
    .split('\n')
    .map(
      (line) =>
        `            <a:p><a:r><a:rPr lang="en-US" sz="1100"/><a:t>${escapeXml(line)}</a:t></a:r></a:p>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm>
      </p:grpSpPr>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Notes Placeholder 1"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="body" idx="1"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr/>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
${paragraphs}
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:notes>`;
}

/**
 * Standard 1CloudHub Title Slide template — ONLY used when the user's confirmed
 * selection does not include any source title slide. Contains zero AI-generated copy.
 */
function buildStandard1CloudHubTitleSlideXml(requestTitle: string, assembledDate: string): string {
  const safeTitle = escapeXml(requestTitle.trim().slice(0, 120) || '1CloudHub Solution Overview');
  const safeSubtitle = escapeXml(`1CloudHub · Compiled from Verified Knowledge Base · ${assembledDate}`);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg>
      <p:bgPr>
        <a:solidFill><a:srgbClr val="0F172A"/></a:solidFill>
        <a:effectLst/>
      </p:bgPr>
    </p:bg>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm>
      </p:grpSpPr>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Title 1"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="ctrTitle"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="914400" y="2100000"/><a:ext cx="10363200" cy="1800000"/></a:xfrm>
        </p:spPr>
        <p:txBody>
          <a:bodyPr anchor="ctr"/>
          <a:lstStyle/>
          <a:p>
            <a:r>
              <a:rPr lang="en-US" sz="3600" b="1">
                <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>
                <a:latin typeface="Calibri"/>
              </a:rPr>
              <a:t>${safeTitle}</a:t>
            </a:r>
          </a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="3" name="Subtitle 2"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="subTitle" idx="1"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="914400" y="4050000"/><a:ext cx="10363200" cy="900000"/></a:xfrm>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:r>
              <a:rPr lang="en-US" sz="1800">
                <a:solidFill><a:srgbClr val="93C5FD"/></a:solidFill>
                <a:latin typeface="Calibri"/>
              </a:rPr>
              <a:t>${safeSubtitle}</a:t>
            </a:r>
          </a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;
}

/**
 * Renders a verbatim section extracted from a `.docx` or `.pdf` governed document
 * into a clean slide without altering a single word of source content.
 */
function buildVerbatimDocSectionSlideXml(
  heading: string,
  verbatimLines: string[],
  sourceAttributionLine: string,
): string {
  const bodyParagraphs = verbatimLines
    .slice(0, 14)
    .map(
      (line) =>
        `          <a:p><a:r><a:rPr lang="en-US" sz="1500"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill><a:latin typeface="Calibri"/></a:rPr><a:t>${escapeXml(line)}</a:t></a:r></a:p>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg>
      <p:bgPr>
        <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>
        <a:effectLst/>
      </p:bgPr>
    </p:bg>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm>
      </p:grpSpPr>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Title 1"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="title"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="685800" y="457200"/><a:ext cx="10820400" cy="914400"/></a:xfrm>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:r>
              <a:rPr lang="en-US" sz="2600" b="1">
                <a:solidFill><a:srgbClr val="0F172A"/></a:solidFill>
                <a:latin typeface="Calibri"/>
              </a:rPr>
              <a:t>${escapeXml(heading)}</a:t>
            </a:r>
          </a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="3" name="Content Placeholder 2"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph idx="1"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="685800" y="1524000"/><a:ext cx="10820400" cy="4572000"/></a:xfrm>
        </p:spPr>
        <p:txBody>
          <a:bodyPr wrap="square"/>
          <a:lstStyle/>
${bodyParagraphs}
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="4" name="Footer 3"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="ftr" idx="11"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="685800" y="6250000"/><a:ext cx="10820400" cy="365760"/></a:xfrm>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:r>
              <a:rPr lang="en-US" sz="1000">
                <a:solidFill><a:srgbClr val="64748B"/></a:solidFill>
                <a:latin typeface="Calibri"/>
              </a:rPr>
              <a:t>${escapeXml(sourceAttributionLine)}</a:t>
            </a:r>
          </a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  rels: 'application/vnd.openxmlformats-package.relationships+xml',
  xml: 'application/xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  emf: 'image/x-emf',
  wmf: 'image/x-wmf',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

function guessOverrideContentType(partPath: string): string | null {
  if (/^ppt\/slides\/slide\d+\.xml$/.test(partPath)) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
  }
  if (/^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(partPath)) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml';
  }
  if (/^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(partPath)) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml';
  }
  if (/^ppt\/theme\/theme\d+\.xml$/.test(partPath)) {
    return 'application/vnd.openxmlformats-officedocument.theme+xml';
  }
  if (/^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(partPath)) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml';
  }
  if (/^ppt\/charts\/chart\d+\.xml$/.test(partPath)) {
    return 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';
  }
  return null;
}

/**
 * Compiles selected governed slides & document sections into a single valid `.pptx`
 * with byte-for-byte slide XML preservation, independent cloned masters/layouts/themes
 * per source deck (for faithful mixed-template assembly), and full speaker-notes + customXml
 * traceability metadata.
 */
export async function assembleVerbatimPptx(
  items: AssemblySlideInput[],
  options: AssemblePptxOptions,
): Promise<AssemblePptxResult> {
  if (items.length === 0) {
    throw new Error('Cannot assemble an empty deck — select at least one governed slide or section.');
  }

  const assembledAtIso = options.assembledAtIso || new Date().toISOString();
  const outZip = new JSZip();

  // Global output part counters
  let nextSlideNum = 1;
  let nextLayoutNum = 1;
  let nextMasterNum = 1;
  let nextThemeNum = 1;
  let nextMasterId = 2147483648;
  let nextLayoutId = 2147483660;
  let nextSldId = 256;

  // Track output registries for presentation.xml & [Content_Types].xml
  const outputSlides: Array<{ slideNum: number; sldId: number; rId: string; path: string }> = [];
  const outputMasters: Array<{ masterNum: number; masterId: number; rId: string; path: string }> = [];
  const contentTypeOverrides = new Map<string, string>([
    [
      '/ppt/presentation.xml',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
    ],
    ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
  ]);
  const contentTypeExtensions = new Set<string>(['rels', 'xml']);

  // Cache loaded source zips & cloned-part maps per source document so slides from the
  // SAME deck share their own cloned master/layout/theme, while slides from DIFFERENT decks
  // get their OWN separate master/layout/theme (mixed-template fidelity!).
  interface LoadedSourceDeck {
    deckIndex: number;
    zip: JSZip;
    orderedSlidePaths: string[];
    clonedPartMap: Map<string, string>; // sourcePartPath -> outputPartPath
    masterLayoutListMap: Map<string, Array<{ rId: string; layoutOutPath: string; layoutId: number }>>;
  }
  const sourceDeckCache = new Map<string, LoadedSourceDeck>();
  let deckCounter = 0;
  let detectedSldSzXml = '<p:sldSz cx="12192000" cy="6858000"/>';
  let foundSldSz = false;

  const getOrLoadSourceDeck = async (docKey: string, buf: Buffer): Promise<LoadedSourceDeck> => {
    const existing = sourceDeckCache.get(docKey);
    if (existing) return existing;

    const zip = await JSZip.loadAsync(buf);
    assertSafeZipEntries(zip);
    deckCounter += 1;

    const presXml = (await zip.file('ppt/presentation.xml')?.async('string')) ?? '';
    if (!foundSldSz) {
      const szMatch = presXml.match(/<p:sldSz\b[^>]*\/>/);
      if (szMatch) {
        detectedSldSzXml = szMatch[0];
        foundSldSz = true;
      }
    }

    const presRelsXml = (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) ?? '';
    const presRels = parseRelsXml(presRelsXml);
    const relById = new Map(presRels.map((r) => [r.id, r]));
    const orderedSlidePaths: string[] = [];
    for (const m of presXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)) {
      const rel = relById.get(m[1]);
      if (rel && !rel.targetMode) {
        const resolved = resolveRelativeTarget('ppt/presentation.xml', rel.target);
        if (zip.file(resolved)) orderedSlidePaths.push(resolved);
      }
    }
    if (orderedSlidePaths.length === 0) {
      orderedSlidePaths.push(
        ...Object.keys(zip.files)
          .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
          .sort((a, b) => {
            const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
            const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
            return na - nb;
          }),
      );
    }

    const loaded: LoadedSourceDeck = {
      deckIndex: deckCounter,
      zip,
      orderedSlidePaths,
      clonedPartMap: new Map(),
      masterLayoutListMap: new Map(),
    };
    sourceDeckCache.set(docKey, loaded);
    return loaded;
  };

  /**
   * Recursively clones a dependency part (media, theme, slideLayout, slideMaster, chart)
   * from a source deck into the output archive under a collision-free path,
   * preserving exact relationship IDs (`rId`) inside XML while rewriting ONLY `.rels` Targets.
   */
  const cloneDependencyPart = async (
    src: LoadedSourceDeck,
    srcPartPath: string,
    relType: string,
  ): Promise<string | null> => {
    const normalized = path.posix.normalize(srcPartPath);
    if (src.clonedPartMap.has(normalized)) {
      return src.clonedPartMap.get(normalized)!;
    }

    const fileEntry = src.zip.file(normalized);
    if (!fileEntry) return null;

    let outPartPath: string;
    if (relType === REL_TYPE_SLIDE_LAYOUT || /^ppt\/slideLayouts\//.test(normalized)) {
      outPartPath = `ppt/slideLayouts/slideLayout${nextLayoutNum++}.xml`;
    } else if (relType === REL_TYPE_SLIDE_MASTER || /^ppt\/slideMasters\//.test(normalized)) {
      outPartPath = `ppt/slideMasters/slideMaster${nextMasterNum++}.xml`;
    } else if (relType === REL_TYPE_THEME || /^ppt\/theme\//.test(normalized)) {
      outPartPath = `ppt/theme/theme${nextThemeNum++}.xml`;
    } else {
      const dir = path.posix.dirname(normalized);
      const base = path.posix.basename(normalized);
      outPartPath = `${dir}/src${src.deckIndex}_${base}`;
    }

    // Register immediately to prevent cycles (e.g., slideLayout <-> slideMaster bidirectional rels)
    src.clonedPartMap.set(normalized, outPartPath);

    const ext = path.posix.extname(outPartPath).replace(/^\./, '').toLowerCase();
    if (ext && MIME_BY_EXTENSION[ext]) {
      contentTypeExtensions.add(ext);
    }
    const overrideCt = guessOverrideContentType(outPartPath);
    if (overrideCt) {
      contentTypeOverrides.set(`/${outPartPath}`, overrideCt);
    }

    const isXml = ext === 'xml';
    if (!isXml) {
      const bin = await fileEntry.async('nodebuffer');
      outZip.file(outPartPath, bin);
      return outPartPath;
    }

    let partXml = await fileEntry.async('string');

    // Clone this part's own .rels if present
    const srcRelsPath = getRelsPathForPart(normalized);
    const srcRelsEntry = src.zip.file(srcRelsPath);
    const outRels: ParsedRel[] = [];

    if (srcRelsEntry) {
      const srcRelsXml = await srcRelsEntry.async('string');
      const parsedRels = parseRelsXml(srcRelsXml);
      for (const rel of parsedRels) {
        if (rel.targetMode === 'External') {
          outRels.push(rel);
          continue;
        }
        const targetAbs = resolveRelativeTarget(normalized, rel.target);
        // For slideMasters, avoid cloning unused layouts; we'll clone layouts referenced by selected slides
        // and only rewrite references to layouts actually cloned (or clone layout refs cleanly).
        if (relType === REL_TYPE_SLIDE_MASTER && rel.type === REL_TYPE_SLIDE_LAYOUT) {
          const clonedLayout = await cloneDependencyPart(src, targetAbs, rel.type);
          if (clonedLayout) {
            outRels.push({
              ...rel,
              target: computeRelativeTarget(outPartPath, clonedLayout),
            });
            const list = src.masterLayoutListMap.get(outPartPath) ?? [];
            list.push({ rId: rel.id, layoutOutPath: clonedLayout, layoutId: nextLayoutId++ });
            src.masterLayoutListMap.set(outPartPath, list);
          }
          continue;
        }
        const clonedTarget = await cloneDependencyPart(src, targetAbs, rel.type);
        if (clonedTarget) {
          outRels.push({
            ...rel,
            target: computeRelativeTarget(outPartPath, clonedTarget),
          });
        }
      }
    }

    // If this is a slideMaster, ensure its <p:sldLayoutIdLst> IDs are globally unique across mixed templates
    if (relType === REL_TYPE_SLIDE_MASTER || /^ppt\/slideMasters\//.test(outPartPath)) {
      const layoutsForMaster = src.masterLayoutListMap.get(outPartPath) ?? [];
      if (layoutsForMaster.length > 0 && /<p:sldLayoutIdLst>[\s\S]*?<\/p:sldLayoutIdLst>/.test(partXml)) {
        const listXml = layoutsForMaster
          .map((l) => `<p:sldLayoutId id="${l.layoutId}" r:id="${escapeXml(l.rId)}"/>`)
          .join('');
        partXml = partXml.replace(
          /<p:sldLayoutIdLst>[\s\S]*?<\/p:sldLayoutIdLst>/,
          `<p:sldLayoutIdLst>${listXml}</p:sldLayoutIdLst>`,
        );
      }
      const masterNum = Number(outPartPath.match(/slideMaster(\d+)\.xml$/)?.[1] ?? 1);
      outputMasters.push({
        masterNum,
        masterId: nextMasterId++,
        rId: '', // assigned when building presentation.xml.rels
        path: outPartPath,
      });
    }

    outZip.file(outPartPath, partXml);
    if (outRels.length > 0) {
      outZip.file(getRelsPathForPart(outPartPath), buildRelsXml(outRels));
    }

    return outPartPath;
  };

  const manifest: AssembledSlideManifestEntry[] = [];
  const hasSourceTitleSlide = items.some((it) => it.slideType === 'title');
  const shouldPrependStandardTitle =
    Boolean(options.includeStandardTitleSlideIfMissing) && !hasSourceTitleSlide;

  // Optional Standard 1CloudHub Title Slide (ONLY if no source title slide was included)
  if (shouldPrependStandardTitle) {
    const outSlideNum = nextSlideNum++;
    const slideOutPath = `ppt/slides/slide${outSlideNum}.xml`;
    const notesOutPath = `ppt/notesSlides/notesSlide${outSlideNum}.xml`;
    const dateLabel = assembledAtIso.slice(0, 10);

    const titleXml = buildStandard1CloudHubTitleSlideXml(options.requestText, dateLabel);
    const notesText = buildTraceabilityNotesText({
      sourceLabel: 'Standard 1CloudHub Title Slide Template (no source title slide included)',
      documentTitle: '1CloudHub Standard Title Template',
      fileName: '1CH-Standard-Title-Template.pptx',
      version: null,
      governanceStatus: 'Standard Company Template',
      lastVerifiedOrUpdatedAt: dateLabel,
      requesterName: options.requesterName,
      requesterRole: options.requesterRole,
      assembledAtIso,
    });

    outZip.file(slideOutPath, titleXml);
    outZip.file(notesOutPath, buildNotesSlideXml(notesText));
    outZip.file(
      getRelsPathForPart(slideOutPath),
      buildRelsXml([
        {
          id: 'rIdNotes1',
          type: REL_TYPE_NOTES_SLIDE,
          target: computeRelativeTarget(slideOutPath, notesOutPath),
        },
      ]),
    );
    outZip.file(
      getRelsPathForPart(notesOutPath),
      buildRelsXml([
        {
          id: 'rId1',
          type: REL_TYPE_SLIDE,
          target: computeRelativeTarget(notesOutPath, slideOutPath),
        },
      ]),
    );

    contentTypeOverrides.set(`/${slideOutPath}`, guessOverrideContentType(slideOutPath)!);
    contentTypeOverrides.set(`/${notesOutPath}`, guessOverrideContentType(notesOutPath)!);
    outputSlides.push({ slideNum: outSlideNum, sldId: nextSldId++, rId: '', path: slideOutPath });
    manifest.push({
      outputSlideNumber: outSlideNum,
      title: options.requestText.trim().slice(0, 120) || '1CloudHub Solution Overview',
      sourceKind: 'standard_title_template',
      documentId: null,
      documentTitle: '1CloudHub Standard Title Template',
      fileName: '1CH-Standard-Title-Template.pptx',
      sourceSlideOrSection: 'Standard Title Template',
      version: null,
      governanceStatus: 'Standard Company Template',
      slideType: 'title',
      speakerNotesTraceability: notesText,
    });
  }

  // Compile every selected governed slide/section in exact confirmed order
  for (const item of items) {
    const outSlideNum = nextSlideNum++;
    const slideOutPath = `ppt/slides/slide${outSlideNum}.xml`;
    const notesOutPath = `ppt/notesSlides/notesSlide${outSlideNum}.xml`;

    if (item.sourceKind === 'pptx_slide' && item.sourcePptxBuffer) {
      const docKey = `doc-${item.documentId}-v${item.version}`;
      const src = await getOrLoadSourceDeck(docKey, item.sourcePptxBuffer);
      const srcSlidePath =
        src.orderedSlidePaths[item.sourceIndex - 1] ?? `ppt/slides/slide${item.sourceIndex}.xml`;
      const srcSlideEntry = src.zip.file(srcSlidePath);
      if (!srcSlideEntry) {
        throw new Error(
          `Source slide ${item.sourceIndex} not found in "${item.fileName}" (doc #${item.documentId}).`,
        );
      }

      // COPY SLIDE XML 100% BYTE-FOR-BYTE VERBATIM (ZERO layout, font, color, or text drift!)
      const verbatimSlideXml = await srcSlideEntry.async('nodebuffer');
      outZip.file(slideOutPath, verbatimSlideXml);
      contentTypeOverrides.set(`/${slideOutPath}`, guessOverrideContentType(slideOutPath)!);

      // Process source slide relationships: clone layouts, masters, themes, media, charts;
      // preserve any existing speaker notes text while attaching ATLAS traceability notes.
      const srcSlideRelsEntry = src.zip.file(getRelsPathForPart(srcSlidePath));
      const outSlideRels: ParsedRel[] = [];
      let existingNotesParagraphs: string[] = [];
      const usedRelIds = new Set<string>();

      if (srcSlideRelsEntry) {
        const parsed = parseRelsXml(await srcSlideRelsEntry.async('string'));
        for (const rel of parsed) {
          if (rel.type === REL_TYPE_NOTES_SLIDE && !rel.targetMode) {
            const existingNotesPath = resolveRelativeTarget(srcSlidePath, rel.target);
            const existingNotesXml = await src.zip.file(existingNotesPath)?.async('string');
            if (existingNotesXml) {
              existingNotesParagraphs = extractParagraphsFromXml(existingNotesXml);
            }
            continue;
          }
          // Never pull unselected peer slides via internal slide-to-slide jump hyperlinks (e.g. "Back to Index")
          if (rel.type === REL_TYPE_SLIDE && !rel.targetMode) {
            continue;
          }
          usedRelIds.add(rel.id);
          if (rel.targetMode === 'External') {
            outSlideRels.push(rel);
            continue;
          }
          const targetAbs = resolveRelativeTarget(srcSlidePath, rel.target);
          const clonedTarget = await cloneDependencyPart(src, targetAbs, rel.type);
          if (clonedTarget) {
            outSlideRels.push({
              ...rel,
              target: computeRelativeTarget(slideOutPath, clonedTarget),
            });
          }
        }
      }

      // Pick a non-colliding rId for the traceability notesSlide relationship
      let notesRelId = 'rIdAtlasNotes';
      let nCounter = 1;
      while (usedRelIds.has(notesRelId)) {
        notesRelId = `rIdAtlasNotes${nCounter++}`;
      }

      const notesText = buildTraceabilityNotesText({
        sourceLabel: `Slide ${item.sourceIndex}`,
        documentTitle: item.documentTitle,
        fileName: item.fileName,
        version: item.version,
        governanceStatus: `${item.governanceLabel} (${item.status})`,
        lastVerifiedOrUpdatedAt: item.lastVerifiedOrUpdatedAt,
        requesterName: options.requesterName,
        requesterRole: options.requesterRole,
        assembledAtIso,
        existingNotes: existingNotesParagraphs,
      });

      outSlideRels.push({
        id: notesRelId,
        type: REL_TYPE_NOTES_SLIDE,
        target: computeRelativeTarget(slideOutPath, notesOutPath),
      });

      outZip.file(getRelsPathForPart(slideOutPath), buildRelsXml(outSlideRels));
      outZip.file(notesOutPath, buildNotesSlideXml(notesText));
      outZip.file(
        getRelsPathForPart(notesOutPath),
        buildRelsXml([
          {
            id: 'rId1',
            type: REL_TYPE_SLIDE,
            target: computeRelativeTarget(notesOutPath, slideOutPath),
          },
        ]),
      );
      contentTypeOverrides.set(`/${notesOutPath}`, guessOverrideContentType(notesOutPath)!);

      outputSlides.push({ slideNum: outSlideNum, sldId: nextSldId++, rId: '', path: slideOutPath });
      manifest.push({
        outputSlideNumber: outSlideNum,
        title: item.title,
        sourceKind: 'pptx_slide',
        documentId: item.documentId,
        documentTitle: item.documentTitle,
        fileName: item.fileName,
        sourceSlideOrSection: `Slide ${item.sourceIndex}`,
        version: item.version,
        governanceStatus: `${item.governanceLabel} (${item.status})`,
        slideType: item.slideType,
        speakerNotesTraceability: notesText,
      });
    } else {
      // Verbatim governed document section (`.docx`, `.pdf`, etc.)
      const slideXml = buildVerbatimDocSectionSlideXml(
        item.title,
        item.verbatimLines.length > 0 ? item.verbatimLines : [item.documentTitle],
        `Source: ${item.fileName} (v${item.version} · ${item.governanceLabel})`,
      );
      const notesText = buildTraceabilityNotesText({
        sourceLabel: `Section ${item.sourceIndex}: ${item.title}`,
        documentTitle: item.documentTitle,
        fileName: item.fileName,
        version: item.version,
        governanceStatus: `${item.governanceLabel} (${item.status})`,
        lastVerifiedOrUpdatedAt: item.lastVerifiedOrUpdatedAt,
        requesterName: options.requesterName,
        requesterRole: options.requesterRole,
        assembledAtIso,
      });

      outZip.file(slideOutPath, slideXml);
      outZip.file(notesOutPath, buildNotesSlideXml(notesText));
      outZip.file(
        getRelsPathForPart(slideOutPath),
        buildRelsXml([
          {
            id: 'rIdAtlasNotes',
            type: REL_TYPE_NOTES_SLIDE,
            target: computeRelativeTarget(slideOutPath, notesOutPath),
          },
        ]),
      );
      outZip.file(
        getRelsPathForPart(notesOutPath),
        buildRelsXml([
          {
            id: 'rId1',
            type: REL_TYPE_SLIDE,
            target: computeRelativeTarget(notesOutPath, slideOutPath),
          },
        ]),
      );
      contentTypeOverrides.set(`/${slideOutPath}`, guessOverrideContentType(slideOutPath)!);
      contentTypeOverrides.set(`/${notesOutPath}`, guessOverrideContentType(notesOutPath)!);

      outputSlides.push({ slideNum: outSlideNum, sldId: nextSldId++, rId: '', path: slideOutPath });
      manifest.push({
        outputSlideNumber: outSlideNum,
        title: item.title,
        sourceKind: 'doc_section',
        documentId: item.documentId,
        documentTitle: item.documentTitle,
        fileName: item.fileName,
        sourceSlideOrSection: `Section ${item.sourceIndex}`,
        version: item.version,
        governanceStatus: `${item.governanceLabel} (${item.status})`,
        slideType: item.slideType,
        speakerNotesTraceability: notesText,
      });
    }
  }

  // Build ppt/_rels/presentation.xml.rels & ppt/presentation.xml
  const presRels: ParsedRel[] = [];
  let presRelIdx = 1;

  for (const m of outputMasters) {
    m.rId = `rId${presRelIdx++}`;
    presRels.push({
      id: m.rId,
      type: REL_TYPE_SLIDE_MASTER,
      target: computeRelativeTarget('ppt/presentation.xml', m.path),
    });
  }
  for (const s of outputSlides) {
    s.rId = `rId${presRelIdx++}`;
    presRels.push({
      id: s.rId,
      type: REL_TYPE_SLIDE,
      target: computeRelativeTarget('ppt/presentation.xml', s.path),
    });
  }

  // Hidden machine-readable traceability manifest inside customXml/atlasTraceability.xml
  const customXmlPath = 'customXml/atlasTraceability.xml';
  const customXmlRelId = `rId${presRelIdx++}`;
  presRels.push({
    id: customXmlRelId,
    type: REL_TYPE_CUSTOM_XML,
    target: computeRelativeTarget('ppt/presentation.xml', customXmlPath),
  });
  const traceabilityXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<atlasDeckTraceability assembledAt="${escapeXml(assembledAtIso)}" requester="${escapeXml(options.requesterName)}" role="${escapeXml(options.requesterRole)}" request="${escapeXml(options.requestText)}">
${manifest
  .map(
    (entry) =>
      `  <slide number="${entry.outputSlideNumber}" sourceKind="${escapeXml(entry.sourceKind)}" documentId="${entry.documentId ?? ''}" fileName="${escapeXml(entry.fileName)}" sourceLocation="${escapeXml(entry.sourceSlideOrSection)}" version="${entry.version ?? ''}" governanceStatus="${escapeXml(entry.governanceStatus)}">${escapeXml(entry.title)}</slide>`,
  )
  .join('\n')}
</atlasDeckTraceability>`;
  outZip.file(customXmlPath, traceabilityXml);

  const sldMasterIdLstXml =
    outputMasters.length > 0
      ? `  <p:sldMasterIdLst>\n${outputMasters
          .map((m) => `    <p:sldMasterId id="${m.masterId}" r:id="${m.rId}"/>`)
          .join('\n')}\n  </p:sldMasterIdLst>\n`
      : '';

  const sldIdLstXml = `  <p:sldIdLst>\n${outputSlides
    .map((s) => `    <p:sldId id="${s.sldId}" r:id="${s.rId}"/>`)
    .join('\n')}\n  </p:sldIdLst>`;

  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
${sldMasterIdLstXml}${sldIdLstXml}
  ${detectedSldSzXml}
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`;

  outZip.file('ppt/presentation.xml', presentationXml);
  outZip.file('ppt/_rels/presentation.xml.rels', buildRelsXml(presRels));

  // Core properties
  outZip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(options.requestText.trim().slice(0, 140) || '1CloudHub Assembled Deck')}</dc:title>
  <dc:creator>${escapeXml(options.requesterName)}</dc:creator>
  <dc:description>Compiled verbatim from Approved/Verified 1CH ATLAS sources with zero content generation.</dc:description>
  <dcterms:created xsi:type="dcterms:W3CDTF">${escapeXml(assembledAtIso)}</dcterms:created>
</cp:coreProperties>`,
  );

  // Root package relationships
  outZip.file(
    '_rels/.rels',
    buildRelsXml([
      { id: 'rId1', type: REL_TYPE_OFFICE_DOC, target: 'ppt/presentation.xml' },
      { id: 'rId2', type: REL_TYPE_CORE_PROPS, target: 'docProps/core.xml' },
    ]),
  );

  // [Content_Types].xml
  const defaultsXml = Array.from(contentTypeExtensions)
    .sort()
    .map(
      (ext) =>
        `  <Default Extension="${escapeXml(ext)}" ContentType="${escapeXml(MIME_BY_EXTENSION[ext] || 'application/octet-stream')}"/>`,
    )
    .join('\n');
  const overridesXml = Array.from(contentTypeOverrides.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([partName, ct]) =>
        `  <Override PartName="${escapeXml(partName)}" ContentType="${escapeXml(ct)}"/>`,
    )
    .join('\n');

  outZip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
${defaultsXml}
${overridesXml}
</Types>`,
  );

  const buffer = await outZip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    buffer,
    slideCount: outputSlides.length,
    usedStandardTitleSlide: shouldPrependStandardTitle,
    manifest,
  };
}
