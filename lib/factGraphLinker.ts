import type { PgQueryable } from '@/lib/repositories/types';
import type { CategoryId } from '@/types/fact';

export const MAX_RELATED_SLUGS = 3;
export const MAX_SERIES_CLUSTER_SIZE = 7;

export interface GraphCandidateRow {
  slug: string;
  category: string;
  title_en?: string | null;
  summary_en?: string | null;
  series_slug?: string | null;
  likes_count?: number | null;
}

export interface FactGraphLinks {
  relatedSlugs: string[];
  seriesSlug: string;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'your',
  'have',
  'were',
  'they',
  'what',
  'when',
  'where',
  'which',
  'about',
  'more',
  'than',
  'over',
  'under',
  'most',
  'some',
  'very',
  'only',
  'also',
  'does',
  'can',
  'not',
]);

function tokenizeForGraph(text: string): Set<string> {
  const tokens = new Set<string>();
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/);
  for (const tok of clean) {
    if (tok.length >= 4 && !STOP_WORDS.has(tok)) {
      tokens.add(tok);
    }
  }
  return tokens;
}

/**
 * Pure deterministic linker: picks up to 3 verified related_slugs and assigns
 * a series_slug when a category cluster has fewer than 7 cards (otherwise starts
 * the next numbered cluster for that category).
 */
export function pickRelatedSlugsAndSeries(
  input: {
    slug: string;
    category: CategoryId | string;
    titleEn?: string;
    summaryEn?: string;
  },
  existingRows: GraphCandidateRow[]
): FactGraphLinks {
  const selfSlug = input.slug.trim();
  const targetTokens = tokenizeForGraph(`${input.titleEn || ''} ${input.summaryEn || ''}`);

  const uniquePeers = new Map<string, GraphCandidateRow>();
  for (const row of existingRows) {
    const rowSlug = String(row.slug || '').trim();
    if (!rowSlug || rowSlug === selfSlug || uniquePeers.has(rowSlug)) continue;
    uniquePeers.set(rowSlug, row);
  }

  const scored = Array.from(uniquePeers.values()).map((row) => {
    const sameCategory = row.category === input.category ? 1 : 0;
    const peerTokens = tokenizeForGraph(`${row.title_en || ''} ${row.summary_en || ''}`);
    let overlap = 0;
    for (const tok of targetTokens) {
      if (peerTokens.has(tok)) overlap += 1;
    }
    const likes = Number(row.likes_count ?? 0);
    const score = sameCategory * 100 + overlap * 15 + Math.min(likes, 50) * 0.1;
    return {
      slug: String(row.slug).trim(),
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
  const relatedSlugs = scored.slice(0, MAX_RELATED_SLUGS).map((item) => item.slug);

  // Count existing series_slug clusters in this category
  const clusterCounts = new Map<string, number>();
  for (const row of uniquePeers.values()) {
    if (row.category !== input.category) continue;
    const s = typeof row.series_slug === 'string' ? row.series_slug.trim() : '';
    if (!s) continue;
    clusterCounts.set(s, (clusterCounts.get(s) ?? 0) + 1);
  }

  // Prefer filling an existing category cluster with < 7 cards (largest incomplete first)
  const incompleteClusters = Array.from(clusterCounts.entries())
    .filter(([, count]) => count < MAX_SERIES_CLUSTER_SIZE)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  let seriesSlug: string;
  if (incompleteClusters.length > 0) {
    seriesSlug = incompleteClusters[0][0];
  } else {
    const basePrefix = `${input.category}-series-`;
    let nextNum = 1;
    while (clusterCounts.has(`${basePrefix}${nextNum}`)) {
      nextNum += 1;
    }
    seriesSlug = `${basePrefix}${nextNum}`;
  }

  return { relatedSlugs, seriesSlug };
}

/**
 * Queries Postgres for verified candidate facts and resolves deterministic
 * `related_slugs` (up to 3 verified slugs) and `series_slug` (cluster < 7 cards).
 */
export async function resolveFactGraphLinks(
  pool: Pick<PgQueryable, 'query'>,
  input: {
    slug: string;
    category: CategoryId | string;
    titleEn?: string;
    summaryEn?: string;
  }
): Promise<FactGraphLinks> {
  const res = await pool.query<GraphCandidateRow>(
    `SELECT slug, category, title_en, summary_en, series_slug, likes_count
     FROM facts
     WHERE slug <> $1
       AND COALESCE(NULLIF(TRIM(verification_status), ''), 'verified') = 'verified'
     ORDER BY (category = $2) DESC, likes_count DESC, created_at DESC
     LIMIT 80`,
    [input.slug, input.category]
  );

  return pickRelatedSlugsAndSeries(input, res.rows);
}
