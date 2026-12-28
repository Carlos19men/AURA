import { Injectable } from '@nestjs/common';
import {
  DelegatedAudience,
  DelegatedAuthDefaults,
} from '../../../common/auth/delegated-auth.constants.js';
import { PlatformDelegatedTokenVerifierService } from '../../../common/auth/platform-delegated-token-verifier.service.js';
import type {
  ActorContextPort,
  AuthenticatedActor,
} from '../../application/ports/actor-context.port.js';
import { AuthContextMode } from '../../domain/syncacademia.enums.js';
import { LocalActorContextAdapter } from './local-actor-context.adapter.js';

/**
 * Actor context adapter that verifies signed delegated Bearer JWTs from
 * `chat-api` for audience `g1.syncacademia`.
 *
 * In integrated mode (`G1_AUTH_MODE=integrated` / `platform_auth`), synthetic
 * local tokens are unconditionally rejected. In `local_double` mode, non-JWT
 * local development tokens delegate to `LocalActorContextAdapter`.
 */
@Injectable()
export class PlatformActorContextAdapter implements ActorContextPort {
  constructor(
    private readonly tokenVerifier: PlatformDelegatedTokenVerifierService,
    private readonly localFallback: LocalActorContextAdapter,
  ) {}

  async resolveFromBearerToken(
    token: string,
  ): Promise<AuthenticatedActor | null> {
    const trimmed = token.trim();
    if (!trimmed) {
      return null;
    }

    if (this.tokenVerifier.isIntegratedMode()) {
      return this.verifyDelegatedToken(trimmed);
    }

    const isJwtShape =
      trimmed.split(DelegatedAuthDefaults.JWT_SEGMENT_SEPARATOR).length ===
      DelegatedAuthDefaults.JWT_SEGMENT_COUNT;
    if (isJwtShape) {
      return this.verifyDelegatedToken(trimmed);
    }

    return this.localFallback.resolveFromBearerToken(trimmed);
  }

  private verifyDelegatedToken(token: string): AuthenticatedActor | null {
    const result = this.tokenVerifier.verifyBearerToken(
      token,
      DelegatedAudience.SYNCACADEMIA,
    );
    if (!result.ok) {
      return null;
    }

    return {
      actorId: result.identity.subject,
      scopes: result.identity.scopes,
      serviceId: result.identity.serviceId,
      authMode: AuthContextMode.PLATFORM_AUTH,
      correlationId: result.identity.jti,
    };
  }
}
