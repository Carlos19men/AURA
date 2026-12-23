import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseFilters,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiConflictResponse,
  ApiExtension,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { SyncnotesService } from '../application/syncnotes.service.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
  SyncnotesErrorDto,
} from './dto/import-material.dto.js';
import {
  DEFAULT_LIST_MATERIALS_LIMIT,
  ListMaterialsQueryDto,
  ListMaterialsResponseDto,
  MAX_LIST_MATERIALS_LIMIT,
  MIN_LIST_MATERIALS_LIMIT,
  MaterialListItemDto,
  MaterialSourceSummaryDto,
  SYNCNOTES_MATERIAL_ACCESS_ROLES,
  SYNCNOTES_MATERIAL_FORMATS,
  SYNCNOTES_MATERIAL_SORT_FIELDS,
  SYNCNOTES_MATERIAL_SORT_ORDERS,
  SYNCNOTES_MATERIAL_SOURCE_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
} from './dto/list-materials.dto.js';
import {
  MaterialContentBlockDto,
  MaterialContentQueryDto,
  MaterialContentResponseDto,
  MaterialDetailQueryDto,
  MaterialDetailResponseDto,
  MaterialSourceDetailDto,
  MaterialVersionSummaryDto,
} from './dto/material-content.dto.js';
import {
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationRequestDto,
  ConsultationResponseDto,
} from './dto/consultation.dto.js';
import {
  OperationResultRefDto,
  OperationStatusDto,
} from './dto/operation-status.dto.js';
import {
  MaterialPurgePolicyDto,
  MaterialRetirementAffectedResourcesDto,
  RetireMaterialQueryDto,
  RetireMaterialResponseDto,
} from './dto/retire-material.dto.js';
import {
  SyncnotesProblemDetailsDto,
  SyncnotesProblemDetailsFilter,
} from './syncnotes-problem-details.js';
import {
  SyncnotesDomainEventEnvelopeDto,
  SyncnotesMaterialEventDataDto,
} from './dto/domain-event.dto.js';
import { extractCorrelationIdFromHeaders } from '../domain/domain-events.utils.js';

@ApiTags('SyncNotes')
@ApiExtraModels(
  OperationStatusDto,
  OperationResultRefDto,
  SyncnotesErrorDto,
  SyncnotesProblemDetailsDto,
  ListMaterialsResponseDto,
  MaterialListItemDto,
  MaterialSourceSummaryDto,
  MaterialDetailResponseDto,
  MaterialContentResponseDto,
  MaterialVersionSummaryDto,
  MaterialSourceDetailDto,
  MaterialContentBlockDto,
  ConsultationRequestDto,
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationResponseDto,
  RetireMaterialResponseDto,
  MaterialPurgePolicyDto,
  MaterialRetirementAffectedResourcesDto,
  SyncnotesDomainEventEnvelopeDto,
  SyncnotesMaterialEventDataDto,
)
@UseFilters(SyncnotesProblemDetailsFilter)
@Controller('api/v1/syncnotes')
export class SyncnotesController {
  constructor(private readonly syncnotesService: SyncnotesService) {}

  @Get()
  @ApiOperation({ summary: 'Comprueba que SyncNotes está cargado' })
  @ApiOkResponse({ description: 'Estado operativo del módulo SyncNotes' })
  getHealth() {
    return this.syncnotesService.getHealth();
  }

