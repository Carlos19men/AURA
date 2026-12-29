import { Injectable, Logger } from '@nestjs/common';
import { Fault } from '../shared/http.js';
import { timedRead } from '../shared/provider-read.js';
import { normalizeDoi, type Key } from './providers.js';

export type Draft = { documentId: string; format: 'pdf' | 'docx' | 'txt' };
export const METADATA = Symbol('metadata transport');

// AURA checks ownership, purpose and consent at reservation and again at read time.
// Return the size only after scheduling expiry of a job-specific temporary copy.
@Injectable()
export class Documents {
  readonly enabled: boolean = false;
  async reserve(_owner: string, _documentId: string, _job: string, _deleteBy: Date): Promise<number | null> {
    return null;
  }
  async read(_owner: string, _job: string, _signal: AbortSignal): Promise<Buffer | null> {
    return null;
  }
  // Idempotent. The original student document is outside this adapter's write scope.
  async release(_owner: string, _job: string, _signal: AbortSignal): Promise<void> {}
}

export async function releaseDraft(documents: Documents, owner: string, job: string) {
  try {
    await timedRead(
      (signal) => documents.release(owner, job, signal),
      undefined,
      1000,
      () => new Fault(503, 'DOCUMENT_RELEASE_TIMEOUT'),
    );
  } catch {
    Logger.warn('Temporary draft release could not be confirmed. Platform expiry remains in effect.');
  }
}

const doiPattern = /\b10\.\d{4,9}\/[-._;()/:a-z0-9]+/gi;
const trimDoi = (raw: string) => raw.replace(/[.,;]+$/, '');

// Do not fall back to sending raw lines when a citation cannot be parsed.
export function keyFromCitation(citation: string): Key | null {
  const doi = trimDoi(citation.match(doiPattern)?.[0] ?? '');
  if (doi && doi.length <= 255 && !doi.split('/').includes('..')) return { doi };
  const apa = citation.match(/^[\p{L} .,’'-]{1,120}\((\d{4})\)\.\s+([^@.\n]{2,200})\./u);
  if (!apa || !apa[2]?.trim() || Number(apa[1]) < 1000) return null;
  return { title: apa[2].trim(), year: Number(apa[1]) };
}

// Resolve uniqueness against the entire draft, including entries omitted from the review.
export function uniqueCitationDois(citations: readonly string[]) {
  const counts = new Map<string, number>();
  const ids = citations.map((citation) => {
    const matches = citation.match(doiPattern) ?? [];
    let id: string | null = null;
    for (const raw of matches) {
      try {
        id = normalizeDoi(trimDoi(raw));
        counts.set(id, (counts.get(id) ?? 0) + 1);
      } catch {
        id = null;
      }
    }
    return citation.match(/\b10\.\d{4,9}\//g)?.length === 1 ? id : null;
  });
  return ids.map((id) => (id && counts.get(id) === 1 ? id : null));
}
