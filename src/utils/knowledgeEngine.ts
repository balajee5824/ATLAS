export interface AccessSubject {
  uid: string;
  role: string;
  department: string;
}

export interface SearchableDocument {
  id: number;
  title: string;
  fileName?: string;
  mimeType?: string;
  summary: string;
  content: string;
  sourceApp: string;
  categoryId?: number | null;
  subcategory?: string;
  serviceLine?: string;
  dealStage?: string;
  country: string;
  industry: string;
  department: string;
  docType: string;
  ownerUid: string;
  ownerName: string;
  ownerTeam?: string;
  reviewerName?: string | null;
  approverName?: string | null;
  status: string;
  verificationStatus?: string | null;
  accessLevel: string;
  allowedDepartments: string[];
  tags: string[];
  embedding?: number[] | null;
  assetKey?: string;
  isLocalized?: boolean;
  isAuthorizedLocalization?: boolean;
  nextReviewDate?: string | null;
  isOutdated?: boolean;
  createdAt?: string | Date;
  updatedAt: string | Date;
}

export interface SearchFilters {
  sourceApp?: string;
  categoryId?: string;
  subcategory?: string;
  serviceLine?: string;
  dealStage?: string;
  country?: string;
  industry?: string;
  department?: string;
  docType?: string;
  fileFormat?: string; // 'all' | 'pptx' | 'docx' | 'xlsx' | 'pdf'
  ownerName?: string;
  status?: string;
  staleness?: 'all' | 'overdue' | 'due_soon' | 'needs_review';
  dateFrom?: string;
  dateTo?: string;
  dateRangeType?: 'updated' | 'created';
}

/**
 * Strictly gates unverified, deprecated, draft, in-review, rejected, and archived files
 * from non-Admin views. Only Admin users can inspect unverified or pending documents.
 */
export function isDocumentVerifiedForNonAdmin(
  doc: Partial<Pick<SearchableDocument, 'status' | 'verificationStatus'>>,
): boolean {
  const status = typeof doc.status === 'string' ? doc.status.trim().toLowerCase() : '';
  const verificationStatus =
    typeof doc.verificationStatus === 'string' ? doc.verificationStatus.trim().toLowerCase() : '';

  if (verificationStatus && verificationStatus !== 'verified') {
    return false;
  }
  if (status && status !== 'published' && status !== 'approved') {
    return false;
  }
  return true;
}

