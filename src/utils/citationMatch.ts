export interface CitationTargetContext {
  query?: string;
  excerpt?: string;
  citationIndex?: number;
}

export interface MatchedPassage {
  paragraphIndex: number;
  paragraphText: string;
  score: number;
  matchedTerms: string[];
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'are',
  'was',
  'were',
  'have',
  'has',
  'had',
  'not',
  'but',
  'what',
  'when',
  'where',
  'which',
  'who',
  'how',
  'into',
  'onto',
  'over',
  'under',
  'our',
  'your',
  'their',
  'about',
  'can',
  'will',
  'should',
  'would',
  'could',
  'all',
  'any',
  'more',
  'most',
  'such',
  'than',
  'then',
  'them',
  'they',
  'its',
  'also',
  'been',
  'being',
  'there',
  'here',
]);

export function splitDocumentParagraphs(content: string): string[] {
  if (!content) return [];
  return content
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');
}

function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/**
 * Finds the best-matching line/paragraph index inside a document's text content
 * for a clicked AI citation (using excerpt phrase match + token overlap with query).
 */
export function findBestCitationPassage(
  content: string,
  citation?: CitationTargetContext | null,
): MatchedPassage | null {
  if (!content || !citation) return null;
  const excerpt = (citation.excerpt || '').trim();
  const query = (citation.query || '').trim();
  if (!excerpt && !query) return null;

  const lines = splitDocumentParagraphs(content);
  const excerptLower = excerpt.toLowerCase().replace(/\s+/g, ' ');
  // Pick a clean anchor snippet from the excerpt (first 48 chars stripped of ellipsis)
  const cleanSnippet = excerptLower
    .replace(/^\.+|\.+$/g, '')
    .replace(/^["']|["']$/g, '')
    .trim();
  const shortAnchor = cleanSnippet.slice(0, 48).trim();

  const excerptTokens = Array.from(new Set(tokenize(excerpt)));
  const queryTokens = Array.from(new Set(tokenize(query)));
  const combinedTokens = Array.from(new Set([...excerptTokens, ...queryTokens]));

  let best: MatchedPassage | null = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.length < 4) continue;
    const lower = rawLine.toLowerCase().replace(/\s+/g, ' ');

    let score = 0;
    const matchedTerms: string[] = [];

    if (shortAnchor.length >= 12 && lower.includes(shortAnchor)) {
      score += 100;
    } else if (cleanSnippet.length >= 10 && cleanSnippet.includes(lower) && lower.length >= 16) {
      score += 80;
    }

    for (const tok of excerptTokens) {
      if (lower.includes(tok)) {
        score += 4;
        matchedTerms.push(tok);
      }
    }
    for (const tok of queryTokens) {
      if (lower.includes(tok)) {
        score += 2.5;
        if (!matchedTerms.includes(tok)) matchedTerms.push(tok);
      }
    }

    if (combinedTokens.length > 0 && matchedTerms.length > 0) {
      // Bonus for higher proportion of matched unique tokens
      score += (matchedTerms.length / combinedTokens.length) * 10;
    }

    if (score > 0 && (!best || score > best.score)) {
      best = {
        paragraphIndex: i,
        paragraphText: rawLine,
        score,
        matchedTerms,
      };
    }
  }

  return best;
}
