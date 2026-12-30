import { Injectable } from '@nestjs/common';
import type {
  ActorContextPort,
  AuthenticatedActor,
} from '../../application/ports/actor-context.port.js';
import {
  AuthContextMode,
  SyncacademiaScope,
} from '../../domain/syncacademia.enums.js';
import { LocalDoubleDefaults } from '../../syncacademia.constants.js';

const PRESET_TOKEN = {
  STUDENT_PRIMARY: 'local-student-001',
  STUDENT_SECONDARY: 'local-student-002',
  STUDENT_READONLY: 'local-readonly-001',
  ADMIN_PRIMARY: 'local-admin-001',
} as const;

const FIXTURE_ACTOR_ID = {
  PRIMARY: 'fixture-student-001',
  SECONDARY: 'fixture-student-002',
  ADMIN: 'fixture-admin-001',
} as const;

const FIXTURE_DISPLAY_NAME = {
  PRIMARY: 'Fixture Student',
  SECONDARY: 'Fixture Other Student',
  READONLY: 'Fixture Readonly Student',
  ADMIN: 'Fixture Admin',
} as const;

const LOCAL_NAMED_ACTORS: Record<
  string,
  Omit<AuthenticatedActor, 'correlationId'>
> = {
  [PRESET_TOKEN.STUDENT_PRIMARY]: {
    actorId: FIXTURE_ACTOR_ID.PRIMARY,
    displayName: FIXTURE_DISPLAY_NAME.PRIMARY,
    scopes: [SyncacademiaScope.WRITE, SyncacademiaScope.READ],
    serviceId: LocalDoubleDefaults.SERVICE_ID,
    authMode: AuthContextMode.LOCAL_DOUBLE,
  },
  [PRESET_TOKEN.STUDENT_SECONDARY]: {
    actorId: FIXTURE_ACTOR_ID.SECONDARY,
    displayName: FIXTURE_DISPLAY_NAME.SECONDARY,
    scopes: [SyncacademiaScope.WRITE, SyncacademiaScope.READ],
    serviceId: LocalDoubleDefaults.SERVICE_ID,
    authMode: AuthContextMode.LOCAL_DOUBLE,
  },
  [PRESET_TOKEN.STUDENT_READONLY]: {
    actorId: FIXTURE_ACTOR_ID.PRIMARY,
    displayName: FIXTURE_DISPLAY_NAME.READONLY,
    scopes: [SyncacademiaScope.READ],
    serviceId: LocalDoubleDefaults.SERVICE_ID,
    authMode: AuthContextMode.LOCAL_DOUBLE,
  },
  [PRESET_TOKEN.ADMIN_PRIMARY]: {
    actorId: FIXTURE_ACTOR_ID.ADMIN,
    displayName: FIXTURE_DISPLAY_NAME.ADMIN,
    scopes: [
      SyncacademiaScope.ADMIN,
      SyncacademiaScope.WRITE,
      SyncacademiaScope.READ,
    ],
    serviceId: LocalDoubleDefaults.SERVICE_ID,
    authMode: AuthContextMode.LOCAL_DOUBLE,
  },
};

/**
 * Controlled local double resolving verified actor identity from synthetic
 * Bearer tokens during development and automated testing.
 */
@Injectable()
export class LocalActorContextAdapter implements ActorContextPort {
  resolveFromBearerToken(token: string): Promise<AuthenticatedActor | null> {
    const trimmed = token.trim();
    if (!trimmed) {
      return Promise.resolve(null);
    }

    const preset = LOCAL_NAMED_ACTORS[trimmed];
    if (preset) {
      return Promise.resolve({
        ...preset,
        scopes: [...preset.scopes],
        correlationId: `${LocalDoubleDefaults.CORRELATION_ID_PREFIX}${trimmed}`,
      });
    }

    if (trimmed.startsWith(LocalDoubleDefaults.SYNTHETIC_TOKEN_PREFIX)) {
      return Promise.resolve(this.resolveSyntheticToken(trimmed));
    }

    return Promise.resolve(null);
  }

  private resolveSyntheticToken(trimmed: string): AuthenticatedActor | null {
    const parts = trimmed.split(LocalDoubleDefaults.SYNTHETIC_TOKEN_DELIMITER);
    if (parts.length !== LocalDoubleDefaults.SYNTHETIC_TOKEN_PARTS) {
      return null;
    }

    const actorId = parts[1] ?? '';
    const rawScopes = parts[2] ?? '';
    const isValidActorId =
      LocalDoubleDefaults.SAFE_ACTOR_ID_PATTERN.test(actorId);
    if (!isValidActorId || rawScopes.length === 0) {
      return null;
    }

    const scopes = rawScopes
      .split(LocalDoubleDefaults.SYNTHETIC_SCOPE_DELIMITER)
      .map((scope) => scope.trim())
      .filter((scope) => LocalDoubleDefaults.SAFE_SCOPE_PATTERN.test(scope));
    if (scopes.length === 0) {
      return null;
    }

    return {
      actorId,
      scopes,
      serviceId: LocalDoubleDefaults.SERVICE_ID,
      authMode: AuthContextMode.LOCAL_DOUBLE,
      correlationId: `${LocalDoubleDefaults.CORRELATION_ID_PREFIX}${actorId}`,
    };
  }
}
