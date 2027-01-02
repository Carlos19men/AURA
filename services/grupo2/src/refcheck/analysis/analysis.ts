import { fingerprint } from '../../shared/fingerprint.js';
import { ProblemException } from '../../shared/problem.js';
import type { Clock } from '../../shared/clock.js';
import type { Entry, StyleHint } from '../intake/analyzer.js';
import { catalog, sources, type Catalog, type RecordHit, type Snapshot, type Source } from './catalog.js';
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
const surnames = (r: BibRecord) => r.authors.flatMap(name => fold(name.split(',')[0] ?? '').split(' ')).filter(Boolean);
/** Other authors and another year, under a title that is only similar. */
function isAnother(p: BibRecord, r: BibRecord) {
  const [written, official] = [surnames(p), surnames(r)];
  return fold(p.title ?? '') !== fold(r.title ?? '') && p.year !== null && r.year !== null && p.year !== r.year
    && written.length > 0 && official.length > 0 && !written.some(name => official.includes(name));
}

export function score(p: BibRecord, r: BibRecord) {
  const title = similarity(p.title ?? '', r.title ?? '');
  const author = similarity(authors(p), authors(r));
  const exact = sameId(p, r);
  if (exact && (!p.title || (title >= 0.8 && !isAnother(p, r)))) return p.year && r.year && p.year !== r.year ? 0.97 : 1;
  // An identifier on its own cannot overrule a contradictory entry.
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

/** The written DOI decides between works that look the same, unless the rest of the entry contradicts it. */
const isConfirmed = (p: BibRecord, hit: Candidate) =>
  p.doi !== null && p.doi === hit.record.doi && hit.matchProbability >= scoring.verifiedThreshold;

/** Keeps the strongest hit for each identified work, then caps the student's choices. */
function distinct(hits: Candidate[], parsed: BibRecord) {
  const ranked = hits.toSorted((a, b) => Number(isConfirmed(parsed, b)) - Number(isConfirmed(parsed, a)) || b.matchProbability - a.matchProbability || a.candidateId.localeCompare(b.candidateId));
  const candidates: Candidate[] = [];
  for (const hit of ranked) {
    const same = (other: Candidate) => sameId(hit.record, other.record) || hit.candidateId === other.candidateId;
    if (!candidates.some(same)) candidates.push(hit);
    if (candidates.length === 5) break;
  }
  return candidates;
}

function isSettled(hits: Candidate[], parsed: BibRecord) {
  const [best, next] = distinct(hits, parsed);
  if (best && isConfirmed(parsed, best)) return true;
  if (!best || best.matchProbability < scoring.verifiedThreshold) return false;
  return !next || best.matchProbability - next.matchProbability >= 0.05;
}

const isSearchable = (p: BibRecord) => Boolean(p.title || p.doi || p.isbn);

/** Asks each source in order until one settles which work it is. */
async function search(parsed: BibRecord, provider: Catalog, clock: Clock, signal: AbortSignal, snapshot?: Snapshot) {
  const searchable = isSearchable(parsed);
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
    let hits: readonly RecordHit[] | null;
    try {
      hits = await index.find(parsed, signal);
    } catch {
      signal.throwIfAborted();
      if (source !== 'sib_local') throw new ProblemException('DEPENDENCY_UNAVAILABLE');
      checkedSources.push({ source, outcome: 'unavailable' });
      continue;
    }
    if (!hits) {
      checkedSources.push({ source, outcome: 'not_queried' });
      continue;
    }
    for (const { id, record, url, retrievedAt } of hits) {
      const probability = score(parsed, record);
      if (probability < scoring.doubtfulThreshold) continue;
      if (parsed.doi && parsed.doi === record.doi) resolvedDoi = true;
      matched = true;
      const key = source + '-' + id;
      const candidateId = key.length > 128 ? source + ':' + fingerprint(id) : key;
      ranked.push({ candidateId, source, sourceRecordId: id, record,
        matchProbability: probability, url: url ?? null, retrievedAt: (retrievedAt ?? clock()).toISOString() });
      const exact = parsed.doi ? parsed.doi === record.doi : sameId(parsed, record);
      if (exact && probability >= scoring.verifiedThreshold) resolved = true;
    }
    // Anything short of the same title, authors and year can still have a closer match in the next source.
    if (!parsed.doi && !parsed.isbn && isSettled(ranked, parsed) && ranked.some(hit => hit.matchProbability === 1)) resolved = true;
    checkedSources.push({ source, outcome: matched ? 'matched' : 'no_match' });
  }
  return { candidates: distinct(ranked, parsed), checkedSources, resolvedDoi };
}

