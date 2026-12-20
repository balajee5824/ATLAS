import { isDocumentOutdated, splitDocumentSections } from './knowledgeEngine.ts';

/**
 * Deck Assembly — Governance Filtering, Request Analysis, Slide Classification,
 * Ordering, and Explicit Gap Detection.
 *
 * CRITICAL DESIGN PRINCIPLE:
 * This module is a deterministic compiler/selector — NEVER a generative writer.
 * It must never rewrite, paraphrase, summarize, or invent slide content.
 *
 * Phase 2 Note (for future enhancement):
 * Track `sourceDocVersion` and `sourceDocUpdatedAt` stored inside assembled deck
 * traceability metadata (`customXml/atlasTraceability.xml` + speaker notes) so that
 * when an assembled deck is reopened later, ATLAS can flag:
 * "This deck includes a slide from a document that has since been updated or deprecated."
 */

export type SlideSectionType =
  | 'title'
  | 'agenda'
  | 'context'
  | 'solution'
  | 'case_study'
  | 'commercials'
  | 'next_steps'
  | 'untagged';

export const SLIDE_TYPE_ORDER: Readonly<Record<SlideSectionType, number>> = {
  title: 1,
  agenda: 2,
  context: 3,
  solution: 4,
  case_study: 5,
  commercials: 6,
  next_steps: 7,
  untagged: 8,
};

export const SLIDE_TYPE_LABELS: Readonly<Record<SlideSectionType, string>> = {
  title: 'Title',
  agenda: 'Agenda',
  context: 'Problem / Context',
  solution: 'Solution',
  case_study: 'Case Study',
  commercials: 'Pricing / Commercials',
  next_steps: 'Next Steps',
  untagged: 'Source Slide',
};

export interface DeckGovernanceDocInput {
  id: number;
  title: string;
  fileName: string;
  mimeType: string;
  docType?: string;
  sourceApp?: string;
  department?: string;
  serviceLine?: string;
  industry?: string;
  country?: string;
  dealStage?: string;
  status: string;
  verificationStatus?: string | null;
  verifiedAt?: string | Date | null;
  verifiedUntil?: string | null;
  verifiedByName?: string | null;
  nextReviewDate?: string | null;
  isOutdated?: boolean;
  migrationStatus?: string | null;
  currentVersion: number;
  tags?: string[] | null;
  summary?: string | null;
  content?: string | null;
  updatedAt?: string | Date | null;
  lastPublishedAt?: string | Date | null;
}

export interface GovernanceEligibilityResult {
  eligible: boolean;
  governanceLabel: 'Verified' | 'Approved' | 'Excluded';
  exclusionReason?:
    | 'Pending Review'
    | 'Draft'
    | 'Archived'
    | 'Rejected'
    | 'Stale / Overdue Review'
    | 'Deprecated'
    | 'Unverified'
    | 'Migration Staging';
}

export interface SlideVisualPreview {
  backgroundColor?: string | null;
  accentColor?: string | null;
  textColor?: string | null;
  fontFamily?: string | null;
  shapeCount: number;
  imageCount: number;
  hasCustomTheme: boolean;
}

export interface DeckCandidateSlide {
  /** Deterministic unique candidate ID, e.g. `doc-12-slide-3` or `doc-18-sec-2` */
  candidateId: string;
  documentId: number;
  documentTitle: string;
  fileName: string;
  sourceKind: 'pptx_slide' | 'doc_section';
  /** 1-based slide number in source `.pptx`, or 1-based section index in `.docx`/`.pdf` */
  sourceIndex: number;
  totalSourceItems: number;
  /** Exact verbatim title extracted from source slide/section (never rewritten) */
  title: string;
  /** Exact verbatim text lines/bullets extracted from source slide/section */
  verbatimLines: string[];
  /** Verbatim preview excerpt */
  excerpt: string;
  slideType: SlideSectionType;
  version: number;
  status: string;
  verificationStatus: string;
  governanceLabel: 'Verified' | 'Approved';
  lastVerifiedOrUpdatedAt: string;
  department: string;
  serviceLine: string;
  industry: string;
  relevanceScore: number;
  matchedTerms: string[];
  /** True when included in the AI-recommended multi-deck cohesive pitch blueprint */
  recommendedForDeck?: boolean;
  /** Human-readable reason explaining why this slide was pulled from its source deck */
  selectionReason?: string;
  visualPreview?: SlideVisualPreview;
}

export interface DeckSourceContribution {
  documentId: number;
  documentTitle: string;
  fileName: string;
  sourceKind: 'pptx_slide' | 'doc_section';
  deckRole: 'general_pitch' | 'case_studies_industry' | 'case_studies_offering' | 'solution_deck' | 'document';
  deckRoleLabel: string;
  recommendedCount: number;
  totalMatchedCount: number;
}

export interface DeckGapItem {
  requestedTopic: string;
  reason: string;
  excludedMatches?: Array<{
    documentId: number;
    title: string;
    exclusionReason: string;
  }>;
}

export interface DeckRequestAnalysis {
  rawRequest: string;
  keywords: string[];
  requestedTopics: Array<{ label: string; patterns: RegExp[] }>;
  requestedIndustries: Array<{ label: string; patterns: RegExp[] }>;
  requestedSections: Array<{ label: string; slideType?: SlideSectionType; patterns: RegExp[] }>;
  unknownSpecificTerms: string[];
  targetSlideRange: { min: number; max: number } | null;
}

export interface DeckSearchResultPayload {
  request: string;
  candidates: DeckCandidateSlide[];
  /** Ordered candidate IDs forming the cohesive multi-deck pitch blueprint */
  recommendedIds: string[];
  /** Summary of how slides were combined from multiple source presentations */
  sourceBreakdown: DeckSourceContribution[];
  gaps: DeckGapItem[];
  excludedSummary: {
    totalExcluded: number;
    staleCount: number;
    pendingCount: number;
    archivedOrDeprecatedCount: number;
  };
  targetSlideRange: { min: number; max: number } | null;
  hasSourceTitleSlide: boolean;
}

/**
 * Strictly determines whether a document is eligible for Deck Assembly.
 * ONLY Approved or Verified governed content is allowed.
 * Strictly excludes: Draft, Pending Review (`in_review`), Rejected, Archived,
 * Stale / Outdated (past `nextReviewDate` or `verifiedUntil`), Deprecated, and Unverified content.
 */
