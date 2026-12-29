import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  MaterialSourceSummaryDto,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  type SyncnotesMaterialVersionStatus,
} from './list-materials.dto.js';

export const SYNCNOTES_CONTENT_BLOCK_TYPES = [
  'TEXT',
  'CODE',
  'FORMULA',
  'TABLE',
] as const;

export type SyncnotesContentBlockType =
  (typeof SYNCNOTES_CONTENT_BLOCK_TYPES)[number];

export class MaterialDetailQueryDto {
  @ApiPropertyOptional({
    description:
      'UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id (o cuando no existe un resolvedor de identidad inyectado).',
  })
  ownerId?: string;
}

export class MaterialContentQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Opcional. UUID de una versión específica perteneciente al material autorizado. No combinable con versionNumber.',
  })
  versionId?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    example: 1,
    description:
      'Opcional. Número entero positivo de una versión específica perteneciente al material autorizado. Si se omite junto con versionId, se sirve la última versión READY.',
  })
  versionNumber?: number | string;

  @ApiPropertyOptional({
    description:
      'UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id (o cuando no existe un resolvedor de identidad inyectado).',
  })
  ownerId?: string;
}

export class MaterialSourceDetailDto extends MaterialSourceSummaryDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'application/pdf',
    description: 'Tipo MIME declarado en los metadatos de la fuente, o null.',
  })
  mediaType!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '.pdf',
    description: 'Extensión declarada en los metadatos de la fuente, o null.',
  })
  extension!: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    example: { title: 'Apuntes de Cálculo I', pageCount: 12 },
    description:
      'Metadatos adicionales declarados al registrar la fuente, o null.',
  })
  declaredMetadata!: Record<string, unknown> | null;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:00:00.000Z',
    description: 'Fecha de registro de la fuente en formato ISO 8601.',
  })
  createdAt!: string;
}

export class MaterialVersionSummaryDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador UUID de la versión del material.',
  })
  versionId!: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'Identificador UUID del material propietario de esta versión (trazabilidad).',
  })
  materialId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    example: 1,
    description: 'Número secuencial de versión del material.',
  })
  versionNumber!: number;

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    example: 'ready',
    description: 'Estado persistido de la versión (processing, ready o failed).',
  })
  status!: SyncnotesMaterialVersionStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'sha256-example-checksum',
    description: 'Checksum determinístico de la versión si existe, o null.',
  })
  checksum!: string | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    example: 4,
    description: 'Cantidad de bloques de contenido persistidos en esta versión.',
  })
  blockCount!: number;

  @ApiProperty({
    example:
      '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content?versionNumber=1',
    description:
      'Ruta protegida relativa para consultar los bloques de esta versión.',
  })
  contentUrl!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:01:00.000Z',
    description: 'Fecha de creación de la versión en formato ISO 8601.',
  })
  createdAt!: string;
}

