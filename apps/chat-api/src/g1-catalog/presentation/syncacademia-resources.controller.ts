import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Query,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiGatewayTimeoutResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ValidationError } from 'class-validator';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1_CATALOG_ERROR_MESSAGES,
  G1_SYNCACADEMIA_RESOURCES_ROUTE,
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../g1-catalog.constants.js';
import {
  AcademicResourcesResponseDto,
  G1ApiErrorResponseDto,
  QueryAcademicResourcesDto,
} from './dto/academic-resources.dto.js';

function flattenValidationErrors(errors: ValidationError[]): string[] {
  const messages: string[] = [];
  for (const error of errors) {
    if (error.constraints) {
      messages.push(...Object.values(error.constraints));
    }
    if (error.children && error.children.length > 0) {
      messages.push(...flattenValidationErrors(error.children));
    }
  }
  return messages;
}

function createResourcesValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new BadRequestException({
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_INPUT],
        details: {
          operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
          errors: flattenValidationErrors(errors),
        },
      }),
  });
}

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
 * Authenticated HTTP controller exposing guidance-only SyncAcademia institutional
 * academic resources via the closed Grupo 1 catalog (without invoking Gemini).
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCACADEMIA_ROUTE_PREFIX)
export class SyncacademiaResourcesController {
  constructor(private readonly g1CatalogExecutor: G1CatalogExecutorService) {}

  /** Queries guidance-only institutional academic resources from SyncAcademia. */
  @Get(G1_SYNCACADEMIA_RESOURCES_ROUTE)
  @HttpCode(HttpStatus.OK)
  @UsePipes(createResourcesValidationPipe())
  @ApiOperation({
    summary: 'List guidance-only institutional academic resources via SyncAcademia',
    description:
      'Queries Grupo 1 SyncAcademia (syncacademia_consultar_recursos) using the authenticated AURA session and delegated Bearer identity without invoking Gemini. Returns institutional laboratories, libraries, and study rooms with ordinary weekly windows in America/Caracas, mandatory on-site confirmation notices, source traceability, and response metadata.',
  })
  @ApiOkResponse({
    description:
      'Guidance-only institutional academic resources returned by SyncAcademia (including empty lists and partial completeness warnings).',
    type: AcademicResourcesResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid query parameters or non-whitelisted query properties.',
    type: G1ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: G1ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Grupo 1 or delegated authorization denied access to SyncAcademia resources.',
    type: G1ApiErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'Grupo 1 rate limit exceeded.',
    type: G1ApiErrorResponseDto,
  })
  @ApiBadGatewayResponse({
    description: 'Grupo 1 returned an upstream error or invalid resource payload.',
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
  async listResources(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: QueryAcademicResourcesDto,
  ): Promise<AcademicResourcesResponseDto> {
    const queryInput: Record<string, unknown> = {
      ...(query.kind !== undefined ? { kind: query.kind } : {}),
      ...(query.campus !== undefined ? { campus: query.campus } : {}),
      ...(query.capability !== undefined ? { capability: query.capability } : {}),
      ...(query.limit !== undefined ? { limit: query.limit } : {}),
      ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
    };

    try {
      const execution = await this.g1CatalogExecutor.execute<AcademicResourcesResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
        callerContext: G1CallerContext.AGENT,
        user,
        input: {
          query: queryInput,
        },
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