export function evaluateGovernanceEligibility(
  doc: DeckGovernanceDocInput,
  now: Date = new Date(),
): GovernanceEligibilityResult {
  const status = String(doc.status || '').trim().toLowerCase();
  const verification = String(doc.verificationStatus || '').trim().toLowerCase();
  const migration = String(doc.migrationStatus || '').trim().toLowerCase();

  if (migration === 'obsolete' || migration === 'imported_pending') {
    return { eligible: false, governanceLabel: 'Excluded', exclusionReason: 'Migration Staging' };
  }
  if (status === 'archived') {
    return { eligible: false, governanceLabel: 'Excluded', exclusionReason: 'Archived' };
  }
  if (status === 'in_review') {
    return { eligible: false, governanceLabel: 'Excluded', exclusionReason: 'Pending Review' };
  }
  if (status === 'draft') {
    return { eligible: false, governanceLabel: 'Excluded', exclusionReason: 'Draft' };
  }
  if (status === 'rejected') {
    return { eligible: false, governanceLabel: 'Excluded', exclusionReason: 'Rejected' };
  }
  if (verification === 'deprecated') {
    return { eligible: false, governanceLabel: 'Excluded', exclusionReason: 'Deprecated' };
  }

  // Stale / expired checks
  if (doc.isOutdated || isDocumentOutdated(doc.nextReviewDate ?? null, now, status)) {
    return {
      eligible: false,
      governanceLabel: 'Excluded',
      exclusionReason: 'Stale / Overdue Review',
    };
  }
  if (doc.verifiedUntil) {
    const exp = new Date(doc.verifiedUntil);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() < now.getTime()) {
      return {
        eligible: false,
        governanceLabel: 'Excluded',
        exclusionReason: 'Stale / Overdue Review',
      };
    }
  }

  // Must be explicitly Approved or Verified
  if (verification === 'verified' && (status === 'published' || status === 'approved')) {
    return { eligible: true, governanceLabel: 'Verified' };
  }
  if (status === 'approved') {
    return { eligible: true, governanceLabel: 'Approved' };
  }

  return { eligible: false, governanceLabel: 'Excluded', exclusionReason: 'Unverified' };
}

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'for',
  'to',
  'of',
  'in',
  'on',
  'at',
  'by',
  'with',
  'from',
  'and',
  'or',
  'put',
  'together',
  'build',
  'create',
  'make',
  'assemble',
  'deck',
  'pitch',
  'presentation',
  'slides',
  'slide',
  'ppt',
  'pptx',
  'powerpoint',
  'our',
  'about',
  'offering',
  'offerings',
  'client',
  'prospect',
  'customer',
  'please',
  'need',
  'want',
  'using',
  'include',
  'including',
  'with',
  'that',
  'this',
  'some',
  'any',
  'around',
  'focused',
  'focus',
  'focusing',
  'industry',
  'industries',
  'its',
  'their',
  'into',
  'single',
  'cohesive',
  'consolidated',
  'customized',
  'customer-ready',
  'relevant',
  'existing',
  'presentations',
  'presentation',
  'combine',
  'combining',
  'pull',
  'pulling',
  'stories',
  'story',
  'success',
]);

const TOPIC_CATALOG: Array<{ label: string; patterns: RegExp[] }> = [
  { label: 'AWS', patterns: [/\baws\b/i, /\bamazon web services\b/i, /\bbedrock\b/i] },
  { label: 'Azure', patterns: [/\bazure\b/i] },
  { label: 'GCP / Google Cloud', patterns: [/\bgcp\b/i, /\bgoogle cloud\b/i] },
  {
    label: 'Cloud Migration',
    patterns: [/\bmigration\b/i, /\bmigrate\b/i, /\b6r\b/i, /\blanding zone\b/i],
  },
  {
    label: 'Cost Optimization / FinOps',
    patterns: [/\bcost\s+optimi[sz]ation\b/i, /\bfinops\b/i, /\btco\b/i, /\bcost\s+savings?\b/i],
  },
  {
    label: 'Gen AI / AI-ML',
    patterns: [/\bgen\s*-?\s*ai\b/i, /\bgenerative\s+ai\b/i, /\bai\/?ml\b/i, /\brag\b/i, /\bllm\b/i],
  },
  { label: 'Data Lake / Analytics', patterns: [/\bdata\s+lake\b/i, /\blakehouse\b/i, /\banalytics\b/i] },
  { label: 'App Modernization', patterns: [/\bmoderni[sz]ation\b/i, /\bcontainer/i, /\bkubernetes\b/i] },
  { label: 'Managed Services', patterns: [/\bmanaged\s+services?\b/i, /\bcloudms\b/i, /\bsre\b/i, /\bfailover\b/i] },
  { label: 'RISE with SAP', patterns: [/\bsap\b/i, /\bs\/4hana\b/i, /\berp\b/i] },
  { label: 'Security & Compliance', patterns: [/\bsecurity\b/i, /\bcompliance\b/i, /\bmas\s*trm\b/i, /\bhipaa\b/i, /\bsoc\s*2\b/i] },
];

const INDUSTRY_CATALOG: Array<{ label: string; patterns: RegExp[] }> = [
  {
    label: 'Healthcare',
    patterns: [
      /\bhealthcare\b/i,
      /\bhealth\s*care\b/i,
      /\bhospital/i,
      /\bclinical\b/i,
      /\blife\s*-?\s*sciences?\b/i,
      /\bpharma/i,
      /\bmedical\s+device/i,
      /\bmental\s+health\b/i,
      /\bstem\s+cell\b/i,
    ],
  },
  {
    label: 'Banking & Finance (BFSI)',
    patterns: [/\bbfsi\b/i, /\bbanking\b/i, /\bfinancial\s+services\b/i, /\bfinancial\b/i, /\bbank\b/i, /\bfintech\b/i, /\bnbfc\b/i],
  },
  {
    label: 'Manufacturing & Automotive',
    patterns: [/\bmanufacturing\b/i, /\bautomotive\b/i, /\bindustrial\b/i, /\bfactory\b/i, /\bmanufacturer/i],
  },
  {
    label: 'Retail, F&B & Consumer',
    patterns: [/\bretail\b/i, /\be-?commerce\b/i, /\bomnichannel\b/i, /\bf&b\b/i, /\bqsr\b/i, /\bconsumer\b/i],
  },
  {
    label: 'Transport, Logistics & Aviation',
    patterns: [/\btransport\b/i, /\blogistics\b/i, /\baviation\b/i, /\bshipping\b/i, /\bairport\b/i, /\bsupply\s*-?\s*chain\b/i],
  },
  {
    label: 'Media & Entertainment',
    patterns: [/\bmedia\b/i, /\bentertainment\b/i, /\bbroadcast/i],
  },
  {
    label: 'Real Estate & Services',
    patterns: [/\breal\s+estate\b/i, /\bproperty\b/i],
  },
  {
    label: 'Technology, ISV & Education',
    patterns: [/\bisv\b/i, /\bed-?tech\b/i, /\beducation\b/i],
  },
  { label: 'Insurance', patterns: [/\binsurance\b/i, /\binsurer\b/i] },
  { label: 'Telecom', patterns: [/\btelecom\b/i, /\btelco\b/i] },
  { label: 'Public Sector / Government', patterns: [/\bgovernment\b/i, /\bpublic\s+sector\b/i] },
];

const SECTION_CATALOG: Array<{ label: string; slideType?: SlideSectionType; patterns: RegExp[] }> = [
  { label: 'Pricing / Commercials', slideType: 'commercials', patterns: [/\bpricing\b/i, /\bcommercials?\b/i, /\bquote\b/i, /\brate\s*card\b/i] },
  { label: 'Case Studies', slideType: 'case_study', patterns: [/\bcase\s+stud(y|ies)\b/i, /\bcustomer\s+stor(y|ies)\b/i, /\bsuccess\s+stor(y|ies)\b/i, /\breferences?\b/i] },
  { label: 'Architecture / Technical Solution', slideType: 'solution', patterns: [/\barchitecture\b/i, /\bblueprint\b/i, /\breference\s+design\b/i] },
  { label: 'Timeline / Roadmap / Next Steps', slideType: 'next_steps', patterns: [/\btimeline\b/i, /\broadmap\b/i, /\bnext\s+steps?\b/i, /\bimplementation\s+plan\b/i] },
  { label: 'Company Overview', slideType: 'title', patterns: [/\bcompany\s+overview\b/i, /\bcredentials?\b/i, /\babout\s+1cloudhub\b/i, /\bcompany\s+intro/i] },
  { label: 'NDA / Legal Terms', patterns: [/\bnda\b/i, /\blegal\s+terms?\b/i, /\bmsa\b/i] },
];

/**
 * Parses a natural-language deck assembly request into structured search facets,
 * target slide count, and explicit requirements for gap detection.
 */