function diagnose(entry: Entry, parsed: BibRecord, found: Awaited<ReturnType<typeof search>>, seen: Map<string, string>) {
  const { candidates, checkedSources, resolvedDoi } = found;
  const searchable = isSearchable(parsed);
  const best = candidates[0];
  const matchedRecord = best && isSettled(candidates, parsed) ? best : null;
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

// More than any provider allows at once, so a slow one does not hold back the others.
const parallel = 6;
const heartbeatMs = 10_000;

/** Runs the work in parallel and keeps the order. The first failure stops the rest. */
async function inParallel<T, R>(items: T[], stop: AbortController, run: (item: T, signal: AbortSignal) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      stop.signal.throwIfAborted();
      try {
        results[i] = await run(items[i]!, stop.signal);
      } catch (error) {
        stop.abort(error);
        throw error;
      }
    }
  }));
  return results;
}

export class LocalAnalyzer {
  constructor(private readonly clock: Clock, private readonly provider: Catalog = catalog,
    private readonly readIndex?: (records: BibRecord[]) => Promise<Snapshot>,
    private readonly read: (text: string, signal: AbortSignal) => BibRecord | Promise<BibRecord> = parse) {}

  async analyze(entries: Entry[], hint: StyleHint, report: (completed: number) => Promise<void>) {
    const stop = new AbortController();
    let completed = 0;
    let lastReport = this.clock().getTime();
    let reporting = Promise.resolve();
    // One at a time, because the queue rejects progress that goes back.
    const renew = () => {
      lastReport = this.clock().getTime();
      const done = completed;
      reporting = reporting.then(() => report(done));
      return reporting;
    };
    // A provider can be slower than the reservation of the job. Losing the job stops the calls.
    const heartbeat = setInterval(() => { renew().catch((error: unknown) => stop.abort(error)); }, heartbeatMs);
    try {
      const parsed = await inParallel(entries, stop, async ({ rawText }, signal) => this.read(rawText, signal));
      const snapshot = await this.readIndex?.(parsed);
      const provider = snapshot ? { ...this.provider, sib_local: snapshot.search } : this.provider;
      const found = await inParallel(parsed, stop, async (record, signal) => {
        const result = await search(record, provider, this.clock, signal, snapshot);
        completed++;
        if (completed % 10 === 0 || completed === entries.length || this.clock().getTime() - lastReport >= heartbeatMs) await renew();
        return result;
      });
      return this.summarize(entries, parsed, found, hint, provider, snapshot);
    } finally {
      clearInterval(heartbeat);
    }
  }

  private summarize(entries: Entry[], parsed: BibRecord[], found: Awaited<ReturnType<typeof search>>[], hint: StyleHint,
    provider: Catalog, snapshot?: Snapshot) {
    const seen = new Map<string, string>();
    const byStatus: Record<Status, number> = {
      verified: 0, with_discrepancies: 0, wrong_doi: 0, doubtful: 0, not_found: 0, unverifiable: 0, duplicate: 0,
    };
    // In order, because a repeated work points to its first appearance.
    const results = entries.map((entry, i) => diagnose(entry, parsed[i]!, found[i]!, seen));
    for (const { status } of results) byStatus[status]++;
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
