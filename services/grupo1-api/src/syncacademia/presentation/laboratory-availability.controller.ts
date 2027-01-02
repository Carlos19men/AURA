import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { SWAGGER_BEARER_AUTH_NAME } from '../../common/constants/http.constants.js';
import {
  LaboratoryAvailabilityService,
  type LaboratoryAvailabilityUploadEnvelope,
  type UploadedLaboratoryFile,
} from '../application/laboratory-availability.service.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  LABORATORY_AVAILABILITY_MAX_FILE_BYTES,
  LABORATORY_AVAILABILITY_MULTIPART_FIELD,
  LABORATORY_AVAILABILITY_OPERATION_ID,
  LABORATORY_AVAILABILITY_ROUTE,
  LaboratoryAvailabilitySwaggerText,
} from '../laboratory-availability.constants.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
} from '../syncacademia.constants.js';
import { SyncacademiaProblemDto } from './dto/import-schedule.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** Admin-only HTTP controller for uploading laboratory occupied slots via XLSX. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller(SYNCACADEMIA_BASE_PATH)
export class LaboratoryAvailabilityController {
  constructor(
    private readonly laboratoryAvailabilityService: LaboratoryAvailabilityService,
  ) {}

  @Post(LABORATORY_AVAILABILITY_ROUTE)
  @HttpCode(HttpStatus.OK)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.ADMIN)
  @UseInterceptors(
    FileInterceptor(LABORATORY_AVAILABILITY_MULTIPART_FIELD, {
      limits: { fileSize: LABORATORY_AVAILABILITY_MAX_FILE_BYTES },
    }),
  )
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    operationId: LABORATORY_AVAILABILITY_OPERATION_ID,
    summary: LaboratoryAvailabilitySwaggerText.UPLOAD_SUMMARY,
    description: LaboratoryAvailabilitySwaggerText.UPLOAD_DESCRIPTION,
  })
  @ApiOkResponse({
    description: LaboratoryAvailabilitySwaggerText.UPLOAD_OK_DESCRIPTION,
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description: LaboratoryAvailabilitySwaggerText.BAD_REQUEST_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaErrorDetail.BEARER_AUTH_REQUIRED,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaErrorDetail.INSUFFICIENT_SCOPES,
  })
  @ApiPayloadTooLargeResponse({
    type: SyncacademiaProblemDto,
    description: LaboratoryAvailabilitySwaggerText.PAYLOAD_TOO_LARGE_DESCRIPTION,
  })
  @ApiUnsupportedMediaTypeResponse({
    type: SyncacademiaProblemDto,
    description: LaboratoryAvailabilitySwaggerText.UNSUPPORTED_MEDIA_TYPE_DESCRIPTION,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncacademiaProblemDto,
    description: LaboratoryAvailabilitySwaggerText.UNPROCESSABLE_ENTITY_DESCRIPTION,
  })
  async uploadAvailability(
    @UploadedFile() file: UploadedLaboratoryFile | undefined,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<LaboratoryAvailabilityUploadEnvelope> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.laboratoryAvailabilityService.uploadAvailability(
      file,
      request.actor,
      requestId,
    );
  }
}