export function analyzeDeckRequest(rawRequest: string): DeckRequestAnalysis {
  const trimmed = String(rawRequest || '').trim();
  const requestedTopics = TOPIC_CATALOG.filter((t) => t.patterns.some((p) => p.test(trimmed)));
  const requestedIndustries = INDUSTRY_CATALOG.filter((ind) =>
    ind.patterns.some((p) => p.test(trimmed)),
  );
  const requestedSections = SECTION_CATALOG.filter((sec) =>
    sec.patterns.some((p) => p.test(trimmed)),
  );

  // Detect explicit slide count request e.g. "10-12 slides", "8 slides", "around 10 slides"
  let targetSlideRange: { min: number; max: number } | null = null;
  const rangeMatch = trimmed.match(/\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*slides?\b/i);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (a > 0 && b >= a) targetSlideRange = { min: a, max: b };
  } else {
    const singleMatch = trimmed.match(/\b(\d{1,2})\s*slides?\b/i);
    if (singleMatch) {
      const n = Number(singleMatch[1]);
      if (n > 0) targetSlideRange = { min: n, max: n };
    }
  }

  // Extract meaningful search keywords (exclude pure numbers and numeric ranges like "10-12")
  const rawTokens = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9/\s-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t) && !/^\d+(?:[-/]\d+)?$/.test(t));
  const keywords = Array.from(new Set(rawTokens));

  // Detect explicit product/named-entity phrases not covered by known catalogs (e.g., "Product X", "Oracle ERP", "Snowflake", "Quantum")
  const unknownSpecificTerms: string[] = [];
  const productPhraseMatches = trimmed.matchAll(/\b(product\s+[a-z0-9-]+|platform\s+[a-z0-9-]+)\b/gi);
  for (const m of productPhraseMatches) {
    unknownSpecificTerms.push(m[1].trim());
  }

  const knownPatternList = [
    ...TOPIC_CATALOG.flatMap((t) => t.patterns),
    ...INDUSTRY_CATALOG.flatMap((t) => t.patterns),
    ...SECTION_CATALOG.flatMap((t) => t.patterns),
  ];

  // Also capture high-specificity non-catalog words (e.g., "snowflake", "databricks", "oracle", "blockchain", "iot", "cybersecurity")
  const genericFiller = new Set([
    'enterprise',
    'cloud',
    'solution',
    'solutions',
    'platform',
    'service',
    'services',
    'strategy',
    'executive',
    'overview',
    'proposal',
    'value',
    'business',
    'digital',
    'transformation',
    'regional',
    'global',
    'asean',
    'india',
    'singapore',
    'malaysia',
    'indonesia',
    'philippines',
    'team',
    'capability',
    'capabilities',
    'benefits',
    'approach',
    'delivery',
    'presales',
    'sales',
    'new',
    'best',
    'key',
    'high',
    'level',
    'short',
    'brief',
    'detailed',
    'cost',
    'optimization',
    'optimisation',
    'gen',
    'ai',
    'ml',
    'data',
    'lake',
    'managed',
    'case',
    'study',
    'studies',
    'next',
    'steps',
    'deck',
    'slides',
  ]);
  for (const kw of keywords) {
    if (kw.length < 3 || genericFiller.has(kw)) continue;
    const coveredByCatalog = knownPatternList.some((rx) => rx.test(kw));
    if (!coveredByCatalog && !unknownSpecificTerms.some((u) => u.toLowerCase().includes(kw))) {
      unknownSpecificTerms.push(kw);
    }
  }

  return {
    rawRequest: trimmed,
    keywords,
    requestedTopics,
    requestedIndustries,
    requestedSections,
    unknownSpecificTerms,
    targetSlideRange,
  };
}

/**
 * Deterministically classifies a slide or document section into a canonical deck slot
 * so assembled decks flow naturally:
 * title -> agenda -> context -> solution -> case_study -> commercials -> next_steps -> untagged.
 */
export function classifySlideType(
  title: string,
  body: string,
  sourceIndex: number,
  doc: Pick<DeckGovernanceDocInput, 'docType' | 'title' | 'tags'>,
): SlideSectionType {
  const titleLower = title.toLowerCase();
  const combined = `${title} ${body}`.toLowerCase();
  const docType = String(doc.docType || '').toLowerCase();

  if (
    sourceIndex === 1 &&
    (docType === 'pitch_deck' ||
      /pitch\s+deck|company\s+overview|enterprise\s+cloud|master|executive\s+strategy|transformation\s+on\s+aws/i.test(
        titleLower,
      ))
  ) {
    return 'title';
  }
  if (/\bagenda\b|\btable\s+of\s+contents\b|\btoday'?s\s+discussion\b|\bindex\b/i.test(titleLower)) {
    return 'agenda';
  }
  if (
    docType === 'case_study' ||
    /\bcase\s+stud(y|ies)\b|\bcustomer\s+stor(y|ies)\b|\bverified\s+outcomes\b|\bsuccess\s+stor(y|ies)\b|\btier-?1\b/i.test(
      titleLower,
    ) ||
    /\bclient\s+profile\b/i.test(combined)
  ) {
    return 'case_study';
  }
  if (
    docType === 'quote_template' ||
    /\bpricing\b|\bcommercial\b|\bquotation\b|\brate\s*card\b|\bmargin\b|\binvestment\b|\btco\b/i.test(
      titleLower,
    )
  ) {
    return 'commercials';
  }
  if (
    /\bnext\s+steps?\b|\bwhere\s+to\s+begin\b|\bspark\s+workshop\b|\broadmap\b|\bcall\s+to\s+action\b|\bget\s+started\b|\btimeline\b|\bcontact\b|\bthank\s+you\b/i.test(
      titleLower,
    )
  ) {
    return 'next_steps';
  }
  if (
    /\bproblem\b|\bchallenge\b|\bleadership\s+priorit|\bcontext\b|\bwhy\s+now\b|\bmarket\s+shift\b|\bexecutive\s+summary\b|\bcore\s+positioning\b|\bwhy\s+1cloudhub\b|\bour\s+difference\b|\bour\s+footprint\b/i.test(
      titleLower,
    )
  ) {
    return 'context';
  }
  if (
    /\barchitecture\b|\bsolution\b|\bthe\s+opportunity\b|\bai\s+advantage\b|\bplatforms\s+and\s+partnerships\b|\bengagement\s+models?\b|\bhow\s+we\s+engage\b|\bmigration\b|\bfinops\b|\bmoderni[sz]ation\b|\bdata\s+lake\b|\bbedrock\b|\brag\b|\baccelerator\b|\bingestion\b|\bagent\b|\bsecurity\b|\bcompliance\b|\bsap\b|\bmanaged\s+services\b|\bcore\s+offerings?\b/i.test(
      combined,
    )
  ) {
    return 'solution';
  }
  return 'untagged';
}

/**
 * Scores a candidate slide/section against the user's request with zero AI generation.
 * Favors direct slide-level keyword matches, Verified governance status, and recency.
 */
