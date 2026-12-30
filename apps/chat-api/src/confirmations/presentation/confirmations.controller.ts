import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import type { ConfirmationRecord } from '../application/confirmations.repository.port.js';
import {
  ConfirmationException,
  ConfirmationsUseCase,
} from '../application/confirmations.use-case.js';
import {
  CONFIRMATION_ID_PARAM,
  CONFIRMATIONS_ROUTE_PREFIX,
  CONFIRMATIONS_SWAGGER_TAG,
  ConfirmationErrorCode,
  ConfirmationRoute,
} from '../confirmations.constants.js';
import {
  ConfirmationErrorResponseDto,
  ConfirmationResponseDto,
  RequestConfirmationDto,
} from './dto/confirmations.dto.js';
import { SessionOnlyConfirmationGuard } from './session-only-confirmation.guard.js';

function toResponseDto(record: ConfirmationRecord): ConfirmationResponseDto {
  return {
    confirmationId: record.id,
    operation: record.operation,
    parameters: record.parameters,
    parametersHash: record.parametersHash,
    parametersVersion: record.parametersVersion,
    status: record.status,
    expiresAt: record.expiresAt.toISOString(),
    resolvedAt: record.resolvedAt?.toISOString() ?? null,
    consumedAt: record.consumedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
  };
}

/**
 * Student-only HTTP endpoints to request, inspect, approve, and reject
 * verifiable action confirmations. Delegated tokens and internal HMAC headers
 * are unconditionally rejected.
 */
@ApiTags(CONFIRMATIONS_SWAGGER_TAG)
@UseGuards(SessionOnlyConfirmationGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller(CONFIRMATIONS_ROUTE_PREFIX)
export class ConfirmationsController {
  constructor(private readonly confirmations: ConfirmationsUseCase) {}

  @Post()
  @ApiOperation({ summary: 'Create a pending action confirmation.' })
  @ApiCreatedResponse({ type: ConfirmationResponseDto })
  @ApiBadRequestResponse({ type: ConfirmationErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ConfirmationErrorResponseDto })
  @ApiNotFoundResponse({ type: ConfirmationErrorResponseDto })
  async request(
    @Body() dto: RequestConfirmationDto,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<ConfirmationResponseDto> {
    if (!user) {
      throw new ConfirmationException(
        ConfirmationErrorCode.CONFIRMATION_SESSION_REQUIRED,
      );
    }
    const created = await this.confirmations.request({
      userId: user.userId,
      operation: dto.operation,
      parameters: dto.parameters,
      parametersVersion: dto.parametersVersion,
      agentRunId: dto.agentRunId ?? null,
    });
    return toResponseDto(created);
  }

  @Get(ConfirmationRoute.DETAIL)
  @ApiOperation({ summary: 'Retrieve a confirmation owned by the student.' })
  @ApiParam({ name: CONFIRMATION_ID_PARAM, format: 'uuid' })
  @ApiOkResponse({ type: ConfirmationResponseDto })
  @ApiUnauthorizedResponse({ type: ConfirmationErrorResponseDto })
  @ApiForbiddenResponse({ type: ConfirmationErrorResponseDto })
  @ApiNotFoundResponse({ type: ConfirmationErrorResponseDto })
  async getById(
    @Param(CONFIRMATION_ID_PARAM, ParseUUIDPipe) confirmationId: string,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<ConfirmationResponseDto> {
    if (!user) {
      throw new ConfirmationException(
        ConfirmationErrorCode.CONFIRMATION_SESSION_REQUIRED,
      );
    }
    const record = await this.confirmations.getById(confirmationId, user.userId);
    return toResponseDto(record);
  }

  @Post(ConfirmationRoute.APPROVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Approve a pending confirmation (direct student session only).',
  })
  @ApiParam({ name: CONFIRMATION_ID_PARAM, format: 'uuid' })
  @ApiOkResponse({ type: ConfirmationResponseDto })
  @ApiUnauthorizedResponse({ type: ConfirmationErrorResponseDto })
  @ApiForbiddenResponse({ type: ConfirmationErrorResponseDto })
  @ApiNotFoundResponse({ type: ConfirmationErrorResponseDto })
  @ApiGoneResponse({ type: ConfirmationErrorResponseDto })
  @ApiConflictResponse({ type: ConfirmationErrorResponseDto })
  async approve(
    @Param(CONFIRMATION_ID_PARAM, ParseUUIDPipe) confirmationId: string,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<ConfirmationResponseDto> {
    if (!user) {
      throw new ConfirmationException(
        ConfirmationErrorCode.CONFIRMATION_SESSION_REQUIRED,
      );
    }
    const approved = await this.confirmations.approve(
      confirmationId,
      user.userId,
    );
    return toResponseDto(approved);
  }

  @Post(ConfirmationRoute.REJECT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reject a pending confirmation (direct student session only).',
  })
  @ApiParam({ name: CONFIRMATION_ID_PARAM, format: 'uuid' })
  @ApiOkResponse({ type: ConfirmationResponseDto })
  @ApiUnauthorizedResponse({ type: ConfirmationErrorResponseDto })
  @ApiForbiddenResponse({ type: ConfirmationErrorResponseDto })
  @ApiNotFoundResponse({ type: ConfirmationErrorResponseDto })
  @ApiGoneResponse({ type: ConfirmationErrorResponseDto })
  @ApiConflictResponse({ type: ConfirmationErrorResponseDto })
  async reject(
    @Param(CONFIRMATION_ID_PARAM, ParseUUIDPipe) confirmationId: string,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<ConfirmationResponseDto> {
    if (!user) {
      throw new ConfirmationException(
        ConfirmationErrorCode.CONFIRMATION_SESSION_REQUIRED,
      );
    }
    const rejected = await this.confirmations.reject(
      confirmationId,
      user.userId,
    );
    return toResponseDto(rejected);
  }
}
