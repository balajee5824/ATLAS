import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { canAccessScreen, canAssembleDeck } from './rbac.ts';
import {
  analyzeDeckRequest,
  composeMultiDeckPitchPlan,
  detectRequestGaps,
  evaluateGovernanceEligibility,
  groupCandidatesBySourceDeck,
  matchesDeckTopicChip,
  orderCandidatesForAssembly,
  reorderSlideList,
  type DeckCandidateSlide,
  type DeckGovernanceDocInput,
} from './deckAssembly.ts';
import { assembleVerbatimPptx, inspectPptxSlides } from '../lib/pptxCompiler.ts';

async function buildBrandedTestPptx(params: {
  slideTitle: string;
  slideBody: string;
  brandBgHex: string;
  brandAccentHex: string;
  fontName: string;
  logoBytes: string;
}): Promise<{ buffer: Buffer; slideXmlBytes: Buffer }> {
  const zip = new JSZip();

  const themeXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${params.fontName} Theme">
  <a:themeElements>
    <a:clrScheme name="${params.fontName} Colors">
      <a:accent1><a:srgbClr val="${params.brandAccentHex}"/></a:accent1>
    </a:clrScheme>
    <a:fontScheme name="${params.fontName} Fonts">
      <a:majorFont><a:latin typeface="${params.fontName}"/></a:majorFont>
      <a:minorFont><a:latin typeface="${params.fontName}"/></a:minorFont>
    </a:fontScheme>
  </a:themeElements>
</a:theme>`;

  const masterXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${params.brandBgHex}"/></a:solidFill></p:bgPr></p:bg><p:spTree/></p:cSld>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`;

  const layoutXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="obj">
  <p:cSld name="${params.fontName} Layout"><p:spTree/></p:cSld>
</p:sldLayout>`;

  const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="${params.brandBgHex}"/></a:solidFill></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:txBody>
          <a:p><a:r><a:rPr sz="2800" b="1"><a:solidFill><a:srgbClr val="${params.brandAccentHex}"/></a:solidFill><a:latin typeface="${params.fontName}"/></a:rPr><a:t>${params.slideTitle}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Body 2"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr>
        <p:txBody>
          <a:p><a:r><a:rPr sz="1600"><a:latin typeface="${params.fontName}"/></a:rPr><a:t>${params.slideBody}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="4" name="BrandLogo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/></p:blipFill>
      </p:pic>
    </p:spTree>
  </p:cSld>
</p:sld>`;

  zip.file('ppt/theme/theme1.xml', themeXml);
  zip.file('ppt/slideMasters/slideMaster1.xml', masterXml);
  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`,
  );
  zip.file('ppt/slideLayouts/slideLayout1.xml', layoutXml);
  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`,
  );
  zip.file('ppt/slides/slide1.xml', slideXml);
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/>
</Relationships>`,
  );
  zip.file('ppt/media/logo.png', Buffer.from(params.logoBytes, 'utf8'));
  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
</p:presentation>`,
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
  );
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
</Types>`,
  );

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return { buffer, slideXmlBytes: Buffer.from(slideXml, 'utf8') };
}

test('canAssembleDeck allows all active workspace personas while blocking pending and empty roles', () => {
  assert.equal(canAssembleDeck('sales'), true);
  assert.equal(canAssembleDeck('presales'), true);
  assert.equal(canAssembleDeck('delivery'), true);
  assert.equal(canAssembleDeck('admin'), true);
  assert.equal(canAssembleDeck('pending'), false);
  assert.equal(canAssembleDeck('unassigned'), false);
  assert.equal(canAssembleDeck(''), false);
});

test('evaluateGovernanceEligibility includes Approved/Verified and excludes Stale, Pending, Draft, Archived, Deprecated', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  const baseDoc = (overrides: Partial<DeckGovernanceDocInput>): DeckGovernanceDocInput => ({
    id: 1,
    title: 'Sample Deck',
    fileName: 'Sample.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    status: 'published',
    verificationStatus: 'verified',
    nextReviewDate: '2027-03-01',
    verifiedUntil: '2027-03-01',
    isOutdated: false,
    migrationStatus: 'native',
    currentVersion: 2,
    ...overrides,
  });

  // Eligible cases
  assert.equal(evaluateGovernanceEligibility(baseDoc({}), now).eligible, true);
  assert.equal(
    evaluateGovernanceEligibility(baseDoc({ status: 'approved', verificationStatus: '' }), now)
      .eligible,
    true,
  );

  // Excluded cases
  assert.equal(
    evaluateGovernanceEligibility(baseDoc({ status: 'in_review' }), now).exclusionReason,
    'Pending Review',
  );
  assert.equal(
    evaluateGovernanceEligibility(baseDoc({ status: 'draft' }), now).exclusionReason,
    'Draft',
  );
  assert.equal(
    evaluateGovernanceEligibility(baseDoc({ status: 'archived' }), now).exclusionReason,
    'Archived',
  );
  assert.equal(
    evaluateGovernanceEligibility(baseDoc({ verificationStatus: 'deprecated' }), now)
      .exclusionReason,
    'Deprecated',
  );
  assert.equal(
    evaluateGovernanceEligibility(baseDoc({ nextReviewDate: '2026-11-01' }), now).exclusionReason,
    'Stale / Overdue Review',
  );
  assert.equal(
    evaluateGovernanceEligibility(baseDoc({ isOutdated: true }), now).exclusionReason,
    'Stale / Overdue Review',
  );
});

test('Mixed-template verbatim PPTX compiler preserves byte-for-byte slide XML, separate masters/themes/logos, and speaker-notes traceability', async () => {
  const deckA = await buildBrandedTestPptx({
    slideTitle: '1CloudHub AWS Migration Architecture',
    slideBody: 'Zero-downtime 6R migration factory with landing zones.',
    brandBgHex: '0F172A',
    brandAccentHex: '2F55FA',
    fontName: 'Montserrat',
    logoBytes: 'BRAND_A_LOGO_BINARY_PAYLOAD',
  });

  const deckB = await buildBrandedTestPptx({
    slideTitle: 'BFSI FinOps & Cost Optimization Outcomes',
    slideBody: '34% post-migration cloud infrastructure savings across Tier-1 banks.',
    brandBgHex: '064E3B',
    brandAccentHex: '10B981',
    fontName: 'Georgia',
    logoBytes: 'BRAND_B_LOGO_BINARY_PAYLOAD',
  });

  const compiled = await assembleVerbatimPptx(
    [
      {
        candidateId: 'doc-101-slide-1',
        documentId: 101,
        documentTitle: 'AWS Migration Factory Deck',
        fileName: 'AWS-Migration-Factory-v3.pptx',
        version: 3,
        status: 'published',
        verificationStatus: 'verified',
        governanceLabel: 'Verified',
        lastVerifiedOrUpdatedAt: '2026-12-01',
        slideType: 'title',
        sourceKind: 'pptx_slide',
        sourceIndex: 1,
        title: '1CloudHub AWS Migration Architecture',
        verbatimLines: ['1CloudHub AWS Migration Architecture'],
        sourcePptxBuffer: deckA.buffer,
      },
      {
        candidateId: 'doc-202-slide-1',
        documentId: 202,
        documentTitle: 'BFSI FinOps Practice Deck',
        fileName: 'BFSI-FinOps-Practice-v2.pptx',
        version: 2,
        status: 'approved',
        verificationStatus: 'verified',
        governanceLabel: 'Verified',
        lastVerifiedOrUpdatedAt: '2026-12-10',
        slideType: 'commercials',
        sourceKind: 'pptx_slide',
        sourceIndex: 1,
        title: 'BFSI FinOps & Cost Optimization Outcomes',
        verbatimLines: ['BFSI FinOps & Cost Optimization Outcomes'],
        sourcePptxBuffer: deckB.buffer,
      },
    ],
    {
      requestText: 'AWS migration and FinOps deck for BFSI',
      requesterName: 'Sudha Kannan',
      requesterRole: 'sales',
      assembledAtIso: '2026-12-19T06:50:00Z',
      includeStandardTitleSlideIfMissing: true,
    },
  );

  // Source already included a title slide -> must NOT prepend standard title slide
  assert.equal(compiled.usedStandardTitleSlide, false);
  assert.equal(compiled.slideCount, 2);

  const outZip = await JSZip.loadAsync(compiled.buffer);

  // 1. Byte-for-byte identical slide XML (zero drift in fonts, colors, layout, or copy)
  const outSlide1Bytes = await outZip.file('ppt/slides/slide1.xml')!.async('nodebuffer');
  const outSlide2Bytes = await outZip.file('ppt/slides/slide2.xml')!.async('nodebuffer');
  assert.equal(
    outSlide1Bytes.equals(deckA.slideXmlBytes),
    true,
    'Output slide 1 XML must be byte-for-byte identical to Deck A source slide 1',
  );
  assert.equal(
    outSlide2Bytes.equals(deckB.slideXmlBytes),
    true,
    'Output slide 2 XML must be byte-for-byte identical to Deck B source slide 1',
  );

  // 2. Mixed brand templates kept COMPLETELY separate (2 masters, 2 layouts, 2 themes, 2 logos!)
  const files = Object.keys(outZip.files);
  const masters = files.filter((f) => /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(f));
  const layouts = files.filter((f) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(f));
  const themes = files.filter((f) => /^ppt\/theme\/theme\d+\.xml$/.test(f));
  const media = files.filter((f) => /^ppt\/media\/.+/.test(f) && !outZip.files[f].dir).sort();
  assert.equal(masters.length, 2, 'Mixed-template output must contain 2 separate slideMasters');
  assert.equal(layouts.length, 2, 'Mixed-template output must contain 2 separate slideLayouts');
  assert.equal(themes.length, 2, 'Mixed-template output must contain 2 separate themes');
  assert.equal(media.length, 2, 'Both brand logos must be preserved without filename collision');
  assert.equal(
    await outZip.file(media[0])!.async('string'),
    'BRAND_A_LOGO_BINARY_PAYLOAD',
  );
  assert.equal(
    await outZip.file(media[1])!.async('string'),
    'BRAND_B_LOGO_BINARY_PAYLOAD',
  );

  const theme1Xml = await outZip.file(themes.sort()[0])!.async('string');
  const theme2Xml = await outZip.file(themes.sort()[1])!.async('string');
  assert.ok(theme1Xml.includes('Montserrat') && theme1Xml.includes('2F55FA'));
  assert.ok(theme2Xml.includes('Georgia') && theme2Xml.includes('10B981'));

  // 3. Speaker-notes traceability embedded invisibly for EVERY slide + hidden customXml manifest
  const notes1 = await outZip.file('ppt/notesSlides/notesSlide1.xml')!.async('string');
  const notes2 = await outZip.file('ppt/notesSlides/notesSlide2.xml')!.async('string');
  assert.ok(notes1.includes('AWS-Migration-Factory-v3.pptx'));
  assert.ok(notes1.includes('Source Version: v3'));
  assert.ok(notes1.includes('Sudha Kannan'));
  assert.ok(notes2.includes('BFSI-FinOps-Practice-v2.pptx'));
  assert.ok(notes2.includes('Source Version: v2'));

  const customManifest = await outZip.file('customXml/atlasTraceability.xml')!.async('string');
  assert.ok(customManifest.includes('documentId="101"'));
  assert.ok(customManifest.includes('documentId="202"'));
});

test('Gap handling explicitly flags missing topics/products and excluded Pending Review docs instead of fabricating', () => {
  const analysis = analyzeDeckRequest(
    'AWS migration offering for a healthcare prospect with Product X pricing, 10-12 slides',
  );
  const partialCandidates: DeckCandidateSlide[] = [
    {
      candidateId: 'doc-1-slide-1',
      documentId: 1,
      documentTitle: 'Cloud Migration Solution Pitch Deck',
      fileName: '1CH-Solution-Migration-v3.pptx',
      sourceKind: 'pptx_slide',
      sourceIndex: 1,
      totalSourceItems: 5,
      title: 'Cloud Migration Factory on AWS',
      verbatimLines: ['Cloud Migration Factory on AWS'],
      excerpt: 'Automated discovery and wave-based AWS migration factory.',
      slideType: 'solution',
      version: 3,
      status: 'published',
      verificationStatus: 'verified',
      governanceLabel: 'Verified',
      lastVerifiedOrUpdatedAt: '2026-12-01',
      department: 'Brand/Marketing',
      serviceLine: 'Migration',
      industry: 'Cross-Industry',
      relevanceScore: 40,
      matchedTerms: ['AWS', 'Cloud Migration'],
    },
  ];
  const excludedPendingHealthcare = [
    {
      doc: {
        id: 6,
        title: 'Healthcare Industry Pitch Deck — Clinical Cloud & AI',
        fileName: '1CH-Industry-Healthcare-v1.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        status: 'in_review',
        industry: 'Healthcare',
        currentVersion: 1,
      },
      exclusionReason: 'Pending Review',
    },
  ];

  const gaps = detectRequestGaps(analysis, partialCandidates, excludedPendingHealthcare);
  const gapTopics = gaps.map((g) => g.requestedTopic.toLowerCase());
  assert.ok(
    gapTopics.some((t) => t.includes('healthcare')),
    'Must flag Healthcare as a gap when only Pending Review doc exists',
  );
  const hcGap = gaps.find((g) => g.requestedTopic.toLowerCase().includes('healthcare'))!;
  assert.ok(hcGap.reason.includes('Pending Review'));
  assert.ok(
    gapTopics.some((t) => t.includes('pricing')),
    'Must flag Pricing / Commercials gap',
  );
  assert.ok(
    gapTopics.some((t) => t.includes('product x')),
    'Must flag Product X gap',
  );
  assert.ok(
    gapTopics.some((t) => t.includes('10-12 slides')),
    'Must flag slide count shortfall honestly',
  );
});

test('orderCandidatesForAssembly orders by canonical narrative flow and inspectPptxSlides blocks zip-slip paths', async () => {
  const makeCand = (id: string, slideType: DeckCandidateSlide['slideType']): DeckCandidateSlide => ({
    candidateId: id,
    documentId: 1,
    documentTitle: 'Deck',
    fileName: 'Deck.pptx',
    sourceKind: 'pptx_slide',
    sourceIndex: 1,
    totalSourceItems: 5,
    title: id,
    verbatimLines: [id],
    excerpt: id,
    slideType,
    version: 1,
    status: 'published',
    verificationStatus: 'verified',
    governanceLabel: 'Verified',
    lastVerifiedOrUpdatedAt: '2026-12-01',
    department: 'Sales',
    serviceLine: 'Migration',
    industry: 'Global',
    relevanceScore: 10,
    matchedTerms: [],
  });

  const ordered = orderCandidatesForAssembly([
    makeCand('next', 'next_steps'),
    makeCand('cs', 'case_study'),
    makeCand('title', 'title'),
    makeCand('sol', 'solution'),
    makeCand('price', 'commercials'),
  ]);
  assert.deepEqual(
    ordered.map((c) => c.candidateId),
    ['title', 'sol', 'cs', 'price', 'next'],
  );

  // Custom orderMode preserves exact manual drag/reorder sequence from standalone compiler tray
  const customOrdered = orderCandidatesForAssembly(
    [
      makeCand('cs', 'case_study'),
      makeCand('title', 'title'),
      makeCand('next', 'next_steps'),
    ],
    'custom',
  );
  assert.deepEqual(
    customOrdered.map((c) => c.candidateId),
    ['cs', 'title', 'next'],
  );

  // Standalone deck-compiler screen RBAC accessible by all 4 active personas, blocked for pending
  assert.equal(canAccessScreen('sales', 'deck-compiler'), true);
  assert.equal(canAccessScreen('presales', 'deck-compiler'), true);
  assert.equal(canAccessScreen('delivery', 'deck-compiler'), true);
  assert.equal(canAccessScreen('admin', 'deck-compiler'), true);
  assert.equal(canAccessScreen('pending', 'deck-compiler'), false);

  // Zip-slip path traversal rejection
  const maliciousZip = new JSZip();
  maliciousZip.file('../escape.xml', '<evil/>');
  const maliciousBuf = await maliciousZip.generateAsync({ type: 'nodebuffer' });
  await assert.rejects(() => inspectPptxSlides(maliciousBuf), /Unsafe ZIP entry path rejected/i);
});

test('composeMultiDeckPitchPlan combines General Pitch Deck + Case Studies by Industry Deck and deduplicates stories across decks', () => {
  const base = {
    sourceKind: 'pptx_slide' as const,
    totalSourceItems: 11,
    version: 1,
    status: 'approved',
    verificationStatus: 'verified',
    governanceLabel: 'Verified' as const,
    lastVerifiedOrUpdatedAt: '2026-12-19T00:00:00.000Z',
    department: 'Sales',
    serviceLine: 'Migration',
    industry: 'Cross-Industry',
    relevanceScore: 0,
    matchedTerms: [] as string[],
  };

  const repoSlides: DeckCandidateSlide[] = [
    // General Pitch Deck (Doc 113)
    {
      ...base,
      candidateId: 'doc-113-slide-1',
      documentId: 113,
      documentTitle: '1CloudHub Enterprise Introduction v32',
      fileName: '1CloudHub_Enterprise_Introduction_v32.pptx',
      sourceIndex: 1,
      title: 'Enterprise cloud, data and AI partner',
      verbatimLines: ['Enterprise cloud, data and AI partner', 'Migrate. Modernize. Manage.'],
      excerpt: 'Migrate. Modernize. Manage. Data and AI at enterprise scale.',
      slideType: 'title',
    },
    {
      ...base,
      candidateId: 'doc-113-slide-4',
      documentId: 113,
      documentTitle: '1CloudHub Enterprise Introduction v32',
      fileName: '1CloudHub_Enterprise_Introduction_v32.pptx',
      sourceIndex: 4,
      title: 'Why 1CloudHub · Our difference',
      verbatimLines: ['Why 1CloudHub · Our difference', '100+ enterprise customers'],
      excerpt: 'Why enterprises choose 1CloudHub · Migrate. Modernize. Manage.',
      slideType: 'context',
    },
    {
      ...base,
      candidateId: 'doc-113-slide-8',
      documentId: 113,
      documentTitle: '1CloudHub Enterprise Introduction v32',
      fileName: '1CloudHub_Enterprise_Introduction_v32.pptx',
      sourceIndex: 8,
      title: 'The opportunity · Platforms and partnerships',
      verbatimLines: ['The opportunity · Platforms and partnerships', 'Amazon Web Services'],
      excerpt: 'One partner across every major cloud and platform · AWS Advanced Tier.',
      slideType: 'solution',
    },
    {
      ...base,
      candidateId: 'doc-113-slide-11',
      documentId: 113,
      documentTitle: '1CloudHub Enterprise Introduction v32',
      fileName: '1CloudHub_Enterprise_Introduction_v32.pptx',
      sourceIndex: 11,
      title: 'Next steps',
      verbatimLines: ['Next steps', 'Where to begin · Spark workshop'],
      excerpt: 'Where to begin · Spark workshop · Half-day session.',
      slideType: 'next_steps',
    },
    // Case Studies by Industry Deck (Doc 115)
    {
      ...base,
      candidateId: 'doc-115-slide-2',
      documentId: 115,
      documentTitle: '1CloudHub Success Stories by Industry',
      fileName: '1CloudHub_Success_Stories_by_Industry.pptx',
      sourceIndex: 2,
      title: 'Success stories · Index',
      verbatimLines: ['Stories by industry', 'Select a customer to open its story'],
      excerpt: 'Stories by industry · Select a customer to open its story.',
      slideType: 'agenda',
    },
    {
      ...base,
      candidateId: 'doc-115-slide-10',
      documentId: 115,
      documentTitle: '1CloudHub Success Stories by Industry',
      fileName: '1CloudHub_Success_Stories_by_Industry.pptx',
      sourceIndex: 10,
      title: '02',
      verbatimLines: ['02', 'Healthcare', 'Hospitals and life-science companies'],
      excerpt: 'Healthcare · Hospitals, healthcare providers and life-science companies.',
      slideType: 'untagged',
    },
    {
      ...base,
      candidateId: 'doc-115-slide-11',
      documentId: 115,
      documentTitle: '1CloudHub Success Stories by Industry',
      fileName: '1CloudHub_Success_Stories_by_Industry.pptx',
      sourceIndex: 11,
      title: 'Success stories · Healthcare',
      verbatimLines: [
        'Success stories · Healthcare',
        'Hospital information system on AWS for MGM Healthcare',
        'Client profile',
      ],
      excerpt: 'Hospital information system on AWS for MGM Healthcare · Client profile.',
      slideType: 'case_study',
    },
    {
      ...base,
      candidateId: 'doc-115-slide-12',
      documentId: 115,
      documentTitle: '1CloudHub Success Stories by Industry',
      fileName: '1CloudHub_Success_Stories_by_Industry.pptx',
      sourceIndex: 12,
      title: 'Success stories · Healthcare',
      verbatimLines: [
        'Success stories · Healthcare',
        'Proactive 24x7 managed services for LifeCell',
        'Client profile',
      ],
      excerpt: 'Proactive 24x7 managed services for LifeCell · India largest stem cell bank.',
      slideType: 'case_study',
    },
    {
      ...base,
      candidateId: 'doc-115-slide-17',
      documentId: 115,
      documentTitle: '1CloudHub Success Stories by Industry',
      fileName: '1CloudHub_Success_Stories_by_Industry.pptx',
      sourceIndex: 17,
      title: 'Success stories · Manufacturing and automotive',
      verbatimLines: [
        'Success stories · Manufacturing and automotive',
        'SAP on AWS for Panasonic',
        'Client profile',
      ],
      excerpt: 'SAP on AWS, then AI on the core for Panasonic.',
      slideType: 'case_study',
    },
    // Case Studies by Offering Deck (Doc 114) — contains duplicate LifeCell story!
    {
      ...base,
      candidateId: 'doc-114-slide-49',
      documentId: 114,
      documentTitle: '1CloudHub Success Stories by Offering',
      fileName: '1CloudHub_Success_Stories_by_Offering.pptx',
      sourceIndex: 49,
      title: 'Success stories · Managed services · Healthcare',
      verbatimLines: [
        'Success stories · Managed services · Healthcare',
        'Proactive 24x7 managed services for LifeCell',
        'Client profile',
      ],
      excerpt: 'Proactive 24x7 managed services for LifeCell · India largest stem cell bank.',
      slideType: 'case_study',
    },
  ];

  const analysis = analyzeDeckRequest(
    'Create a pitch deck focused on the Healthcare industry and its case studies',
  );
  const plan = composeMultiDeckPitchPlan(repoSlides, analysis);

  // Must combine BOTH General Pitch Deck (113) and Case Studies by Industry Deck (115)
  assert.equal(plan.sourceBreakdown.length, 2);
  assert.deepEqual(plan.recommendedIds, [
    'doc-113-slide-1',
    'doc-113-slide-4',
    'doc-113-slide-8',
    'doc-115-slide-10',
    'doc-115-slide-11',
    'doc-115-slide-12',
    'doc-113-slide-11',
  ]);
  // Must exclude index slide, unrelated Manufacturing story, and duplicate LifeCell from By-Offering deck
  assert.ok(!plan.recommendedIds.includes('doc-115-slide-2'));
  assert.ok(!plan.recommendedIds.includes('doc-115-slide-17'));
  assert.ok(!plan.recommendedIds.includes('doc-114-slide-49'));

  // Side-by-side source column grouping puts most-selected source deck first and preserves slide order within each deck
  const grouped = groupCandidatesBySourceDeck(plan.candidates, new Set(plan.recommendedIds));
  assert.equal(grouped[0].documentId, 113);
  assert.equal(grouped[0].selectedCount, 4);
  assert.deepEqual(
    grouped[0].slides.map((s) => s.sourceIndex),
    [1, 4, 8, 11],
  );
  assert.equal(grouped[1].documentId, 115);
  assert.equal(grouped[1].selectedCount, 3);
  assert.deepEqual(
    grouped[1].slides.slice(0, 3).map((s) => s.sourceIndex),
    [10, 11, 12],
  );
});

test('matchesDeckTopicChip and reorderSlideList filter topics and reorder slide sequences accurately', () => {
  const healthcareCaseStudy = {
    title: 'Hospital Cloud Migration Case Study',
    excerpt: 'Healthcare provider modernized AWS workloads with 40% cost savings',
    documentTitle: 'Success Stories by Industry',
    fileName: '1CH-Case-Studies.pptx',
    industry: 'Healthcare',
    serviceLine: 'Migration',
    department: 'Sales',
    slideType: 'case_study' as const,
  };

  assert.equal(matchesDeckTopicChip(healthcareCaseStudy, 'all'), true);
  assert.equal(matchesDeckTopicChip(healthcareCaseStudy, 'healthcare'), true);
  assert.equal(matchesDeckTopicChip(healthcareCaseStudy, 'case_studies'), true);
  assert.equal(matchesDeckTopicChip(healthcareCaseStudy, 'aws_cloud'), true);
  assert.equal(matchesDeckTopicChip(healthcareCaseStudy, 'bfsi'), false);

  const reordered = reorderSlideList(['s1', 's2', 's3', 's4'], 3, 1);
  assert.deepEqual(reordered, ['s1', 's4', 's2', 's3']);
  assert.deepEqual(reorderSlideList(['s1', 's2'], 0, 5), ['s1', 's2']);
});