export class MaterialDetailResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador único del material de estudio.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID del propietario del material.',
  })
  ownerId!: string;

  @ApiProperty({
    example: 'student-example-01',
    description: 'Identificador externo del propietario del material.',
  })
  ownerExternalId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Estudiante Ejemplo',
    description: 'Nombre visible del propietario si existe, o null.',
  })
  ownerDisplayName!: string | null;

  @ApiProperty({
    example: 'subject-calculo-1',
    description: 'Identificador de la materia asociada al material.',
  })
  subjectId!: string;

  @ApiProperty({
    example: 'period-2026-1',
    description: 'Identificador del período académico asociado al material.',
  })
  periodId!: string;

  @ApiProperty({
    example: 'Apuntes de Cálculo I',
    description: 'Título del material de estudio.',
  })
  title!: string;

  @ApiProperty({
    enum: ['PRIVATE', 'SHARED'],
    example: 'PRIVATE',
    description: 'Visibilidad persistida del material (por defecto PRIVATE).',
  })
  visibility!: 'PRIVATE' | 'SHARED';

  @ApiProperty({
    enum: ['ACTIVE'],
    example: 'ACTIVE',
    description:
      'Estado del material; únicamente los materiales ACTIVE son consultables.',
  })
  status!: 'ACTIVE';

  @ApiProperty({
    enum: ['OWNER', 'VIEWER'],
    example: 'OWNER',
    description:
      'Rol efectivo de acceso del solicitante sobre este material (OWNER o permiso explícito VIEWER).',
  })
  accessRole!: 'OWNER' | 'VIEWER';

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description: 'Fecha límite de retención del material si existe, o null.',
  })
  retentionUntil!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 2,
    description:
      'Número de la versión vigente (última READY, o última registrada si ninguna está READY), o null.',
  })
  version!: number | null;

  @ApiProperty({
    type: String,
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    nullable: true,
    example: 'ready',
    description:
      'Estado de la versión vigente (processing, ready o failed), o null.',
  })
  versionStatus!: SyncnotesMaterialVersionStatus | null;

  @ApiProperty({
    type: () => MaterialVersionSummaryDto,
    nullable: true,
    description:
      'Resumen de la versión vigente del material (última READY o última registrada), o null si no existen versiones.',
  })
  currentVersion!: MaterialVersionSummaryDto | null;

  @ApiProperty({
    type: () => [MaterialVersionSummaryDto],
    description:
      'Todas las versiones registradas del material ordenadas de la más reciente a la más antigua.',
  })
  availableVersions!: MaterialVersionSummaryDto[];

  @ApiProperty({
    type: () => MaterialSourceDetailDto,
    nullable: true,
    description: 'Fuente principal registrada del material, o null.',
  })
  source!: MaterialSourceDetailDto | null;

  @ApiProperty({
    type: () => [MaterialSourceDetailDto],
    description: 'Lista completa de fuentes trazables asociadas al material.',
  })
  sources!: MaterialSourceDetailDto[];

  @ApiProperty({
    example: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
    description: 'Ruta relativa protegida de la ficha del material.',
  })
  url!: string;

  @ApiProperty({
    example:
      '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content',
    description: 'Ruta relativa protegida del contenido del material.',
  })
  contentUrl!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:00:00.000Z',
    description: 'Fecha de creación del material en formato ISO 8601.',
  })
  createdAt!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:05:00.000Z',
    description: 'Fecha de última actualización del material en formato ISO 8601.',
  })
  updatedAt!: string;
}

export class MaterialContentBlockDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Identificador único del bloque/fragmento de contenido persistido.',
  })
  blockId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identificador del material propietario (trazabilidad).',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Identificador de la versión propietaria (trazabilidad).',
  })
  versionId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    example: 1,
    description: 'Número de versión a la que pertenece el bloque (trazabilidad).',
  })
  versionNumber!: number;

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
      'Subtipo semántico del bloque preservado desde la extracción o normalización (p. ej. heading, paragraph, code, math, table, table_row, formula_cell).',
  })
  kind!: string;

  @ApiProperty({
    example: 'El teorema fundamental del cálculo relaciona derivación e integración.',
    description:
      'Texto íntegro del bloque conservando indentación en código y representación de fórmulas.',
  })
  text!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'es',
    description: 'Idioma o lenguaje de código asociado al bloque si aplica, o null.',
  })
  language!: string | null;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    minimum: 1,
    maximum: 6,
    example: null,
    description: 'Nivel de encabezado (1 a 6) cuando el bloque es un título, o null.',
  })
  level!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'page:1#block:1',
    description:
      'Localizador canónico legible derivado del sourceLocator (p. ej. page:1#block:1 o sheet:Notas!A2:C2).',
  })
  locator!: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    example: {
      normalized: true,
      schemaVersion: 1,
      format: 'pdf',
      page: 1,
      pageCount: 4,
      blockIndexOnPage: 1,
      localizer: 'page:1#block:1',
      locator: 'page 1, block 1',
      documentId: 'document-001',
    },
    description:
      'Objeto JSONB sourceLocator preservado fielmente desde persistencia con información de ubicación y procedencia.',
  })
  sourceLocator!: Record<string, unknown> | string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Identificador de la fuente principal asociada al material, o null.',
  })
  sourceId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'document-001',
    description:
      'Referencia documentId preservada desde el localizador o la fuente del material, o null.',
  })
  documentId!: string | null;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:01:00.000Z',
    description: 'Fecha de creación del bloque en formato ISO 8601.',
  })
  createdAt!: string;
}

