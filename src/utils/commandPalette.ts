/**
 * Pure fuzzy search and ranking helpers for the 1CH ATLAS Global Command Palette (⌘K / Ctrl+K).
 * Keeps ranking deterministic and easily unit-testable without React or DOM dependencies.
 */

export type CommandItemCategory = 'action' | 'screen' | 'document' | 'collection' | 'person';

export interface CommandPaletteItem {
  id: string;
  category: CommandItemCategory;
  title: string;
  subtitle: string;
  keywords?: string[];
  badge?: string;
  shortcut?: string;
  /** Optional priority bonus for high-frequency actions */
  priority?: number;
}

const CATEGORY_ORDER: Record<CommandItemCategory, number> = {
  action: 0,
  screen: 1,
  document: 2,
  collection: 3,
  person: 4,
};

export function scoreCommandItem(item: CommandPaletteItem, rawQuery: string): number {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return (item.priority ?? 0) + (50 - CATEGORY_ORDER[item.category] * 8);
  }

  const title = item.title.toLowerCase();
  const subtitle = item.subtitle.toLowerCase();
  const keywords = (item.keywords ?? []).join(' ').toLowerCase();
  const tokens = query.split(/\s+/).filter(Boolean);

  // Every token must match somewhere in title, subtitle, or keywords.
  for (const token of tokens) {
    if (!title.includes(token) && !subtitle.includes(token) && !keywords.includes(token)) {
      return -1;
    }
  }

  let score = item.priority ?? 0;

  if (title === query) score += 120;
  else if (title.startsWith(query)) score += 90;
  else if (title.includes(query)) score += 60;

  if (subtitle.includes(query)) score += 25;
  if (keywords.includes(query)) score += 20;

  // Token-level word boundary bonuses
  for (const token of tokens) {
    if (title.split(/[\s/\-_]+/).some((word) => word.startsWith(token))) {
      score += 18;
    }
  }

  // Slight category tie-breaker (actions & screens surface before long lists)
  score += Math.max(0, 12 - CATEGORY_ORDER[item.category] * 2);
  return score;
}

export function filterAndRankCommands(
  items: CommandPaletteItem[],
  query: string,
  options?: { limit?: number; perCategoryLimit?: number },
): CommandPaletteItem[] {
  const limit = options?.limit ?? 40;
  const perCategoryLimit = options?.perCategoryLimit ?? 12;

  const scored = items
    .map((item) => ({ item, score: scoreCommandItem(item, query) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const catDiff = CATEGORY_ORDER[a.item.category] - CATEGORY_ORDER[b.item.category];
      if (catDiff !== 0) return catDiff;
      return a.item.title.localeCompare(b.item.title);
    });

  const counts = new Map<CommandItemCategory, number>();
  const result: CommandPaletteItem[] = [];
  for (const entry of scored) {
    const currentCount = counts.get(entry.item.category) ?? 0;
    if (query.trim().length === 0 && currentCount >= perCategoryLimit) {
      continue;
    }
    counts.set(entry.item.category, currentCount + 1);
    result.push(entry.item);
    if (result.length >= limit) break;
  }
  return result;
}
