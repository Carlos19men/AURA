import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiGoneResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { ValidationError } from 'class-validator';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { LimitPerUser } from '../../common/rate-limit/limit-per-user.decorator.js';
import { UserRateLimits } from '../../common/rate-limit/rate-limit.constants.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { DocumentsUseCase } from '../application/documents.use-case.js';
import {
  DOCUMENT_CONTENT_ROUTE,
  DOCUMENT_DETAIL_ROUTE,
  DOCUMENT_ERROR_MESSAGES,
  DOCUMENT_ID_PARAM,
  DOCUMENT_UPLOAD_FIELD_NAME,
  DOCUMENTS_ROUTE_PREFIX,
  DOCUMENTS_SWAGGER_TAG,
  DocumentErrorCode,
  type DocumentErrorBody,
} from '../documents.constants.js';
import { buildSafeContentDisposition } from '../domain/document.validator.js';
import type { UploadedFileInput } from '../domain/documents.types.js';
import { DocumentUploadExceptionFilter } from './document-upload-exception.filter.js';
import {
  DocumentErrorResponseDto,
  DocumentListResponseDto,
  ListDocumentsQueryDto,
  StoredDocumentDto,
  UploadDocumentBodyDto,
  UploadDocumentMultipartDto,
} from './dto/documents.dto.js';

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

function createDocumentsValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) => {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_VALIDATION_ERROR,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_VALIDATION_ERROR],
        details: {
          errors: flattenValidationErrors(errors),
        },
      };
      return new BadRequestException(body);
    },
  });
}

function createDocumentIdPipe(): ParseUUIDPipe {
  return new ParseUUIDPipe({
    exceptionFactory: () => {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_INVALID_ID,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_INVALID_ID],
      };
      return new BadRequestException(body);
    },
  });
}

