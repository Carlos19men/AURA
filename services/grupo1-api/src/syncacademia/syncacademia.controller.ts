import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseFilters,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import {
  ImportScheduleRequestDto,
  ScheduleImportAcceptedEnvelopeDto,
  SyncacademiaProblemDto,
} from './dto/import-schedule.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';
import { SyncacademiaService } from './syncacademia.service.js';

@ApiTags('SyncAcademia')
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller('api/v1/syncacademia')
export class SyncacademiaController {
  constructor(private readonly syncacademiaService: SyncacademiaService) {}

  @Get()
  @ApiOperation({ summary: 'Comprueba que SyncAcademia está cargado' })
  @ApiOkResponse({ description: 'Estado operativo del módulo SyncAcademia' })
  getHealth() {
    return this.syncacademiaService.getHealth();
  }

  @Post('importaciones/horario')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes('syncacademia:write')
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: false,
    }),
  )
  @ApiBearerAuth('platformBearer')
  @ApiOperation({
    operationId: 'syncacademia_importar_horario',
    summary:
      'Registrar solicitud de importación de horario PDF mediante documentId autorizado',
    description:
      'Valida identidad desde el contexto autenticado, existencia, propiedad, período, finalidad y formato PDF sin ejecutar todavía la extracción ni aceptar URLs arbitrarias.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Clave opcional de deduplicación (1-128 caracteres) para evitar duplicados o detectar conflictos.',
  })
  @ApiHeader({
    name: 'X-Request-Id',
    required: false,
    description: 'Identificador opcional de correlación de solicitud.',
  })
  @ApiBody({
    type: ImportScheduleRequestDto,
    examples: {
      validPdf: {
        summary: 'Solicitud válida de horario PDF',
        value: {
          documentId: 'doc-horario-2026-01',
          periodId: '2026-1',
          purpose: 'academic_schedule_import',
          declaredFormat: 'application/pdf',
        },
      },
    },
  })
  @ApiAcceptedResponse({
    type: ScheduleImportAcceptedEnvelopeDto,
    description:
      'Solicitud validada y registrada en estado queued; consultar statusUrl sin iniciar extracción todavía.',
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description:
      'Solicitud malformada, URL arbitraria en documentId o propiedad no permitida (ej. studentId).',
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: 'Contexto autenticado Bearer ausente o inválido.',
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description:
      'Documento ajeno, finalidad no autorizada o permiso insuficiente.',
  })
  @ApiNotFoundResponse({
    type: SyncacademiaProblemDto,
    description: 'Referencia documental o período académico inexistente.',
  })
  @ApiConflictResponse({
    type: SyncacademiaProblemDto,
    description: 'Conflicto de Idempotency-Key con parámetros distintos.',
  })
  @ApiPayloadTooLargeResponse({
    type: SyncacademiaProblemDto,
    description: 'El PDF excede el límite permitido de 20 MiB.',
  })
  @ApiResponse({
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    type: SyncacademiaProblemDto,
    description: 'Formato declarado o real distinto de application/pdf.',
  })
  @ApiUnprocessableEntityResponse({
    type: SyncacademiaProblemDto,
    description: 'Finalidad inválida o período no habilitado/inconsistente.',
  })
  async receiveScheduleImport(
    @Body() dto: ImportScheduleRequestDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<ScheduleImportAcceptedEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTHENTICATION_REQUIRED',
        detail: 'Authenticated actor context is missing',
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.syncacademiaService.receiveScheduleImport(dto, request.actor, {
      requestId,
      idempotencyKey,
    });
  }
}
