import { Injectable } from '@nestjs/common';
import { extractDraft, type Extraction } from './extraction.js';
import { alternatives, type Key, type Send } from './providers.js';
import { checkReferences } from './references.js';

@Injectable()
export class VeritasReview {
  readonly extract = extractDraft;

  async analyze(draft: Extraction, approved: readonly (Key | null)[], send: Send, includeRelated = false) {
    if (approved.length !== draft.citations.length)
      throw new RangeError('Expected one decision per citation');
    const refs = approved.flatMap((key, i) =>
      key ? [{ ...key, citation: draft.citations[i]!, position: i + 1 }] : [],
    );
    const { findings, missingFields, warnings, records } = await checkReferences(refs, send);
    if (refs.length < approved.length) {
      warnings.push('Se omitieron referencias sin datos bibliográficos confirmados.');
      missingFields.push('citations');
    }
    if (includeRelated) {
      let failed = false;
      for (const [i, finding] of findings.entries()) {
        if (!finding.recordUrl) continue;
        try {
          finding.alternatives = await alternatives(finding.recordUrl, send);
        } catch {
          failed = true;
          missingFields.push('findings[' + i + '].alternatives');
        }
      }
      if (failed) warnings.push('La consulta de estudios relacionados quedó incompleta.');
    }
    if (draft.partial) missingFields.push('extraction');
    return {
      claims: draft.claims,
      findings,
      records,
      citationCount: approved.length,
      ...(refs.length < approved.length && { citationPositions: refs.map((ref) => ref.position) }),
      warnings: [...draft.warnings, ...warnings],
      missingFields: missingFields.slice(0, 100),
      partial: draft.partial || missingFields.length > 0,
    };
  }
}

export type ReviewResult = Awaited<ReturnType<VeritasReview['analyze']>>;
