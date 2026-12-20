import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  buildFallbackSlideLayout,
  isDarkColorString,
  parsePptxPresentationLayouts,
} from './pptxSlideLayout';

async function buildSamplePptxBuffer(options: {
  includeLayoutAndTheme?: boolean;
  darkCoverLayout?: boolean;
  includeImage?: boolean;
  includeXfrm?: boolean;
}): Promise<Uint8Array> {
  const zip = new JSZip();

  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
  </p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
</p:presentation>`,
  );

  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
  );

  if (options.includeLayoutAndTheme) {
    zip.file(
      'ppt/theme/theme1.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="1CloudHub">
  <a:themeElements>
    <a:clrScheme name="1CloudHub">
      <a:dk1><a:srgbClr val="0A1F3D"/></a:dk1>
      <a:lt1><a:srgbClr val="FBFCFD"/></a:lt1>
      <a:dk2><a:srgbClr val="08172F"/></a:dk2>
      <a:lt2><a:srgbClr val="F1F4F8"/></a:lt2>
      <a:accent1><a:srgbClr val="0568AD"/></a:accent1>
      <a:accent5><a:srgbClr val="F7941D"/></a:accent5>
    </a:clrScheme>
    <a:fontScheme name="1CloudHub">
      <a:majorFont><a:latin typeface="Poppins"/></a:majorFont>
      <a:minorFont><a:latin typeface="Arial"/></a:minorFont>
    </a:fontScheme>
  </a:themeElements>
</a:theme>`,
    );

    zip.file(
      'ppt/slideMasters/slideMaster1.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<p:sldMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree/></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2"/>
</p:sldMaster>`,
    );

    zip.file(
      'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`,
    );

    zip.file(
      'ppt/slideLayouts/slideLayout1.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:bg>
      <p:bgPr>
        <a:solidFill>
          <a:srgbClr val="${options.darkCoverLayout ? '08172F' : 'FBFCFD'}"/>
        </a:solidFill>
      </p:bgPr>
    </p:bg>
    <p:spTree/>
  </p:cSld>
</p:sldLayout>`,
    );

    zip.file(
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`,
    );
  }

  const slideRelEntries: string[] = [];
  if (options.includeLayoutAndTheme) {
    slideRelEntries.push(
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
    );
  }
  if (options.includeImage) {
    // 1x1 transparent PNG
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    zip.file('ppt/media/image1.png', Buffer.from(pngBase64, 'base64'));
    slideRelEntries.push(
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>`,
    );
  }
  if (slideRelEntries.length > 0) {
    zip.file(
      'ppt/slides/_rels/slide1.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slideRelEntries.join('')}</Relationships>`,
    );
  }

  const xfrmXml = options.includeXfrm
    ? `<a:xfrm><a:off x="685800" y="914400"/><a:ext cx="9144000" cy="1828800"/></a:xfrm>`
    : '';

  const picXml = options.includeImage
    ? `<p:pic>
        <p:nvPicPr><p:cNvPr id="3" name="Logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/></p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="685800" y="342900"/><a:ext cx="1828800" cy="457200"/></a:xfrm>
        </p:spPr>
      </p:pic>`
    : '';

  zip.file(
    'ppt/slides/slide1.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      ${picXml}
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:spPr>
          ${xfrmXml}
          <a:prstGeom prst="roundRect"/>
          <a:solidFill><a:schemeClr val="accent1"><a:alpha val="90000"/></a:schemeClr></a:solidFill>
        </p:spPr>
        <p:txBody>
          <a:bodyPr anchor="ctr"/>
          <a:p>
            <a:pPr algn="l"/>
            <a:r>
              <a:rPr sz="3600" b="1"><a:solidFill><a:schemeClr val="accent5"/></a:solidFill></a:rPr>
              <a:t>Enterprise Cloud Transformation</a:t>
            </a:r>
          </a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`,
  );

  return zip.generateAsync({ type: 'uint8array' });
}

test('parsePptxPresentationLayouts resolves theme colors, dark layout backgrounds, shapes, and embedded images', async () => {
  const bytes = await buildSamplePptxBuffer({
    includeLayoutAndTheme: true,
    darkCoverLayout: true,
    includeImage: true,
    includeXfrm: true,
  });

  const parsed = await parsePptxPresentationLayouts(bytes);
  assert.equal(parsed.width, 1280);
  assert.equal(parsed.height, 720);
  assert.equal(parsed.slides.length, 1);

  const slide = parsed.slides[0];
  assert.deepEqual(slide.background, { kind: 'solid', color: '#08172f' });
  assert.equal(slide.isDarkBackground, true);

  const imgEl = slide.elements.find((e) => e.kind === 'image');
  assert.ok(imgEl && imgEl.kind === 'image');
  assert.ok(imgEl.dataUrl.startsWith('data:image/png;base64,'));
  assert.equal(Math.round(imgEl.x), 72);

  const shapeEl = slide.elements.find((e) => e.kind === 'shape');
  assert.ok(shapeEl && shapeEl.kind === 'shape');
  assert.equal(shapeEl.geom, 'roundRect');
  assert.equal(shapeEl.anchor, 'middle');
  assert.equal(shapeEl.fill?.kind, 'solid');
  assert.equal(shapeEl.fill?.color, 'rgba(5, 104, 173, 0.900)');
  assert.equal(shapeEl.paragraphs.length, 1);
  assert.equal(shapeEl.paragraphs[0].runs[0].text, 'Enterprise Cloud Transformation');
  assert.equal(shapeEl.paragraphs[0].runs[0].color, '#f7941d');
  assert.equal(shapeEl.paragraphs[0].runs[0].bold, true);
});

test('parsePptxPresentationLayouts synthesizes clean placeholder boxes and brand stripe for minimal PPTX without xfrm', async () => {
  const bytes = await buildSamplePptxBuffer({
    includeLayoutAndTheme: false,
    includeImage: false,
    includeXfrm: false,
  });

  const parsed = await parsePptxPresentationLayouts(bytes);
  assert.equal(parsed.slides.length, 1);
  const slide = parsed.slides[0];
  assert.equal(slide.isDarkBackground, false);
  // 5 brand top stripe rects + 1 title placeholder shape
  const textShape = slide.elements.find((e) => e.kind === 'shape' && e.paragraphs.length > 0);
  assert.ok(textShape && textShape.kind === 'shape');
  assert.ok(textShape.w > 500 && textShape.h >= 100);
  assert.equal(textShape.paragraphs[0].runs[0].text, 'Enterprise Cloud Transformation');
});

test('buildFallbackSlideLayout produces non-empty visual elements for immediate canvas rendering', () => {
  const layout = buildFallbackSlideLayout({
    sourceKind: 'pptx_slide',
    sourceIndex: 2,
    totalSourceItems: 11,
    title: 'Healthcare GenAI Case Study',
    fileName: '1CloudHub_Success_Stories_by_Industry.pptx',
    verbatimLines: ['Healthcare GenAI Case Study', 'Reduced clinical triage time by 42% on AWS Bedrock'],
    excerpt: 'Reduced clinical triage time by 42% on AWS Bedrock',
    visualPreview: {
      backgroundColor: '#08172F',
      accentColor: '#F7941D',
      fontFamily: 'Poppins',
      shapeCount: 8,
      imageCount: 2,
      hasCustomTheme: true,
    },
  });

  assert.equal(layout.width, 1280);
  assert.equal(layout.height, 720);
  assert.equal(layout.isDarkBackground, true);
  assert.equal(isDarkColorString('#08172F'), true);
  assert.ok(layout.elements.length >= 4);
});
