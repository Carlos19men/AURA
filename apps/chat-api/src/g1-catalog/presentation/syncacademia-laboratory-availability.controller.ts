import {
  BadRequestException,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiConsumes,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { DelegatedAudience, DelegatedScope } from '../../auth/domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1_LAB_AVAILABILITY_FIELD_NAME,
  G1_LAB_AVAILABILITY_MAX_FILE_BYTES,
  G1_SYNCACADEMIA_LAB_AVAILABILITY_ROUTE,
  G1_SYNCACADEMIA_LAB_AVAILABILITY_UPSTREAM_PATH,
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CatalogErrorCode,
} from '../g1-catalog.constants.js';
import { G1HttpAdapter } from '../infrastructure/g1-http.adapter.js';

interface UploadedMulterFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * Admin-only proxy controller forwarding laboratory availability XLSX uploads
 * to Grupo 1 SyncAcademia with a delegated admin Bearer token.
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCACADEMIA_ROUTE_PREFIX)
export class SyncacademiaLaboratoryAvailabilityController {
  constructor(private readonly g1HttpAdapter: G1HttpAdapter) {}

  @Post(G1_SYNCACADEMIA_LAB_AVAILABILITY_ROUTE)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor(G1_LAB_AVAILABILITY_FIELD_NAME, {
      limits: { fileSize: G1_LAB_AVAILABILITY_MAX_FILE_BYTES },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload laboratory occupied slots XLSX (ADMIN only)',
    description:
      'Forwards the uploaded .xlsx file to Grupo 1 SyncAcademia using the ' +
      'authenticated ADMIN session and a delegated syncacademia:admin token.',
  })
  @ApiOkResponse({ description: 'Laboratory availability updated.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiForbiddenResponse({ description: 'Only ADMIN users may upload laboratory availability.' })
  async uploadLaboratoryAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: UploadedMulterFile | undefined,
  ): Promise<unknown> {
    if (user.role !== ChatUserRole.ADMIN) {
      throw new ForbiddenException({
        code: G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER,
        message: 'Only ADMIN users may upload laboratory availability.',
      });
    }

    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: 'A multipart file field named "file" is required.',
      });
    }

    try {
      const response = await this.g1HttpAdapter.sendMultipart({
        service: DelegatedAudience.SYNCACADEMIA,
        scopes: [DelegatedScope.SYNCACADEMIA_ADMIN],
        path: G1_SYNCACADEMIA_LAB_AVAILABILITY_UPSTREAM_PATH,
        user,
        fieldName: G1_LAB_AVAILABILITY_FIELD_NAME,
        file: {
          originalname: file.originalname,
          mimetype: file.mimetype,
          buffer: file.buffer,
        },
      });
      return response.body;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw new HttpException(
          {
            code: error.code,
            message: error.message,
            ...(error.details ? { details: error.details } : {}),
          },
          error.httpStatus,
        );
      }
      throw error;
    }
  }
}