export function scoreCandidateRelevance(
  candidate: Pick<
    DeckCandidateSlide,
    | 'title'
    | 'excerpt'
    | 'documentTitle'
    | 'fileName'
    | 'department'
    | 'serviceLine'
    | 'industry'
    | 'governanceLabel'
    | 'sourceKind'
    | 'lastVerifiedOrUpdatedAt'
    | 'slideType'
  >,
  analysis: DeckRequestAnalysis,
): { score: number; matchedTerms: string[] } {
  const slideHay = `${candidate.title} ${candidate.excerpt}`.toLowerCase();
  const docHay =
    `${candidate.documentTitle} ${candidate.fileName} ${candidate.serviceLine} ${candidate.industry} ${candidate.department}`.toLowerCase();

  let score = 0;
  const matchedTerms = new Set<string>();

  for (const kw of analysis.keywords) {
    if (candidate.title.toLowerCase().includes(kw)) {
      score += 18;
      matchedTerms.add(kw);
    } else if (slideHay.includes(kw)) {
      score += 11;
      matchedTerms.add(kw);
    } else if (docHay.includes(kw)) {
      score += 6;
      matchedTerms.add(kw);
    }
  }

  for (const topic of analysis.requestedTopics) {
    if (topic.patterns.some((p) => p.test(slideHay))) {
      score += 22;
      matchedTerms.add(topic.label);
    } else if (topic.patterns.some((p) => p.test(docHay))) {
      score += 12;
      matchedTerms.add(topic.label);
    }
  }

  for (const ind of analysis.requestedIndustries) {
    if (ind.patterns.some((p) => p.test(slideHay))) {
      score += 24;
      matchedTerms.add(ind.label);
    } else if (ind.patterns.some((p) => p.test(docHay))) {
      score += 14;
      matchedTerms.add(ind.label);
    }
  }

  for (const sec of analysis.requestedSections) {
    if (
      (sec.slideType && candidate.slideType === sec.slideType) ||
      sec.patterns.some((p) => p.test(slideHay) || p.test(docHay))
    ) {
      score += 16;
      matchedTerms.add(sec.label);
    }
  }

  if (score === 0) {
    return { score: 0, matchedTerms: [] };
  }

  // Prefer native PPTX slides slightly over extracted doc sections when equally relevant
  if (candidate.sourceKind === 'pptx_slide') score += 6;
  // Prefer Verified over Approved-only
  if (candidate.governanceLabel === 'Verified') score += 5;

  // Recency tie-breaker (up to +4 points for recently verified/updated material)
  const ts = new Date(candidate.lastVerifiedOrUpdatedAt).getTime();
  if (!Number.isNaN(ts)) {
    const ageDays = Math.max(0, (Date.now() - ts) / (1000 * 60 * 60 * 24));
    if (ageDays <= 30) score += 4;
    else if (ageDays <= 90) score += 2;
  }

  return { score, matchedTerms: Array.from(matchedTerms) };
}

/**
 * Orders selected slides by canonical narrative flow (Title -> Agenda -> Context ->
 * Solution -> Case Study -> Commercials -> Next Steps), falling back cleanly to
 * source document & slide order for untagged slides or ties.
 */
export function orderCandidatesForAssembly(
  candidates: DeckCandidateSlide[],
  orderMode: 'recommended' | 'source' | 'custom' = 'recommended',
): DeckCandidateSlide[] {
  const copy = [...candidates];
  if (orderMode === 'custom') {
    return copy;
  }
  if (orderMode === 'source') {
    return copy.sort(
      (a, b) => a.documentId - b.documentId || a.sourceIndex - b.sourceIndex,
    );
  }
  return copy.sort((a, b) => {
    const rankDiff = SLIDE_TYPE_ORDER[a.slideType] - SLIDE_TYPE_ORDER[b.slideType];
    if (rankDiff !== 0) return rankDiff;
    if (a.documentId !== b.documentId) return b.relevanceScore - a.relevanceScore;
    return a.sourceIndex - b.sourceIndex;
  });
}

/**
 * Identifies explicit gaps where the user asked for a topic, industry, section,
 * product, or slide count that has NO matching Approved/Verified source material.
 * Never fabricates content; also tells the user if matching docs exist only as
 * Pending Review / Stale / Archived and were excluded by governance policy.
 */
export function detectRequestGaps(
  analysis: DeckRequestAnalysis,
  matchedCandidates: DeckCandidateSlide[],
  excludedDocs: Array<{ doc: DeckGovernanceDocInput; exclusionReason: string }>,
): DeckGapItem[] {
  const gaps: DeckGapItem[] = [];
  const candidateHay = matchedCandidates
    .map(
      (c) =>
        `${c.title} ${c.excerpt} ${c.documentTitle} ${c.serviceLine} ${c.industry} ${c.department}`,
    )
    .join('\n')
    .toLowerCase();

  const findExcludedForPatterns = (patterns: RegExp[]) =>
    excludedDocs
      .filter(({ doc }) => {
        const h = `${doc.title} ${doc.summary ?? ''} ${doc.content ?? ''} ${doc.industry ?? ''} ${doc.serviceLine ?? ''} ${(doc.tags ?? []).join(' ')}`;
        return patterns.some((p) => p.test(h));
      })
      .map(({ doc, exclusionReason }) => ({
        documentId: doc.id,
        title: doc.title,
        exclusionReason,
      }));

  // 1. Check requested topics
  for (const topic of analysis.requestedTopics) {
    const hasMatch = matchedCandidates.some((c) => {
      const h = `${c.title} ${c.excerpt} ${c.documentTitle} ${c.serviceLine}`;
      return topic.patterns.some((p) => p.test(h));
    });
    if (!hasMatch) {
      const excl = findExcludedForPatterns(topic.patterns);
      gaps.push({
        requestedTopic: topic.label,
        reason:
          excl.length > 0
            ? `No Approved/Verified slides found for "${topic.label}" (${excl.length} matching document${excl.length === 1 ? ' is' : 's are'} currently ${excl[0].exclusionReason} and excluded).`
            : `No existing Approved/Verified content found for "${topic.label}".`,
        excludedMatches: excl.length > 0 ? excl : undefined,
      });
    }
  }

  // 2. Check requested industries
  for (const ind of analysis.requestedIndustries) {
    const hasMatch = matchedCandidates.some((c) => {
      const h = `${c.title} ${c.excerpt} ${c.documentTitle} ${c.industry}`;
      return ind.patterns.some((p) => p.test(h));
    });
    if (!hasMatch) {
      const excl = findExcludedForPatterns(ind.patterns);
      gaps.push({
        requestedTopic: `${ind.label} industry content`,
        reason:
          excl.length > 0
            ? `No Approved/Verified slides found for "${ind.label}" (${excl.length} matching document${excl.length === 1 ? ' is' : 's are'} currently ${excl[0].exclusionReason} and excluded).`
            : `No existing Approved/Verified content found for "${ind.label}".`,
        excludedMatches: excl.length > 0 ? excl : undefined,
      });
    }
  }

  // 3. Check explicitly requested sections (e.g., Pricing, Case Studies, Timeline)
  for (const sec of analysis.requestedSections) {
    const hasMatch = matchedCandidates.some((c) => {
      if (sec.slideType && c.slideType === sec.slideType) return true;
      const h = `${c.title} ${c.excerpt} ${c.documentTitle}`;
      return sec.patterns.some((p) => p.test(h));
    });
    if (!hasMatch) {
      const excl = findExcludedForPatterns(sec.patterns);
      gaps.push({
        requestedTopic: sec.label,
        reason:
          excl.length > 0
            ? `No Approved/Verified section found for "${sec.label}" (${excl.length} matching document${excl.length === 1 ? ' is' : 's are'} currently ${excl[0].exclusionReason} and excluded).`
            : `No existing Approved/Verified content found for "${sec.label}".`,
        excludedMatches: excl.length > 0 ? excl : undefined,
      });
    }
  }

  // 4. Check specific uncatalogued terms / product names (e.g., "Product X", "Snowflake")
  for (const term of analysis.unknownSpecificTerms) {
    const termLower = term.toLowerCase();
    const hasMatch = candidateHay.includes(termLower);
    if (!hasMatch) {
      const escaped = termLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const excl = findExcludedForPatterns([new RegExp(escaped, 'i')]);
      gaps.push({
        requestedTopic: term,
        reason:
          excl.length > 0
            ? `No Approved/Verified content found for "${term}" (${excl.length} matching document${excl.length === 1 ? ' is' : 's are'} currently ${excl[0].exclusionReason} and excluded).`
            : `No existing Approved/Verified content found for "${term}".`,
        excludedMatches: excl.length > 0 ? excl : undefined,
      });
    }
  }

  // 5. Check requested slide count shortfall
  if (analysis.targetSlideRange && matchedCandidates.length < analysis.targetSlideRange.min) {
    const rangeLabel =
      analysis.targetSlideRange.min === analysis.targetSlideRange.max
        ? `${analysis.targetSlideRange.min} slides`
        : `${analysis.targetSlideRange.min}-${analysis.targetSlideRange.max} slides`;
    gaps.push({
      requestedTopic: `Requested deck length (${rangeLabel})`,
      reason: `You requested ${rangeLabel}, but only ${matchedCandidates.length} Approved/Verified matching slide${matchedCandidates.length === 1 ? '' : 's'} exist in the knowledge base. Assemble a partial deck from verified sources instead of fabricating filler slides.`,
    });
  }

  // 6. If zero candidates at all and no specific gaps were added yet, emit a top-level gap
  if (matchedCandidates.length === 0 && gaps.length === 0) {
    gaps.push({
      requestedTopic: analysis.rawRequest || 'Requested topic',
      reason:
        'No existing Approved or Verified slides or document sections matched your request in the governed knowledge base.',
    });
  }

  return gaps;
}

