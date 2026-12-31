import {
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiGatewayTimeoutResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1_SYNCACADEMIA_CATALOG_ROUTE,
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CallerContext,
  G1OperationId,
} from '../g1-catalog.constants.js';
import { AcademicCatalogResponseDto } from './dto/academic-catalog.dto.js';
import { G1ApiErrorResponseDto } from './dto/academic-resources.dto.js';

function mapG1CatalogErrorToHttpException(error: G1CatalogError): HttpException {
  return new HttpException(
    {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    },
    error.httpStatus,
  );
}

/**
 * Authenticated HTTP controller exposing visible SyncAcademia academic periods
 * and caller subjects via the closed Grupo 1 catalog with delegated identity.
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCACADEMIA_ROUTE_PREFIX)
export class SyncacademiaCatalogController {
  constructor(private readonly g1CatalogExecutor: G1CatalogExecutorService) {}

  /** Queries visible academic periods and caller subjects from SyncAcademia. */
  @Get(G1_SYNCACADEMIA_CATALOG_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List visible academic periods and caller subjects via SyncAcademia',
    description:
      'Queries Grupo 1 SyncAcademia (syncacademia_consultar_catalogo) using the authenticated AURA session and delegated Bearer identity. Returns academic periods and subjects with stable SyncNotes-compatible IDs and human-readable names.',
  })
  @ApiOkResponse({
    description: 'Academic periods and caller subjects returned by SyncAcademia.',
    type: AcademicCatalogResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: G1ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Grupo 1 or delegated authorization denied access to SyncAcademia catalog.',
    type: G1ApiErrorResponseDto,
  })
  @ApiBadGatewayResponse({
    description: 'Grupo 1 returned an upstream error or invalid catalog payload.',
    type: G1ApiErrorResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'Grupo 1 SyncAcademia service or delegated identity configuration is unavailable.',
    type: G1ApiErrorResponseDto,
  })
  @ApiGatewayTimeoutResponse({
    description: 'Grupo 1 SyncAcademia service did not respond within the configured timeout.',
    type: G1ApiErrorResponseDto,
  })
  async getCatalog(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AcademicCatalogResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<AcademicCatalogResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_CATALOGO,
        callerContext: G1CallerContext.AGENT,
        user,
        input: {},
      });
      return {
        data: execution.data.data,
        meta: execution.data.meta,
      };
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }
}