export function canUserAccessDocument(
  user: AccessSubject,
  doc: Pick<SearchableDocument, 'accessLevel' | 'allowedDepartments' | 'department' | 'ownerUid'> &
    Partial<Pick<SearchableDocument, 'status' | 'verificationStatus'>>,
): boolean {
  if (user.role === 'admin') return true;
  const verificationStatus =
    typeof doc.verificationStatus === 'string' ? doc.verificationStatus.trim().toLowerCase() : '';
  if (doc.ownerUid && doc.ownerUid === user.uid && verificationStatus !== 'deprecated') {
    return true;
  }
  if (!isDocumentVerifiedForNonAdmin(doc)) return false;
  if (doc.accessLevel === 'private') return false;
  if (doc.accessLevel === 'public') return true;
  if (doc.accessLevel === 'department' || doc.accessLevel === 'restricted') {
    const explicitTeams = (doc.allowedDepartments ?? []).map((d) => d.trim()).filter(Boolean);
    const allowed = new Set(
      (explicitTeams.length > 0 ? explicitTeams : [doc.department]).map((d) => d.toLowerCase()),
    );
    return allowed.has(user.department.toLowerCase());
  }
  return false;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

const TOKEN_STEM_IRREGULAR: Record<string, string> = {
  studies: 'study',
  stories: 'story',
  policies: 'policy',
  summaries: 'summary',
  companies: 'company',
  industries: 'industry',
  countries: 'country',
  strategies: 'strategy',
  categories: 'category',
  technologies: 'technology',
  entries: 'entry',
};

export function stemToken(token: string): string {
  const t = token.trim().toLowerCase();
  if (TOKEN_STEM_IRREGULAR[t]) return TOKEN_STEM_IRREGULAR[t];
  if (t.length > 4 && t.endsWith('ies')) return `${t.slice(0, -3)}y`;
  if (t.length > 4 && (t.endsWith('ses') || t.endsWith('ches') || t.endsWith('shes'))) {
    return t.slice(0, -2);
  }
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

const DOMAIN_SYNONYM_MAP: Record<string, string[]> = {
  financial: ['financial', 'finance', 'bank', 'banking', 'fintech', 'insurance', 'insurtech', 'payment', 'payments', 'nbfc', 'loan', 'credit', 'bfsi'],
  finance: ['finance', 'financial', 'bank', 'banking', 'fintech', 'insurance', 'insurtech', 'payment', 'payments', 'nbfc', 'loan', 'credit', 'bfsi'],
  bfsi: ['bfsi', 'banking', 'bank', 'financial', 'finance', 'fintech', 'insurance', 'insurtech', 'nbfc'],
  fintech: ['fintech', 'financial', 'finance', 'bank', 'banking', 'payment', 'payments', 'credit', 'nbfc'],
  bank: ['bank', 'banking', 'financial', 'finance', 'fintech', 'payment', 'payments', 'nbfc', 'bfsi'],
  banking: ['banking', 'bank', 'financial', 'finance', 'fintech', 'payment', 'payments', 'nbfc', 'bfsi'],
  insurance: ['insurance', 'insurer', 'insurtech', 'policyholder', 'financial', 'bfsi'],
  insurer: ['insurer', 'insurance', 'insurtech', 'policyholder', 'financial', 'bfsi'],
  insurtech: ['insurtech', 'insurance', 'insurer', 'financial', 'bfsi'],
  study: ['study', 'studies', 'case study', 'case studies', 'case_study', 'success story', 'success stories', 'customer story'],
  story: ['story', 'stories', 'success story', 'success stories', 'case study', 'case studies', 'case_study', 'customer story'],
  healthcare: ['healthcare', 'hospital', 'clinical', 'pharma', 'health', 'life-science'],
  medical: ['medical', 'healthcare', 'hospital', 'clinical', 'pharma'],
  retail: ['retail', 'omnichannel', 'ecommerce', 'e-commerce', 'f&b', 'consumer', 'qsr'],
  logistics: ['logistics', 'transport', 'aviation', 'shipping', 'supply chain', 'fleet'],
  transport: ['transport', 'logistics', 'aviation', 'shipping', 'fleet'],
};

function getTokenSynonyms(token: string): string[] {
  const stemmed = stemToken(token);
  const direct = DOMAIN_SYNONYM_MAP[token] || DOMAIN_SYNONYM_MAP[stemmed] || [];
  const variants = new Set<string>([token, stemmed, ...direct]);
  return Array.from(variants).filter((v) => v.length >= 2);
}

const CASE_STUDY_QUERY_PATTERN =
  /\b(case\s*stud(?:y|ies)|success\s*stor(?:y|ies)|customer\s*stor(?:y|ies)|client\s*stor(?:y|ies))\b/i;

const FINANCIAL_DOMAIN_PATTERN =
  /\b(financ(?:e|ial)|bfsi|fintech|bank(?:ing|s)?|insur(?:ance|er|tech)|payment(?:s)?|nbfc|loan(?:s)?|credit)\b/i;

const PLACEHOLDER_TITLE_PATTERN = /(\[sample\]|\bplaceholder\b|\bawaiting real upload\b)/i;
const INTERNAL_OPS_META_PATTERN =
  /\b(management review|content governance|validation tracker|old website info|costing matrix|governance sop|prioritization costing)\b/i;

export function matchesQueryDomainScope(
  query: string,
  doc: Pick<SearchableDocument, 'title' | 'summary' | 'content' | 'tags' | 'industry'>,
): boolean {
  if (PLACEHOLDER_TITLE_PATTERN.test(doc.title)) return false;
  const asksForCaseStudies = CASE_STUDY_QUERY_PATTERN.test(query);
  if (asksForCaseStudies && INTERNAL_OPS_META_PATTERN.test(doc.title)) return false;
  const asksForFinancial = FINANCIAL_DOMAIN_PATTERN.test(query);
  if (asksForCaseStudies && asksForFinancial) {
    const hay = `${doc.title} ${doc.summary} ${doc.industry} ${(doc.tags ?? []).join(' ')} ${doc.content.slice(0, 1500)}`.toLowerCase();
    return FINANCIAL_DOMAIN_PATTERN.test(hay);
  }
  return true;
}

export function computeLexicalScore(
  query: string,
  doc: Pick<
    SearchableDocument,
    'title' | 'summary' | 'content' | 'tags' | 'department' | 'sourceApp' | 'subcategory' | 'serviceLine' | 'industry' | 'country' | 'dealStage'
  > &
    Partial<Pick<SearchableDocument, 'docType' | 'fileName' | 'status'>>,
): number {
  const meaningfulTokens = extractMeaningfulTokens(query);
  const qTokens = meaningfulTokens.length > 0 ? meaningfulTokens : tokenize(query);
  if (!qTokens.length) return 0;

  const titleLower = doc.title.toLowerCase();
  const summaryLower = doc.summary.toLowerCase();
  const contentLower = doc.content.toLowerCase();
  const docTypeLabel = (doc.docType ?? '').replace(/_/g, ' ');
  const metaLower = `${doc.docType ?? ''} ${docTypeLabel} ${doc.fileName ?? ''} ${doc.subcategory ?? ''} ${doc.serviceLine ?? ''} ${doc.industry} ${doc.country} ${doc.dealStage ?? ''}`.toLowerCase();
  const tagsLower = (doc.tags ?? []).join(' ').toLowerCase();
  const bodyHaystackLower = `${titleLower} ${docTypeLabel} ${tagsLower} ${summaryLower} ${contentLower}`;

  let score = 0;
  const fullQuery = query.trim().toLowerCase();
  if (fullQuery.length >= 3) {
    if (titleLower.includes(fullQuery)) score += 6;
    if (metaLower.includes(fullQuery)) score += 3.5;
    if (summaryLower.includes(fullQuery)) score += 3;
    if (contentLower.includes(fullQuery)) score += 2;
  }

  let matchedTokens = 0;
  for (const token of qTokens) {
    const stemmed = stemToken(token);
    let hit = false;
    const primaryMatch = (text: string) =>
      text.includes(token) || (stemmed !== token && text.includes(stemmed));

    if (primaryMatch(titleLower)) {
      score += 3.0;
      hit = true;
    }
    if (primaryMatch(metaLower)) {
      score += 2.4;
      hit = true;
    }
    if (primaryMatch(tagsLower)) {
      score += 2.2;
      hit = true;
    }
    if (primaryMatch(summaryLower)) {
      score += 1.6;
      hit = true;
    }
    if (primaryMatch(contentLower)) {
      score += 1.0;
      hit = true;
    }

    if (!hit) {
      const synonyms = getTokenSynonyms(token).filter((s) => s !== token && s !== stemmed);
      let synScore = 0;
      for (const syn of synonyms) {
        if (titleLower.includes(syn)) synScore = Math.max(synScore, 1.9);
        else if (tagsLower.includes(syn)) synScore = Math.max(synScore, 1.4);
        else if (summaryLower.includes(syn)) synScore = Math.max(synScore, 1.2);
        else if (contentLower.includes(syn)) synScore = Math.max(synScore, 0.9);
      }
      if (synScore > 0) {
        score += synScore;
        hit = true;
      }
    }

    if (hit) matchedTokens += 1;
  }

  const coverageRatio = matchedTokens / qTokens.length;
  let weighted = score * (0.4 + 0.6 * coverageRatio);

  const isPlaceholder = PLACEHOLDER_TITLE_PATTERN.test(doc.title);
  if (isPlaceholder) {
    weighted -= 8.0;
  }

  const asksForCaseStudies = CASE_STUDY_QUERY_PATTERN.test(query);
  if (asksForCaseStudies) {
    const isCaseStudyAsset =
      doc.docType === 'case_study' ||
      /\b(case\s*stud(?:y|ies)|success\s*stor(?:y|ies))\b/i.test(doc.title);
    const isInternalOpsMeta = INTERNAL_OPS_META_PATTERN.test(doc.title);
    if (isCaseStudyAsset && !isPlaceholder && !isInternalOpsMeta) {
      weighted += 3.5;
    }
    if (isInternalOpsMeta) {
      weighted -= 5.5;
    }
    if (FINANCIAL_DOMAIN_PATTERN.test(query)) {
      if (FINANCIAL_DOMAIN_PATTERN.test(bodyHaystackLower)) {
        weighted += 3.2;
      } else {
        weighted -= 4.0;
      }
    }
  }

  return Number(Math.max(0, weighted).toFixed(3));
}

export function extractHighlightSnippet(content: string, query: string, maxLen = 220): string {
  const clean = content.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const tokens = tokenize(query);
  if (!tokens.length) return clean.slice(0, maxLen) + (clean.length > maxLen ? '...' : '');

  const lower = clean.toLowerCase();
  let bestPos = -1;
  for (const token of tokens) {
    const idx = lower.indexOf(token);
    if (idx !== -1 && (bestPos === -1 || idx < bestPos)) {
      bestPos = idx;
    }
  }

  if (bestPos === -1) {
    return clean.slice(0, maxLen) + (clean.length > maxLen ? '...' : '');
  }

  const start = Math.max(0, bestPos - 60);
  const end = Math.min(clean.length, start + maxLen);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < clean.length ? '...' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

/**
 * Selects the most query-relevant contiguous passages from a long document up
 * to `maxChars` so grounded LLM prompts stay compact and fast without losing
 * the exact paragraphs/slides that answer the user's question.
 */
export function extractRelevantExcerpt(
  content: string,
  query: string,
  maxChars = 1600,
): string {
  const trimmed = (content || '').trim();
  if (!trimmed || trimmed.length <= maxChars) return trimmed;

  const qTokens = extractMeaningfulTokens(query).filter((t) => t.length >= 2);
  if (qTokens.length === 0) {
    return `${trimmed.slice(0, maxChars)}\n...`;
  }

  const expandedTerms = new Set<string>();
  for (const t of qTokens) {
    for (const v of getTokenSynonyms(t)) expandedTerms.add(v);
  }
  const primaryTerms = new Set<string>();
  for (const t of qTokens) {
    primaryTerms.add(t);
    primaryTerms.add(stemToken(t));
  }

  // Split multi-slide / multi-page documents on structural markers first so each slide or page
  // is scored independently rather than getting cut off at Slide 1–2.
  const sectionPattern = /(?=\[(?:Slide|Page|Sheet)\s+\d+[^\]]*\])/i;
  const slideBlocks = sectionPattern.test(trimmed)
    ? trimmed.split(sectionPattern).map((b) => b.trim()).filter(Boolean)
    : [];

  const rawBlocks =
    slideBlocks.length > 1
      ? slideBlocks
      : trimmed.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);

  if (rawBlocks.length <= 1) {
    const lower = trimmed.toLowerCase();
    let bestPos = -1;
    for (const token of Array.from(expandedTerms)) {
      const idx = lower.indexOf(token);
      if (idx !== -1 && (bestPos === -1 || idx < bestPos)) bestPos = idx;
    }
    if (bestPos === -1) return `${trimmed.slice(0, maxChars)}...`;
    const leadLen = Math.min(400, Math.floor(maxChars * 0.25));
    if (bestPos < maxChars - 200) return `${trimmed.slice(0, maxChars)}...`;
    const windowStart = Math.max(leadLen, bestPos - 250);
    const windowLen = Math.max(300, maxChars - leadLen - 10);
    return `${trimmed.slice(0, leadLen).trim()}\n...\n${trimmed.slice(windowStart, windowStart + windowLen).trim()}...`;
  }

  const scored = rawBlocks.map((block, index) => {
    const lower = block.toLowerCase();
    let primaryHits = 0;
    for (const tok of primaryTerms) {
      if (lower.includes(tok)) primaryHits += 1;
    }
    let synonymHits = 0;
    for (const syn of expandedTerms) {
      if (!primaryTerms.has(syn) && lower.includes(syn)) synonymHits += 1;
    }
    // Slight lead boost only when block 0 has relevant terms or as a tiebreaker
    const score = primaryHits * 4 + synonymHits * 2 + (index === 0 ? 0.5 : 0);
    return { index, block, score };
  });

  // Include top-scoring whole blocks that fit within maxChars, then restore document order
  const selectedIndices = new Set<number>();
  let usedChars = 0;
  for (const item of [...scored].sort((a, b) => b.score - a.score || a.index - b.index)) {
    const addition = item.block.length + (selectedIndices.size > 0 ? 2 : 0);
    if (usedChars + addition > maxChars) {
      if (selectedIndices.size === 0) {
        selectedIndices.add(item.index);
        break;
      }
      continue;
    }
    selectedIndices.add(item.index);
    usedChars += addition;
    if (usedChars >= maxChars) break;
  }

  const ordered = Array.from(selectedIndices)
    .sort((a, b) => a - b)
    .map((idx) => rawBlocks[idx]);

  const joined = ordered.join('\n\n');
  return joined.length > maxChars ? `${joined.slice(0, maxChars).trim()}...` : joined;
}

/**
 * Condenses a long multi-slide deck or multi-page report to fit cleanly within
 * `maxChars` while preserving coverage across EVERY slide/page from start to end
 * (rather than sending 90,000 raw chars or blindly truncating late slides).
 */
export function condenseWholeDocumentForSummary(fullText: string, maxChars = 18000): string {
  const cleaned = (fullText || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned || cleaned.length <= maxChars) return cleaned;

  // Split by [Slide N], [Page N], or [Sheet N] markers when present so every section stays represented
  const sectionPattern = /(?=\[(?:Slide|Page|Sheet)\s+\d+[^\]]*\])/i;
  const sections = cleaned
    .split(sectionPattern)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sections.length > 1) {
    const perSectionBudget = Math.max(220, Math.floor((maxChars - sections.length * 4) / sections.length));
    const condensed = sections.map((sec) => {
      if (sec.length <= perSectionBudget) return sec;
      return `${sec.slice(0, perSectionBudget - 3).trim()}...`;
    });
    const joined = condensed.join('\n\n');
    return joined.length > maxChars ? `${joined.slice(0, maxChars).trim()}...` : joined;
  }

  // Fallback for prose documents without page markers: preserve beginning, middle, and conclusion evenly
  const headLen = Math.floor(maxChars * 0.45);
  const midLen = Math.floor(maxChars * 0.25);
  const tailLen = maxChars - headLen - midLen - 24;
  const midStart = Math.max(headLen, Math.floor((cleaned.length - midLen) / 2));
  return [
    cleaned.slice(0, headLen).trim(),
    cleaned.slice(midStart, midStart + midLen).trim(),
    cleaned.slice(cleaned.length - tailLen).trim(),
  ].join('\n\n[...]\n\n');
}

