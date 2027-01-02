import { randomUUID } from 'node:crypto';
import { Body, Controller, ForbiddenException, HttpException, Param, Put } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { ConfirmationsUseCase } from '../../confirmations/application/confirmations.use-case.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1_SYNCACADEMIA_REFERENCE_ROUTE,
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../g1-catalog.constants.js';

/** Administrative maintenance of campus resources, evaluations and academic dates. */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCACADEMIA_ROUTE_PREFIX)
export class SyncacademiaReferencesController {
  constructor(
    private readonly g1CatalogExecutor: G1CatalogExecutorService,
    private readonly confirmations: ConfirmationsUseCase,
  ) {}

  /** Creates a reference (expectedVersion 0) or replaces its current version. */
  @Put(G1_SYNCACADEMIA_REFERENCE_ROUTE)
  @ApiOperation({ summary: 'Create or update an institutional reference (ADMIN only)' })
  @ApiOkResponse({ description: 'Identifier, version and date of the saved reference.' })
  @ApiForbiddenResponse({ description: 'Only ADMIN users may maintain references.' })
  async saveReference(
    @Param('referenceId') referenceId: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Record<string, unknown>> {
    if (user.role !== ChatUserRole.ADMIN) {
      throw new ForbiddenException({
        code: G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER,
        message: 'Only ADMIN users may maintain institutional references.',
      });
    }

    const confirmation = await this.confirmations.requestApproved({
      userId: user.userId,
      operation: G1OperationId.SYNCACADEMIA_MANTENER_REFERENCIA,
      parameters: { referenceId, ...body },
    });
    try {
      const execution = await this.g1CatalogExecutor.execute({
        operationId: G1OperationId.SYNCACADEMIA_MANTENER_REFERENCIA,
        callerContext: G1CallerContext.ADMIN,
        user,
        idempotencyKey: randomUUID(),
        confirmationId: confirmation.id,
        input: { pathParams: { referenceId }, body },
      });
      return execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw new HttpException(
          { code: error.code, message: error.message, details: error.details },
          error.httpStatus,
        );
      }
      throw error;
    }
  }
}
