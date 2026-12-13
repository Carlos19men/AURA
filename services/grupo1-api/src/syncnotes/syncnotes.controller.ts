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
    summary: 'Registra una referencia autorizada para incorporación privada',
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
          mediaType: 'application/pdf',
          metadata: { title: 'Apuntes de Cálculo I' },
        },
      },
      xlsx: {
        value: {
          documentId: 'document-002',
          ownerId: '00000000-0000-4000-8000-000000000001',
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          purpose: 'course_material',
          extension: '.xlsx',
        },
      },
    },
  })
  @ApiAcceptedResponse({
    type: ImportMaterialAcceptedDto,
    description: 'Referencia aceptada y operación creada en estado queued',
  })
  @ApiForbiddenResponse({ type: SyncnotesErrorDto })
  @ApiResponse({
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    type: SyncnotesErrorDto,
    description: 'Formato no permitido',
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesErrorDto,
    description: 'Referencia o datos de entrada inválidos',
  })
  async importMaterial(@Body() dto: ImportMaterialDto) {
    return this.syncnotesService.importMaterial(dto);
  }
}