export class MaterialContentResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador único del material de estudio.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID del propietario del material.',
  })
  ownerId!: string;

  @ApiProperty({
    example: 'student-example-01',
    description: 'Identificador externo del propietario del material.',
  })
  ownerExternalId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Estudiante Ejemplo',
    description: 'Nombre visible del propietario si existe, o null.',
  })
  ownerDisplayName!: string | null;

  @ApiProperty({
    example: 'subject-calculo-1',
    description: 'Identificador de la materia asociada al material.',
  })
  subjectId!: string;

  @ApiProperty({
    example: 'period-2026-1',
    description: 'Identificador del período académico asociado al material.',
  })
  periodId!: string;

  @ApiProperty({
    example: 'Apuntes de Cálculo I',
    description: 'Título del material de estudio.',
  })
  title!: string;

  @ApiProperty({
    enum: ['PRIVATE', 'SHARED'],
    example: 'PRIVATE',
    description: 'Visibilidad persistida del material (por defecto PRIVATE).',
  })
  visibility!: 'PRIVATE' | 'SHARED';

  @ApiProperty({
    enum: ['ACTIVE'],
    example: 'ACTIVE',
    description:
      'Estado del material; únicamente los materiales ACTIVE exponen contenido.',
  })
  status!: 'ACTIVE';

  @ApiProperty({
    enum: ['OWNER', 'VIEWER'],
    example: 'OWNER',
    description:
      'Rol efectivo de acceso del solicitante sobre este material (OWNER o permiso explícito VIEWER).',
  })
  accessRole!: 'OWNER' | 'VIEWER';

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description: 'Fecha límite de retención del material si existe, o null.',
  })
  retentionUntil!: string | null;

  @ApiProperty({
    example: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
    description: 'Ruta relativa protegida de la ficha del material.',
  })
  url!: string;

  @ApiProperty({
    example:
      '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content',
    description: 'Ruta relativa protegida del contenido del material.',
  })
  contentUrl!: string;

  @ApiProperty({
    type: () => MaterialVersionSummaryDto,
    description: 'Versión exacta cuyos bloques se devuelven en esta respuesta.',
  })
  version!: MaterialVersionSummaryDto;

  @ApiProperty({
    type: () => MaterialVersionSummaryDto,
    nullable: true,
    description:
      'Resumen de la versión vigente del material (última READY o última registrada), o null.',
  })
  currentVersion!: MaterialVersionSummaryDto | null;

  @ApiProperty({
    type: () => [MaterialVersionSummaryDto],
    description:
      'Todas las versiones registradas del material ordenadas de la más reciente a la más antigua.',
  })
  availableVersions!: MaterialVersionSummaryDto[];

  @ApiProperty({
    type: () => MaterialSourceDetailDto,
    nullable: true,
    description: 'Fuente principal trazable del material, o null.',
  })
  source!: MaterialSourceDetailDto | null;

  @ApiProperty({
    type: () => [MaterialSourceDetailDto],
    description: 'Lista completa de fuentes trazables asociadas al material.',
  })
  sources!: MaterialSourceDetailDto[];

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    example: 2,
    description: 'Número total de bloques incluidos en esta versión.',
  })
  blockCount!: number;

  @ApiProperty({
    type: () => [MaterialContentBlockDto],
    description:
      'Bloques ordenados por ordinal ascendente con localizadores y trazabilidad de material, versión y fuente.',
  })
  blocks!: MaterialContentBlockDto[];

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:00:00.000Z',
    description: 'Fecha de creación del material en formato ISO 8601.',
  })
  createdAt!: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-12T10:05:00.000Z',
    description: 'Fecha de última actualización del material en formato ISO 8601.',
  })
  updatedAt!: string;
}