/** HTTP controller exposing private, owner-scoped platform document storage endpoints. */
@ApiTags(DOCUMENTS_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@UseFilters(DocumentUploadExceptionFilter)
@Controller(DOCUMENTS_ROUTE_PREFIX)
export class DocumentsController {
  constructor(private readonly documentsUseCase: DocumentsUseCase) {}

  /** Uploads and validates a private PDF, XLSX, or Markdown document owned by the authenticated session user. */
  @Post()
  @LimitPerUser(UserRateLimits.UPLOAD)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor(DOCUMENT_UPLOAD_FIELD_NAME))
  @UsePipes(createDocumentsValidationPipe())
  @ApiOperation({
    summary: 'Upload a private PDF, XLSX, or Markdown document',
    description:
      'Accepts a multipart upload in field "file" (PDF, XLSX, or Markdown), validates size, filename safety, MIME/extension coherence, and binary magic bytes when applicable, stores bytes + sidecar atomically under a server-generated UUID, and returns sanitized metadata without storage keys or public URLs.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadDocumentMultipartDto })
  @ApiCreatedResponse({
    description: 'Private document validated and stored successfully.',
    type: StoredDocumentDto,
  })
  @ApiBadRequestResponse({
    description:
      'Missing file, empty file, invalid filename (path/traversal/control chars), invalid purpose, or non-whitelisted properties.',
    type: DocumentErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: DocumentErrorResponseDto,
  })
  @ApiPayloadTooLargeResponse({
    description: 'Uploaded file exceeds CHAT_MAX_DOCUMENT_BYTES.',
    type: DocumentErrorResponseDto,
  })
  @ApiUnsupportedMediaTypeResponse({
    description: 'Unsupported MIME type or file extension (only PDF and XLSX are accepted).',
    type: DocumentErrorResponseDto,
  })
  @ApiUnprocessableEntityResponse({
    description: 'Binary signature or MIME type does not match the declared file extension.',
    type: DocumentErrorResponseDto,
  })
  async uploadDocument(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: UploadedFileInput | undefined,
    @Body() body: UploadDocumentBodyDto,
  ): Promise<StoredDocumentDto> {
    return this.documentsUseCase.uploadDocument({
      ownerId: user.userId,
      file,
      purpose: body?.purpose,
    });
  }

  /** Lists active private documents owned by the authenticated user with cursor pagination. */
  @Get()
  @HttpCode(HttpStatus.OK)
  @UsePipes(createDocumentsValidationPipe())
  @ApiOperation({
    summary: 'List own private documents',
    description:
      'Returns a cursor-paginated list of active (non-deleted, non-expired) private documents strictly owned by the authenticated user, ordered newest first.',
  })
  @ApiOkResponse({
    description: 'Cursor-paginated page of owned private documents.',
    type: DocumentListResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid pagination limit or malformed cursor.',
    type: DocumentErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: DocumentErrorResponseDto,
  })
  async listDocuments(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListDocumentsQueryDto,
  ): Promise<DocumentListResponseDto> {
    return this.documentsUseCase.listDocuments({
      ownerId: user.userId,
      limit: query.limit,
      cursor: query.cursor,
    });
  }

  /** Retrieves sanitized metadata of a private document owned by the authenticated user. */
  @Get(DOCUMENT_DETAIL_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get private document metadata',
    description:
      'Returns sanitized document metadata strictly for its owner without storageKey, filesystem paths, or public URLs. Returns 404 when the document does not exist, belongs to another user, or has expired.',
  })
  @ApiParam({
    name: DOCUMENT_ID_PARAM,
    description: 'Server-generated UUID of the stored document.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @ApiOkResponse({
    description: 'Sanitized metadata of the owned document.',
    type: StoredDocumentDto,
  })
  @ApiBadRequestResponse({
    description: 'Document ID is not a valid UUID.',
    type: DocumentErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: DocumentErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Document was not found for the authenticated user or has expired.',
    type: DocumentErrorResponseDto,
  })
  async getDocumentMetadata(
    @CurrentUser() user: AuthenticatedUser,
    @Param(DOCUMENT_ID_PARAM, createDocumentIdPipe()) documentId: string,
  ): Promise<StoredDocumentDto> {
    return this.documentsUseCase.getDocumentMetadata(documentId, user.userId);
  }

  /** Downloads the binary bytes of a private document strictly for its authenticated owner. */
  @Get(DOCUMENT_CONTENT_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Download private document content',
    description:
      'Streams raw document bytes strictly to the authenticated owner with hardened download headers (Content-Disposition attachment, X-Content-Type-Options nosniff, Cache-Control no-store). Returns 404 for foreign/missing documents and 410 Gone without leaking bytes if the owner document has expired.',
  })
  @ApiParam({
    name: DOCUMENT_ID_PARAM,
    description: 'Server-generated UUID of the stored document.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @ApiProduces(
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/markdown',
  )
  @ApiOkResponse({
    description: 'Authorized binary document content.',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiBadRequestResponse({
    description: 'Document ID is not a valid UUID.',
    type: DocumentErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: DocumentErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Document was not found for the authenticated user.',
    type: DocumentErrorResponseDto,
  })
  @ApiGoneResponse({
    description: 'Owned document has expired and its bytes are no longer served.',
    type: DocumentErrorResponseDto,
  })
  async getDocumentContent(
    @CurrentUser() user: AuthenticatedUser,
    @Param(DOCUMENT_ID_PARAM, createDocumentIdPipe()) documentId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const content = await this.documentsUseCase.getDocumentContent(documentId, user.userId);

    response.setHeader('Content-Type', content.mediaType);
    response.setHeader('Content-Disposition', buildSafeContentDisposition(content.fileName));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Length', String(content.buffer.length));

    return new StreamableFile(content.buffer);
  }

  /** Deletes binary bytes, sidecar metadata, and database record strictly for the owner. */
  @Delete(DOCUMENT_DETAIL_ROUTE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a private document',
    description:
      'Permanently deletes binary content, sidecar JSON metadata, and database row strictly for the authenticated owner. Returns 404 without side effects if the document does not exist or belongs to another user.',
  })
  @ApiParam({
    name: DOCUMENT_ID_PARAM,
    description: 'Server-generated UUID of the stored document to delete.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @ApiNoContentResponse({
    description: 'Private document and its stored files were deleted.',
  })
  @ApiBadRequestResponse({
    description: 'Document ID is not a valid UUID.',
    type: DocumentErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: DocumentErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Document was not found for the authenticated user.',
    type: DocumentErrorResponseDto,
  })
  async deleteDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param(DOCUMENT_ID_PARAM, createDocumentIdPipe()) documentId: string,
  ): Promise<void> {
    await this.documentsUseCase.deleteDocument(documentId, user.userId);
  }
}
