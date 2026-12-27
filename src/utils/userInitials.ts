/**
 * Computes clean 1-2 character avatar initials from a user display name.
 * Strips parenthetical suffixes (e.g. "Demo Admin (Test)" -> "DA") and
 * leading/trailing punctuation so avatars never render malformed characters like "D(".
 */
export function computeUserInitials(name?: string | null, fallback = '1C'): string {
  const safeFallback = (fallback || '1C').trim().slice(0, 2).toUpperCase() || '1C';
  if (!name || typeof name !== 'string') return safeFallback;

  // Strip parenthetical annotations such as "(Test)", "(Admin)", "(SG)"
  const withoutParens = name.replace(/\([^)]*\)/g, ' ').trim();
  const extractWords = (input: string): string[] =>
    input
      .split(/\s+/)
      .map((token) => token.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
      .filter((token) => /[A-Za-z0-9]/.test(token));

  let words = extractWords(withoutParens);
  // If the entire string was inside parentheses (e.g. "(Test)"), fall back to cleaned tokens
  if (words.length === 0) {
    words = extractWords(name.replace(/[()]/g, ' '));
  }
  if (words.length === 0) return safeFallback;
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}
