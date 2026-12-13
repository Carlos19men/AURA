import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { SyncnotesService } from './syncnotes.service.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
  SyncnotesErrorDto,
} from './dto/import-material.dto.js';

@ApiTags('SyncNotes')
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
    summary: 'Valida y registra una referencia autorizada para incorporación privada',
    description:
      'Valida metadatos obligatorios, formato PDF o XLSX, consistencia entre MIME, extensión y nombre de archivo, y límites de tamaño configurables antes de registrar la operación en cola. No procesa contenido binario, OCR, macros ni fórmulas.',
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
    description: 'Referencia validada y operación creada en estado queued',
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
  async importMaterial(@Body() dto: ImportMaterialDto) {
    return this.syncnotesService.importMaterial(dto);
  }
}