/**
 * Extracts verbatim sections from a non-PPTX governed document (`.docx`, `.pdf`, `.md`, etc.)
 * without modifying or rewriting a single word of source content.
 */
export function extractVerbatimDocumentSections(
  doc: DeckGovernanceDocInput,
  governanceLabel: 'Verified' | 'Approved',
): DeckCandidateSlide[] {
  const sections = splitDocumentSections(doc.content || doc.summary || '', doc.title);
  const lastDate = String(
    doc.verifiedAt || doc.lastPublishedAt || doc.updatedAt || new Date().toISOString(),
  );

  return sections
    .filter((sec) => sec.body.trim().length > 0)
    .map((sec, idx) => {
      const verbatimLines = sec.body
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const excerpt = verbatimLines.join(' ').slice(0, 260);
      const slideType = classifySlideType(sec.heading, sec.body, idx + 1, doc);

      return {
        candidateId: `doc-${doc.id}-sec-${idx + 1}`,
        documentId: doc.id,
        documentTitle: doc.title,
        fileName: doc.fileName,
        sourceKind: 'doc_section' as const,
        sourceIndex: idx + 1,
        totalSourceItems: sections.length,
        title: sec.heading,
        verbatimLines,
        excerpt,
        slideType,
        version: doc.currentVersion,
        status: doc.status,
        verificationStatus: doc.verificationStatus || (governanceLabel === 'Verified' ? 'verified' : 'approved'),
        governanceLabel,
        lastVerifiedOrUpdatedAt: lastDate,
        department: doc.department || '',
        serviceLine: doc.serviceLine || '',
        industry: doc.industry || '',
        relevanceScore: 0,
        matchedTerms: [],
      };
    });
}

/**
 * Classifies a governed source document's role in the multi-deck presentation repository.
 */
export function classifyDeckRole(
  cand: Pick<DeckCandidateSlide, 'documentTitle' | 'fileName' | 'sourceKind'>,
): { role: DeckSourceContribution['deckRole']; label: string } {
  if (cand.sourceKind !== 'pptx_slide') {
    return { role: 'document', label: 'Verified Document' };
  }
  const hay = `${cand.documentTitle} ${cand.fileName}`.toLowerCase();
  if (/success\s+stories.*by\s+industry|case\s+studies.*by\s+industry/.test(hay)) {
    return { role: 'case_studies_industry', label: 'Case Studies by Industry Deck' };
  }
  if (/success\s+stories.*by\s+offering|case\s+studies.*by\s+offering/.test(hay)) {
    return { role: 'case_studies_offering', label: 'Case Studies by Offering Deck' };
  }
  if (
    /enterprise\s+introduction|master\s+company\s+pitch|company\s+pitch\s+deck|general\s+pitch|company\s+overview/.test(
      hay,
    )
  ) {
    return { role: 'general_pitch', label: 'General Pitch Deck' };
  }
  return { role: 'solution_deck', label: 'Solution / Specialty Deck' };
}

function isIndexOrTocSlide(cand: Pick<DeckCandidateSlide, 'title' | 'excerpt' | 'slideType'>): boolean {
  const hay = `${cand.title} ${cand.excerpt}`.toLowerCase();
  return (
    /\bselect\s+a\s+customer\s+to\s+open\b|\btable\s+of\s+contents\b|\bstories\s+by\s+industry\b|\bstories\s+by\s+offering\b|\bsuccess\s+stories\s*·\s*index\b/.test(
      hay,
    ) || (cand.slideType === 'agenda' && /\bindex\b/.test(cand.title.toLowerCase()))
  );
}

function isNumberedDividerSlide(cand: Pick<DeckCandidateSlide, 'title'>): boolean {
  return /^\d{1,2}$/.test(cand.title.trim());
}

/**
 * Extracts a normalized customer-story signature so identical case studies appearing in both
 * "Success Stories by Industry" and "Success Stories by Offering" are never duplicated.
 */
export function extractStorySignature(
  cand: Pick<DeckCandidateSlide, 'title' | 'excerpt' | 'verbatimLines' | 'slideType'>,
): string | null {
  if (cand.slideType !== 'case_study') return null;
  // In 1CloudHub story decks, the first non-header verbatim line or the start of excerpt is the story headline
  const rawHeadline =
    cand.verbatimLines.find(
      (line) =>
        line.length >= 16 &&
        !/^success\s+stories\b/i.test(line) &&
        !/^client\s+profile$/i.test(line) &&
        !/^\d+$/.test(line),
    ) ||
    cand.excerpt.split('·')[0] ||
    cand.title;

  const normalized = rawHeadline
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return normalized.length >= 10 ? normalized : null;
}

/**
 * Intelligently composes a cohesive multi-deck pitch blueprint across the entire Approved/Verified
 * presentation repository with ZERO AI copy generation and ZERO cosmetic edits:
 *
 * 1. Pulls company intro, context, value proposition, capabilities, engagement models, and next steps
 *    from the primary verified General / Enterprise Pitch Deck.
 * 2. Pulls matching solution / topic slides from verified Solution & Specialty decks.
 * 3. Pulls matching industry or offering case studies from Case Studies by Industry / Offering decks
 *    (deduplicating overlapping customer stories across decks).
 * 4. Arranges all combined slides into a logical customer-ready narrative flow:
 *    Title -> Context -> Value Prop & Capabilities -> Solution -> Industry/Customer Case Studies -> Engagement / Commercials -> Next Steps.
 */
