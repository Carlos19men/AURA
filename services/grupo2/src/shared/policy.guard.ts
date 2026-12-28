import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from './clock.js';
import { APP_CONFIG, type AppConfig } from './config.js';
import { ContractValidator } from './contract-validator.js';
import { type ApiRequest, headerOf, isPublic, operationOf, requestIdOf } from './http.js';
import { verifyDelegatedToken } from './identity.js';
import { isWrite, policyOf } from './operations.js';
import { ProblemException } from './problem.js';
import { RateLimiter } from './rate-limiter.js';

/** Applies the authorization matrix to every route. A handler without an operation is denied. */
@Injectable()
export class PolicyGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ContractValidator) private readonly validator: ContractValidator,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const handler = context.getHandler();
    if (isPublic(handler)) return true;
    const operationId = operationOf(handler);
    if (!operationId) throw new ProblemException('ACCESS_DENIED');

    const request = context.switchToHttp().getRequest<ApiRequest>();
    const policy = policyOf(operationId);
    const token = headerOf(request, 'authorization')?.match(/^Bearer +(\S+)$/i)?.[1];
    const actor = token ? verifyDelegatedToken(token, policy.service, this.config.token, this.clock()) : null;
    if (!actor) throw new ProblemException('AUTHENTICATION_REQUIRED');
    this.limiter.consume(`${policy.service} ${actor.subject}`);
    if (!actor.permissions.has(policy.permission)) throw new ProblemException('ACCESS_DENIED');

    const idempotencyKey = headerOf(request, 'idempotency-key');
    if (isWrite(policy) && !/^.{1,128}$/.test(idempotencyKey ?? '')) {
      throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', {
        errors: [{ path: '/headers/Idempotency-Key', message: 'es obligatoria y admite de 1 a 128 caracteres' }],
      });
    }
    request.call = {
      requestId: requestIdOf(request),
      operationId,
      actor,
      input: this.validator.validate(operationId, { path: request.params, query: request.query, body: request.body }),
      idempotencyKey,
      confirmationId: headerOf(request, 'x-confirmation-id'),
    };
    return true;
  }
}