/**
 * Selects up to `limit` top-ranked sources while skipping duplicate copies with
 * the same normalized title so LLM synthesis gets diverse, non-redundant context.
 */
export function selectDistinctTopSources<T extends { title: string }>(
  ranked: readonly T[],
  limit = 4,
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of ranked) {
    const key = item.title.trim().toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export function rankSearchResults<T extends SearchableDocument>(
  docs: T[],
  user: AccessSubject,
  query: string,
  filters: SearchFilters = {},
  queryEmbedding: number[] = [],
): Array<T & { score: number; lexicalScore: number; semanticScore: number; snippet: string }> {
  const filtered = docs.filter((doc) => {
    if (!canUserAccessDocument(user, doc)) return false;
    if (filters.sourceApp && filters.sourceApp !== 'all' && doc.sourceApp !== filters.sourceApp) return false;
    if (filters.categoryId && filters.categoryId !== 'all' && String(doc.categoryId ?? '') !== filters.categoryId) {
      return false;
    }
    if (filters.subcategory && filters.subcategory !== 'all' && (doc.subcategory ?? '') !== filters.subcategory) {
      return false;
    }
    if (filters.serviceLine && filters.serviceLine !== 'all' && (doc.serviceLine ?? '') !== filters.serviceLine) {
      return false;
    }
    if (filters.dealStage && filters.dealStage !== 'all' && (doc.dealStage ?? '') !== filters.dealStage) {
      return false;
    }
    if (filters.country && filters.country !== 'all' && doc.country !== filters.country) return false;
    if (filters.industry && filters.industry !== 'all' && doc.industry !== filters.industry) return false;
    if (filters.department && filters.department !== 'all') {
      const targetDept = filters.department.trim().toLowerCase();
      const docDept = (doc.department || '').trim().toLowerCase();
      const allowedDepts = (doc.allowedDepartments || []).map((d) => d.trim().toLowerCase());
      if (docDept !== targetDept && !allowedDepts.includes(targetDept)) return false;
    }
    if (filters.fileFormat && filters.fileFormat !== 'all') {
      const resolved = resolveDocumentFileType({
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        sourceApp: doc.sourceApp,
        docType: doc.docType,
      });
      const targetFmt = filters.fileFormat.toLowerCase();
      if (targetFmt === 'pptx') {
        if (!['ppt', 'pptx', 'presentation'].includes(resolved) && !doc.fileName?.toLowerCase().endsWith('.pptx') && !doc.fileName?.toLowerCase().endsWith('.ppt')) {
          return false;
        }
      } else if (targetFmt === 'docx') {
        if (!['docx', 'word', 'gdoc'].includes(resolved) && !doc.fileName?.toLowerCase().endsWith('.docx') && !doc.fileName?.toLowerCase().endsWith('.doc')) {
          return false;
        }
      } else if (targetFmt === 'xlsx') {
        if (!['xlsx', 'sheets', 'excel'].includes(resolved) && !doc.fileName?.toLowerCase().endsWith('.xlsx') && !doc.fileName?.toLowerCase().endsWith('.xls') && !doc.fileName?.toLowerCase().endsWith('.csv')) {
          return false;
        }
      } else if (targetFmt === 'pdf') {
        if (resolved !== 'pdf' && !doc.fileName?.toLowerCase().endsWith('.pdf')) {
          return false;
        }
      } else if (resolved !== targetFmt) {
        return false;
      }
    }
    if (filters.docType && filters.docType !== 'all' && doc.docType !== filters.docType) return false;
    if (filters.status && filters.status !== 'all' && doc.status !== filters.status) return false;
    if (filters.staleness && filters.staleness !== 'all' && !matchesStalenessFilter(doc, filters.staleness)) {
      return false;
    }
    if (
      filters.ownerName &&
      filters.ownerName !== 'all' &&
      filters.ownerName.trim() &&
      !doc.ownerName.toLowerCase().includes(filters.ownerName.trim().toLowerCase())
    ) {
      return false;
    }
    const checkDate =
      filters.dateRangeType === 'created' && doc.createdAt
        ? new Date(doc.createdAt).getTime()
        : new Date(doc.updatedAt).getTime();
    if (filters.dateFrom && checkDate < new Date(filters.dateFrom).getTime()) return false;
    if (filters.dateTo && checkDate > new Date(filters.dateTo).getTime() + 86399999) return false;
    return true;
  });

  const q = query.trim();
  const scored = filtered.map((doc) => {
    const lexical = q ? computeLexicalScore(q, doc) : 1;
    const semantic =
      q && queryEmbedding.length > 0 && doc.embedding?.length === queryEmbedding.length
        ? Math.max(0, cosineSimilarity(queryEmbedding, doc.embedding)) * 10
        : 0;
    const officialBoost = doc.status === 'published' ? 0.8 : doc.status === 'archived' ? -0.5 : 0;
    const totalScore = Number((lexical + semantic + officialBoost).toFixed(3));
    return {
      ...doc,
      score: totalScore,
      lexicalScore: Number(lexical.toFixed(3)),
      semanticScore: Number(semantic.toFixed(3)),
      snippet: extractHighlightSnippet(doc.content || doc.summary, q),
    };
  });

  return scored
    .filter((item) => (!q ? true : item.score > 0.85))
    .sort((a, b) => b.score - a.score);
}

const RETRIEVAL_STOP_WORDS = new Set([
  'a', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'been', 'being', 'bring', 'bringing', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'find', 'for', 'from', 'get', 'give', 'had', 'has',
  'have', 'he', 'her', 'here', 'him', 'his', 'how', 'if', 'in', 'into', 'is', 'it',
  'its', 'just', 'like', 'list', 'me', 'more', 'my', 'need', 'no', 'not', 'of', 'on', 'or', 'our',
  'out', 'please', 'pls', 'provide', 'pull', 'really', 'send', 'share', 'she', 'should', 'show', 'so', 'some', 'tell', 'than', 'that',
  'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'to',
  'up', 'us', 'very', 'want', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who',
  'why', 'will', 'with', 'would', 'you', 'your', 'about', 'also', 'explain', 'company',
  'source', 'sources', 'document', 'documents', 'file', 'files', 'info', 'information', 'repo', 'repository',
]);

export const NO_ANSWER_COMPANY_SOURCE_MESSAGE =
  "I couldn't find a company source that answers this. None of the accessible internal documents in 1CH ATLAS matched your query with sufficient relevance.\n\nTry rephrasing with more specific keywords, checking filters in **Enterprise Search**, or switching the scope to **Company + World Knowledge** if you want general external context.";

export function extractMeaningfulTokens(text: string): string[] {
  const all = tokenize(text);
  const meaningful = all.filter((t) => !RETRIEVAL_STOP_WORDS.has(t) && t.length >= 2);
  return meaningful.length > 0 ? Array.from(new Set(meaningful)) : Array.from(new Set(all));
}

const FOLLOW_UP_PREFIX_PATTERN =
  /^(what about|how about|and for|and in|and what|what if|how does that|does that|do we also|can we also|what else|tell me more|expand on|compare that|same for|for the|in the|regarding that|about that|why is that|who owns that|when is that)\b/i;

const FOLLOW_UP_PRONOUN_PATTERN = /\b(it|that|this|those|these|they|them|their|same|above|previous)\b/i;

/**
 * Builds a retrieval query that preserves conversational context for follow-up
 * questions (e.g., "what about for the EU region?" after a data residency query).
 */
export function buildConversationalRetrievalQuery(
  question: string,
  priorMessages: Array<{ role: string; content: string }>,
): {
  retrievalQuery: string;
  isFollowUp: boolean;
  previousTopic: string;
} {
  const trimmed = question.trim();
  const priorUserTurns = priorMessages
    .filter((m) => m.role === 'user' && m.content.trim().length > 0)
    .map((m) => m.content.replace(/^\[Attached:[^\]]+\]\s*/i, '').trim())
    .filter(Boolean);

  if (priorUserTurns.length === 0) {
    return { retrievalQuery: trimmed, isFollowUp: false, previousTopic: '' };
  }

  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const startsLikeFollowUp = FOLLOW_UP_PREFIX_PATTERN.test(trimmed);
  const hasReferentialPronoun = wordCount <= 12 && FOLLOW_UP_PRONOUN_PATTERN.test(trimmed);
  const isShortContinuation = wordCount <= 6;
  const isFollowUp = startsLikeFollowUp || hasReferentialPronoun || isShortContinuation;

  if (!isFollowUp) {
    return { retrievalQuery: trimmed, isFollowUp: false, previousTopic: '' };
  }

  // Extract topic anchor terms from the last 1-2 user messages so follow-up retrieval
  // combines the established subject with the new constraint (e.g., "EU region").
  const recentTopicText = priorUserTurns.slice(-2).join(' ');
  const topicTokens = extractMeaningfulTokens(recentTopicText).slice(0, 8);
  const currentTokens = new Set(extractMeaningfulTokens(trimmed));
  const missingTopicTokens = topicTokens.filter((t) => !currentTokens.has(t));
  const previousTopic = priorUserTurns[priorUserTurns.length - 1].slice(0, 120);

  if (missingTopicTokens.length === 0) {
    return { retrievalQuery: trimmed, isFollowUp: true, previousTopic };
  }

  return {
    retrievalQuery: `${missingTopicTokens.join(' ')} ${trimmed}`.trim(),
    isFollowUp: true,
    previousTopic,
  };
}