export function composeMultiDeckPitchPlan(
  allApprovedCandidates: DeckCandidateSlide[],
  analysis: DeckRequestAnalysis,
): {
  candidates: DeckCandidateSlide[];
  recommendedIds: string[];
  sourceBreakdown: DeckSourceContribution[];
} {
  // 1. Score every candidate against the user's explicit request
  const scoredAll: DeckCandidateSlide[] = allApprovedCandidates.map((cand) => {
    const { score, matchedTerms } = scoreCandidateRelevance(cand, analysis);
    return {
      ...cand,
      relevanceScore: score,
      matchedTerms,
      recommendedForDeck: false,
      selectionReason: undefined,
    };
  });

  // 2. Identify the primary General / Enterprise Pitch Deck (prefer richest native PPTX with >= 5 slides)
  const generalPitchGroups = new Map<number, DeckCandidateSlide[]>();
  for (const c of scoredAll) {
    if (classifyDeckRole(c).role === 'general_pitch') {
      const list = generalPitchGroups.get(c.documentId) ?? [];
      list.push(c);
      generalPitchGroups.set(c.documentId, list);
    }
  }
  const rankedGeneralDecks = Array.from(generalPitchGroups.entries()).sort(([, a], [, b]) => {
    const aIntro = /enterprise\s+introduction/i.test(a[0].fileName) ? 1 : 0;
    const bIntro = /enterprise\s+introduction/i.test(b[0].fileName) ? 1 : 0;
    if (aIntro !== bIntro) return bIntro - aIntro;
    const aScore = a.length >= 8 ? 2 : a.length >= 5 ? 1 : 0;
    const bScore = b.length >= 8 ? 2 : b.length >= 5 ? 1 : 0;
    if (aScore !== bScore) return bScore - aScore;
    return b.length - a.length;
  });
  const primaryGeneralDeckSlides = rankedGeneralDecks[0]?.[1] ?? [];

  // Determine whether the user is building a multi-part pitch/overview deck (default true unless strictly asking for case studies only)
  const wantsOnlyCaseStudies =
    /\bonly\s+(case\s+studies|customer\s+stories|success\s+stories)\b/i.test(analysis.rawRequest);
  const shouldIncludeCompanyFoundation =
    !wantsOnlyCaseStudies && primaryGeneralDeckSlides.length > 0;

  // 3. Pick foundational company slides from the General Pitch Deck (Opening, Context, Value Prop, Capabilities, Engagement, Next Steps)
  const introBlock: DeckCandidateSlide[] = [];
  const closingBlock: DeckCandidateSlide[] = [];

  if (shouldIncludeCompanyFoundation) {
    const sortedGeneral = [...primaryGeneralDeckSlides].sort(
      (a, b) => a.sourceIndex - b.sourceIndex,
    );
    for (const slide of sortedGeneral) {
      if (isIndexOrTocSlide(slide) || isNumberedDividerSlide(slide)) continue;
      const titleLower = slide.title.toLowerCase();
      const hay = `${slide.title} ${slide.excerpt}`.toLowerCase();

      if (slide.sourceIndex === 1 || slide.slideType === 'title') {
        introBlock.push({
          ...slide,
          relevanceScore: Math.max(slide.relevanceScore, 72),
          recommendedForDeck: true,
          selectionReason: 'Company introduction · General Pitch Deck',
        });
      } else if (
        slide.slideType === 'next_steps' ||
        /\bnext\s+steps?\b|\bwhere\s+to\s+begin\b|\bspark\s+workshop\b/i.test(titleLower)
      ) {
        closingBlock.push({
          ...slide,
          relevanceScore: Math.max(slide.relevanceScore, 64),
          recommendedForDeck: true,
          selectionReason: 'Closing & next steps · General Pitch Deck',
        });
      } else if (
        /\bengagement\s+models?\b|\bhow\s+we\s+engage\b/i.test(hay) &&
        !/^0\d$/.test(slide.title.trim())
      ) {
        closingBlock.unshift({
          ...slide,
          relevanceScore: Math.max(slide.relevanceScore, 62),
          recommendedForDeck: true,
          selectionReason: 'Engagement models · General Pitch Deck',
        });
      } else if (
        slide.slideType === 'context' ||
        /\bleadership\s+priorit|\bour\s+difference\b|\bour\s+footprint\b|\bwhy\s+1cloudhub\b|\bcore\s+positioning\b|\bai\s+advantage\b|\bplatforms\s+and\s+partnerships\b|\bcore\s+offerings?\b/i.test(
          hay,
        )
      ) {
        const label = /\bour\s+difference\b|\bwhy\s+1cloudhub\b|\bour\s+footprint\b|\bcore\s+positioning\b/i.test(
          hay,
        )
          ? 'Value proposition & footprint · General Pitch Deck'
          : /\bleadership\s+priorit|\bproblem\b|\bchallenge\b/i.test(hay)
            ? 'Executive context · General Pitch Deck'
            : 'Capabilities & partnerships · General Pitch Deck';
        introBlock.push({
          ...slide,
          relevanceScore: Math.max(slide.relevanceScore, 66),
          recommendedForDeck: true,
          selectionReason: label,
        });
      }
    }
  }

  // 4. Identify Industry / Offering Case Studies across the entire repository
  // Prioritize "Case Studies by Industry" when an industry is requested; "by Offering" when topic/offering is requested
  const hasRequestedIndustry = analysis.requestedIndustries.length > 0;
  const hasRequestedTopic = analysis.requestedTopics.length > 0;
  const requestedIndustryLabel = analysis.requestedIndustries[0]?.label;
  const requestedTopicLabel = analysis.requestedTopics[0]?.label;

  const matchesRequestedIndustry = (cand: DeckCandidateSlide): boolean => {
    if (!hasRequestedIndustry) return false;
    // For numbered section dividers (e.g. "01 | Financial services", "02 | Healthcare"),
    // match ONLY the section's own title/subtitle (first 3 lines) so bottom nav strips never false-match!
    if (isNumberedDividerSlide(cand)) {
      const dividerHead = `${cand.title} ${cand.verbatimLines.slice(0, 3).join(' ')}`.toLowerCase();
      return analysis.requestedIndustries.some((ind) => ind.patterns.some((p) => p.test(dividerHead)));
    }
    // For "Success stories · <Category>" slides, match against the slide category title + first 2 headline lines
    if (/^success\s+stories\s*·/i.test(cand.title)) {
      const storyHead = `${cand.title} ${cand.verbatimLines.slice(0, 3).join(' ')}`.toLowerCase();
      return analysis.requestedIndustries.some((ind) => ind.patterns.some((p) => p.test(storyHead)));
    }
    const hay = `${cand.title} ${cand.excerpt} ${cand.verbatimLines.join(' ')} ${cand.industry}`.toLowerCase();
    return analysis.requestedIndustries.some((ind) => ind.patterns.some((p) => p.test(hay)));
  };

  const matchesRequestedTopic = (cand: DeckCandidateSlide): boolean => {
    if (!hasRequestedTopic) return false;
    if (isNumberedDividerSlide(cand)) {
      const dividerHead = `${cand.title} ${cand.verbatimLines.slice(0, 3).join(' ')}`.toLowerCase();
      return analysis.requestedTopics.some((t) => t.patterns.some((p) => p.test(dividerHead)));
    }
    const hay = `${cand.title} ${cand.excerpt} ${cand.verbatimLines.join(' ')} ${cand.serviceLine}`.toLowerCase();
    return analysis.requestedTopics.some((t) => t.patterns.some((p) => p.test(hay)));
  };

  const preferredCaseDeckRole: DeckSourceContribution['deckRole'] = hasRequestedIndustry
    ? 'case_studies_industry'
    : 'case_studies_offering';

  // Pull matching case study slides & matching industry/offering section divider from Case Studies decks
  const rawCaseStudyMatches: DeckCandidateSlide[] = [];
  for (const c of scoredAll) {
    if (isIndexOrTocSlide(c)) continue;
    const { role } = classifyDeckRole(c);
    const isCaseStudyDeck = role === 'case_studies_industry' || role === 'case_studies_offering';
    const isCaseSlide = c.slideType === 'case_study' || isCaseStudyDeck;
    if (!isCaseSlide) continue;
    // Skip cover slide (#1) of Case Studies compilation decks so we don't duplicate the main pitch title
    if (isCaseStudyDeck && c.sourceIndex === 1) continue;

    const indMatch = matchesRequestedIndustry(c);
    const topicMatch = matchesRequestedTopic(c);

    // For Case Studies decks, require an actual slide-level match to the requested industry/topic/keywords
    const slideText = `${c.title} ${c.excerpt} ${c.verbatimLines.join(' ')}`.toLowerCase();
    const keywordMatch =
      !hasRequestedIndustry &&
      !hasRequestedTopic &&
      analysis.keywords.some((kw) => kw.length >= 3 && slideText.includes(kw));

    // If an industry was requested, strictly filter Case Study deck slides to that industry!
    if (hasRequestedIndustry && !indMatch) continue;
    if (!hasRequestedIndustry && hasRequestedTopic && !topicMatch) continue;
    if (!hasRequestedIndustry && !hasRequestedTopic && !keywordMatch && c.relevanceScore === 0) continue;

    // Bonus for preferred deck (e.g., "by Industry" when Healthcare is requested) and native PPTX
    let boostedScore = Math.max(c.relevanceScore, 40);
    if (indMatch) boostedScore += 36;
    if (topicMatch) boostedScore += 24;
    if (role === preferredCaseDeckRole) boostedScore += 22;
    if (c.sourceKind === 'pptx_slide') boostedScore += 14;
    // Slight preference for actual customer stories over numbered dividers, while keeping matching divider right before stories
    const isSectionIntro = isNumberedDividerSlide(c) && (indMatch || topicMatch);
    if (isSectionIntro && role !== preferredCaseDeckRole) continue;
    if (isSectionIntro) boostedScore += 18;

    rawCaseStudyMatches.push({
      ...c,
      relevanceScore: boostedScore,
      selectionReason: isSectionIntro
        ? `${requestedIndustryLabel || requestedTopicLabel || 'Case Studies'} section intro · ${classifyDeckRole(c).label}`
        : `${requestedIndustryLabel || requestedTopicLabel || 'Customer'} case study · ${classifyDeckRole(c).label}`,
    });
  }

  // Sort case studies: preferred deck first, section divider before stories, then source order / score
  rawCaseStudyMatches.sort((a, b) => {
    const aRole = classifyDeckRole(a).role;
    const bRole = classifyDeckRole(b).role;
    const aPref = aRole === preferredCaseDeckRole ? 1 : 0;
    const bPref = bRole === preferredCaseDeckRole ? 1 : 0;
    if (aPref !== bPref) return bPref - aPref;
    if (a.sourceKind !== b.sourceKind) return a.sourceKind === 'pptx_slide' ? -1 : 1;
    if (a.documentId === b.documentId) return a.sourceIndex - b.sourceIndex;
    return b.relevanceScore - a.relevanceScore;
  });

  // Deduplicate identical customer stories across Industry vs Offering decks
  const seenStorySignatures = new Set<string>();
  const dedupedCaseStudies: DeckCandidateSlide[] = [];
  for (const cs of rawCaseStudyMatches) {
    const sig = extractStorySignature(cs);
    if (sig && seenStorySignatures.has(sig)) continue;
    if (sig) seenStorySignatures.add(sig);
    dedupedCaseStudies.push(cs);
  }

  // Prioritize native PPTX case studies when available; supplement with verified PDF/DOCX case studies if needed
  const pptxCaseStudies = dedupedCaseStudies.filter((c) => c.sourceKind === 'pptx_slide');
  const docCaseStudies = dedupedCaseStudies.filter((c) => c.sourceKind === 'doc_section');
  const selectedCaseStudies = (
    pptxCaseStudies.length >= 2
      ? pptxCaseStudies.slice(0, 6)
      : [...pptxCaseStudies, ...docCaseStudies].slice(0, 6)
  ).map((c) => ({ ...c, recommendedForDeck: true }));

  // 5. Pull matching Solution / Specialty Deck slides (for requested technical topics or specific industry pitch decks)
  const usedIds = new Set<string>([
    ...introBlock.map((c) => c.candidateId),
    ...closingBlock.map((c) => c.candidateId),
    ...selectedCaseStudies.map((c) => c.candidateId),
  ]);

  const hasCoverSlide = introBlock.some((c) => c.slideType === 'title');
  const solutionCandidates = scoredAll
    .filter((c) => {
      if (usedIds.has(c.candidateId)) return false;
      if (isIndexOrTocSlide(c) || isNumberedDividerSlide(c)) return false;
      if (c.slideType === 'case_study') return false;
      if (hasCoverSlide && c.slideType === 'title') return false;
      const { role } = classifyDeckRole(c);
      if (role === 'general_pitch' || role === 'case_studies_industry' || role === 'case_studies_offering') {
        return false;
      }
      if (c.relevanceScore <= 0) return false;
      if (hasRequestedIndustry && !hasRequestedTopic) {
        // When strictly focused on an industry (e.g. Healthcare), only include native PPTX specialty slides matching that industry
        return c.sourceKind === 'pptx_slide' && matchesRequestedIndustry(c);
      }
      return true;
    })
    .sort((a, b) => {
      if (a.sourceKind !== b.sourceKind) return a.sourceKind === 'pptx_slide' ? -1 : 1;
      return b.relevanceScore - a.relevanceScore || a.sourceIndex - b.sourceIndex;
    });

  const maxSolutionSlides = hasRequestedTopic ? 4 : 2;
  const selectedSolutionSlides = solutionCandidates.slice(0, maxSolutionSlides).map((c) => ({
    ...c,
    recommendedForDeck: true,
    selectionReason: `${requestedTopicLabel || requestedIndustryLabel || 'Solution'} slide · ${classifyDeckRole(c).label}`,
  }));

  // 6. Assemble the logical multi-deck pitch blueprint:
  // Opening & Company Value Prop -> Solution Slides -> Industry/Customer Case Studies -> Engagement Models & Next Steps
  let recommendedBlueprint: DeckCandidateSlide[] = [
    ...introBlock,
    ...selectedSolutionSlides,
    ...selectedCaseStudies,
    ...closingBlock,
  ];

  // Respect explicit target slide count range (e.g. "10-12 slides") while preserving opening, solutions, case studies & closing
  const targetMax = analysis.targetSlideRange?.max ?? 14;
  if (recommendedBlueprint.length > targetMax) {
    const hasBothMiddle = selectedSolutionSlides.length > 0 && selectedCaseStudies.length > 0;
    const maxIntroKeep = hasBothMiddle && targetMax <= 12 ? 4 : 6;
    const keepStart = introBlock.slice(0, Math.min(maxIntroKeep, introBlock.length));
    const keepEnd = closingBlock.slice(-Math.min(2, closingBlock.length));
    const remainingBudget = Math.max(1, targetMax - keepStart.length - keepEnd.length);
    let middlePool: DeckCandidateSlide[];
    if (hasBothMiddle && remainingBudget >= 2) {
      const caseBudget = Math.min(
        selectedCaseStudies.length,
        Math.max(2, Math.ceil(remainingBudget * 0.6))
      );
      const solBudget = Math.min(
        selectedSolutionSlides.length,
        Math.max(1, remainingBudget - caseBudget)
      );
      const leftover = remainingBudget - solBudget - caseBudget;
      const finalCaseCount = Math.min(selectedCaseStudies.length, caseBudget + Math.max(0, leftover));
      middlePool = [
        ...selectedSolutionSlides.slice(0, solBudget),
        ...selectedCaseStudies.slice(0, finalCaseCount),
      ];
    } else {
      middlePool = [...selectedSolutionSlides, ...selectedCaseStudies].slice(0, remainingBudget);
    }
    recommendedBlueprint = [...keepStart, ...middlePool, ...keepEnd];
  }

  const recommendedIdSet = new Set(recommendedBlueprint.map((c) => c.candidateId));
  const recommendedById = new Map(recommendedBlueprint.map((c) => [c.candidateId, c]));

  // 7. Build complete candidate list for review: recommended blueprint first (in exact pitch flow order),
  // followed by additional relevant slides from across the repository so users can freely customize.
  const additionalCandidates = scoredAll
    .filter((c) => {
      if (recommendedIdSet.has(c.candidateId)) return false;
      if (isIndexOrTocSlide(c)) return false;
      // Include additional matched slides or remaining slides from contributing decks
      if (c.relevanceScore > 0) return true;
      return false;
    })
    .sort((a, b) => {
      if (a.sourceKind !== b.sourceKind) return a.sourceKind === 'pptx_slide' ? -1 : 1;
      return b.relevanceScore - a.relevanceScore || a.sourceIndex - b.sourceIndex;
    })
    .slice(0, 32)
    .map((c) => ({
      ...c,
      recommendedForDeck: false,
      selectionReason:
        c.selectionReason ||
        `Additional match · ${classifyDeckRole(c).label}`,
    }));

  const finalCandidates: DeckCandidateSlide[] = [
    ...recommendedBlueprint.map((c) => recommendedById.get(c.candidateId) ?? c),
    ...additionalCandidates,
  ];

  // 8. Build sourceBreakdown showing every source presentation contributing slides to this consolidated deck
  const breakdownMap = new Map<number, DeckSourceContribution>();
  for (const cand of finalCandidates) {
    const { role, label } = classifyDeckRole(cand);
    const existing = breakdownMap.get(cand.documentId);
    if (existing) {
      existing.totalMatchedCount += 1;
      if (cand.recommendedForDeck) existing.recommendedCount += 1;
    } else {
      breakdownMap.set(cand.documentId, {
        documentId: cand.documentId,
        documentTitle: cand.documentTitle,
        fileName: cand.fileName,
        sourceKind: cand.sourceKind,
        deckRole: role,
        deckRoleLabel: label,
        recommendedCount: cand.recommendedForDeck ? 1 : 0,
        totalMatchedCount: 1,
      });
    }
  }

  const sourceBreakdown = Array.from(breakdownMap.values())
    .filter((s) => s.recommendedCount > 0)
    .sort((a, b) => b.recommendedCount - a.recommendedCount);

  return {
    candidates: finalCandidates,
    recommendedIds: recommendedBlueprint.map((c) => c.candidateId),
    sourceBreakdown,
  };
}

