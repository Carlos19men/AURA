import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  SYNCNOTES_CONTENT_BLOCK_TYPES,
  type SyncnotesContentBlockType,
} from './material-content.dto.js';

export const MIN_CONSULTATION_QUESTION_LENGTH = 1;
export const MAX_CONSULTATION_QUESTION_LENGTH = 2000;
export const DEFAULT_MAX_CONSULTATION_CITATIONS = 5;
export const MIN_CONSULTATION_CITATIONS = 1;
export const MAX_CONSULTATION_CITATIONS = 10;

export const SYNCNOTES_CONSULTATION_ANSWER_STATUSES = [
  'answered',
  'insufficient_evidence',
] as const;

export type SyncnotesConsultationAnswerStatus =
  (typeof SYNCNOTES_CONSULTATION_ANSWER_STATUSES)[number];

export class ConsultationRequestDto {
  @ApiProperty({
    minLength: MIN_CONSULTATION_QUESTION_LENGTH,
    maxLength: MAX_CONSULTATION_QUESTION_LENGTH,
    example: '¿Qué explica el teorema fundamental del cálculo?',
    description:
      'Pregunta académica a responder exclusivamente con evidencia autorizada (1 a 2000 caracteres).',
  })
  question!: string;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 128,
    example: 'subject-calculo-1',
    description:
      'Opcional. Restringe la consulta a materiales autorizados de una materia exacta.',
  })
  subjectId?: string;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 128,
    example: 'period-2026-1',
    description:
      'Opcional. Restringe la consulta a materiales autorizados de un período académico exacto.',
  })
  periodId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    example: '00000000-0000-4000-8000-000000000001',
    description:
      'Opcional. Restringe la consulta a un material autorizado específico (verificado mediante MaterialAccessService).',
  })
  materialId?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: MIN_CONSULTATION_CITATIONS,
    maximum: MAX_CONSULTATION_CITATIONS,
    default: DEFAULT_MAX_CONSULTATION_CITATIONS,
    example: DEFAULT_MAX_CONSULTATION_CITATIONS,
    description:
      'Opcional. Cantidad máxima de citas verificables a incluir en la respuesta (1 a 10, defecto 5).',
  })
  maxCitations?: number;

  @ApiPropertyOptional({
    description:
      'Opcional. UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id ni en query ownerId.',
  })
  ownerId?: string;
}

export class ConsultationAppliedFiltersDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'subject-calculo-1',
    description: 'Filtro de materia aplicado, o null si no se especificó.',
  })
  subjectId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'period-2026-1',
    description: 'Filtro de período aplicado, o null si no se especificó.',
  })
  periodId!: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    example: null,
    description: 'Filtro de material específico aplicado, o null si no se especificó.',
  })
  materialId!: string | null;
}

