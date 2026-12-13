import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { SyncnotesService } from './syncnotes.service.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
  SyncnotesErrorDto,
} from './dto/import-material.dto.js';
import {
  OperationResultRefDto,
  OperationStatusDto,
} from './dto/operation-status.dto.js';

@ApiTags('SyncNotes')
@ApiExtraModels(OperationStatusDto, OperationResultRefDto, SyncnotesErrorDto)
@Controller('api/v1/syncnotes')
export class SyncnotesController {
  constructor(private readonly syncnotesService: SyncnotesService) {}

  @Get()
  @ApiOperation({ summary: 'Comprueba que SyncNotes está cargado' })
  @ApiOkResponse({ description: 'Estado operativo del módulo SyncNotes' })
  getHealth() {
    return this.syncnotesService.getHealth();
  }

  @Post('materials/import')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary:
      'Valida, registra y encola una referencia autorizada para incorporación privada asíncrona',
    description:
      'Valida metadatos obligatorios, formato PDF o XLSX, consistencia entre MIME, extensión y nombre de archivo, y límites de tamaño configurables antes de registrar la operación en estado queued y ejecutarla fuera de la petición HTTP. Devuelve HTTP 202 con operationId, statusUrl y expiresAt. No procesa contenido binario, OCR, macros ni fórmulas.',
  })
  @ApiBody({
    type: ImportMaterialDto,
    examples: {
      pdf: {
        value: {
          documentId: 'document-001',
          ownerId: '00000000-0000-4000-8000-000000000001',
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          purpose: 'study',
          fileName: 'apuntes-calculo-1.pdf',
          fileSize: 245760,
          mediaType: 'application/pdf',
          extension: '.pdf',
          metadata: { title: 'Apuntes de Cálculo I', pageCount: 12 },
        },
      },
      xlsx: {
        value: {
          documentId: 'document-002',
          ownerId: '00000000-0000-4000-8000-000000000001',
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          purpose: 'course_material',
          fileName: 'ejercicios-calculo-1.xlsx',
          fileSize: 65536,
          mediaType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          extension: '.xlsx',
          metadata: {
            title: 'Tabla de ejercicios',
            sheetCount: 2,
            sheetNames: ['Limites', 'Derivadas'],
          },
        },
      },
    },
  })
  @ApiAcceptedResponse({
    type: ImportMaterialAcceptedDto,
    description:
      'Referencia validada, operación persistida en estado queued y encolada para procesamiento asíncrono local. Consultar statusUrl para recuperar el estado.',
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description: 'Documento no autorizado para el propietario solicitante',
  })
  @ApiResponse({
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    type: SyncnotesErrorDto,
    description: 'Tamaño de archivo superior al límite máximo configurado',
  })
  @ApiResponse({
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    type: SyncnotesErrorDto,
    description:
      'Formato MIME o extensión no permitidos (solo PDF y XLSX sin macros)',
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesErrorDto,
    description:
      'Metadatos obligatorios faltantes, referencia inválida, inconsistencia MIME/extensión o archivo inválido',
  })
  async importMaterial(
    @Body() dto: ImportMaterialDto,
  ): Promise<ImportMaterialAcceptedDto> {
    return this.syncnotesService.importMaterial(dto);
  }

  @Get('operations/:operationId')
  @ApiOperation({
    summary:
      'Consulta el estado persistido de una operación asíncrona de SyncNotes',
    description:
      'Permite recuperar el estado actual (queued, processing, succeeded o failed), resultRefs y expiresAt después de una desconexión o en una nueva petición. Un fallo nunca se reporta como succeeded.',
  })
  @ApiParam({
    name: 'operationId',
    format: 'uuid',
    description: 'Identificador UUID de la operación registrada.',
  })
  @ApiQuery({
    name: 'ownerId',
    required: false,
    description:
      'Opcional. UUID o identificador externo del propietario para validar autorización sobre la operación.',
  })
  @ApiHeader({
    name: 'x-owner-id',
    required: false,
    description:
      'Opcional. Identificador del propietario solicitante cuando no se envía como parámetro de consulta.',
  })
  @ApiOkResponse({
    description:
      'Estado persistido de la operación (queued, processing, succeeded o failed), referencias resultRefs y expiresAt.',
    content: {
      'application/json': {
        schema: {
          $ref: getSchemaPath(OperationStatusDto),
        },
        examples: {
          queued: {
            summary: 'Operación en cola',
            value: {
              operationId: '00000000-0000-4000-8000-000000000010',
              status: 'queued',
              statusUrl:
                '/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000010',
              materialId: '00000000-0000-4000-8000-000000000001',
              createdAt: '2026-12-12T10:00:00.000Z',
              updatedAt: '2026-12-12T10:00:00.000Z',
              startedAt: null,
              completedAt: null,
              expiresAt: '2026-12-19T10:00:00.000Z',
              resultRefs: [],
              error: null,
            },
          },
          processing: {
            summary: 'Operación en procesamiento',
            value: {
              operationId: '00000000-0000-4000-8000-000000000010',
              status: 'processing',
              statusUrl:
                '/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000010',
              materialId: '00000000-0000-4000-8000-000000000001',
              createdAt: '2026-12-12T10:00:00.000Z',
              updatedAt: '2026-12-12T10:00:01.000Z',
              startedAt: '2026-12-12T10:00:01.000Z',
              completedAt: null,
              expiresAt: '2026-12-19T10:00:00.000Z',
              resultRefs: [],
              error: null,
            },
          },
          succeeded: {
            summary: 'Operación completada con referencia al material',
            value: {
              operationId: '00000000-0000-4000-8000-000000000010',
              status: 'succeeded',
              statusUrl:
                '/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000010',
              materialId: '00000000-0000-4000-8000-000000000001',
              createdAt: '2026-12-12T10:00:00.000Z',
              updatedAt: '2026-12-12T10:00:02.000Z',
              startedAt: '2026-12-12T10:00:01.000Z',
              completedAt: '2026-12-12T10:00:02.000Z',
              expiresAt: '2026-12-19T10:00:00.000Z',
              resultRefs: [
                {
                  kind: 'material',
                  resourceId: '00000000-0000-4000-8000-000000000001',
                  url: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
                },
              ],
              error: null,
            },
          },
          failed: {
            summary: 'Operación fallida con detalle estructurado',
            value: {
              operationId: '00000000-0000-4000-8000-000000000010',
              status: 'failed',
              statusUrl:
                '/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000010',
              materialId: '00000000-0000-4000-8000-000000000001',
              createdAt: '2026-12-12T10:00:00.000Z',
              updatedAt: '2026-12-12T10:00:02.000Z',
              startedAt: '2026-12-12T10:00:01.000Z',
              completedAt: '2026-12-12T10:00:02.000Z',
              expiresAt: '2026-12-19T10:00:00.000Z',
              resultRefs: [],
              error: {
                code: 'IMPORT_PROCESSING_FAILED',
                message: 'Asynchronous import processing failed',
              },
            },
          },
        },
      },
    },
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description: 'Operación no autorizada para el propietario solicitante',
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: 'Operación no encontrada',
  })
  async getOperationStatus(
    @Param('operationId') operationId: string,
    @Query('ownerId') ownerIdQuery?: string,
    @Headers('x-owner-id') ownerIdHeader?: string,
  ): Promise<OperationStatusDto> {
    const requesterOwnerId = this.resolveRequesterOwnerId(
      ownerIdQuery,
      ownerIdHeader,
    );
    return this.syncnotesService.getOperationStatus(
      operationId,
      requesterOwnerId,
    );
  }

  private resolveRequesterOwnerId(
    ownerIdQuery?: string,
    ownerIdHeader?: string,
  ): string | undefined {
    const queryValue = ownerIdQuery?.trim();
    const headerValue = ownerIdHeader?.trim();

    if (
      ownerIdQuery !== undefined &&
      ownerIdHeader !== undefined &&
      queryValue !== headerValue
    ) {
      throw new ForbiddenException({
        code: 'OPERATION_NOT_AUTHORIZED',
        message: 'The operation does not belong to the requesting user',
      });
    }

    if (ownerIdQuery !== undefined) {
      return queryValue ?? '';
    }
    if (ownerIdHeader !== undefined) {
      return headerValue ?? '';
    }
    return undefined;
  }
}
