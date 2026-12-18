export const ACTOR_CONTEXT_PORT = Symbol('ACTOR_CONTEXT_PORT');

export type AuthContextMode = 'local_double' | 'platform_auth';

/**
 * Identidad verificada del actor y del servicio solicitante derivada del token Bearer.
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
 * Puerto para resolver el contexto autenticado sin aceptar identidades elegidas por el modelo.
 */
export interface ActorContextPort {
  resolveFromBearerToken(token: string): Promise<AuthenticatedActor | null>;
}
