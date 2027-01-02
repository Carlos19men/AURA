import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import {
  ScheduleImportService,
  type ScheduleImportReferenceSummary,
} from '../application/schedule-import.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CatalogErrorCode,
} from '../g1-catalog.constants.js';
import {
  ConfirmScheduleImportDto,
  StartScheduleImportDto,
} from './dto/schedule-import.dto.js';

const STRICT_PIPE = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  exceptionFactory: (errors) =>
    new BadRequestException({
      code: G1CatalogErrorCode.G1_INVALID_INPUT,
      message: 'Invalid schedule import request payload.',
      details: { errors: errors.map((e) => e.property) },
    }),
});

function resolveHttpStatus(error: G1CatalogError): number {
  const upstreamStatus = error.details?.upstreamStatus;
  if (
    typeof upstreamStatus === 'number' &&
    [400, 401, 403, 404, 409, 422, 429, 502, 503, 504].includes(upstreamStatus)
  ) {
    return upstreamStatus;
  }
  return error.httpStatus;
}

function rethrowMapped(error: unknown): never {
  if (error instanceof G1CatalogError) {
    throw new HttpException(
      {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
      resolveHttpStatus(error),
    );
  }
  throw error;
}

/**
 * Authenticated HTTP routes powering the student schedule import, review,
 * editing, recovery, and CHAT-18 confirmation flow in `chat-web`.
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(`${G1_SYNCACADEMIA_ROUTE_PREFIX}/schedule-imports`)
export class SyncacademiaScheduleController {
  constructor(private readonly scheduleImportService: ScheduleImportService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @UsePipes(STRICT_PIPE)
  @ApiOperation({ summary: 'Start a schedule PDF import in Grupo 1' })
  async startImport(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartScheduleImportDto,
  ): Promise<{ data: ScheduleImportReferenceSummary & { periodId: string } }> {
    try {
      const data = await this.scheduleImportService.startImport(user, dto);
      return { data };
    } catch (error) {
      rethrowMapped(error);
    }
  }

  @Get('latest')
  @ApiOperation({ summary: 'Recover the authenticated student latest schedule import' })
  @ApiOkResponse({ description: 'Latest tracked schedule import or null.' })
  async getLatestImport(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ data: ScheduleImportReferenceSummary | null }> {
    try {
      const data = await this.scheduleImportService.getLatestImport(user);
      return { data };
    } catch (error) {
      rethrowMapped(error);
    }
  }

  @Get(':operationId/status')
  @ApiOperation({ summary: 'Poll schedule import operation status from Grupo 1' })
  async getOperationStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('operationId') operationId: string,
  ): Promise<Record<string, unknown>> {
    try {
      return await this.scheduleImportService.getOperationStatus(user, operationId);
    } catch (error) {
      rethrowMapped(error);
    }
  }

  @Get(':importId/draft')
  @ApiOperation({ summary: 'Read editable schedule import draft from Grupo 1' })
  async getImportDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param('importId') importId: string,
  ): Promise<Record<string, unknown>> {
    try {
      return await this.scheduleImportService.getImportDraft(user, importId);
    } catch (error) {
      rethrowMapped(error);
    }
  }

  @Post(':importId/confirm')
  @HttpCode(HttpStatus.OK)
  @UsePipes(STRICT_PIPE)
  @ApiOperation({ summary: 'Confirm a reviewed schedule draft with CHAT-18 verification' })
  async confirmImport(
    @CurrentUser() user: AuthenticatedUser,
    @Param('importId') importId: string,
    @Body() dto: ConfirmScheduleImportDto,
  ): Promise<Record<string, unknown>> {
    try {
      return await this.scheduleImportService.confirmImport(user, importId, dto);
    } catch (error) {
      rethrowMapped(error);
    }
  }
}
