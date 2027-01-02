import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { ConfirmationsUseCase } from '../../confirmations/application/confirmations.use-case.js';
import { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1_SYNCNOTES_MATERIAL_ROUTE,
  G1_SYNCNOTES_MATERIALS_ROUTE_PREFIX,
  G1_SYNCNOTES_ORIGINAL_ROUTE,
  G1_SYNCNOTES_SHARE_BY_USER_ROUTE,
  G1_SYNCNOTES_SHARES_ROUTE,
  G1_SYNCNOTES_SWAGGER_TAG,
  G1CallerContext,
  G1OperationId,
  SYNCNOTES_SHARE_ERROR_MESSAGES,
  SyncnotesShareErrorCode,
} from '../g1-catalog.constants.js';

interface ShareMaterialBody {
  email?: unknown;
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

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new BadRequestException({
      code: SyncnotesShareErrorCode.INVALID_SHARE_EMAIL,
      message: SYNCNOTES_SHARE_ERROR_MESSAGES[SyncnotesShareErrorCode.INVALID_SHARE_EMAIL],
    });
  }
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0 || !trimmed.includes('@')) {
    throw new BadRequestException({
      code: SyncnotesShareErrorCode.INVALID_SHARE_EMAIL,
      message: SYNCNOTES_SHARE_ERROR_MESSAGES[SyncnotesShareErrorCode.INVALID_SHARE_EMAIL],
    });
  }
  return trimmed;
}

function sanitizeDownloadFilename(fileName: string): string {
  return fileName.replace(/["\r\n\\]/g, '_');
}

function extractMaterialOriginalRef(data: Record<string, unknown>): {
  ownerExternalId: string;
  documentId: string;
} | null {
  const ownerExternalId =
    typeof data.ownerExternalId === 'string' && data.ownerExternalId.trim().length > 0
      ? data.ownerExternalId.trim()
      : null;
  const source =
    typeof data.source === 'object' && data.source !== null && !Array.isArray(data.source)
      ? (data.source as Record<string, unknown>)
      : null;
  const documentId =
    source && typeof source.documentId === 'string' && source.documentId.trim().length > 0
      ? source.documentId.trim()
      : null;

  if (!ownerExternalId || !documentId) {
    return null;
  }
  return { ownerExternalId, documentId };
}

/**
 * Authenticated HTTP controller for SyncNotes material sharing and original file access.
 * Delegates authorization strictly to Grupo 1 using the caller's delegated token.
 */
@ApiTags(G1_SYNCNOTES_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCNOTES_MATERIALS_ROUTE_PREFIX)
export class SyncnotesMaterialsController {
  constructor(
    private readonly g1CatalogExecutor: G1CatalogExecutorService,
    private readonly documentsUseCase: DocumentsUseCase,
    private readonly prisma: PrismaService,
    private readonly confirmations: ConfirmationsUseCase,
  ) {}

  /** Lists owned and shared SyncNotes materials visible to the authenticated student. */
  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List owned and shared SyncNotes materials' })
  async listMaterials(@CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
        callerContext: G1CallerContext.AGENT,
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

  /** Withdraws an owned material: it stops being read, cited and shared. */
  @Delete(G1_SYNCNOTES_MATERIAL_ROUTE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Withdraw an owned SyncNotes material' })
  async retireMaterial(
    @Param('materialId') materialId: string,
    @Query('version', ParseIntPipe) expectedVersion: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    const confirmation = await this.confirmations.requestApproved({
      userId: user.userId,
      operation: G1OperationId.SYNCNOTES_RETIRAR_MATERIAL,
      parameters: { materialId, expectedVersion },
    });
    try {
      await this.g1CatalogExecutor.execute({
        operationId: G1OperationId.SYNCNOTES_RETIRAR_MATERIAL,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        idempotencyKey: randomUUID(),
        confirmationId: confirmation.id,
        input: { pathParams: { materialId }, query: { expectedVersion } },
      });
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
    await this.prisma.importReference.deleteMany({ where: { ownerId: user.userId, materialId } });
  }

  /** Lists classmates who currently have VIEWER access to an owned SyncNotes material. */
  @Get(G1_SYNCNOTES_SHARES_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List classmates with VIEWER access to an owned material' })
  async listShares(
    @Param('materialId') materialId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Record<string, unknown>> {
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_LISTAR_PERMISOS_MATERIAL,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: { pathParams: { materialId } },
      });
      return execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }

  /** Grants VIEWER access on an owned SyncNotes material to an existing AURA user by email. */
  @Post(G1_SYNCNOTES_SHARES_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Share an owned material with a classmate by email' })
  async shareMaterial(
    @Param('materialId') materialId: string,
    @Body() body: ShareMaterialBody,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Record<string, unknown>> {
    const email = normalizeEmail(body?.email);
    const grantee = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, displayName: true },
    });
    if (!grantee) {
      throw new NotFoundException({
        code: SyncnotesShareErrorCode.SHARE_RECIPIENT_NOT_FOUND,
        message: SYNCNOTES_SHARE_ERROR_MESSAGES[SyncnotesShareErrorCode.SHARE_RECIPIENT_NOT_FOUND],
      });
    }

    const owner = await this.prisma.user.findUnique({
      where: { id: user.userId },
      select: { id: true, displayName: true },
    });

    const permissionBody: Record<string, unknown> = {};
    if (owner?.displayName) {
      permissionBody.ownerName = owner.displayName;
    }
    if (grantee.displayName) {
      permissionBody.granteeName = grantee.displayName;
    }

    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_OTORGAR_PERMISO_MATERIAL,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: {
          pathParams: { materialId, granteeId: grantee.id },
          body: permissionBody,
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

  /** Revokes a classmate's VIEWER access from an owned SyncNotes material. */
  @Delete(G1_SYNCNOTES_SHARE_BY_USER_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke a classmate VIEWER access from an owned material' })
  async revokeShare(
    @Param('materialId') materialId: string,
    @Param('userId') userId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Record<string, unknown>> {
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_REVOCAR_PERMISO_MATERIAL,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: { pathParams: { materialId, granteeId: userId } },
      });
      return execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }

  /** Streams the original uploaded file only after Grupo 1 authorizes reading the material. */
  @Get(G1_SYNCNOTES_ORIGINAL_ROUTE)
  @ApiOperation({ summary: 'Stream the original uploaded file of an authorized material' })
  async getOriginal(
    @Param('materialId') materialId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    let materialData: Record<string, unknown>;
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
        callerContext: G1CallerContext.AGENT,
        user,
        input: { pathParams: { materialId } },
      });
      materialData = execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }

    const originalRef = extractMaterialOriginalRef(materialData);
    if (!originalRef) {
      throw new NotFoundException({
        code: SyncnotesShareErrorCode.ORIGINAL_DOCUMENT_UNAVAILABLE,
        message:
          SYNCNOTES_SHARE_ERROR_MESSAGES[SyncnotesShareErrorCode.ORIGINAL_DOCUMENT_UNAVAILABLE],
      });
    }

    const content = await this.documentsUseCase.getDocumentContent(
      originalRef.documentId,
      originalRef.ownerExternalId,
    );
    const safeFileName = sanitizeDownloadFilename(content.fileName);

    res.setHeader('Content-Type', content.mediaType);
    res.setHeader('Content-Disposition', `inline; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(HttpStatus.OK).send(content.buffer);
  }
}
