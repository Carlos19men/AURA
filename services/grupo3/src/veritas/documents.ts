import { Injectable } from '@nestjs/common';
import type { Key } from './providers.js';

export type Draft = { documentId: string; format: 'pdf' | 'docx' | 'txt' };
export const METADATA = Symbol('metadata transport');

// An adapter must verify current ownership, purpose and consent at both reads.
// Only a private, disposable copy may be handed to the extractor.
@Injectable()
export class Documents {
  readonly enabled: boolean = false;
  async size(_owner: string, _id: string): Promise<number | null> {
    return null;
  }
  async read(_owner: string, _id: string, _signal: AbortSignal): Promise<Buffer | null> {
    return null;
  }
}

// Do not fall back to sending raw lines when a citation cannot be parsed.
export function keyFromCitation(citation: string): Key | null {
  const doi = citation.match(/\b10\.\d{4,9}\/[-._;()/:a-z0-9]+/i)?.[0]?.replace(/[.,;]+$/, '');
  if (doi && doi.length <= 255 && !doi.split('/').includes('..')) return { doi };
  const apa = citation.match(/^[\p{L} .,’'-]{1,120}\((\d{4})\)\.\s+([^@.\n]{2,200})\./u);
  if (!apa || !apa[2]?.trim() || Number(apa[1]) < 1000) return null;
  return { title: apa[2].trim(), year: Number(apa[1]) };
}