export interface RetrievalRelevanceResult<T> {
  sufficient: boolean;
  topScore: number;
  rawTopScore: number;
  threshold: number;
  matchedSources: T[];
}

/**
 * Gates AI answer generation behind a minimum lexical/semantic relevance
 * threshold so loosely related or unrelated documents do not produce
 * confident-sounding hallucinated answers.
 */
export function evaluateRetrievalRelevance<
  T extends Pick<
    SearchableDocument,
    'title' | 'summary' | 'content' | 'tags' | 'department' | 'country' | 'industry' | 'subcategory' | 'serviceLine'
  > & {
    docType?: string;
    score: number;
    lexicalScore?: number;
    semanticScore?: number;
    status?: string;
  },
>(params: {
  query: string;
  ranked: T[];
  minLexicalScore?: number;
  minSemanticScore?: number;
}): RetrievalRelevanceResult<T> {
  const minLexical = params.minLexicalScore ?? 1.8;
  const minSemantic = params.minSemanticScore ?? 6.8; // cosine similarity >= 0.68 for dense embeddings
  const q = params.query.trim();

  if (!q) {
    return {
      sufficient: params.ranked.length > 0,
      topScore: params.ranked[0]?.score ?? 0,
      rawTopScore: params.ranked[0]?.score ?? 0,
      threshold: minLexical,
      matchedSources: params.ranked,
    };
  }

  const meaningfulTokens = extractMeaningfulTokens(q);
  const asksForCaseStudies = CASE_STUDY_QUERY_PATTERN.test(q);
  const asksForFinancial = FINANCIAL_DOMAIN_PATTERN.test(q);

  const matchedSources = params.ranked.filter((doc) => {
    const lexical =
      typeof doc.lexicalScore === 'number'
        ? doc.lexicalScore
        : Math.max(0, doc.score - (doc.status === 'published' ? 0.8 : 0));
    const semantic = typeof doc.semanticScore === 'number' ? doc.semanticScore : 0;

    if (PLACEHOLDER_TITLE_PATTERN.test(doc.title) && lexical < 5) {
      return false;
    }

    const docTypeLabel = (doc.docType ?? '').replace(/_/g, ' ');
    const haystack = `${doc.title} ${doc.docType ?? ''} ${docTypeLabel} ${doc.summary} ${doc.content} ${(doc.tags ?? []).join(' ')} ${doc.department} ${doc.country} ${doc.industry} ${doc.subcategory ?? ''} ${doc.serviceLine ?? ''}`.toLowerCase();
    const contentHaystack = `${doc.title} ${docTypeLabel} ${(doc.tags ?? []).join(' ')} ${doc.summary} ${doc.content}`.toLowerCase();

    // When requesting case studies, exclude internal ops/governance rollout decks unless explicitly asked for them
    if (
      asksForCaseStudies &&
      INTERNAL_OPS_META_PATTERN.test(doc.title) &&
      !/\b(management\s*review|content\s*governance|validation\s*tracker|costing)\b/i.test(q)
    ) {
      return false;
    }

    // When requesting financial case studies, filter out unrelated ops decks or mislabeled
    // non-financial documents that only matched via default industry tag or embeddings.
    if (asksForCaseStudies && asksForFinancial && !FINANCIAL_DOMAIN_PATTERN.test(contentHaystack)) {
      return false;
    }

    // High semantic similarity passes directly (unless domain-filtered above)
    if (semantic >= minSemantic) return true;

    // For lexical match, require BOTH minimum lexical score AND real meaningful token/synonym overlap
    // (prevents purely stop-word overlap like "what is the" from passing!)
    let meaningfulHits = 0;
    let strongTermHit = false;
    for (const tok of meaningfulTokens) {
      const variants = getTokenSynonyms(tok);
      if (variants.some((v) => haystack.includes(v))) {
        meaningfulHits += 1;
        if (tok.length >= 3) strongTermHit = true;
      }
    }

    if (meaningfulHits === 0) return false;

    const coverage = meaningfulTokens.length > 0 ? meaningfulHits / meaningfulTokens.length : 0;
    // Require meaningful lexical evidence proportional to query specificity so a single generic
    // word (e.g. "policy" in an unrelated 6-word query) cannot bypass the relevance threshold.
    const meetsCoverage =
      meaningfulTokens.length <= 2
        ? meaningfulHits >= 1
        : meaningfulTokens.length === 3
          ? meaningfulHits >= 2 || lexical >= 4.0
          : meaningfulHits >= 2 && coverage >= 0.3;
    const passesLexical = lexical >= minLexical && (strongTermHit || meaningfulHits >= 2) && meetsCoverage;
    const passesHybrid = semantic >= 5.2 && meaningfulHits >= 1 && lexical >= 1.2 && (meaningfulTokens.length <= 3 || meaningfulHits >= 2);

    return passesLexical || passesHybrid;
  });

  const topDoc = matchedSources[0] ?? params.ranked[0];
  const rawTopScore = topDoc
    ? Number(((topDoc.lexicalScore ?? 0) + (topDoc.semanticScore ?? 0)).toFixed(3))
    : 0;

  return {
    sufficient: matchedSources.length > 0,
    topScore: topDoc?.score ?? 0,
    rawTopScore,
    threshold: minLexical,
    matchedSources,
  };
}

export function detectDuplicateDocument(
  candidateTitle: string,
  candidateContent: string,
  existingDocs: Array<{ id: number; title: string; content: string }>,
): { duplicateOfId: number; similarity: number } | null {
  const candTokens = new Set(tokenize(`${candidateTitle} ${candidateContent.slice(0, 1500)}`));
  if (candTokens.size < 4) return null;

  let best: { duplicateOfId: number; similarity: number } | null = null;
  for (const doc of existingDocs) {
    const docTokens = new Set(tokenize(`${doc.title} ${doc.content.slice(0, 1500)}`));
    if (docTokens.size < 4) continue;
    let intersection = 0;
    for (const t of candTokens) {
      if (docTokens.has(t)) intersection++;
    }
    const union = candTokens.size + docTokens.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    if (jaccard >= 0.65 && (!best || jaccard > best.similarity)) {
      best = { duplicateOfId: doc.id, similarity: Number(jaccard.toFixed(2)) };
    }
  }
  return best;
}

export type ReviewStalenessState = 'overdue' | 'due_soon' | 'ok' | 'none';
export type ReviewStalenessFilter = 'all' | 'overdue' | 'due_soon' | 'needs_review';

export interface ReviewStalenessInfo {
  state: ReviewStalenessState;
  daysOverdue: number;
  daysUntil: number;
  label: string;
  shortLabel: string;
}

function parseCalendarDayUtcMs(dateInput: string | Date): number | null {
  if (dateInput instanceof Date) {
    if (Number.isNaN(dateInput.getTime())) return null;
    return Date.UTC(dateInput.getUTCFullYear(), dateInput.getUTCMonth(), dateInput.getUTCDate());
  }
  const trimmed = String(dateInput || '').trim();
  if (!trimmed) return null;
  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]) - 1;
    const day = Number(ymd[3]);
    return Date.UTC(year, month, day);
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

