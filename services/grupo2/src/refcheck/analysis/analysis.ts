import { fingerprint } from '../../shared/fingerprint.js';
import { ProblemException } from '../../shared/problem.js';
import type { Clock } from '../../shared/clock.js';
import type { Entry, StyleHint } from '../intake/analyzer.js';
import { catalog, sources, type Catalog, type Snapshot, type Source } from './catalog.js';
import { fold, parse, type BibRecord } from './parse.js';

export const scoring = { calibrationVersion: 'synthetic-v1', verifiedThreshold: 0.9, doubtfulThreshold: 0.55 };
type Status = 'verified' | 'with_discrepancies' | 'wrong_doi' | 'doubtful' | 'not_found' | 'unverifiable' | 'duplicate';
type Candidate = {
  candidateId: string; source: Source; sourceRecordId: string; record: BibRecord;
  matchProbability: number; url: string | null; retrievedAt: string;
};
type Check = { source: Source; outcome: 'matched' | 'no_match' | 'not_queried' | 'not_configured' | 'unavailable' };

function similarity(a: string, b: string) {
  const left = new Set(fold(a).split(' ').filter(Boolean));
  const right = new Set(fold(b).split(' ').filter(Boolean));
  const hits = [...left].filter(word => right.has(word)).length;
  return 2 * hits / Math.max(1, left.size + right.size);
}

const authors = (r: BibRecord) => r.authors.join('; ');
const sameId = (p: BibRecord, r: BibRecord) => p.doi && r.doi ? p.doi === r.doi : Boolean(p.isbn && p.isbn === r.isbn);
function score(p: BibRecord, r: BibRecord) {
  const title = similarity(p.title ?? '', r.title ?? '');
  const author = similarity(authors(p), authors(r));
  const exact = sameId(p, r);
  if (exact && (!p.title || title >= 0.8)) return p.year && r.year && p.year !== r.year ? 0.97 : 1;
  // An identifier on its own cannot overrule a contradictory title.
  return Math.round(100 * (0.68 * title + 0.22 * author + (p.year && p.year === r.year ? 0.1 : 0))) / 100;
}

export function differences(p: BibRecord, candidate: Candidate): {
  field: keyof BibRecord; writtenValue: string; officialValue: string | null; source: Source;
}[] {
  const fields: (keyof BibRecord)[] = ['doi', 'isbn', 'title', 'authors', 'year', 'container', 'volume', 'pages'];
  return fields.flatMap(field => {
    const value = (record: BibRecord) => field === 'authors' ? authors(record) : record[field];
    const input = value(p);
    const official = value(candidate.record);
    if (!input || !official) return [];
    const writtenValue = String(input);
    const officialValue = String(official);
    const equal = field === 'doi' || field === 'isbn' ? writtenValue === officialValue : fold(writtenValue) === fold(officialValue);
    return equal ? [] : [{ field, writtenValue, officialValue, source: candidate.source }];
  });
}

