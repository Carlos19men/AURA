import { unavailable } from '../../operations/database.js';
import type { ReferenceResult } from './analysis.js';

type Diagnosis = Omit<ReferenceResult, 'position' | 'referenceId' | 'rawText'>;
export type Entry = { id: string; position: number; raw_text: string; diagnosis: Diagnosis | null };

export function restore(row: Entry): ReferenceResult {
  // RC-01 allowed a snapshot without diagnoses. Do not invent one during a read.
  if (!row.diagnosis) return unavailable();
  return { ...row.diagnosis, referenceId: row.id, position: row.position, rawText: row.raw_text };
}