export function getReviewStalenessStatus(
  nextReviewDate: string | null | undefined,
  now: Date = new Date(),
  withinDays = 21,
  docStatus?: string | null,
): ReviewStalenessInfo {
  if (!nextReviewDate || docStatus === 'archived') {
    return { state: 'none', daysOverdue: 0, daysUntil: 0, label: '', shortLabel: '' };
  }
  const reviewDayMs = parseCalendarDayUtcMs(nextReviewDate);
  const nowDayMs = parseCalendarDayUtcMs(now);
  if (reviewDayMs === null || nowDayMs === null) {
    return { state: 'none', daysOverdue: 0, daysUntil: 0, label: '', shortLabel: '' };
  }
  const diffDays = Math.round((reviewDayMs - nowDayMs) / 86400000);
  if (diffDays < 0) {
    const daysOverdue = Math.abs(diffDays);
    return {
      state: 'overdue',
      daysOverdue,
      daysUntil: 0,
      label: `Review overdue by ${daysOverdue} ${daysOverdue === 1 ? 'day' : 'days'}`,
      shortLabel: `Overdue ${daysOverdue}d`,
    };
  }
  if (diffDays <= withinDays) {
    const label =
      diffDays === 0
        ? 'Review due today'
        : diffDays === 1
          ? 'Review due tomorrow'
          : `Review due in ${diffDays} days`;
    const shortLabel = diffDays === 0 ? 'Due today' : `Due in ${diffDays}d`;
    return {
      state: 'due_soon',
      daysOverdue: 0,
      daysUntil: diffDays,
      label,
      shortLabel,
    };
  }
  return {
    state: 'ok',
    daysOverdue: 0,
    daysUntil: diffDays,
    label: `Review in ${diffDays} days`,
    shortLabel: `${diffDays}d`,
  };
}

export function matchesStalenessFilter(
  doc: { nextReviewDate?: string | null; status?: string | null },
  filter: ReviewStalenessFilter = 'all',
  now: Date = new Date(),
  withinDays = 21,
): boolean {
  if (!filter || filter === 'all') return true;
  const info = getReviewStalenessStatus(doc.nextReviewDate, now, withinDays, doc.status);
  if (filter === 'overdue') return info.state === 'overdue';
  if (filter === 'due_soon') return info.state === 'due_soon';
  if (filter === 'needs_review') return info.state === 'overdue' || info.state === 'due_soon';
  return true;
}

export function compareByReviewUrgency(
  a: { nextReviewDate?: string | null; status?: string | null; updatedAt?: string | Date },
  b: { nextReviewDate?: string | null; status?: string | null; updatedAt?: string | Date },
  now: Date = new Date(),
  withinDays = 21,
): number {
  const sa = getReviewStalenessStatus(a.nextReviewDate, now, withinDays, a.status);
  const sb = getReviewStalenessStatus(b.nextReviewDate, now, withinDays, b.status);
  const rank: Record<ReviewStalenessState, number> = {
    overdue: 0,
    due_soon: 1,
    ok: 2,
    none: 3,
  };
  if (rank[sa.state] !== rank[sb.state]) {
    return rank[sa.state] - rank[sb.state];
  }
  if (sa.state === 'overdue') {
    return sb.daysOverdue - sa.daysOverdue;
  }
  if (sa.state === 'due_soon' || sa.state === 'ok') {
    return sa.daysUntil - sb.daysUntil;
  }
  const aTs = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
  const bTs = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
  return bTs - aTs;
}

export function isDocumentOutdated(
  nextReviewDate: string | null | undefined,
  now = new Date(),
  docStatus?: string | null,
): boolean {
  if (!nextReviewDate) return false;
  return getReviewStalenessStatus(nextReviewDate, now, 21, docStatus).state === 'overdue';
}

export function isReviewApproaching(
  nextReviewDate: string | null | undefined,
  withinDays = 21,
  now = new Date(),
): boolean {
  if (!nextReviewDate) return false;
  return getReviewStalenessStatus(nextReviewDate, now, withinDays).state === 'due_soon';
}

export function computeNextQuarterlyReviewDate(fromDate = new Date()): string {
  const next = new Date(fromDate);
  next.setDate(next.getDate() + 90);
  return next.toISOString().slice(0, 10);
}

export const ALLOWED_LIFECYCLE_TRANSITIONS: Record<string, string[]> = {
  draft: ['in_review', 'archived'],
  in_review: ['approved', 'rejected', 'draft'],
  rejected: ['draft', 'in_review', 'archived'],
  approved: ['published', 'in_review', 'archived'],
  published: ['in_review', 'archived'],
  archived: ['draft'],
};

export function validateGovernanceTransition(currentStatus: string, targetStatus: string): boolean {
  const allowed = ALLOWED_LIFECYCLE_TRANSITIONS[currentStatus] ?? [];
  return allowed.includes(targetStatus);
}

/**
 * Enforces core 1CloudHub Content Governance principles:
 * 1. No publishing without formal prior approval
 * 2. Mandatory accountable owner before publication
 * 3. Country Heads cannot independently publish or overwrite master content
 */
export function canPublishAsset(params: {
  actorRole: string;
  currentStatus: string;
  ownerName: string;
  isLocalized?: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.actorRole !== 'admin') {
    return {
      allowed: false,
      reason: 'Only an Administrator can publish official assets.',
    };
  }
  if (params.currentStatus !== 'approved') {
    return {
      allowed: false,
      reason: 'Publishing without prior formal approval is blocked. Complete Draft → Review → Approve first.',
    };
  }
  if (!params.ownerName.trim()) {
    return {
      allowed: false,
      reason: 'Every official published asset must have an accountable owner assigned before publishing.',
    };
  }
  return { allowed: true };
}

/**
 * Prevents direct silent modification of published assets without a new approval cycle.
 */
export function canDirectlyEditContent(status: string): boolean {
  return status !== 'published';
}

export interface GovernanceKpiMetrics {
  avgTimeToFindSeconds: number;
  maxOfficialVersionsPerAsset: number;
  ownerCoveragePct: number;
  unapprovedEditsQuarter: number;
  unauthorizedLocalVersions: number;
  hubSearchAdoptionPct: number;
  assetsWithoutOwner: number;
  assetsNearingReview: number;
}

export function computeManagementKpis(params: {
  docs: Array<{
    status: string;
    ownerName: string;
    assetKey?: string;
    country: string;
    isLocalized?: boolean;
    isAuthorizedLocalization?: boolean;
    nextReviewDate?: string | null;
  }>;
  searches: Array<{ resultCount: number; latencyMs: number }>;
  blockedUnapprovedEditCount: number;
  now?: Date;
}): GovernanceKpiMetrics {
  const activeDocs = params.docs.filter((d) => d.status !== 'archived');
  const publishedDocs = activeDocs.filter((d) => d.status === 'published');
  const ownedCount = activeDocs.filter((d) => Boolean(d.ownerName && d.ownerName.trim())).length;
  const ownerCoveragePct = activeDocs.length
    ? Math.round((ownedCount / activeDocs.length) * 100)
    : 100;

  // Official published versions per canonical (assetKey + country)
  const officialPerAsset = new Map<string, number>();
  publishedDocs.forEach((d, idx) => {
    const canonical = d.assetKey && d.assetKey.trim() ? d.assetKey.trim() : `unique-${idx}`;
    const key = `${canonical.toLowerCase()}::${d.country.toLowerCase()}`;
    officialPerAsset.set(key, (officialPerAsset.get(key) ?? 0) + 1);
  });
  const maxOfficialVersionsPerAsset = officialPerAsset.size
    ? Math.max(...officialPerAsset.values())
    : 0;

  const unauthorizedLocalVersions = activeDocs.filter(
    (d) => d.isLocalized && d.isAuthorizedLocalization === false,
  ).length;

  const avgSearchMs = params.searches.length
    ? params.searches.reduce((acc, s) => acc + s.latencyMs, 0) / params.searches.length
    : 140;
  // Estimate end-to-end employee time-to-find from real query latency + review dwell (seconds)
  const avgTimeToFindSeconds = Math.max(8, Math.round(avgSearchMs / 1000 + 18));

  const successfulSearches = params.searches.filter((s) => s.resultCount > 0).length;
  const hubSearchAdoptionPct = params.searches.length
    ? Math.min(100, Math.round((successfulSearches / params.searches.length) * 100))
    : 94;

  const now = params.now ?? new Date();
  const assetsNearingReview = publishedDocs.filter((d) =>
    isReviewApproaching(d.nextReviewDate, 21, now),
  ).length;

  return {
    avgTimeToFindSeconds,
    maxOfficialVersionsPerAsset: publishedDocs.length ? maxOfficialVersionsPerAsset : 1,
    ownerCoveragePct,
    unapprovedEditsQuarter: params.blockedUnapprovedEditCount,
    unauthorizedLocalVersions,
    hubSearchAdoptionPct,
    assetsWithoutOwner: activeDocs.length - ownedCount,
    assetsNearingReview,
  };
}

export interface CsvColumnSummary {
  column: string;
  count: number;
  min: number;
  max: number;
  sum: number;
  avg: number;
}

export interface ParsedCsvDataset {
  headers: string[];
  rows: string[][];
  totalRows: number;
  numericSummaries: CsvColumnSummary[];
  previewMarkdown: string;
}

