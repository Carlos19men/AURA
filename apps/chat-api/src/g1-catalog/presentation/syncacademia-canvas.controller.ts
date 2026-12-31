import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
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
  G1_SYNCACADEMIA_CANVAS_CONNECT_ROUTE,
  G1_SYNCACADEMIA_CANVAS_DISCONNECT_ROUTE,
  G1_SYNCACADEMIA_CANVAS_STATUS_ROUTE,
  G1_SYNCACADEMIA_CANVAS_SYNC_ROUTE,
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../g1-catalog.constants.js';
import { G1ApiErrorResponseDto } from './dto/academic-resources.dto.js';
import {
  CanvasStatusResponseDto,
  CanvasSyncResponseDto,
  ConnectCanvasDto,
} from './dto/canvas.dto.js';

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

function createCanvasValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new BadRequestException({
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_INPUT],
        details: {
          operationId: G1OperationId.SYNCACADEMIA_CONECTAR_CANVAS,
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
 * Authenticated HTTP controller proxying student Canvas connection and sync
 * operations to Grupo 1 SyncAcademia with delegated identity.
 * Never returns, logs, or exposes the Canvas personal access token to the LLM.
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCACADEMIA_ROUTE_PREFIX)
export class SyncacademiaCanvasController {
  constructor(private readonly g1CatalogExecutor: G1CatalogExecutorService) {}

  /** Returns the authenticated student's Canvas connection status. */
  @Get(G1_SYNCACADEMIA_CANVAS_STATUS_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get authenticated student Canvas connection status',
    description:
      'Queries Grupo 1 SyncAcademia (syncacademia_estado_canvas) without exposing any token.',
  })
  @ApiOkResponse({ type: CanvasStatusResponseDto })
  @ApiUnauthorizedResponse({ type: G1ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: G1ApiErrorResponseDto })
  async getStatus(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CanvasStatusResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<CanvasStatusResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_ESTADO_CANVAS,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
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

  /** Connects the authenticated student's Canvas personal access token. */
  @Post(G1_SYNCACADEMIA_CANVAS_CONNECT_ROUTE)
  @HttpCode(HttpStatus.OK)
  @UsePipes(createCanvasValidationPipe())
  @ApiOperation({
    summary: 'Connect student Canvas personal access token',
    description:
      'Forwards the token to Grupo 1 SyncAcademia (syncacademia_conectar_canvas) over delegated identity. The token is never returned or logged.',
  })
  @ApiOkResponse({ type: CanvasStatusResponseDto })
  @ApiBadRequestResponse({ type: G1ApiErrorResponseDto })
  @ApiUnauthorizedResponse({ type: G1ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: G1ApiErrorResponseDto })
  async connect(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConnectCanvasDto,
  ): Promise<CanvasStatusResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<CanvasStatusResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_CONECTAR_CANVAS,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: { body: { token: dto.token } },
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

  /** Disconnects Canvas and deletes stored credentials and synced assignments. */
  @Delete(G1_SYNCACADEMIA_CANVAS_DISCONNECT_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Disconnect student Canvas integration',
    description:
      'Calls Grupo 1 SyncAcademia (syncacademia_desconectar_canvas) to remove the token and imported assignments.',
  })
  @ApiOkResponse({ type: CanvasStatusResponseDto })
  @ApiUnauthorizedResponse({ type: G1ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: G1ApiErrorResponseDto })
  async disconnect(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CanvasStatusResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<CanvasStatusResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_DESCONECTAR_CANVAS,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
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

  /** Triggers a Canvas assignment sync for the authenticated student. */
  @Post(G1_SYNCACADEMIA_CANVAS_SYNC_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Synchronize student Canvas assignments',
    description:
      'Calls Grupo 1 SyncAcademia (syncacademia_sincronizar_canvas) using delegated identity.',
  })
  @ApiOkResponse({ type: CanvasSyncResponseDto })
  @ApiUnauthorizedResponse({ type: G1ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: G1ApiErrorResponseDto })
  async sync(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CanvasSyncResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<CanvasSyncResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_SINCRONIZAR_CANVAS,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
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