export class ConsultationCitationDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador UUID del material de estudio citado.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'Identificador UUID del fragmento citado (equivalente a blockId en el contrato de consultas).',
  })
  fragmentId!: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'Identificador UUID del ContentBlock persistido (alineado con MaterialContentBlockDto).',
  })
  blockId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identificador UUID de la versión del material citada.',
  })
  versionId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    example: 1,
    description: 'Número de versión del material al que pertenece el fragmento.',
  })
  versionNumber!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    example: 1,
    description:
      'Número de versión de origen de la cita (equivalente a versionNumber en el contrato OpenAPI).',
  })
  sourceVersion!: number;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID del propietario/autor registrado del material citado.',
  })
  ownerId!: string;

  @ApiProperty({
    example: 'student-example-01',
    description: 'Identificador externo del propietario del material citado.',
  })
  ownerExternalId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Estudiante Ejemplo',
    description: 'Nombre visible del propietario/autor del material si existe, o null.',
  })
  ownerDisplayName!: string | null;

  @ApiProperty({
    example: 'student-example-01',
    description:
      'Identificador de autoría atribuida de la cita (externalId del propietario del material).',
  })
  authorId!: string;

  @ApiProperty({
    example: 'Apuntes de Cálculo I',
    description: 'Título del material de estudio citado.',
  })
  title!: string;

  @ApiProperty({
    example: 'subject-calculo-1',
    description: 'Identificador de la materia del material citado.',
  })
  subjectId!: string;

  @ApiProperty({
    example: 'period-2026-1',
    description: 'Identificador del período académico del material citado.',
  })
  periodId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    example: 0,
    description: 'Orden secuencial determinístico del bloque dentro de la versión.',
  })
  ordinal!: number;

  @ApiProperty({
    enum: SYNCNOTES_CONTENT_BLOCK_TYPES,
    example: 'TEXT',
    description: 'Tipo estructurado persistido del bloque (TEXT, CODE, FORMULA o TABLE).',
  })
  blockType!: SyncnotesContentBlockType;

  @ApiProperty({
    example: 'paragraph',
    description:
      'Subtipo semántico del bloque preservado (p. ej. heading, paragraph, code, math, table).',
  })
  kind!: string;

  @ApiProperty({
    example: 'page:1#block:1',
    description:
      'Ubicación canónica legible derivada del sourceLocator (p. ej. page:1#block:1 o sheet:Evaluaciones!A3:D3).',
  })
  locator!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    example: {
      normalized: true,
      schemaVersion: 1,
      format: 'pdf',
      page: 1,
      blockIndexOnPage: 1,
      localizer: 'page:1#block:1',
      locator: 'page 1, block 1',
      documentId: 'document-001',
    },
    description:
      'Objeto JSONB sourceLocator preservado fielmente desde persistencia con la ubicación exacta.',
  })
  sourceLocator!: Record<string, unknown> | string | null;

  @ApiProperty({
    example:
      '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=1',
    description:
      'Enlace relativo protegido al contenido del material (requiere autorización vigente; nunca omite permisos).',
  })
  url!: string;

  @ApiProperty({
    example:
      '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=1',
    description:
      'Alias de url alineado con las convenciones de MaterialContentResponseDto y MaterialVersionSummaryDto.',
  })
  contentUrl!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Identificador UUID de la fuente principal del material si existe, o null.',
  })
  sourceId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'document-001',
    description: 'Referencia documentId preservada desde el bloque o fuente, o null.',
  })
  documentId!: string | null;

  @ApiProperty({
    example:
      'El teorema fundamental del cálculo relaciona derivación e integración.',
    description:
      'Fragmento extractivo literal tomado del bloque autorizado que respalda la respuesta.',
  })
  excerpt!: string;
}

export class ConsultationResponseDto {
  @ApiProperty({
    enum: SYNCNOTES_CONSULTATION_ANSWER_STATUSES,
    example: 'answered',
    description:
      'Estado de la consulta: answered cuando existe evidencia autorizada verificable (al menos una cita), o insufficient_evidence cuando no existe respaldo suficiente.',
  })
  answerStatus!: SyncnotesConsultationAnswerStatus;

  @ApiProperty({
    example:
      'Según "Apuntes de Cálculo I" (page:1#block:1): El teorema fundamental del cálculo relaciona derivación e integración.',
    description:
      'Respuesta extractiva determinística construida exclusivamente a partir de fragmentos autorizados, o declaración explícita de insuficiencia de evidencia.',
  })
  answer!: string;

  @ApiProperty({
    type: () => [ConsultationCitationDto],
    description:
      'Citas verificables que respaldan la respuesta (mínimo 1 cuando answerStatus es answered; vacío cuando es insufficient_evidence).',
  })
  citations!: ConsultationCitationDto[];

  @ApiProperty({
    type: [String],
    example: [],
    description:
      'Limitaciones explícitas de la consulta (mínimo 1 cuando answerStatus es insufficient_evidence).',
  })
  limitations!: string[];

  @ApiProperty({
    example: '¿Qué explica el teorema fundamental del cálculo?',
    description: 'Pregunta normalizada (sin espacios extremos) que fue evaluada.',
  })
  question!: string;

  @ApiProperty({
    type: () => ConsultationAppliedFiltersDto,
    description: 'Filtros explícitos aplicados sobre el conjunto autorizado del actor.',
  })
  appliedFilters!: ConsultationAppliedFiltersDto;
}