export interface SourceDeckColumnGroup<T extends DeckCandidateSlide = DeckCandidateSlide> {
  documentId: number;
  documentTitle: string;
  fileName: string;
  sourceKind: 'pptx_slide' | 'doc_section';
  deckRole: DeckSourceContribution['deckRole'];
  deckRoleLabel: string;
  selectedCount: number;
  recommendedCount: number;
  slides: T[];
}

/**
 * Groups candidate slides by their source presentation for visual side-by-side review.
 * Orders columns so presentations with the most currently-selected slides appear first
 * (with General Pitch Deck prioritized on ties), and orders slides within each column
 * in their original slide/section sequence.
 */
export function groupCandidatesBySourceDeck<T extends DeckCandidateSlide>(
  candidates: T[],
  selectedIdSet: ReadonlySet<string>,
): SourceDeckColumnGroup<T>[] {
  const byDoc = new Map<number, SourceDeckColumnGroup<T>>();

  for (const cand of candidates) {
    const isSelected = selectedIdSet.has(cand.candidateId);
    const existing = byDoc.get(cand.documentId);
    if (existing) {
      existing.slides.push(cand);
      if (isSelected) existing.selectedCount += 1;
      if (cand.recommendedForDeck) existing.recommendedCount += 1;
    } else {
      const { role, label } = classifyDeckRole(cand);
      byDoc.set(cand.documentId, {
        documentId: cand.documentId,
        documentTitle: cand.documentTitle,
        fileName: cand.fileName,
        sourceKind: cand.sourceKind,
        deckRole: role,
        deckRoleLabel: label,
        selectedCount: isSelected ? 1 : 0,
        recommendedCount: cand.recommendedForDeck ? 1 : 0,
        slides: [cand],
      });
    }
  }

  const ROLE_PRIORITY: Record<DeckSourceContribution['deckRole'], number> = {
    general_pitch: 0,
    case_studies_industry: 1,
    solution_deck: 2,
    case_studies_offering: 3,
    document: 4,
  };

  return Array.from(byDoc.values())
    .map((group) => ({
      ...group,
      slides: [...group.slides].sort((a, b) => a.sourceIndex - b.sourceIndex),
    }))
    .sort((a, b) => {
      if (b.selectedCount !== a.selectedCount) return b.selectedCount - a.selectedCount;
      if (b.recommendedCount !== a.recommendedCount) return b.recommendedCount - a.recommendedCount;
      if (ROLE_PRIORITY[a.deckRole] !== ROLE_PRIORITY[b.deckRole]) {
        return ROLE_PRIORITY[a.deckRole] - ROLE_PRIORITY[b.deckRole];
      }
      return b.slides.length - a.slides.length || a.documentId - b.documentId;
    });
}

