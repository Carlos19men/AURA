import { Injectable } from '@nestjs/common';
import {
  ActorContextPort,
  AuthenticatedActor,
} from '../ports/actor-context.port.js';

const LOCAL_NAMED_ACTORS: Record<string, Omit<AuthenticatedActor, 'correlationId'>> = {
  'local-student-001': {
    actorId: 'fixture-student-001',
    displayName: 'Fixture Student',
    scopes: ['syncacademia:write', 'syncacademia:read'],
    serviceId: 'platform-local-double',
    authMode: 'local_double',
  },
  'local-student-002': {
    actorId: 'fixture-student-002',
    displayName: 'Fixture Other Student',
    scopes: ['syncacademia:write', 'syncacademia:read'],
    serviceId: 'platform-local-double',
    authMode: 'local_double',
  },
  'local-readonly-001': {
    actorId: 'fixture-student-001',
    displayName: 'Fixture Readonly Student',
    scopes: ['syncacademia:read'],
    serviceId: 'platform-local-double',
    authMode: 'local_double',
  },
};

const SAFE_ACTOR_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const SAFE_SCOPE_PATTERN = /^[a-z0-9:_-]{1,64}$/;

/**
 * Doble local controlado para resolver identidad verificada a partir de tokens Bearer sintéticos.
 */
@Injectable()
export class LocalActorContextAdapter implements ActorContextPort {
  async resolveFromBearerToken(
    token: string,
  ): Promise<AuthenticatedActor | null> {
    const trimmed = token.trim();
    if (!trimmed) {
      return null;
    }

    const preset = LOCAL_NAMED_ACTORS[trimmed];
    if (preset) {
      return {
        ...preset,
        scopes: [...preset.scopes],
        correlationId: `corr-${trimmed}`,
      };
    }

    if (trimmed.startsWith('local:')) {
      const parts = trimmed.split(':');
      if (parts.length !== 3) {
        return null;
      }
      const actorId = parts[1] ?? '';
      const rawScopes = parts[2] ?? '';
      if (!SAFE_ACTOR_ID_PATTERN.test(actorId) || rawScopes.length === 0) {
        return null;
      }
      const scopes = rawScopes
        .split(',')
        .map((scope) => scope.trim())
        .filter((scope) => SAFE_SCOPE_PATTERN.test(scope));
      if (scopes.length === 0) {
        return null;
      }
      return {
        actorId,
        scopes,
        serviceId: 'platform-local-double',
        authMode: 'local_double',
        correlationId: `corr-${actorId}`,
      };
    }

    return null;
  }
}
