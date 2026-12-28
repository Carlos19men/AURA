import { applyDecorators } from '@nestjs/common';
import { ApiExtension, ApiOperation } from '@nestjs/swagger';

/** Stable operation metadata consumed by the approved chat catalog. */
export function ApiSyncnotesAgentOperation(
  operationId: string,
  exposed: boolean,
  confirmationPolicy: 'not_required' | 'explicit' = 'not_required',
) {
  return applyDecorators(
    ApiOperation({ operationId }),
    ApiExtension('x-agent', { exposed, alias: operationId }),
    ApiExtension('x-confirmation-policy', confirmationPolicy),
  );
}