export interface DeckTopicChip {
  id: string;
  label: string;
  patterns: RegExp[];
}

export const DECK_TOPIC_CHIPS: DeckTopicChip[] = [
  {
    id: 'company_intro',
    label: 'Company Intro',
    patterns: [/\bcompany\b|\bintroduction\b|\bmaster\s+.*pitch\b|\babout\s+1cloudhub\b|\bfootprint\b|\bwho\s+we\s+are\b/i],
  },
  {
    id: 'case_studies',
    label: 'Case Studies',
    patterns: [/\bcase\s+stud|\bsuccess\s+stor|\bcustomer\s+stor|\bclient\s+profile|\bverified\s+outcomes\b/i],
  },
  {
    id: 'cloud_migration',
    label: 'Cloud Migration',
    patterns: [/\bcloud\s+migration\b|\bmigration\b|\blanding\s+zone\b|\baws\b|\bmap\b|\b6r\b/i],
  },
  {
    id: 'app_modernization',
    label: 'App Modernization',
    patterns: [/\bmoderni[sz]ation\b|\bcontainer/i, /\bkubernetes\b|\bserverless\b|\bmicroservices\b/i],
  },
  {
    id: 'erp_crm',
    label: 'ERP & CRM Transformation',
    patterns: [/\berp\b|\bcrm\b|\bsap\b|\bs\/4hana\b|\brise\s+with\s+sap\b|\bsalesforce\b/i],
  },
  {
    id: 'data_analytics',
    label: 'Data & Analytics',
    patterns: [/\bdata\s+lake\b|\banalytics\b|\bdatabricks\b|\bsnowflake\b|\bdata\s+platform\b|\bbi\b|\bwarehouse\b/i],
  },
  {
    id: 'ai_genai',
    label: 'AI & GenAI',
    patterns: [/\bgen\s*ai\b|\bbedrock\b|\bagentic\b|\brag\b|\bllm\b|\bai\s*&\s*genai\b|\bartificial\s+intelligence\b/i],
  },
  {
    id: 'managed_finops',
    label: 'Managed Services & FinOps',
    patterns: [/\bfinops\b|\bcloud\s+ops\b|\bmanaged\s+services\b|\bcost\s+optimi[sz]ation\b|\bsre\b|\btco\b/i],
  },
  {
    id: 'healthcare',
    label: 'Healthcare',
    patterns: [/\bhealthcare\b|\bhealth\b|\bhospital\b|\bpharma\b|\blife\s*sciences\b|\bmedical\b|\bclinical\b/i],
  },
  {
    id: 'bfsi',
    label: 'BFSI',
    patterns: [/\bbfsi\b|\bbanking\b|\bfinancial\s+services\b|\binsurance\b|\bfintech\b|\bcapital\s+markets\b/i],
  },
];

export function matchesDeckTopicChip(
  candidate: Pick<
    DeckCandidateSlide,
    'title' | 'excerpt' | 'documentTitle' | 'fileName' | 'industry' | 'serviceLine' | 'department' | 'slideType'
  >,
  topicId: string,
): boolean {
  if (!topicId || topicId === 'all') return true;
  if (topicId === 'case_studies' && candidate.slideType === 'case_study') return true;
  if (topicId === 'company_intro' && (candidate.slideType === 'title' || candidate.slideType === 'context')) {
    const titleHay = `${candidate.documentTitle} ${candidate.fileName} ${candidate.title}`.toLowerCase();
    if (/intro|pitch|overview|1cloudhub|footprint|master/i.test(titleHay)) return true;
  }
  const chip = DECK_TOPIC_CHIPS.find((c) => c.id === topicId);
  if (!chip) return true;
  const hay = `${candidate.title} ${candidate.excerpt} ${candidate.documentTitle} ${candidate.fileName} ${candidate.industry} ${candidate.serviceLine} ${candidate.department}`;
  return chip.patterns.some((rx) => rx.test(hay));
}

export function reorderSlideList<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}


