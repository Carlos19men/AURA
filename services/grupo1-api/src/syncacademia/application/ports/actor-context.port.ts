import type { AuthContextMode } from '../../domain/syncacademia.enums.js';

/** Injection token for the authenticated actor resolution port. */
export const ACTOR_CONTEXT_PORT = Symbol('ACTOR_CONTEXT_PORT');

/**
 * Verified identity of the requesting actor and calling service derived from
 * the platform Bearer authentication token.
 */
export interface AuthenticatedActor {
  actorId: string;
  displayName?: string;
  scopes: string[];
  serviceId: string;
  authMode: AuthContextMode;
  correlationId: string;
}

/**
 * Port resolving authenticated actor identity without trusting caller-chosen
 * identity fields in request payloads.
 */
export interface ActorContextPort {
  resolveFromBearerToken(token: string): Promise<AuthenticatedActor | null>;
}
