import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ValidationError } from 'class-validator';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { LimitPerUser } from '../../common/rate-limit/limit-per-user.decorator.js';
import { UserRateLimits } from '../../common/rate-limit/rate-limit.constants.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { EvaluationPlanExtractionService } from '../application/evaluation-plan-extraction.service.js';
import { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1_CATALOG_ERROR_MESSAGES,
  G1_SYNCACADEMIA_EVALUATION_PLAN_BY_ID_ROUTE,
  G1_SYNCACADEMIA_EVALUATION_PLANS_EXTRACT_ROUTE,
  G1_SYNCACADEMIA_EVALUATION_PLANS_ROUTE,
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../g1-catalog.constants.js';
import { ConfirmEvaluationPlanDto, ExtractEvaluationPlanDto } from './dto/evaluation-plans.dto.js';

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

function createEvaluationPlansValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new BadRequestException({
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_INPUT],
        details: { errors: flattenValidationErrors(errors) },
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
 * Authenticated HTTP controller for course evaluation plan extraction (via Gemini)
 * and confirmed plan persistence proxied through the closed Grupo 1 catalog.
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCACADEMIA_ROUTE_PREFIX)
export class SyncacademiaEvaluationPlansController {
  constructor(
    private readonly extractionService: EvaluationPlanExtractionService,
    private readonly g1CatalogExecutor: G1CatalogExecutorService,
  ) {}

  /** Extracts draft evaluations from an owned uploaded PDF without persisting them. */
  @Post(G1_SYNCACADEMIA_EVALUATION_PLANS_EXTRACT_ROUTE)
  @LimitPerUser(UserRateLimits.EVALUATION_PLAN)
  @HttpCode(HttpStatus.OK)
  @UsePipes(createEvaluationPlansValidationPipe())
  @ApiOperation({ summary: 'Extract evaluation plan draft from an uploaded PDF' })
  async extract(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ExtractEvaluationPlanDto,
  ): Promise<Record<string, unknown>> {
    return this.extractionService.extractFromDocument(dto.documentId, user);
  }

  /** Confirms and saves a reviewed evaluation plan in SyncAcademia. */
  @Post(G1_SYNCACADEMIA_EVALUATION_PLANS_ROUTE)
  @HttpCode(HttpStatus.OK)
  @UsePipes(createEvaluationPlansValidationPipe())
  @ApiOperation({ summary: 'Confirm and save a student evaluation plan' })
  async confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmEvaluationPlanDto,
  ): Promise<Record<string, unknown>> {
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCACADEMIA_CONFIRMAR_PLAN_EVALUACION,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: {
          body: {
            documentId: dto.documentId,
            courseName: dto.courseName,
            evaluations: dto.evaluations.map((item) => ({
              title: item.title,
              date: item.date,
              time: item.time ?? null,
              weight: item.weight ?? null,
            })),
          },
        },
      });
      return execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }

  /** Lists confirmed evaluation plans for the authenticated student. */
  @Get(G1_SYNCACADEMIA_EVALUATION_PLANS_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List authenticated student evaluation plans' })
  async list(@CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCACADEMIA_LISTAR_PLANES_EVALUACION,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: {},
      });
      return execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }

  /** Deletes a confirmed evaluation plan owned by the authenticated student. */
  @Delete(G1_SYNCACADEMIA_EVALUATION_PLAN_BY_ID_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a confirmed student evaluation plan' })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('planId') planId: string,
  ): Promise<Record<string, unknown>> {
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCACADEMIA_ELIMINAR_PLAN_EVALUACION,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: { pathParams: { planId } },
      });
      return execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }
}
