import { fold, type BibRecord } from '../analysis/parse.js';

type Reference = { referenceId: string; position: number; parsed: BibRecord };
const LIMIT = 5000;
const name = /^[\p{L}\p{M}’'-]{1,60}(?:[ \t]{1,3}[\p{L}\p{M}’'-]{1,35}){0,3}$/u;
const locator = /,\s*pp?\.\s*\d+(?:\s*[-–—]\s*\d+)?$/i;
const family = (author: string) => fold(author.split(',')[0] ?? '');
const key = (who: string, year: number | null) => year + '/' + who;

// Extend a narrative marker to the left only when a surname in the bibliography confirms it.
function narrative(prefix: string, families: Set<string>) {
  const suffix = /(?:\s+et al\.)?\s*$/i.exec(prefix)?.[0] ?? '';
  const end = prefix.length - suffix.length;
  let start = end;
  let result = '';
  for (let i = 0; i < 4; i++) {
    const word = /[\p{L}\p{M}’'-]{1,60}[ \t]{0,3}$/u.exec(prefix.slice(0, start))?.[0];
    if (!word) break;
    start -= word.length;
    const candidate = prefix.slice(start, end);
    if (!result || families.has(fold(candidate))) result = candidate;
  }
  if (!result) return null;
  const before = prefix.slice(0, end - result.length);
  const join = /\s+(?:&|y|and)\s+$/i.exec(before)?.[0];
  if (join) {
    const left = before.slice(0, -join.length);
    const first = [...families].filter(f => f && (' ' + fold(left)).endsWith(' ' + f))
      .sort((a, b) => b.length - a.length)[0];
    if (first) {
      const words = left.trim().split(/\s+/).slice(-first.split(' ').length).join(' ');
      if (fold(words) === first) result = words + join + result;
    }
  }
  return result + suffix;
}

export function inspectCitations(body: string | null, style: string, refs: Reference[]) {
  const missing = new Map<string, number>();
  const cited = new Set<string>();
  let count = 0;
  let incomplete = false;
  function orphan(marker: string) {
    if (marker.length > 200) incomplete = true;
    else missing.set(marker, (missing.get(marker) ?? 0) + 1);
  }
  if (body !== null && style !== 'apa') {
    const positions = new Map(refs.map(r => [r.position, r.referenceId]));
    // Count expanded positions against the same budget. Keep the written bracket once per occurrence.
    for (const [marker] of body.matchAll(/\[\s*\d[^[\]]*\](?:\s*[-–—]\s*\[\d{1,5}\])?/g)) {
      if (count >= LIMIT) break;
      const items = marker.slice(1, -1).replace(/\]\s*[-–—]\s*\[/, '-').replace(locator, '').split(/[,;]/);
      let unmatched = false;
      let malformed = false;
      for (const item of items) {
        if (count >= LIMIT) break;
        const range = /^(\d{1,5})(?:\s*[-–—]\s*(\d{1,5}))?$/.exec(item.trim());
        const low = Number(range?.[1]);
        const high = Number(range?.[2] ?? low);
        if (!range || low > high) {
          malformed = true;
          incomplete = true;
          continue;
        }
        for (let n = low; n <= high && count < LIMIT; n++, count++) {
          const target = positions.get(n);
          if (target) cited.add(target);
          else unmatched = true;
        }
      }
      if (unmatched && !malformed) orphan(marker);
    }
  }
  if (body !== null && style !== 'ieee' && count < LIMIT) {
    const families = new Set<string>();
    const byAuthor = new Map<string, Reference[]>();
    for (const ref of refs) {
      const first = family(ref.parsed.authors[0] ?? '');
      if (!first) continue;
      families.add(first);
      const k = key(first, ref.parsed.year);
      const group = byAuthor.get(k) ?? [];
      group.push(ref);
      byAuthor.set(k, group);
    }
    for (const match of body.matchAll(/\(([^()]*)\)/g)) {
      if (count >= LIMIT) break;
      const inside = match[1] ?? '';
      if (!/\b\d{4}[a-z]?\b/i.test(inside)) continue;
      const works = inside.split(';');
      for (const work of works) {
        if (count >= LIMIT) break;
        const value = work.trim().replace(locator, '');
        const pair = /^(?:(.{1,190}),\s*)?(\d{4})[a-z]?$/iu.exec(value);
        const prefix = !pair?.[1] && works.length === 1
          ? narrative(body.slice(Math.max(0, match.index - 200), match.index), families) : null;
        const authors = (pair?.[1] ?? prefix ?? '').trim().replace(/\s+et al\.$/i, '').split(/\s+(?:&|y|and)\s+/i);
        if (!pair || !authors.every(a => name.test(a))) {
          incomplete = true;
          continue;
        }
        count++;
        const marker = prefix ? prefix + match[0] : works.length === 1 ? match[0] : work.trim();
        const options = byAuthor.get(key(fold(authors[0] ?? ''), Number(pair[2]))) ?? [];
        const exact = authors.length > 1 ? options.filter(ref =>
          authors.every((author, i) => family(ref.parsed.authors[i] ?? '') === fold(author))) : options;
        // A unique first-author/year match is provisional when extraction missed coauthors.
        const candidates = exact.length ? exact : options.filter(r => r.parsed.authors.length === 1);
        if (candidates.length === 1 && candidates[0]) {
          cited.add(candidates[0].referenceId);
          if (!exact.length) incomplete = true;
        } else {
          if (options.length) incomplete = true;
          orphan(marker);
        }
      }
    }
  }
  const report = {
    applicable: body !== null, style,
    citationsWithoutReference: [...missing].map(([marker, occurrences]) => ({ marker, occurrences })),
    uncitedReferences: body === null ? [] : refs.filter(r => !cited.has(r.referenceId))
      .map(({ referenceId, position }) => ({ referenceId, position })),
    truncated: count >= LIMIT,
  };
  return { report, incomplete: incomplete || report.truncated };
}

export function crossCheck(body: string | null, style: string, refs: Reference[]) {
  return inspectCitations(body, style, refs).report;
}