  @Get('materials')
  @ApiOperation({
    summary:
      'Lista materiales académicos autorizados con filtros combinables AND y paginación por cursor opaco',
    description:
      'Aplica autorización del solicitante antes de evaluar filtros (solo materiales ACTIVE propiedad del usuario o con permiso explícito USER + VIEWER; excluye ARCHIVED y REVOKED). Combina los filtros enviados con AND, aplica ordenamiento estable con desempate determinístico por id, limita resultados entre 1 y 100 (defecto 20) y vincula el cursor opaco al actor, filtros y orden.',
  })
  @ApiHeader({
    name: 'x-owner-id',
    required: false,
    description:
      'UUID o identificador externo del solicitante (alternativa a ownerId en query). Un scope de cliente por sí solo no concede acceso.',
  })
  @ApiHeader({
    name: 'x-syncnotes-scope',
    required: false,
    description:
      'Opcional. Scopes declarados por el cliente; se evalúan únicamente como contexto y nunca sustituyen la autorización por propietario o permiso explícito VIEWER.',
  })
  @ApiQuery({
    name: 'subjectId',
    required: false,
    description: 'Filtro exacto por materia (combinable con AND).',
  })
  @ApiQuery({
    name: 'periodId',
    required: false,
    description: 'Filtro exacto por período académico (combinable con AND).',
  })
  @ApiQuery({
    name: 'format',
    required: false,
    enum: SYNCNOTES_MATERIAL_FORMATS,
    description: 'Filtro por formato de fuente (pdf o xlsx, combinable con AND).',
  })
  @ApiQuery({
    name: 'sourceType',
    required: false,
    enum: SYNCNOTES_MATERIAL_SOURCE_TYPES,
    description: 'Filtro por tipo de origen (UPLOAD o EXTERNAL_REFERENCE).',
  })
  @ApiQuery({
    name: 'documentId',
    required: false,
    description: 'Filtro exacto por referencia documentId de la fuente.',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    description:
      'Búsqueda insensible a mayúsculas sobre el título del material autorizado.',
  })
  @ApiQuery({
    name: 'accessRole',
    required: false,
    enum: SYNCNOTES_MATERIAL_ACCESS_ROLES,
    description: 'Filtra dentro del conjunto autorizado por rol (owner o viewer).',
  })
  @ApiQuery({
    name: 'versionStatus',
    required: false,
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    description: 'Filtra por estado de versión (processing, ready o failed).',
  })
  @ApiQuery({
    name: 'sortBy',
    required: false,
    enum: SYNCNOTES_MATERIAL_SORT_FIELDS,
    description: 'Campo principal de ordenamiento estable (defecto createdAt).',
  })
  @ApiQuery({
    name: 'sortOrder',
    required: false,
    enum: SYNCNOTES_MATERIAL_SORT_ORDERS,
    description: 'Dirección de ordenamiento estable (asc o desc, defecto desc).',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Cantidad máxima de elementos por página (${MIN_LIST_MATERIALS_LIMIT} a ${MAX_LIST_MATERIALS_LIMIT}, defecto ${DEFAULT_LIST_MATERIALS_LIMIT}).`,
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    description:
      'Cursor opaco devuelto en nextCursor por una página anterior; vinculado al actor, filtros y orden.',
  })
  @ApiQuery({
    name: 'ownerId',
    required: false,
    description:
      'UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id.',
  })
  @ApiOkResponse({
    description:
      'Página de fichas de materiales autorizados con items, nextCursor y hasMore.',
    content: {
      'application/json': {
        schema: {
          $ref: getSchemaPath(ListMaterialsResponseDto),
        },
        examples: {
          firstPage: {
            summary: 'Primera página con más resultados',
            value: {
              items: [
                {
                  materialId: '00000000-0000-4000-8000-000000000001',
                  ownerId: '00000000-0000-4000-8000-000000000101',
                  ownerExternalId: 'student-example-01',
                  subjectId: 'subject-calculo-1',
                  periodId: 'period-2026-1',
                  title: 'Apuntes de Cálculo I',
                  visibility: 'PRIVATE',
                  status: 'ACTIVE',
                  accessRole: 'OWNER',
                  version: 1,
                  versionStatus: 'ready',
                  url: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
                  source: {
                    sourceId: '00000000-0000-4000-8000-000000000201',
                    sourceType: 'EXTERNAL_REFERENCE',
                    documentId: 'document-001',
                    format: 'pdf',
                    fileName: 'apuntes-calculo-1.pdf',
                    fileSize: 245760,
                    purpose: 'study',
                  },
                  createdAt: '2026-12-12T10:00:00.000Z',
                  updatedAt: '2026-12-12T10:05:00.000Z',
                },
              ],
              nextCursor: 'opaque-cursor-token-example',
              hasMore: true,
            },
          },
          lastPage: {
            summary: 'Última página sin más resultados',
            value: {
              items: [],
              nextCursor: null,
              hasMore: false,
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description:
      'Identidad del solicitante ausente o inválida; enviar únicamente scopes de cliente no concede acceso',
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description:
      'Solicitante no reconocido, identificadores conflictivos o intento de reutilizar un cursor vinculado a otro usuario',
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesErrorDto,
    description:
      'Límite fuera de rango (1..100), filtro/orden inválido, cursor manipulado o cambio de filtros/orden respecto al cursor',
  })
  async listMaterials(
    @Query() query: ListMaterialsQueryDto,
    @Headers('x-owner-id') ownerIdHeader?: string,
    @Headers('x-syncnotes-scope') syncnotesScopeHeader?: string,
    @Headers('x-scopes') scopesHeader?: string,
  ): Promise<ListMaterialsResponseDto> {
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: 'MATERIAL_NOT_AUTHORIZED',
        message: 'Conflicting actor identifiers provided',
      });
    }

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.listMaterials(query, {
      queryActorId: typeof rawOwnerId === 'string' ? rawOwnerId : undefined,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }

  @Post('consultas')
  @HttpCode(HttpStatus.OK)
  @ApiExtension('x-agent', {
    exposed: true,
    alias: 'syncnotes_consultar_apuntes',
  })
  @ApiOperation({
    summary:
      'Responde consultas extractivas con citas verificables sobre bloques autorizados o declara insuficiencia de evidencia',
    description:
      'Evalúa una pregunta de 1 a 2000 caracteres de forma determinística y estrictamente extractiva sobre bloques ContentBlock persistidos en la última versión READY de materiales ACTIVE autorizados al solicitante mediante MaterialAccessService (propietario o permiso explícito USER + VIEWER). Devuelve HTTP 200 con answerStatus=answered y al menos una cita trazable cuando existe respaldo verificable (incluyendo limitations explícitas cuando la cobertura es parcial), o HTTP 200 con answerStatus=insufficient_evidence, citations=[] y al menos una limitación cuando no hay evidencia suficiente. Distingue insuficiencia de evidencia de fuentes o dependencias no disponibles (HTTP 503 SOURCE_UNAVAILABLE / DEPENDENCY_UNAVAILABLE) y nunca presenta una falla técnica o fuente caída como respuesta completa.',
  })
  @ApiHeader({
    name: 'x-owner-id',
    required: false,
    description:
      'UUID o identificador externo del solicitante (alternativa a ownerId en query o cuerpo). Un scope de cliente por sí solo no concede acceso.',
  })
  @ApiHeader({
    name: 'x-syncnotes-scope',
    required: false,
    description:
      'Opcional. Scopes declarados por el cliente; se evalúan únicamente como contexto y nunca sustituyen la autorización por propietario o permiso explícito VIEWER.',
  })
  @ApiQuery({
    name: 'ownerId',
    required: false,
    description:
      'Opcional. UUID o identificador externo del solicitante cuando no se envía en x-owner-id ni en el cuerpo.',
  })
  @ApiBody({
    type: ConsultationRequestDto,
    examples: {
      supportedQuestion: {
        summary: 'Consulta con evidencia respaldada',
        value: {
          question: '¿Qué relaciona el teorema fundamental del cálculo?',
          subjectId: 'subject-calculo-1',
        },
      },
      insufficientEvidenceQuestion: {
        summary: 'Consulta sin respaldo en el material autorizado',
        value: {
          question: '¿Cuáles son las fases de la mitosis celular?',
          subjectId: 'subject-calculo-1',
        },
      },
    },
  })
  @ApiOkResponse({
    description:
      'Resultado determinístico de la consulta (answered con citas trazables, o insufficient_evidence con limitaciones explícitas y citas vacías).',
    content: {
      'application/json': {
        schema: {
          $ref: getSchemaPath(ConsultationResponseDto),
        },
        examples: {
          answered: {
            summary: 'Respuesta con evidencia autorizada y cita trazable',
            value: {
              answerStatus: 'answered',
              answer:
                'Según "Apuntes de Cálculo I" (page:1#block:1): El teorema fundamental del cálculo relaciona derivación e integración.',
              citations: [
                {
                  materialId: '00000000-0000-4000-8000-000000000001',
                  fragmentId: '00000000-0000-4000-8000-000000000401',
                  blockId: '00000000-0000-4000-8000-000000000401',
                  versionId: '00000000-0000-4000-8000-000000000302',
                  versionNumber: 2,
                  sourceVersion: 2,
                  ownerId: '00000000-0000-4000-8000-000000000101',
                  ownerExternalId: 'student-example-01',
                  ownerDisplayName: 'Estudiante Ejemplo',
                  authorId: 'student-example-01',
                  title: 'Apuntes de Cálculo I',
                  subjectId: 'subject-calculo-1',
                  periodId: 'period-2026-1',
                  ordinal: 0,
                  blockType: 'TEXT',
                  kind: 'paragraph',
                  locator: 'page:1#block:1',
                  sourceLocator: {
                    normalized: true,
                    schemaVersion: 1,
                    format: 'pdf',
                    page: 1,
                    blockIndexOnPage: 1,
                    localizer: 'page:1#block:1',
                    locator: 'page 1, block 1',
                    documentId: 'document-001',
                  },
                  url: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                  contentUrl:
                    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                  sourceId: '00000000-0000-4000-8000-000000000201',
                  documentId: 'document-001',
                  excerpt:
                    'El teorema fundamental del cálculo relaciona derivación e integración.',
                },
              ],
              limitations: [],
              question: '¿Qué relaciona el teorema fundamental del cálculo?',
              appliedFilters: {
                subjectId: 'subject-calculo-1',
                periodId: null,
                materialId: null,
              },
            },
          },
          partial_coverage: {
            summary:
              'Respuesta con cobertura parcial (citas autorizadas y limitaciones explícitas)',
            value: {
              answerStatus: 'answered',
              answer:
                'Según "Apuntes de Cálculo I" (page:1#block:1): El teorema fundamental del cálculo relaciona derivación e integración.',
              citations: [
                {
                  materialId: '00000000-0000-4000-8000-000000000001',
                  fragmentId: '00000000-0000-4000-8000-000000000401',
                  blockId: '00000000-0000-4000-8000-000000000401',
                  versionId: '00000000-0000-4000-8000-000000000302',
                  versionNumber: 2,
                  sourceVersion: 2,
                  ownerId: '00000000-0000-4000-8000-000000000101',
                  ownerExternalId: 'student-example-01',
                  ownerDisplayName: 'Estudiante Ejemplo',
                  authorId: 'student-example-01',
                  title: 'Apuntes de Cálculo I',
                  subjectId: 'subject-calculo-1',
                  periodId: 'period-2026-1',
                  ordinal: 0,
                  blockType: 'TEXT',
                  kind: 'paragraph',
                  locator: 'page:1#block:1',
                  sourceLocator: {
                    normalized: true,
                    schemaVersion: 1,
                    format: 'pdf',
                    page: 1,
                    blockIndexOnPage: 1,
                    localizer: 'page:1#block:1',
                    locator: 'page 1, block 1',
                    documentId: 'document-001',
                  },
                  url: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                  contentUrl:
                    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                  sourceId: '00000000-0000-4000-8000-000000000201',
                  documentId: 'document-001',
                  excerpt:
                    'El teorema fundamental del cálculo relaciona derivación e integración.',
                },
              ],
              limitations: [
                'Cobertura parcial: 1 material autorizado en el alcance no está disponible para consulta ("Guía Complementaria" [fuente en procesamiento]); la respuesta puede estar incompleta.',
              ],
              question: '¿Qué relaciona el teorema fundamental del cálculo?',
              appliedFilters: {
                subjectId: 'subject-calculo-1',
                periodId: null,
                materialId: null,
              },
            },
          },
          insufficient_evidence: {
            summary: 'Declaración explícita de insuficiencia de evidencia',
            value: {
              answerStatus: 'insufficient_evidence',
              answer:
                'Evidencia insuficiente en los materiales autorizados para responder la pregunta.',
              citations: [],
              limitations: [
                'Los fragmentos autorizados consultados no contienen evidencia suficiente para responder la pregunta sin inventar información.',
                'Información faltante en el material autorizado para los términos consultados: fases, mitosis, celular.',
              ],
              question: '¿Cuáles son las fases de la mitosis celular?',
              appliedFilters: {
                subjectId: 'subject-calculo-1',
                periodId: null,
                materialId: null,
              },
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description:
      'Identidad del solicitante ausente o inválida; enviar únicamente scopes de cliente no concede acceso',
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description:
      'Solicitante no reconocido, identificadores conflictivos o materialId explícito no autorizado/archivado/revocado',
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: 'Material específico (materialId) no encontrado',
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesErrorDto,
    description:
      'Pregunta ausente, vacía o fuera del rango de 1 a 2000 caracteres, o filtros opcionales inválidos',
  })
  @ApiServiceUnavailableResponse({
    type: SyncnotesErrorDto,
    description:
      'Fuente de consulta no disponible (SOURCE_UNAVAILABLE) o dependencia de persistencia/identidad caída (DEPENDENCY_UNAVAILABLE)',
  })
  async consultNotes(
    @Body() dto: ConsultationRequestDto,
    @Query('ownerId') ownerIdQuery?: string | string[],
    @Headers('x-owner-id') ownerIdHeader?: string,
    @Headers('x-syncnotes-scope') syncnotesScopeHeader?: string,
    @Headers('x-scopes') scopesHeader?: string,
  ): Promise<ConsultationResponseDto> {
    if (Array.isArray(ownerIdQuery)) {
      throw new ForbiddenException({
        code: 'MATERIAL_NOT_AUTHORIZED',
        message: 'Conflicting actor identifiers provided',
      });
    }

    const rawBodyOwnerId =
      typeof dto === 'object' && dto !== null && !Array.isArray(dto)
        ? (dto as unknown as Record<string, unknown>).ownerId
        : undefined;

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.consultNotes(dto, {
      ownerId: typeof rawBodyOwnerId === 'string' ? rawBodyOwnerId : undefined,
      queryActorId: typeof ownerIdQuery === 'string' ? ownerIdQuery : undefined,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }

  @Post('materials/import')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary:
      'Valida, registra y encola una referencia autorizada para incorporación privada asíncrona',
    description:
      'Valida metadatos obligatorios, formato PDF o XLSX, consistencia entre MIME, extensión y nombre de archivo, y límites de tamaño configurables antes de registrar la operación en estado queued y ejecutarla fuera de la petición HTTP. Soporta deduplicación idempotente mediante cabecera Idempotency-Key (ventana configurable por entorno, 24 h propuestas) usando ProcessingOperation.idempotencyKey sin duplicar material ni operación; reutilizar la misma clave con otra petición devuelve HTTP 409 IDEMPOTENCY_KEY_CONFLICT en formato Problem Details. Al completarse satisfactoriamente la operación asíncrona publica el evento lógico AsyncAPI 3.0.0 syncnotes.material.indexado.v1 (sin bytes ni contenido privado, independiente de transporte/broker). Devuelve HTTP 202 con operationId, statusUrl y expiresAt.',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description:
      'Clave de idempotencia (1 a 128 caracteres imprimibles por defecto, ventana configurable de 24 h propuestas). Repetir la misma clave con la misma petición canónica devuelve el mismo resultado lógico sin duplicar material ni operación; reutilizarla con contenido u operador distinto devuelve HTTP 409 IDEMPOTENCY_KEY_CONFLICT.',
  })
  @ApiHeader({
    name: 'x-correlation-id',
    required: false,
    description:
      'Opcional. Identificador de correlación (alternativa: x-request-id) propagado al evento lógico de dominio syncnotes.material.indexado.v1 cuando finaliza el procesamiento.',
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
    type: SyncnotesProblemDetailsDto,
    description:
      'Propietario no autorizado o documento ya asociado a otro propietario (el material siempre se registra en visibilidad PRIVATE)',
  })
  @ApiConflictResponse({
    type: SyncnotesProblemDetailsDto,
    description:
      'Conflicto de idempotencia: Idempotency-Key reutilizada con otra petición o usuario dentro de la ventana activa (IDEMPOTENCY_KEY_CONFLICT)',
  })
  @ApiResponse({
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    type: SyncnotesProblemDetailsDto,
    description: 'Tamaño de archivo superior al límite máximo configurado',
  })
  @ApiResponse({
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    type: SyncnotesProblemDetailsDto,
    description:
      'Formato MIME o extensión no permitidos (solo PDF y XLSX sin macros)',
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesProblemDetailsDto,
    description:
      'Metadatos obligatorios faltantes, referencia inválida, inconsistencia MIME/extensión, Idempotency-Key inválida o archivo inválido',
  })
  @ApiServiceUnavailableResponse({
    type: SyncnotesProblemDetailsDto,
    description:
      'Dependencia de persistencia temporalmente no disponible (DEPENDENCY_UNAVAILABLE)',
  })
  async importMaterial(
    @Body() dto: ImportMaterialDto,
    @Headers('idempotency-key') idempotencyKeyHeader?: string | string[],
    @Headers('x-correlation-id') correlationIdHeader?: string | string[],
    @Headers('x-request-id') requestIdHeader?: string | string[],
  ): Promise<ImportMaterialAcceptedDto> {
    const correlationId = extractCorrelationIdFromHeaders({
      correlationId: correlationIdHeader,
      requestId: requestIdHeader,
    });
    return this.syncnotesService.importMaterial(dto, {
      idempotencyKey: idempotencyKeyHeader,
      ...(correlationId !== undefined ? { correlationId } : {}),
    });
  }

  @Get('materials/:materialId/content')
  @ApiExtension('x-agent', {
    exposed: false,
    alias: 'syncnotes_consultar_contenido',
  })
  @ApiOperation({
    summary:
      'Consulta los bloques y localizadores autorizados de una versión de material de estudio',
    description:
      'Ruta protegida de contenido (destino de citas y lecturas autorizadas; no expuesta como herramienta general del chat). Aplica exactamente la misma autorización que la ficha del material mediante MaterialAccessService: únicamente el propietario o un usuario con permiso explícito USER + VIEWER sobre un material ACTIVE (rechaza ARCHIVED, REVOKED, accesos cruzados o peticiones con solo scopes de cliente). Devuelve metadatos, versión servida, versión vigente, versiones disponibles, fuentes y bloques ordenados con sus sourceLocator preservados.',
  })
  @ApiParam({
    name: 'materialId',
    format: 'uuid',
    description: 'Identificador UUID del material de estudio.',
  })
  @ApiHeader({
    name: 'x-owner-id',
    required: false,
    description:
      'UUID o identificador externo del solicitante (alternativa a ownerId en query). Un scope de cliente por sí solo no concede acceso.',
  })
  @ApiHeader({
    name: 'x-syncnotes-scope',
    required: false,
    description:
      'Opcional. Scopes declarados por el cliente; se evalúan únicamente como contexto y nunca sustituyen la autorización por propietario o permiso explícito VIEWER.',
  })
  @ApiQuery({
    name: 'versionId',
    required: false,
    description:
      'Opcional. UUID de una versión específica perteneciente al material autorizado (no combinable con versionNumber).',
  })
  @ApiQuery({
    name: 'versionNumber',
    required: false,
    type: Number,
    description:
      'Opcional. Número entero positivo de versión del material autorizado. Si se omite junto con versionId, se sirve la última versión READY.',
  })
  @ApiQuery({
    name: 'ownerId',
    required: false,
    description:
      'UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id.',
  })
  @ApiOkResponse({
    description:
      'Contenido estructurado del material autorizado con versión servida, versiones disponibles, fuentes, bloques y sourceLocator trazables.',
    content: {
      'application/json': {
        schema: {
          $ref: getSchemaPath(MaterialContentResponseDto),
        },
        examples: {
          pdfNormalized: {
            summary: 'Contenido PDF con localizador de página y trazabilidad',
            value: {
              materialId: '00000000-0000-4000-8000-000000000001',
              ownerId: '00000000-0000-4000-8000-000000000101',
              ownerExternalId: 'student-example-01',
              ownerDisplayName: 'Estudiante Ejemplo',
              subjectId: 'subject-calculo-1',
              periodId: 'period-2026-1',
              title: 'Apuntes de Cálculo I',
              visibility: 'PRIVATE',
              status: 'ACTIVE',
              accessRole: 'OWNER',
              retentionUntil: null,
              url: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
              contentUrl:
                '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content',
              version: {
                versionId: '00000000-0000-4000-8000-000000000302',
                materialId: '00000000-0000-4000-8000-000000000001',
                versionNumber: 2,
                status: 'ready',
                checksum: 'sha256-example-v2',
                blockCount: 1,
                contentUrl:
                  '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                createdAt: '2026-12-12T10:02:00.000Z',
              },
              currentVersion: {
                versionId: '00000000-0000-4000-8000-000000000302',
                materialId: '00000000-0000-4000-8000-000000000001',
                versionNumber: 2,
                status: 'ready',
                checksum: 'sha256-example-v2',
                blockCount: 1,
                contentUrl:
                  '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                createdAt: '2026-12-12T10:02:00.000Z',
              },
              availableVersions: [
                {
                  versionId: '00000000-0000-4000-8000-000000000302',
                  materialId: '00000000-0000-4000-8000-000000000001',
                  versionNumber: 2,
                  status: 'ready',
                  checksum: 'sha256-example-v2',
                  blockCount: 1,
                  contentUrl:
                    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                  createdAt: '2026-12-12T10:02:00.000Z',
                },
              ],
              source: {
                sourceId: '00000000-0000-4000-8000-000000000201',
                sourceType: 'EXTERNAL_REFERENCE',
                documentId: 'document-001',
                format: 'pdf',
                fileName: 'apuntes-calculo-1.pdf',
                fileSize: 245760,
                purpose: 'study',
                mediaType: 'application/pdf',
                extension: '.pdf',
                declaredMetadata: { title: 'Apuntes de Cálculo I', pageCount: 12 },
                createdAt: '2026-12-12T10:00:00.000Z',
              },
              sources: [
                {
                  sourceId: '00000000-0000-4000-8000-000000000201',
                  sourceType: 'EXTERNAL_REFERENCE',
                  documentId: 'document-001',
                  format: 'pdf',
                  fileName: 'apuntes-calculo-1.pdf',
                  fileSize: 245760,
                  purpose: 'study',
                  mediaType: 'application/pdf',
                  extension: '.pdf',
                  declaredMetadata: { title: 'Apuntes de Cálculo I', pageCount: 12 },
                  createdAt: '2026-12-12T10:00:00.000Z',
                },
              ],
              blockCount: 1,
              blocks: [
                {
                  blockId: '00000000-0000-4000-8000-000000000401',
                  materialId: '00000000-0000-4000-8000-000000000001',
                  versionId: '00000000-0000-4000-8000-000000000302',
                  versionNumber: 2,
                  ordinal: 0,
                  blockType: 'TEXT',
                  kind: 'paragraph',
                  text: 'El teorema fundamental del cálculo relaciona derivación e integración.',
                  language: 'es',
                  level: null,
                  locator: 'page:1#block:1',
                  sourceLocator: {
                    normalized: true,
                    schemaVersion: 1,
                    format: 'pdf',
                    page: 1,
                    pageCount: 12,
                    blockIndexOnPage: 1,
                    localizer: 'page:1#block:1',
                    locator: 'page 1, block 1',
                    documentId: 'document-001',
                  },
                  sourceId: '00000000-0000-4000-8000-000000000201',
                  documentId: 'document-001',
                  createdAt: '2026-12-12T10:02:00.000Z',
                },
              ],
              createdAt: '2026-12-12T10:00:00.000Z',
              updatedAt: '2026-12-12T10:05:00.000Z',
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description:
      'Identidad del solicitante ausente o inválida; enviar únicamente scopes de cliente no concede acceso',
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description:
      'Acceso denegado (usuario sin propiedad ni permiso explícito VIEWER, identificadores conflictivos o material ARCHIVED/REVOKED)',
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: 'Material no encontrado o versión solicitada/READY inexistente',
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesErrorDto,
    description:
      'Selector de versión inválido (versionNumber no positivo o combinación simultánea de versionId y versionNumber)',
  })
  async getMaterialContent(
    @Param('materialId') materialId: string,
    @Query() query: MaterialContentQueryDto,
    @Headers('x-owner-id') ownerIdHeader?: string,
    @Headers('x-syncnotes-scope') syncnotesScopeHeader?: string,
    @Headers('x-scopes') scopesHeader?: string,
  ): Promise<MaterialContentResponseDto> {
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: 'MATERIAL_NOT_AUTHORIZED',
        message: 'Conflicting actor identifiers provided',
      });
    }

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.getMaterialContent(materialId, query, {
      queryActorId: typeof rawOwnerId === 'string' ? rawOwnerId : undefined,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }

  @Get('materials/:materialId')
  @ApiOperation({
    summary:
      'Consulta la ficha autorizada de un material con sus versiones y fuentes trazables',
    description:
      'Aplica autorización mediante MaterialAccessService: únicamente el propietario o un usuario con permiso explícito USER + VIEWER sobre un material ACTIVE (rechaza ARCHIVED, REVOKED, accesos cruzados o peticiones con solo scopes de cliente). Devuelve metadatos del material, versión vigente, versiones disponibles y fuentes registradas.',
  })
  @ApiParam({
    name: 'materialId',
    format: 'uuid',
    description: 'Identificador UUID del material de estudio.',
  })
  @ApiHeader({
    name: 'x-owner-id',
    required: false,
    description:
      'UUID o identificador externo del solicitante (alternativa a ownerId en query). Un scope de cliente por sí solo no concede acceso.',
  })
  @ApiHeader({
    name: 'x-syncnotes-scope',
    required: false,
    description:
      'Opcional. Scopes declarados por el cliente; se evalúan únicamente como contexto y nunca sustituyen la autorización por propietario o permiso explícito VIEWER.',
  })
  @ApiQuery({
    name: 'ownerId',
    required: false,
    description:
      'UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id.',
  })
  @ApiOkResponse({
    description:
      'Ficha completa del material autorizado con versión vigente, versiones disponibles y fuentes trazables.',
    content: {
      'application/json': {
        schema: {
          $ref: getSchemaPath(MaterialDetailResponseDto),
        },
        examples: {
          materialDetail: {
            summary: 'Ficha de material autorizado con versiones y fuente',
            value: {
              materialId: '00000000-0000-4000-8000-000000000001',
              ownerId: '00000000-0000-4000-8000-000000000101',
              ownerExternalId: 'student-example-01',
              ownerDisplayName: 'Estudiante Ejemplo',
              subjectId: 'subject-calculo-1',
              periodId: 'period-2026-1',
              title: 'Apuntes de Cálculo I',
              visibility: 'PRIVATE',
              status: 'ACTIVE',
              accessRole: 'OWNER',
              retentionUntil: null,
              version: 2,
              versionStatus: 'ready',
              currentVersion: {
                versionId: '00000000-0000-4000-8000-000000000302',
                materialId: '00000000-0000-4000-8000-000000000001',
                versionNumber: 2,
                status: 'ready',
                checksum: 'sha256-example-v2',
                blockCount: 4,
                contentUrl:
                  '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                createdAt: '2026-12-12T10:02:00.000Z',
              },
              availableVersions: [
                {
                  versionId: '00000000-0000-4000-8000-000000000302',
                  materialId: '00000000-0000-4000-8000-000000000001',
                  versionNumber: 2,
                  status: 'ready',
                  checksum: 'sha256-example-v2',
                  blockCount: 4,
                  contentUrl:
                    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=2',
                  createdAt: '2026-12-12T10:02:00.000Z',
                },
              ],
              source: {
                sourceId: '00000000-0000-4000-8000-000000000201',
                sourceType: 'EXTERNAL_REFERENCE',
                documentId: 'document-001',
                format: 'pdf',
                fileName: 'apuntes-calculo-1.pdf',
                fileSize: 245760,
                purpose: 'study',
                mediaType: 'application/pdf',
                extension: '.pdf',
                declaredMetadata: { title: 'Apuntes de Cálculo I', pageCount: 12 },
                createdAt: '2026-12-12T10:00:00.000Z',
              },
              sources: [
                {
                  sourceId: '00000000-0000-4000-8000-000000000201',
                  sourceType: 'EXTERNAL_REFERENCE',
                  documentId: 'document-001',
                  format: 'pdf',
                  fileName: 'apuntes-calculo-1.pdf',
                  fileSize: 245760,
                  purpose: 'study',
                  mediaType: 'application/pdf',
                  extension: '.pdf',
                  declaredMetadata: { title: 'Apuntes de Cálculo I', pageCount: 12 },
                  createdAt: '2026-12-12T10:00:00.000Z',
                },
              ],
              url: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
              contentUrl:
                '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content',
              createdAt: '2026-12-12T10:00:00.000Z',
              updatedAt: '2026-12-12T10:05:00.000Z',
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description:
      'Identidad del solicitante ausente o inválida; enviar únicamente scopes de cliente no concede acceso',
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description:
      'Acceso denegado (usuario sin propiedad ni permiso explícito VIEWER, identificadores conflictivos o material ARCHIVED/REVOKED)',
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: 'Material no encontrado',
  })
  async getMaterialDetail(
    @Param('materialId') materialId: string,
    @Query() query: MaterialDetailQueryDto,
    @Headers('x-owner-id') ownerIdHeader?: string,
    @Headers('x-syncnotes-scope') syncnotesScopeHeader?: string,
    @Headers('x-scopes') scopesHeader?: string,
  ): Promise<MaterialDetailResponseDto> {
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: 'MATERIAL_NOT_AUTHORIZED',
        message: 'Conflicting actor identifiers provided',
      });
    }

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.getMaterialDetail(materialId, {
      queryActorId: typeof rawOwnerId === 'string' ? rawOwnerId : undefined,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }

  @Delete('materials/:materialId')
  @HttpCode(HttpStatus.OK)
  @ApiExtension('x-agent', {
    exposed: true,
    alias: 'syncnotes_retirar_material',
  })
  @ApiExtension('x-confirmation-policy', 'explicit')
  @ApiOperation({
    summary:
      'Retira lógicamente un material de estudio (estado REVOKED) y revoca inmediatamente todos sus accesos',
    description:
      'Aplica retirada lógica autorizada mediante MaterialAccessService: únicamente el propietario del material puede retirarlo (SyncNotes no tiene permiso administrativo externo integrado ni confía en scopes o cabeceras de confirmación por sí solas). Exige confirmación explícita (cabecera X-Confirmation-Id; si se envía confirm en query debe ser true) y verificación optimista de versión (expectedVersion >= 1). Marca el material como REVOKED para denegar inmediatamente listado, ficha, contenido, consultas y operaciones; las repeticiones autorizadas son idempotentes y nunca restauran el acceso. Tras persistir la transición efectiva a REVOKED publica el evento lógico AsyncAPI 3.0.0 syncnotes.material.retirado.v1 (sin contenido privado ni bloqueo si no hay transporte configurado). No elimina físicamente registros internos ni archivos originales externos; expone la política de purga como no ejecutada / pendiente de política de custodia.',
  })
  @ApiParam({
    name: 'materialId',
    format: 'uuid',
    description: 'Identificador UUID del material de estudio a retirar.',
  })
  @ApiQuery({
    name: 'expectedVersion',
    required: true,
    type: Number,
    description:
      'Versión esperada del material para control de concurrencia optimista (entero positivo >= 1).',
  })
  @ApiQuery({
    name: 'confirm',
    required: false,
    type: Boolean,
    description:
      'Opcional. Bandera explícita de confirmación; si se proporciona debe ser true (false es rechazado con HTTP 422).',
  })
  @ApiQuery({
    name: 'ownerId',
    required: false,
    description:
      'UUID o identificador externo del propietario cuando no se envía en la cabecera x-owner-id.',
  })
  @ApiHeader({
    name: 'x-owner-id',
    required: false,
    description:
      'UUID o identificador externo del propietario solicitante (alternativa a ownerId en query). Un scope de cliente o X-Confirmation-Id por sí solos no conceden acceso.',
  })
  @ApiHeader({
    name: 'x-confirmation-id',
    required: true,
    description:
      'Referencia explícita de confirmación de retirada (1 a 128 caracteres imprimibles). Obligatoria; su sola presencia no sustituye la autorización del propietario.',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description:
      'Opcional. Clave de idempotencia (1 a 128 caracteres). Reutilizar la misma clave para una petición distinta (otro material, actor o expectedVersion) u otra operación devuelve HTTP 409 IDEMPOTENCY_KEY_CONFLICT.',
  })
  @ApiHeader({
    name: 'x-syncnotes-scope',
    required: false,
    description:
      'Opcional. Scopes declarados por el cliente; retenidos solo como contexto y nunca suficientes para autorizar ni conceder permisos administrativos.',
  })
  @ApiHeader({
    name: 'x-correlation-id',
    required: false,
    description:
      'Opcional. Identificador de correlación (alternativa: x-request-id) propagado al evento lógico de dominio syncnotes.material.retirado.v1 tras persistir la retirada.',
  })
  @ApiOkResponse({
    description:
      'Material retirado lógicamente (estado REVOKED) o confirmación idempotente de una retirada previa, con recursos afectados y política de purga explícita.',
    content: {
      'application/json': {
        schema: {
          $ref: getSchemaPath(RetireMaterialResponseDto),
        },
        examples: {
          retired: {
            summary: 'Primera retirada lógica efectiva (ACTIVE -> REVOKED)',
            value: {
              materialId: '00000000-0000-4000-8000-000000000001',
              ownerId: '00000000-0000-4000-8000-000000000101',
              ownerExternalId: 'student-example-01',
              status: 'REVOKED',
              state: 'revoked',
              previousStatus: 'ACTIVE',
              version: 2,
              alreadyRevoked: false,
              idempotentReplay: false,
              confirmationId: 'confirm-retire-001',
              idempotencyKey: 'idem-retire-001',
              retiredAt: '2026-12-14T14:30:00.000Z',
              affectedResources: {
                versionsBlocked: 2,
                contentBlocksBlocked: 12,
                viewerPermissionsBlocked: 1,
                operationsBlocked: 2,
                externalSourceDocumentIds: ['document-001'],
                derivedProductsNote:
                  'Derived study products (guides/transcriptions) are not enabled in this phase; any future derived product referencing this material must remain blocked while status is REVOKED.',
              },
              purgePolicy: {
                mode: 'logical_retirement_only',
                status: 'not_performed_pending_custody_policy',
                physicalPurgePerformed: false,
                externalOriginalsDeleted: false,
                retentionUntil: null,
                summary:
                  'Logical retirement applied immediately (status REVOKED). Physical purge of internal records and external originals is not performed by this endpoint and remains pending platform custody and retention policy.',
              },
            },
          },
          idempotentReplay: {
            summary:
              'Reintento autorizado idempotente sobre material ya REVOKED (sin restaurar acceso)',
            value: {
              materialId: '00000000-0000-4000-8000-000000000001',
              ownerId: '00000000-0000-4000-8000-000000000101',
              ownerExternalId: 'student-example-01',
              status: 'REVOKED',
              state: 'revoked',
              previousStatus: 'REVOKED',
              version: 2,
              alreadyRevoked: true,
              idempotentReplay: true,
              confirmationId: 'confirm-retire-001',
              idempotencyKey: 'idem-retire-001',
              retiredAt: '2026-12-14T14:30:00.000Z',
              affectedResources: {
                versionsBlocked: 2,
                contentBlocksBlocked: 12,
                viewerPermissionsBlocked: 1,
                operationsBlocked: 2,
                externalSourceDocumentIds: ['document-001'],
                derivedProductsNote:
                  'Derived study products (guides/transcriptions) are not enabled in this phase; any future derived product referencing this material must remain blocked while status is REVOKED.',
              },
              purgePolicy: {
                mode: 'logical_retirement_only',
                status: 'not_performed_pending_custody_policy',
                physicalPurgePerformed: false,
                externalOriginalsDeleted: false,
                retentionUntil: null,
                summary:
                  'Logical retirement applied immediately (status REVOKED). Physical purge of internal records and external originals is not performed by this endpoint and remains pending platform custody and retention policy.',
              },
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description:
      'Identidad del solicitante ausente o inválida; X-Confirmation-Id o scopes por sí solos no autentican ni autorizan la retirada',
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description:
      'Acceso denegado: solo el propietario del material puede retirarlo (usuarios cruzados, VIEWER o scopes administrativos no verificados son rechazados)',
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: 'Material no encontrado',
  })
  @ApiConflictResponse({
    type: SyncnotesErrorDto,
    description:
      'Conflicto de concurrencia (VERSION_CONFLICT por discrepancia con expectedVersion) o conflicto de reutilización de Idempotency-Key (IDEMPOTENCY_KEY_CONFLICT)',
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesProblemDetailsDto,
    description:
      'Confirmación explícita ausente o inválida (CONFIRMATION_REQUIRED / INVALID_CONFIRMATION_ID), expectedVersion ausente o inválido (EXPECTED_VERSION_REQUIRED / INVALID_EXPECTED_VERSION) o Idempotency-Key inválido',
  })
  @ApiServiceUnavailableResponse({
    type: SyncnotesProblemDetailsDto,
    description:
      'Dependencia de persistencia temporalmente no disponible (DEPENDENCY_UNAVAILABLE)',
  })
  async retireMaterial(
    @Param('materialId') materialId: string,
    @Query() query: RetireMaterialQueryDto,
    @Headers('x-owner-id') ownerIdHeader?: string,
    @Headers('x-confirmation-id') confirmationIdHeader?: string | string[],
    @Headers('idempotency-key') idempotencyKeyHeader?: string | string[],
    @Headers('x-syncnotes-scope') syncnotesScopeHeader?: string,
    @Headers('x-scopes') scopesHeader?: string,
    @Headers('x-correlation-id') correlationIdHeader?: string | string[],
    @Headers('x-request-id') requestIdHeader?: string | string[],
  ): Promise<RetireMaterialResponseDto> {
    const rawOwnerId = (
      query as unknown as Record<string, unknown> | undefined
    )?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: 'MATERIAL_NOT_AUTHORIZED',
        message: 'Conflicting actor identifiers provided',
      });
    }

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    const correlationId = extractCorrelationIdFromHeaders({
      correlationId: correlationIdHeader,
      requestId: requestIdHeader,
    });

    return this.syncnotesService.retireMaterial(materialId, query, {
      requester: {
        queryActorId: typeof rawOwnerId === 'string' ? rawOwnerId : undefined,
        headerActorId: ownerIdHeader,
        scopes: scopes.length > 0 ? scopes : undefined,
      },
      confirmationId: confirmationIdHeader,
      idempotencyKey: idempotencyKeyHeader,
      ...(correlationId !== undefined ? { correlationId } : {}),
    });
  }

  @Get('operations/:operationId')
  @ApiOperation({
    summary:
      'Consulta el estado persistido de una operación asíncrona de SyncNotes',
    description:
      'Permite recuperar el estado actual (queued, processing, succeeded o failed), resultRefs y expiresAt después de una desconexión o en una nueva petición. Requiere identidad local del solicitante (propietario o permiso explícito VIEWER sobre material ACTIVE); los scopes enviados por el cliente nunca conceden acceso por sí solos y un fallo nunca se reporta como succeeded.',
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
      'UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id (o cuando no existe un resolvedor de identidad inyectado).',
  })
  @ApiHeader({
    name: 'x-owner-id',
    required: false,
    description:
      'UUID o identificador externo del solicitante (alternativa a ownerId en query). Un scope de cliente por sí solo no concede acceso.',
  })
  @ApiHeader({
    name: 'x-syncnotes-scope',
    required: false,
    description:
      'Opcional. Scopes declarados por el cliente; se evalúan únicamente como contexto y nunca sustituyen la autorización por propietario o permiso explícito VIEWER.',
  })
  @ApiQuery({
    name: 'subjectId',
    required: false,
    description: 'Filtro exacto por materia (combinable con AND).',
  })
  @ApiQuery({
    name: 'periodId',
    required: false,
    description: 'Filtro exacto por período académico (combinable con AND).',
  })
  @ApiQuery({
    name: 'format',
    required: false,
    enum: SYNCNOTES_MATERIAL_FORMATS,
    description: 'Filtro por formato de fuente (pdf o xlsx, combinable con AND).',
  })
  @ApiQuery({
    name: 'sourceType',
    required: false,
    enum: SYNCNOTES_MATERIAL_SOURCE_TYPES,
    description: 'Filtro por tipo de origen (UPLOAD o EXTERNAL_REFERENCE).',
  })
  @ApiQuery({
    name: 'documentId',
    required: false,
    description: 'Filtro exacto por referencia documentId de la fuente.',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    description:
      'Búsqueda insensible a mayúsculas sobre el título del material autorizado.',
  })
  @ApiQuery({
    name: 'accessRole',
    required: false,
    enum: SYNCNOTES_MATERIAL_ACCESS_ROLES,
    description: 'Filtra dentro del conjunto autorizado por rol (owner o viewer).',
  })
  @ApiQuery({
    name: 'versionStatus',
    required: false,
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    description: 'Filtra por estado de versión (processing, ready o failed).',
  })
  @ApiQuery({
    name: 'sortBy',
    required: false,
    enum: SYNCNOTES_MATERIAL_SORT_FIELDS,
    description: 'Campo principal de ordenamiento estable (defecto createdAt).',
  })
  @ApiQuery({
    name: 'sortOrder',
    required: false,
    enum: SYNCNOTES_MATERIAL_SORT_ORDERS,
    description: 'Dirección de ordenamiento estable (asc o desc, defecto desc).',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Cantidad máxima de elementos por página (${MIN_LIST_MATERIALS_LIMIT} a ${MAX_LIST_MATERIALS_LIMIT}, defecto ${DEFAULT_LIST_MATERIALS_LIMIT}).`,
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    description:
      'Cursor opaco devuelto en nextCursor por una página anterior; vinculado al actor, filtros y orden.',
  })
  @ApiQuery({
    name: 'ownerId',
    required: false,
    description:
      'UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id.',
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
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description:
      'Identidad del solicitante ausente o inválida; conocer operationId o enviar scopes de cliente por sí solos no concede acceso',
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description:
      'Operación no autorizada para el solicitante (acceso cruzado entre usuarios, sin permiso explícito VIEWER o material en estado ARCHIVED/REVOKED)',
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: 'Operación no encontrada',
  })
  async getOperationStatus(
    @Param('operationId') operationId: string,
    @Query('ownerId') ownerIdQuery?: string,
    @Headers('x-owner-id') ownerIdHeader?: string,
    @Headers('x-syncnotes-scope') syncnotesScopeHeader?: string,
    @Headers('x-scopes') scopesHeader?: string,
  ): Promise<OperationStatusDto> {
    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.getOperationStatus(operationId, {
      queryActorId: ownerIdQuery,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }
}
