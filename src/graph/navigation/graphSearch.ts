/**
 * Search over graph nodes: exact/prefix/substring name matching, path
 * matching, extension matching, language matching, and a lightweight
 * fuzzy fallback — no search library added (the task explicitly asks not
 * to introduce one unless necessary; a subsequence-based fuzzy matcher is
 * ~30 lines and covers what this needs).
 */

export interface SearchableItem {
  id: string;
  /** File/directory name, e.g. "AuthService.ts". */
  label: string;
  /** Root-relative path. */
  path: string;
  /** Lowercased, no leading dot. Omitted for directories/symlinks. */
  extension?: string;
  /** Present only in dependency mode. */
  language?: string;
}

export type SearchMatchReason = 'name' | 'path' | 'extension' | 'language';

export interface SearchMatch {
  id: string;
  score: number;
  matchedOn: SearchMatchReason;
}

/**
 * Subsequence fuzzy match: every character of `query` must appear in
 * `target`, in order, not necessarily contiguous (the same rule VS Code's
 * own Quick Open uses, simplified). Returns a score in roughly the 20-50
 * range — deliberately lower than any of the precise strategies in
 * searchItems, which take priority when they also match — or undefined
 * if `query` isn't a subsequence of `target` at all.
 *
 * Scored on two things: compactness (how spread out the matched
 * characters are — a tight cluster scores higher than characters
 * scattered across the whole string) and position (an earlier match
 * scores higher than one buried deep in the string).
 */
function fuzzyScore(query: string, target: string): number | undefined {
  if (query.length === 0) {
    return undefined;
  }
  let qi = 0;
  let firstMatchIndex = -1;
  let lastMatchIndex = -1;
  for (let ti = 0; ti < target.length && qi < query.length; ti++) {
    if (target[ti] === query[qi]) {
      if (firstMatchIndex === -1) {
        firstMatchIndex = ti;
      }
      lastMatchIndex = ti;
      qi++;
    }
  }
  if (qi < query.length) {
    return undefined;
  }

  const span = lastMatchIndex - firstMatchIndex + 1;
  const compactness = query.length / span; // 1 = perfectly contiguous
  const positionBonus = 1 - firstMatchIndex / Math.max(target.length, 1); // earlier = better
  return Math.round(20 + compactness * 20 + positionBonus * 10);
}

/**
 * Searches `items` for `query`, returning matches sorted best-first. Each
 * item contributes at most one match (its single best-scoring strategy),
 * so a file matching on both name and path shows up once, not twice.
 *
 * A query containing "/" is treated as path-shaped and given a path-match
 * score bonus — matches the task's example ("services/auth" should
 * prioritize matching paths): such a query typically doesn't substring-
 * match any bare filename at all, so the path strategy ends up the only
 * (and therefore top) match regardless of the bonus, but the bonus also
 * helps when a path-shaped query happens to coincide with a filename.
 */
export function searchItems(items: readonly SearchableItem[], query: string): SearchMatch[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }
  const q = trimmed.toLowerCase();
  const looksLikePath = q.includes('/');

  const results: SearchMatch[] = [];

  for (const item of items) {
    const name = item.label.toLowerCase();
    const path = item.path.toLowerCase();
    let best: SearchMatch | undefined;

    const consider = (score: number, matchedOn: SearchMatchReason): void => {
      if (!best || score > best.score) {
        best = { id: item.id, score, matchedOn };
      }
    };

    if (name === q) {
      consider(100, 'name');
    } else if (name.startsWith(q)) {
      consider(90, 'name');
    } else if (name.includes(q)) {
      consider(70, 'name');
    }

    if (path.includes(q)) {
      consider(looksLikePath ? 65 : 60, 'path');
    }

    if (
      item.extension &&
      (item.extension.toLowerCase() === q || `.${item.extension.toLowerCase()}` === q)
    ) {
      consider(55, 'extension');
    }

    if (item.language && item.language.toLowerCase().includes(q)) {
      consider(55, 'language');
    }

    const fuzzy = fuzzyScore(q, name);
    if (fuzzy !== undefined) {
      consider(fuzzy, 'name');
    }

    if (best) {
      results.push(best);
    }
  }

  return results.sort((a, b) => b.score - a.score);
}
