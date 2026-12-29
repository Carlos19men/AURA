import { type CallHandler, type ExecutionContext, Inject, Injectable, type NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';
import { CLOCK, type Clock } from './clock.js';
import { type ApiRequest, type ApiResponse, isPublic, requestIdOf } from './http.js';

/** Wraps data whose sources were not all available. Plain return values are complete. */
export class PartialResult {
  constructor(
    readonly data: unknown,
    readonly warnings: string[],
    readonly missingFields: string[] = [],
  ) {}
}

@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (isPublic(context.getHandler())) return next.handle();
    const requestId = requestIdOf(context.switchToHttp().getRequest<ApiRequest>());
    context.switchToHttp().getResponse<ApiResponse>().setHeader('X-Request-Id', requestId);
    return next.handle().pipe(
      map((result: unknown) => {
        const partial = result instanceof PartialResult ? result : null;
        return {
          data: partial ? partial.data : result,
          meta: {
            requestId,
            generatedAt: this.clock().toISOString(),
            completeness: partial ? 'partial' : 'complete',
            warnings: partial?.warnings ?? [],
            missingFields: partial?.missingFields ?? [],
          },
        };
      }),
    );
  }
}
