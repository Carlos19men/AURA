import type { Analysis } from '../analysis/analysis.js';

export type StyleHint = 'apa' | 'ieee' | 'auto';

export interface Entry {
  id: string;
  position: number;
  rawText: string;
}

export interface ReferenceAnalyzer {
  /**
   * Checks the entries of one audit. Call `report` with the number of finished entries well within every 30 seconds:
   * it renews the reservation of the job, and it throws when another worker has taken the job over. A recovered job is
   * analyzed again from its first entry.
   */
  analyze(entries: Entry[], styleHint: StyleHint, report: (completed: number) => Promise<void>): Promise<Analysis>;
}

export const REFERENCE_ANALYZER = Symbol('REFERENCE_ANALYZER');