function splitCsvLine(line: string, delimiter = ','): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseCsvDataset(rawText: string, maxRows = 60): ParsedCsvDataset {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { headers: [], rows: [], totalRows: 0, numericSummaries: [], previewMarkdown: '' };
  }

  const delimiter = lines[0].includes('\t') && !lines[0].includes(',') ? '\t' : ',';
  const headers = splitCsvLine(lines[0], delimiter);
  const allRows = lines.slice(1).map((line) => {
    const cells = splitCsvLine(line, delimiter);
    return headers.map((_, idx) => cells[idx] ?? '');
  });

  const numericSummaries: CsvColumnSummary[] = [];
  headers.forEach((col, colIdx) => {
    const nums: number[] = [];
    for (const r of allRows) {
      const cleaned = (r[colIdx] ?? '').replace(/[$,%\s,]/g, '');
      if (!cleaned) continue;
      const val = Number(cleaned);
      if (Number.isFinite(val)) nums.push(val);
    }
    if (nums.length >= Math.max(1, Math.floor(allRows.length * 0.5)) && nums.length > 0) {
      const sum = nums.reduce((a, b) => a + b, 0);
      numericSummaries.push({
        column: col,
        count: nums.length,
        min: Math.min(...nums),
        max: Math.max(...nums),
        sum: Number(sum.toFixed(2)),
        avg: Number((sum / nums.length).toFixed(2)),
      });
    }
  });

  const previewRows = allRows.slice(0, Math.min(8, maxRows));
  const previewMarkdown =
    headers.length > 0
      ? [
          `| ${headers.join(' | ')} |`,
          `| ${headers.map(() => '---').join(' | ')} |`,
          ...previewRows.map((r) => `| ${r.join(' | ')} |`),
        ].join('\n')
      : '';

  return {
    headers,
    rows: allRows.slice(0, maxRows),
    totalRows: allRows.length,
    numericSummaries,
    previewMarkdown,
  };
}

export interface OrgPersonNodeInput {
  uid: string;
  fullName: string;
  email: string;
  department: string;
  country: string;
  role: string;
  jobTitle?: string;
  managerUid?: string;
  location?: string;
}

export interface OrgTreeNode<T extends OrgPersonNodeInput = OrgPersonNodeInput> {
  person: T;
  children: Array<OrgTreeNode<T>>;
}

export function buildOrgTree<T extends OrgPersonNodeInput>(people: T[]): Array<OrgTreeNode<T>> {
  if (people.length === 0) return [];
  const byUid = new Map<string, OrgTreeNode<T>>();
  const deduped: T[] = [];
  for (const p of people) {
    if (!byUid.has(p.uid)) {
      byUid.set(p.uid, { person: p, children: [] });
      deduped.push(p);
    }
  }

  const hasCycle = (startUid: string, candidateManagerUid: string): boolean => {
    const visited = new Set<string>([startUid]);
    let cursor: string | undefined = candidateManagerUid;
    while (cursor) {
      if (visited.has(cursor)) return true;
      visited.add(cursor);
      cursor = byUid.get(cursor)?.person.managerUid;
    }
    return false;
  };

  const roots: Array<OrgTreeNode<T>> = [];
  for (const p of deduped) {
    const node = byUid.get(p.uid)!;
    const mgrUid = p.managerUid && p.managerUid !== p.uid ? p.managerUid : '';
    const parent = mgrUid && !hasCycle(p.uid, mgrUid) ? byUid.get(mgrUid) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export interface DocumentSection {
  index: number;
  heading: string;
  body: string;
}

export function splitDocumentSections(content: string, fallbackTitle = 'Overview'): DocumentSection[] {
  const trimmed = (content || '').trim();
  if (!trimmed) {
    return [{ index: 1, heading: fallbackTitle, body: 'No document body recorded.' }];
  }

  const lines = trimmed.split('\n');
  const sections: DocumentSection[] = [];
  let currentHeading = fallbackTitle;
  let buffer: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      const prevBody = buffer.join('\n').trim();
      if (prevBody) {
        sections.push({ index: sections.length + 1, heading: currentHeading, body: prevBody });
      }
      currentHeading = headingMatch[1].trim();
      buffer = [];
    } else {
      buffer.push(line);
    }
  }

  const tailBody = buffer.join('\n').trim();
  if (tailBody || sections.length === 0) {
    sections.push({
      index: sections.length + 1,
      heading: currentHeading,
      body: tailBody || trimmed,
    });
  }

  return sections;
}

export type DocumentFileTypeKey =
  | 'ppt'
  | 'excel'
  | 'pdf'
  | 'word'
  | 'image'
  | 'gslides'
  | 'gsheet'
  | 'gdoc'
  | 'slack'
  | 'jira'
  | 'confluence'
  | 'gmail'
  | 'outlook'
  | 'figma'
  | 'markdown'
  | 'generic';

export function resolveDocumentFileType(params: {
  fileName?: string | null;
  mimeType?: string | null;
  sourceApp?: string | null;
  docType?: string | null;
}): DocumentFileTypeKey {
  const fn = (params.fileName || '').toLowerCase().trim();
  const mime = (params.mimeType || '').toLowerCase().trim();
  const src = (params.sourceApp || '').toLowerCase().trim();
  const dt = (params.docType || '').toLowerCase().trim();

  if (fn.endsWith('.pptx') || fn.endsWith('.ppt') || mime.includes('presentation')) {
    return src === 'google_drive' && fn.includes('slides') ? 'gslides' : 'ppt';
  }
  if (
    fn.endsWith('.xlsx') ||
    fn.endsWith('.xls') ||
    fn.endsWith('.csv') ||
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    mime.includes('csv')
  ) {
    return src === 'google_drive' && fn.includes('sheet') ? 'gsheet' : 'excel';
  }
  if (fn.endsWith('.pdf') || mime.includes('pdf')) {
    return 'pdf';
  }
  if (
    fn.endsWith('.docx') ||
    fn.endsWith('.doc') ||
    mime.includes('wordprocessingml') ||
    mime.includes('msword')
  ) {
    return src === 'google_drive' ? 'gdoc' : 'word';
  }
  if (
    fn.endsWith('.png') ||
    fn.endsWith('.jpg') ||
    fn.endsWith('.jpeg') ||
    fn.endsWith('.webp') ||
    fn.endsWith('.svg') ||
    fn.endsWith('.gif') ||
    mime.startsWith('image/')
  ) {
    return 'image';
  }
  if (fn.endsWith('.gslides')) return 'gslides';
  if (fn.endsWith('.gsheet')) return 'gsheet';
  if (fn.endsWith('.gdoc')) return 'gdoc';
  if (src === 'slack') return 'slack';
  if (src === 'jira') return 'jira';
  if (src === 'confluence') return 'confluence';
  if (src === 'gmail') return 'gmail';
  if (src === 'outlook') return 'outlook';
  if (src === 'figma') return 'figma';
  if (src === 'google_drive' && dt === 'pitch_deck') return 'gslides';
  if (src === 'google_drive') return 'gdoc';
  if (dt === 'pitch_deck') return 'ppt';
  if (dt === 'nda_template' || dt === 'case_study') return 'word';
  if (dt === 'quote_template') return 'excel';
  if (fn.endsWith('.md') || fn.endsWith('.txt')) return 'markdown';
  return 'generic';
}

export type VerificationReminderPeriod =
  | '1 week'
  | '2 weeks'
  | '1 month'
  | '3 months'
  | '6 months'
  | '1 year';

export function computeVerifiedUntilDate(
  reminderPeriod: string = '3 months',
  fromDate: Date = new Date(),
): string {
  const next = new Date(fromDate);
  const p = reminderPeriod.toLowerCase().trim();
  if (p === '1 week') next.setDate(next.getDate() + 7);
  else if (p === '2 weeks') next.setDate(next.getDate() + 14);
  else if (p === '1 month') next.setMonth(next.getMonth() + 1);
  else if (p === '6 months') next.setMonth(next.getMonth() + 6);
  else if (p === '1 year') next.setFullYear(next.getFullYear() + 1);
  else next.setMonth(next.getMonth() + 3);
  return next.toISOString().slice(0, 10);
}

export function isPendingPublishWorkflowStatus(status?: string | null): boolean {
  const s = String(status || '').trim().toLowerCase();
  return s === 'draft' || s === 'in_review' || s === 'approved' || s === 'rejected' || s === 'archived';
}

export function getLiveVerificationTasksCount<
  T extends {
    verificationStatus?: string | null;
    verificationRequestedBy?: string | null;
    verificationReason?: string | null;
    status?: string | null;
    isOutdated?: boolean;
    nextReviewDate?: string | null;
  },
