export interface FuzzyMatchResult {
  score: number;
  /** Matched character indices in the target string (optional, useful for highlighting) */
  indices: number[];
}

/**
 * Lightweight fuzzy subsequence matcher that rewards prefix, substring, and path-boundary hits.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatchResult | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 1, indices: [] };

  const t = target.toLowerCase();

  if (t === q) {
    return {
      score: 1200,
      indices: Array.from({ length: q.length }, (_, i) => i),
    };
  }

  const subIdx = t.indexOf(q);
  if (subIdx >= 0) {
    const boundaryBonus = subIdx === 0 || /[/\\._\-\s]/.test(t[subIdx - 1]) ? 150 : 0;
    const prefixBonus = subIdx === 0 ? 220 : 0;
    return {
      score: 420 + prefixBonus + boundaryBonus - subIdx * 2 - (t.length - q.length) * 0.25,
      indices: Array.from({ length: q.length }, (_, i) => subIdx + i),
    };
  }

  let qi = 0;
  let score = 0;
  let streak = 0;
  const indices: number[] = [];

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      indices.push(ti);
      streak += 1;
      const isBoundary = ti === 0 || /[/\\._\-\s]/.test(t[ti - 1]);
      score += 12 + streak * 7 + (isBoundary ? 24 : 0);
      qi += 1;
    } else {
      streak = 0;
    }
  }

  if (qi !== q.length) return null;

  // Prefer shorter paths when scores tie
  return {
    score: score - t.length * 0.15,
    indices,
  };
}
