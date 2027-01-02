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
  G1_SYNCACADEMIA_AGENDA_ROUTE,
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../g1-catalog.constants.js';
import {
  AcademicAgendaResponseDto,
  QueryAcademicAgendaDto,
} from './dto/academic-agenda.dto.js';
import { G1ApiErrorResponseDto } from './dto/academic-resources.dto.js';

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

function createAgendaValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new BadRequestException({
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_INPUT],
        details: {
          operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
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
 * Authenticated HTTP controller exposing the student's academic agenda
 * via the closed Grupo 1 catalog with delegated identity and America/Caracas time zone.
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCACADEMIA_ROUTE_PREFIX)
export class SyncacademiaAgendaController {
  constructor(private readonly g1CatalogExecutor: G1CatalogExecutorService) {}

  /** Queries the authenticated student's academic agenda for a period and date range. */
  @Get(G1_SYNCACADEMIA_AGENDA_ROUTE)
  @HttpCode(HttpStatus.OK)
  @UsePipes(createAgendaValidationPipe())
  @ApiOperation({
    summary: 'Query authenticated student academic agenda via SyncAcademia',
    description:
      'Queries Grupo 1 SyncAcademia (syncacademia_consultar_agenda) using the authenticated AURA session and delegated Bearer identity. Preserves completeness partial + warnings when no schedule is confirmed.',
  })
  @ApiOkResponse({
    description: 'Academic agenda returned by SyncAcademia (data + meta).',
    type: AcademicAgendaResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid query parameters or forbidden client identity parameters.',
    type: G1ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: G1ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Grupo 1 or delegated authorization denied access to SyncAcademia agenda.',
    type: G1ApiErrorResponseDto,
  })
  @ApiBadGatewayResponse({
    description: 'Grupo 1 returned an upstream error or invalid agenda payload.',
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
  async getAgenda(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: QueryAcademicAgendaDto,
  ): Promise<AcademicAgendaResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<AcademicAgendaResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        callerContext: G1CallerContext.AGENT,
        user,
        input: {
          query: {
            periodId: query.periodId,
            from: query.from,
            to: query.to,
          },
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
