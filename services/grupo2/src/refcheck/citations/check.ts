import { fold, type BibRecord } from '../analysis/parse.js';

type Reference = { referenceId: string; position: number; parsed: BibRecord };
const LIMIT = 5000;

// Capture only markers. Surrounding sentences must never become audit data.
const ieee = /\[(\d{1,5})\]/g;
const apa = /\(([\p{L}\p{M}’'-]{1,60}(?:[ \t]{1,3}[\p{L}\p{M}’'-]{1,35}){0,3})(?: et al\.)?,\s{0,4}(\d{4})[a-z]?\)|([\p{L}\p{M}’'-]{1,60})(?: et al\.)?[ \t]{1,3}\((\d{4})[a-z]?\)/gu;

// Only extend a narrative marker to the left when the bibliography confirms the full surname.
function narrative(body: string, match: RegExpExecArray, families: Set<string>) {
  let start = match.index;
  let name = match[3] ?? '';
  let result = { family: fold(name), marker: match[0] };
  for (let i = 0; i < 3; i++) {
    const word = /[\p{L}\p{M}’'-]{1,35}[ \t]{1,3}$/u.exec(body.slice(Math.max(0, start - 73), start))?.[0];
    if (!word) break;
    start -= word.length;
    name = word + name;
    const family = fold(name);
    if (families.has(family)) result = { family, marker: body.slice(start, match.index + match[0].length) };
  }
  return result;
}

export function crossCheck(body: string | null, style: string, refs: Reference[]) {
  const missing = new Map<string, number>();
  const cited = new Set<string>();
  let count = 0;
  if (body !== null) {
    const families = new Set<string>();
    const targets = new Map<string, string | null>();
    for (const ref of refs) {
      const family = fold(ref.parsed.authors[0]?.split(',')[0] ?? '');
      families.add(family);
      const key = ref.parsed.year + '/' + family;
      targets.set(key, targets.has(key) ? null : ref.referenceId);
      targets.set(String(ref.position), ref.referenceId);
    }
    const patterns = style === 'ieee' ? [ieee] : style === 'apa' ? [apa] : [ieee, apa];
    for (const pattern of patterns) {
      if (count >= LIMIT) break;
      for (const match of body.matchAll(pattern)) {
        const { family, marker } = match[3] ? narrative(body, match, families)
          : { family: fold(match[1] ?? ''), marker: match[0] };
        const key = pattern === ieee ? String(Number(match[1])) : Number(match[2] ?? match[4]) + '/' + family;
        const target = targets.get(key);
        if (target) cited.add(target);
        else missing.set(marker, (missing.get(marker) ?? 0) + 1);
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