>(docs: ReadonlyArray<T>): number {
  const now = new Date();
  return docs.filter((doc) => {
    if (isPendingPublishWorkflowStatus(doc.status)) return false;
    const vStatus = doc.verificationStatus || (doc.status === 'published' ? 'verified' : 'unverified');
    const staleness = getReviewStalenessStatus(doc.nextReviewDate, now, 21, doc.status);
    return Boolean(
      vStatus === 'unverified' ||
        (doc.verificationRequestedBy && doc.verificationRequestedBy.trim()) ||
        (doc.verificationReason && doc.verificationReason.trim()) ||
        doc.isOutdated ||
        staleness.state === 'overdue' ||
        staleness.state === 'due_soon',
    );
  }).length;
}

export function filterVerificationQueue<
  T extends {
    verificationStatus?: string | null;
    verificationRequestedBy?: string | null;
    verificationReason?: string | null;
    ownerName?: string | null;
    ownerUid?: string | null;
    sourceApp?: string | null;
    status?: string | null;
    isOutdated?: boolean;
    nextReviewDate?: string | null;
    viewCount?: number;
  },
>(
  docs: T[],
  options: {
    tab: 'tasks' | 'all_live' | 'your_content';
    statusFilter: 'all' | 'unverified' | 'verified' | 'deprecated';
    sourceFilter: string;
    userFullName?: string;
    userUid?: string;
  },
): T[] {
  const now = new Date();
  return docs
    .filter((doc) => {
      // Unpublished drafts/in_review/approved/rejected/archived belong in Publish Approvals, never Freshness/Verify
      if (isPendingPublishWorkflowStatus(doc.status)) {
        return false;
      }
      const vStatus = doc.verificationStatus || (doc.status === 'published' ? 'verified' : 'unverified');
      if (options.sourceFilter && options.sourceFilter !== 'all' && doc.sourceApp !== options.sourceFilter) {
        return false;
      }
      if (options.statusFilter !== 'all' && vStatus !== options.statusFilter) return false;
      if (options.tab === 'tasks') {
        if (options.statusFilter !== 'all') return true;
        const staleness = getReviewStalenessStatus(doc.nextReviewDate, now, 21, doc.status);
        return Boolean(
          vStatus === 'unverified' ||
            (doc.verificationRequestedBy && doc.verificationRequestedBy.trim()) ||
            (doc.verificationReason && doc.verificationReason.trim()) ||
            doc.isOutdated ||
            staleness.state === 'overdue' ||
            staleness.state === 'due_soon',
        );
      }
      if (options.tab === 'all_live') {
        return true;
      }
      const matchesOwner =
        Boolean(options.userFullName && doc.ownerName?.toLowerCase() === options.userFullName.toLowerCase()) ||
        Boolean(options.userUid && doc.ownerUid === options.userUid);
      return options.userFullName || options.userUid ? matchesOwner || vStatus === 'verified' : true;
    })
    .sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0));
}

export function filterCollectionsList<
  T extends {
    name: string;
    description?: string | null;
    creatorName?: string | null;
  },
>(collections: T[], query: string, creatorFilter = 'all'): T[] {
  const q = query.trim().toLowerCase();
  return collections.filter((c) => {
    if (creatorFilter !== 'all' && (c.creatorName || '') !== creatorFilter) return false;
    if (!q) return true;
    return `${c.name} ${c.description || ''} ${c.creatorName || ''}`.toLowerCase().includes(q);
  });
}

export type ConversationTurnKind =
  | 'greeting_or_chitchat'
  | 'clarification_needed'
  | 'specific_query';

export interface ConversationTurnClassification {
  kind: ConversationTurnKind;
  reason: string;
  clarifyingQuestions: string[];
}

const GREETING_CHITCHAT_RE =
  /^(?:(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening)|howdy|greetings)(?:\s+(?:there|team|assistant|atlas|bot))?[!.?,\s]*(?:(?:what\s+can\s+you\s+do|what\s+can\s+you\s+help(?:\s+me)?\s+(?:with|explore)(?:\s+today)?|how\s+can\s+you\s+help(?:\s+me)?(?:\s+today)?|help\s+me\s+get\s+started|how\s+are\s+you)[!.?,\s]*)?|(?:what\s+can\s+you\s+do|what\s+can\s+you\s+help(?:\s+me)?\s+(?:with|explore)(?:\s+today)?|how\s+can\s+you\s+help(?:\s+me)?(?:\s+today)?|help\s+me\s+get\s+started|how\s+are\s+you|thanks?(?:\s+you)?(?:\s+so\s+much|\s+a\s+lot)?|thx|cheers|appreciated|got\s+it|makes\s+sense|awesome|great|sounds\s+good|okay\s+thanks?|ok\s+thanks?|bye|goodbye)(?:\s+(?:there|team|assistant|atlas|bot))?[!.?,\s]*)$/i;

const GENERIC_UNDERSPECIFIED_NOUNS = new Set([
  'policy',
  'policies',
  'deck',
  'decks',
  'document',
  'documents',
  'doc',
  'docs',
  'file',
  'files',
  'details',
  'detail',
  'info',
  'information',
  'summary',
  'status',
  'update',
  'updates',
  'help',
  'client',
  'clients',
  'case',
  'metrics',
  'numbers',
  'data',
  'report',
  'reports',
]);

const DANGLING_REFERENTIAL_RE =
  /^(?:tell\s+me\s+about|explain|check|summarize|compare|what\s+about|how\s+about|show\s+me|open|find)\s+(?:it|that|this|those|these|them|the\s+(?:file|doc|document|deck|policy|report))[?!.\s]*$/i;

/**
 * Classifies a user turn so greetings/thanks/vague requests feel genuinely
 * conversational instead of hitting a rigid "no company source" dead-end,
 * while ensuring all real questions flow cleanly to enterprise retrieval.
 */
export function classifyConversationTurn(
  question: string,
  priorMessages: Array<{ role: string; content: string }> = [],
): ConversationTurnClassification {
  const trimmed = question.trim();
  if (!trimmed) {
    return {
      kind: 'clarification_needed',
      reason: 'Empty prompt',
      clarifyingQuestions: ['What topic, client, policy, or document would you like me to look into?'],
    };
  }

  if (GREETING_CHITCHAT_RE.test(trimmed)) {
    return {
      kind: 'greeting_or_chitchat',
      reason: 'Conversational greeting, acknowledgement, or capability prompt',
      clarifyingQuestions: [],
    };
  }

  const hasPriorTurns = priorMessages.some((m) => m.role === 'user' && m.content.trim().length > 0);
  if (!hasPriorTurns && DANGLING_REFERENTIAL_RE.test(trimmed)) {
    return {
      kind: 'clarification_needed',
      reason: 'Referential pronoun used with no prior conversation context',
      clarifyingQuestions: [
        'Which document, policy, client, or project are you referring to?',
        'Would you like me to search across case studies, governance policies, or recent Slack/Drive updates?',
      ],
    };
  }

  const meaningful = extractMeaningfulTokens(trimmed);
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (
    !hasPriorTurns &&
    wordCount <= 3 &&
    meaningful.length <= 1 &&
    (meaningful.length === 0 || GENERIC_UNDERSPECIFIED_NOUNS.has(meaningful[0]))
  ) {
    const noun = meaningful[0] || 'topic';
    return {
      kind: 'clarification_needed',
      reason: `Single generic term "${noun}" is too broad without scope`,
      clarifyingQuestions: [
        `Are you looking for a specific ${noun} by client, service line, region (e.g., Singapore, Indonesia, Global), or compliance area?`,
        'Should I show the latest official published versions or also include in-review drafts?',
      ],
    };
  }

  return {
    kind: 'specific_query',
    reason: 'Specific enterprise or multi-turn query',
    clarifyingQuestions: [],
  };
}

/**
 * Broadens retrieval across all accessible repositories when an initial strict pass
 * yields insufficient coverage: tests individual sub-terms, domain synonyms, and
 * metadata/entity matches while still requiring genuine term overlap so unrelated
 * nonsense queries still cleanly abstain.
 */
