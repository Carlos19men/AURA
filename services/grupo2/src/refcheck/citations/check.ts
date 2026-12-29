import { fold, type BibRecord } from '../analysis/parse.js';

type Reference = { referenceId: string; position: number; parsed: BibRecord };
const LIMIT = 5000;

// Capture only markers. Surrounding sentences must never become audit data.
const ieee = /\[(\d{1,5})\]/g;
const apa = /\(([\p{L}’'-]{1,60})(?: et al\.)?,\s{0,4}(\d{4})[a-z]?\)|([\p{L}’'-]{1,60})(?: et al\.)?[ \t]{1,3}\((\d{4})[a-z]?\)/gu;

export function crossCheck(body: string | null, style: string, refs: Reference[]) {
  const missing = new Map<string, number>();
  const cited = new Set<string>();
  let count = 0;
  if (body !== null) {
    const patterns = style === 'ieee' ? [ieee] : style === 'apa' ? [apa] : [ieee, apa];
    for (const pattern of patterns) {
      if (count >= LIMIT) break;
      for (const match of body.matchAll(pattern)) {
        const author = fold(match[1] ?? match[3] ?? '');
        const year = Number(match[2] ?? match[4]);
        const targets = pattern === ieee
          ? refs.filter(r => r.position === Number(match[1]))
          : refs.filter(r => r.parsed.year === year && fold(r.parsed.authors[0]?.split(',')[0] ?? '') === author);
        if (targets.length === 1 && targets[0]) cited.add(targets[0].referenceId);
        else missing.set(match[0], (missing.get(match[0]) ?? 0) + 1);
        if (++count >= LIMIT) break;
      }
    }
  }
  return {
    applicable: body !== null, style,
    citationsWithoutReference: [...missing].map(([marker, occurrences]) => ({ marker, occurrences })),
    uncitedReferences: body === null ? [] : refs.filter(r => !cited.has(r.referenceId))
      .map(({ referenceId, position }) => ({ referenceId, position })),
    truncated: count >= LIMIT,
  };
}