function diagnose(entry: Entry, provider: Catalog, stamp: string, seen: Map<string, string>, snapshot?: Snapshot) {
  const parsed = parse(entry.rawText);
  const searchable = Boolean(parsed.title || parsed.doi || parsed.isbn);
  const ranked: Candidate[] = [];
  const checkedSources: Check[] = [];
  let resolvedDoi = false;
  let resolved = false;
  for (const source of sources) {
    const index = provider[source];
    if (!searchable || resolved) {
      checkedSources.push({ source, outcome: 'not_queried' });
      continue;
    }
    if (!index) {
      if (source !== 'sib_local') throw new ProblemException('DEPENDENCY_UNAVAILABLE');
      checkedSources.push({ source, outcome: snapshot?.missing ?? 'unavailable' });
      continue;
    }
    let matched = false;
    let hits: ReturnType<typeof index.find>;
    try {
      hits = index.find(parsed);
    } catch {
      if (source !== 'sib_local') throw new ProblemException('DEPENDENCY_UNAVAILABLE');
      checkedSources.push({ source, outcome: 'unavailable' });
      continue;
    }
    for (const { id, record, url } of hits) {
      const probability = score(parsed, record);
      if (probability < scoring.doubtfulThreshold) continue;
      if (parsed.doi && parsed.doi === record.doi) resolvedDoi = true;
      matched = true;
      const key = source + '-' + id;
      const candidateId = key.length > 128 ? source + ':' + fingerprint(id) : key;
      ranked.push({ candidateId, source, sourceRecordId: id, record,
        matchProbability: probability, url: url ?? null, retrievedAt: stamp });
      const exact = parsed.doi ? parsed.doi === record.doi : sameId(parsed, record);
      if (exact && probability >= scoring.verifiedThreshold) resolved = true;
    }
    checkedSources.push({ source, outcome: matched ? 'matched' : 'no_match' });
  }
  ranked.sort((a, b) => b.matchProbability - a.matchProbability || a.candidateId.localeCompare(b.candidateId));
  // Keep the strongest hit for each identified work before capping the student's choices.
  const candidates: Candidate[] = [];
  for (const hit of ranked) {
    if (!candidates.some(other => sameId(hit.record, other.record))) candidates.push(hit);
    if (candidates.length === 5) break;
  }
  const best = candidates[0];
  const next = candidates[1];
  const ambiguous = best && next && best.matchProbability - next.matchProbability < 0.05;
  const matchedRecord = best && best.matchProbability >= scoring.verifiedThreshold && !ambiguous ? best : null;
  const discrepancies = matchedRecord ? differences(parsed, matchedRecord) : [];
  const wrongDoi = Boolean(parsed.doi && (!resolvedDoi || (matchedRecord && matchedRecord.record.doi !== parsed.doi)));
  if (wrongDoi && !discrepancies.some(d => d.field === 'doi')) {
    discrepancies.unshift({ field: 'doi', writtenValue: parsed.doi ?? '', officialValue: matchedRecord?.record.doi ?? null,
      source: matchedRecord?.source ?? 'crossref' });
  }
  const key = matchedRecord ? matchedRecord.record.doi ?? matchedRecord.record.isbn ?? matchedRecord.candidateId : null;
  const duplicateOf = key && !wrongDoi ? seen.get(key) ?? null : null;
  if (key && !wrongDoi && !duplicateOf) seen.set(key, entry.id);
  let status: Status;
  if (!searchable) status = 'unverifiable';
  else if (wrongDoi) status = 'wrong_doi';
  else if (duplicateOf) status = 'duplicate';
  else if (!best) status = 'not_found';
  else if (!matchedRecord) status = 'doubtful';
  else status = discrepancies.length ? 'with_discrepancies' : 'verified';

  return { referenceId: entry.id, position: entry.position, version: 1, rawText: entry.rawText,
    parsed, status, statusBasis: 'automatic', matchProbability: best?.matchProbability ?? null,
    matchedRecord, discrepancies, duplicateOf, candidates, checkedSources,
    needsManualReview: status !== 'verified' && status !== 'duplicate' };
}

export class LocalAnalyzer {
  constructor(private readonly clock: Clock, private readonly provider: Catalog = catalog,
    private readonly readIndex?: (entries: Entry[]) => Promise<Snapshot>) {}

  async analyze(entries: Entry[], hint: StyleHint, report: (completed: number) => Promise<void>) {
    const snapshot = await this.readIndex?.(entries);
    const provider = snapshot ? { ...this.provider, sib_local: snapshot.search } : this.provider;
    const seen = new Map<string, string>();
    const byStatus: Record<Status, number> = {
      verified: 0, with_discrepancies: 0, wrong_doi: 0, doubtful: 0, not_found: 0, unverifiable: 0, duplicate: 0,
    };
    const results: ReturnType<typeof diagnose>[] = [];
    let lastReport = this.clock().getTime();
    for (const entry of entries) {
      const now = this.clock();
      const result = diagnose(entry, provider, now.toISOString(), seen, snapshot);
      byStatus[result.status]++;
      results.push(result);
      if (results.length % 10 === 0 || results.length === entries.length || now.getTime() - lastReport >= 10_000) {
        await report(results.length);
        lastReport = now.getTime();
      }
    }
    const sourceCoverage = sources.map(source => {
      const available = provider[source] && !results.some(result =>
        result.checkedSources.some(check => check.source === source && check.outcome === 'unavailable'));
      const local = source === 'sib_local' && available;
      return { source, state: available ? 'used' : snapshot?.missing ?? 'unavailable',
        dataAsOf: local ? (snapshot ? snapshot.dataAsOf : '2026-12-01T00:00:00Z') : null, basis: local ? 'manual_load' : null };
    });
    const detectedStyle = hint !== 'auto' ? hint : entries.some(e => /^\[\d+\]/.test(e.rawText)) ? 'ieee'
      : entries.some(e => /\(\d{4}[a-z]?\)/i.test(e.rawText)) ? 'apa' : 'unknown';
    const summary = { total: results.length, byStatus, needsManualReview: results.filter(r => r.needsManualReview).length };
    return { detectedStyle, sourceCoverage, scoring, summary, results };
  }
}
export type ReferenceResult = ReturnType<typeof diagnose>;
export type Analysis = Awaited<ReturnType<LocalAnalyzer['analyze']>>;