export function broadenRetrievalSearch<T extends SearchableDocument>(params: {
  docs: T[];
  user: AccessSubject;
  query: string;
  filters?: SearchFilters;
  queryEmbedding?: number[];
  excludeIds?: Set<number>;
  limit?: number;
}): Array<T & { score: number; lexicalScore: number; semanticScore: number; snippet: string; matchedVia: string }> {
  const { docs, user, query, filters = {}, queryEmbedding = [], excludeIds, limit = 5 } = params;
  const meaningfulTokens = extractMeaningfulTokens(query);
  if (meaningfulTokens.length === 0) return [];

  const asksForCaseStudies = CASE_STUDY_QUERY_PATTERN.test(query);
  const asksForFinancial = FINANCIAL_DOMAIN_PATTERN.test(query);

  const candidates = new Map<
    number,
    T & { score: number; lexicalScore: number; semanticScore: number; snippet: string; matchedVia: string }
  >();

  // Run base hybrid ranking with all filters except overly narrow ones, then examine per-token sub-queries
  const subQueries = meaningfulTokens.length > 1
    ? [query, ...meaningfulTokens.filter((t) => t.length >= 3).slice(0, 5)]
    : [query];

  for (const subQ of subQueries) {
    const isFull = subQ === query;
    const subRanked = rankSearchResults(docs, user, subQ, filters, isFull ? queryEmbedding : []);
    for (const item of subRanked) {
      if (excludeIds?.has(item.id)) continue;
      if (PLACEHOLDER_TITLE_PATTERN.test(item.title) && item.lexicalScore < 5) continue;
      if (asksForCaseStudies && INTERNAL_OPS_META_PATTERN.test(item.title)) continue;
      if (asksForCaseStudies && asksForFinancial) {
        const hay = `${item.title} ${item.summary} ${item.content} ${(item.tags ?? []).join(' ')}`.toLowerCase();
        if (!FINANCIAL_DOMAIN_PATTERN.test(hay)) continue;
      }

      // Require authentic token or synonym overlap in document body/metadata
      const fullHaystack = `${item.title} ${item.summary} ${item.content} ${(item.tags ?? []).join(' ')} ${item.industry} ${item.serviceLine ?? ''} ${item.subcategory ?? ''} ${item.country}`.toLowerCase();
      let tokenOverlap = 0;
      const matchedLabels: string[] = [];
      for (const tok of meaningfulTokens) {
        const variants = getTokenSynonyms(tok);
        if (variants.some((v) => fullHaystack.includes(v))) {
          tokenOverlap += 1;
          matchedLabels.push(tok);
        }
      }
      if (tokenOverlap === 0 && item.semanticScore < 6.4) continue;
      // For multi-word unrelated queries (3+ tokens), require either semantic similarity >= 6.4 or >= 2 meaningful hits or strong title hit
      const titleLower = item.title.toLowerCase();
      const titleHit = meaningfulTokens.some((tok) =>
        getTokenSynonyms(tok).some((v) => titleLower.includes(v)),
      );
      if (
        meaningfulTokens.length >= 3 &&
        tokenOverlap < 2 &&
        !titleHit &&
        item.semanticScore < 6.4
      ) {
        continue;
      }

      const adjustedScore = Number(
        ((isFull ? item.score : item.score * 0.72) + tokenOverlap * 0.9).toFixed(3),
      );
      const existing = candidates.get(item.id);
      if (!existing || adjustedScore > existing.score) {
        candidates.set(item.id, {
          ...item,
          score: adjustedScore,
          matchedVia: matchedLabels.length > 0 ? `Broadened term match (${matchedLabels.join(', ')})` : 'Semantic match',
        });
      }
    }
  }

  return Array.from(candidates.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export interface SourceConflictReport {
  hasConflicts: boolean;
  conflictNotes: string[];
  recencyNotes: string[];
  summaryText: string;
}

/**
 * Inspects candidate sources for version differences, regional localizations vs
 * global masters, or conflicting numeric figures/commitments so the assistant
 * highlights differences transparently and prioritizes authoritative records.
 */
export function detectSourceConflictsAndVersions(
  sources: Array<{
    id: number;
    title: string;
    status: string;
    country?: string;
    sourceApp?: string;
    currentVersion?: number;
    isLocalized?: boolean;
    masterAssetId?: number | null;
    assetKey?: string;
    updatedAt?: string | Date;
    summary?: string;
    content?: string;
  }>,
): SourceConflictReport {
  if (sources.length < 2) {
    return { hasConflicts: false, conflictNotes: [], recencyNotes: [], summaryText: '' };
  }

  const conflictNotes: string[] = [];
  const recencyNotes: string[] = [];

  // 1. Check authoritative status & version lineage across related sources
  const byAssetKey = new Map<string, typeof sources>();
  for (const s of sources) {
    const normTitle = s.title
      .toLowerCase()
      .replace(/\b(v\d+|draft|final|sg|id|eu|apac|global|localized)\b/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const key = (s.assetKey && s.assetKey.trim().toLowerCase()) || normTitle;
    if (!key) continue;
    const grp = byAssetKey.get(key) ?? [];
    grp.push(s);
    byAssetKey.set(key, grp);
  }

  for (const grp of byAssetKey.values()) {
    if (grp.length < 2) continue;
    const statuses = new Set(grp.map((g) => g.status));
    const versions = new Set(grp.map((g) => g.currentVersion ?? 1));
    const countries = new Set(grp.map((g) => (g.country || 'Global').trim()));

    if (statuses.size > 1 || versions.size > 1) {
      const sorted = [...grp].sort((a, b) => {
        const rank = (st: string) =>
          st === 'published' ? 4 : st === 'approved' ? 3 : st === 'in_review' ? 2 : 1;
        return (
          rank(b.status) - rank(a.status) ||
          (b.currentVersion ?? 1) - (a.currentVersion ?? 1)
        );
      });
      const primary = sorted[0];
      const secondary = sorted[1];
      recencyNotes.push(
        `Version hierarchy: [SOURCE #${primary.id}] "${primary.title}" (${primary.status}, v${primary.currentVersion ?? 1}) vs [SOURCE #${secondary.id}] "${secondary.title}" (${secondary.status}, v${secondary.currentVersion ?? 1}). Prioritize ${primary.status} while noting differences.`,
      );
    }

    if (countries.size > 1) {
      const descList = grp
        .map((g) => `[SOURCE #${g.id}] (${g.country || 'Global'}, ${g.status})`)
        .join(' vs ');
      recencyNotes.push(`Regional scope difference: ${descList}.`);
    }
  }

  // 2. Check for differing explicit SLA / percentage / day thresholds when two sources cover the same policy/topic
  const extractMetricTokens = (text: string): Map<string, string[]> => {
    const out = new Map<string, string[]>();
    const patterns: Array<{ metric: string; re: RegExp }> = [
      { metric: 'SLA response time', re: /\b(\d{1,3}\s*(?:min(?:utes?)?|hrs?|hours?))\b/gi },
      { metric: 'discount cap', re: /\b(\d{1,2}(?:\.\d+)?%\s*(?:max(?:imum)?\s*discount|discount)?)\b/gi },
      { metric: 'retention / review period', re: /\b(\d{1,3}\s*(?:days?|months?|years?))\b/gi },
    ];
    for (const { metric, re } of patterns) {
      const vals: string[] = [];
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        vals.push(m[1].toLowerCase().replace(/\s+/g, ' ').trim());
        if (vals.length >= 4) break;
      }
      if (vals.length > 0) out.set(metric, Array.from(new Set(vals)));
    }
    return out;
  };

  for (let i = 0; i < Math.min(sources.length, 4); i++) {
    for (let j = i + 1; j < Math.min(sources.length, 4); j++) {
      const a = sources[i];
      const b = sources[j];
      const tokensA = new Set(extractMeaningfulTokens(a.title));
      const tokensB = new Set(extractMeaningfulTokens(b.title));
      let overlap = 0;
      for (const t of tokensA) {
        if (tokensB.has(t)) overlap += 1;
      }
      const sameSubject =
        overlap >= 2 ||
        (a.assetKey && b.assetKey && a.assetKey === b.assetKey) ||
        a.masterAssetId === b.id ||
        b.masterAssetId === a.id;

      if (!sameSubject) continue;

      const metricsA = extractMetricTokens(`${a.summary || ''} ${(a.content || '').slice(0, 1800)}`);
      const metricsB = extractMetricTokens(`${b.summary || ''} ${(b.content || '').slice(0, 1800)}`);
      for (const [metricName, valsA] of metricsA.entries()) {
        const valsB = metricsB.get(metricName);
        if (!valsB || valsB.length === 0) continue;
        const setA = new Set(valsA);
        const setB = new Set(valsB);
        const differs = valsA.some((v) => !setB.has(v)) && valsB.some((v) => !setA.has(v));
        if (differs) {
          conflictNotes.push(
            `Possible ${metricName} difference between [SOURCE #${a.id}] "${a.title}" (${valsA.slice(0, 2).join(', ')}) and [SOURCE #${b.id}] "${b.title}" (${valsB.slice(0, 2).join(', ')}). Highlight both rather than picking silently.`,
          );
        }
      }

      if (
        (a.status === 'published' && (b.status === 'draft' || b.status === 'in_review')) ||
        (b.status === 'published' && (a.status === 'draft' || a.status === 'in_review'))
      ) {
        const official = a.status === 'published' ? a : b;
        const pending = a.status === 'published' ? b : a;
        conflictNotes.push(
          `[SOURCE #${official.id}] "${official.title}" is Official Published, whereas [SOURCE #${pending.id}] "${pending.title}" is ${pending.status.replace('_', ' ')} — prioritize the published source and flag any pending/unapproved differences.`,
        );
      }
    }
  }

  const dedupedConflicts = Array.from(new Set(conflictNotes)).slice(0, 3);
  const dedupedRecency = Array.from(new Set(recencyNotes)).slice(0, 3);
  const allNotes = [...dedupedConflicts, ...dedupedRecency];
  return {
    hasConflicts: dedupedConflicts.length > 0,
    conflictNotes: dedupedConflicts,
    recencyNotes: dedupedRecency,
    summaryText: allNotes.join(' '),
  };
}


