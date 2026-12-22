import { uniqueCitationDois } from './documents.js';
import type { Extraction } from './extraction.js';
import { normalizeDoi } from './providers.js';
import type { ReviewResult } from './review.js';

type ReadPassage = (doi: string) => Promise<{ doi: string; locator: string; text: string } | null>;
const unknown = { state: 'undetermined' } as const;
const sentences = new Intl.Segmenter('es', { granularity: 'sentence' });
const normalize = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ');

// A-05 experiment only. The caller supplies an authorized reader. A literal match locates
// a candidate for human review. It never changes a finding or certifies a claim.
export async function inspectPassage(
  draft: Extraction,
  review: ReviewResult,
  index: number,
  read: ReadPassage,
) {
  const claim = draft.claims[index];
  if (!claim || draft.partial || review.claims[index] !== claim) return unknown;
  const match = /^([^[\]]+?)\s+\[(\d+)\]([.!]?)$/u.exec(claim);
  if (!match) return unknown;
  const citation = Number(match[2]);
  const labels = draft.citationNumbers ?? [];
  const position = labels.indexOf(citation);
  if (
    !Number.isSafeInteger(citation) ||
    citation < 1 ||
    position < 0 ||
    labels.lastIndexOf(citation) !== position
  )
    return unknown;
  const reference = draft.citations[position];
  const doi = uniqueCitationDois(draft.citations)[position];
  if (!reference || !doi) return unknown;
  const i = review.findings.findIndex((item) => item.citation === reference);
  const finding = review.findings[i];
  const work = review.records[i];
  if (work?.doi !== doi || finding?.match !== 'matched' || finding.notice !== 'none_reported') return unknown;
  try {
    const passage = await read(doi);
    if (!passage?.locator.trim() || normalizeDoi(passage.doi) !== doi) return unknown;
    const sentence = normalize(match[1]! + match[3]!);
    for (const part of sentences.segment(passage.text)) {
      if (normalize(part.segment) === sentence)
        return { state: 'passage_found' as const, citation, doi, locator: passage.locator };
    }
  } catch {
    return unknown;
  }
  return unknown;
}
