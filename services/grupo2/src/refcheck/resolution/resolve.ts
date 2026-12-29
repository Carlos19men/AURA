import { ProblemException } from '../../shared/problem.js';
import { differences, type ReferenceResult } from '../analysis/analysis.js';

export interface ResolutionInput {
  expectedVersion: number;
  decision: { kind: 'select_candidate'; candidateId: string } | { kind: 'no_candidate_matches' };
}

/** A decision uses the snapshot that was shown to the student, never a fresh lookup. */
export function resolveReference(ref: ReferenceResult, input: ResolutionInput): ReferenceResult {
  if (input.expectedVersion !== ref.version) throw new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
  if (ref.status !== 'doubtful' && ref.statusBasis !== 'student_resolution') throw new ProblemException('STATE_CONFLICT');

  const { decision } = input;
  const next = { ...ref, version: ref.version + 1, statusBasis: 'student_resolution', duplicateOf: null };
  if (decision.kind === 'no_candidate_matches') {
    return { ...next, status: 'not_found', matchedRecord: null, matchProbability: null,
      discrepancies: [], needsManualReview: true };
  }
  const match = ref.candidates.find(candidate => candidate.candidateId === decision.candidateId);
  if (!match) {
    throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', {
      errors: [{ path: '/decision/candidateId', message: 'No es candidato de esta referencia.' }],
    });
  }
  const discrepancies = differences(ref.parsed, match);
  return { ...next, matchedRecord: match, matchProbability: match.matchProbability,
    status: discrepancies.length ? 'with_discrepancies' : 'verified', discrepancies,
    needsManualReview: discrepancies.length > 0 };
}
