export const policies = {
  refcheck_iniciar_auditoria: { service: 'g2.refcheck', unit: 'references', seconds: 600, resource: 'audit' },
  boomerang_iniciar_ronda: { service: 'g2.boomerang', unit: 'participants', seconds: 1800, resource: 'round' },
  boomerang_eliminar_datos: { service: 'g2.boomerang', unit: 'steps', seconds: 86400, resource: null },
} as const;

export type Kind = keyof typeof policies;
// Failures caused by the student's source. Retrying without changing it fails again.
const sourceFailures = ['INVALID_OR_INSUFFICIENT_INPUT', 'NO_PARSEABLE_REFERENCES', 'TOO_MANY_REFERENCES',
  'DOCUMENT_TOO_LARGE', 'REFERENCES_SECTION_NOT_FOUND', 'EXTERNAL_AUTHORIZATION_REQUIRED'] as const;
export type SourceFailure = (typeof sourceFailures)[number];
export type Failure = 'INTERNAL_ERROR' | 'PROCESSING_DEADLINE_EXCEEDED' | 'DEPENDENCY_UNAVAILABLE' | 'STATE_CONFLICT' | SourceFailure;

/** Ends a job with a code from the contract's job error list, which HTTP responses do not use. */
export class JobFailure extends Error {
  constructor(readonly code: SourceFailure) {
    super(code);
  }
}

export const week = 7 * 86400_000;
export const prefix = (kind: Kind) => '/api/v1/' + policies[kind].service.slice(3);

export function accepted(kind: Kind, id: string) {
  return { operationId: id, status: 'queued' as const, statusUrl: prefix(kind) + '/operaciones/' + id };
}

export function outcome(kind: Kind, id: string, resourceId: string | null, failure?: Failure) {
  const resource = policies[kind].resource;
  if (failure) {
    const invalid = sourceFailures.some((code) => code === failure);
    return { status: 'failed', resultRefs: [], error: {
      code: failure, type: 'about:blank', title: 'Trabajo fallido', requestId: id,
      detail: 'El trabajo no pudo finalizar.', instance: accepted(kind, id).statusUrl,
      status: failure === 'STATE_CONFLICT' ? 409 : failure === 'EXTERNAL_AUTHORIZATION_REQUIRED' ? 403 : failure === 'DOCUMENT_TOO_LARGE' ? 413 : invalid ? 422 : failure === 'INTERNAL_ERROR' ? 500 : failure === 'DEPENDENCY_UNAVAILABLE' ? 503 : 504,
      retryable: !invalid && failure !== 'STATE_CONFLICT',
    } };
  }
  if (resource ? !resourceId || !/^[A-Za-z0-9_.:-]{1,128}$/.test(resourceId) || ['.', '..'].includes(resourceId) : resourceId !== null) {
    throw new Error('Invalid result reference');
  }
  const path = resource === 'audit' ? '/auditorias/' : '/rondas/';
  return { status: 'succeeded', error: null, resultRefs: resource ? [
    { kind: resource, resourceId, url: prefix(kind) + path + resourceId },
  ] : [] };
}
