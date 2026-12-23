import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const SYNCNOTES_MATERIAL_FORMATS = ['pdf', 'xlsx'] as const;
export type SyncnotesMaterialFormat =
  (typeof SYNCNOTES_MATERIAL_FORMATS)[number];

export const SYNCNOTES_MATERIAL_SOURCE_TYPES = [
  'UPLOAD',
  'EXTERNAL_REFERENCE',
] as const;
export type SyncnotesMaterialSourceType =
  (typeof SYNCNOTES_MATERIAL_SOURCE_TYPES)[number];

export const SYNCNOTES_MATERIAL_ACCESS_ROLES = ['owner', 'viewer'] as const;
export type SyncnotesMaterialAccessRoleFilter =
  (typeof SYNCNOTES_MATERIAL_ACCESS_ROLES)[number];

export const SYNCNOTES_MATERIAL_VERSION_STATUSES = [
  'processing',
  'ready',
  'failed',
] as const;
export type SyncnotesMaterialVersionStatus =
  (typeof SYNCNOTES_MATERIAL_VERSION_STATUSES)[number];

export const SYNCNOTES_MATERIAL_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'title',
] as const;
export type SyncnotesMaterialSortField =
  (typeof SYNCNOTES_MATERIAL_SORT_FIELDS)[number];

export const SYNCNOTES_MATERIAL_SORT_ORDERS = ['asc', 'desc'] as const;
export type SyncnotesMaterialSortOrder =
  (typeof SYNCNOTES_MATERIAL_SORT_ORDERS)[number];

export const DEFAULT_LIST_MATERIALS_LIMIT = 20;
export const MIN_LIST_MATERIALS_LIMIT = 1;
export const MAX_LIST_MATERIALS_LIMIT = 100;

export class ListMaterialsQueryDto {
  @ApiPropertyOptional({
    example: 'subject-calculo-1',
    minLength: 1,
    maxLength: 128,
    description:
      'Filtro exacto por identificador de materia (combinable con AND sobre el conjunto autorizado).',
  })
  subjectId?: string;

  @ApiPropertyOptional({
    example: 'period-2026-1',
    minLength: 1,
    maxLength: 128,
    description:
      'Filtro exacto por identificador de período académico (combinable con AND).',
  })
  periodId?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_FORMATS,
    example: 'pdf',
    description:
      'Filtro por formato de fuente registrado (pdf o xlsx, combinable con AND).',
  })
  format?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_SOURCE_TYPES,
    example: 'EXTERNAL_REFERENCE',
    description:
      'Filtro por tipo de origen de la fuente (UPLOAD o EXTERNAL_REFERENCE, combinable con AND).',
  })
  sourceType?: string;

  @ApiPropertyOptional({
    example: 'document-001',
    minLength: 1,
    maxLength: 128,
    description:
      'Filtro exacto por referencia documentId de la fuente (combinable con AND).',
  })
  documentId?: string;

  @ApiPropertyOptional({
    example: 'Cálculo',
    minLength: 1,
    maxLength: 200,
    description:
      'Búsqueda insensible a mayúsculas sobre el título del material autorizado (combinable con AND).',
  })
  search?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_ACCESS_ROLES,
    example: 'owner',
    description:
      'Restringe el conjunto autorizado a materiales propios (owner) o compartidos explícitamente como VIEWER (viewer).',
  })
  accessRole?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    example: 'ready',
    description:
      'Filtro por estado de versión del material (processing, ready o failed, combinable con AND).',
  })
  versionStatus?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_SORT_FIELDS,
    default: 'createdAt',
    example: 'createdAt',
    description:
      'Campo principal de ordenamiento estable (desempate determinístico por id).',
  })
  sortBy?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_SORT_ORDERS,
    default: 'desc',
    example: 'desc',
    description: 'Dirección de ordenamiento estable (asc o desc).',
  })
  sortOrder?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: MIN_LIST_MATERIALS_LIMIT,
    maximum: MAX_LIST_MATERIALS_LIMIT,
    default: DEFAULT_LIST_MATERIALS_LIMIT,
    example: DEFAULT_LIST_MATERIALS_LIMIT,
    description: 'Cantidad máxima de elementos por página (1 a 100, defecto 20).',
  })
  limit?: number | string;

  @ApiPropertyOptional({
    description:
      'Cursor opaco devuelto en nextCursor por una página anterior; vinculado al solicitante, filtros y orden.',
  })
  cursor?: string;

  @ApiPropertyOptional({
    description:
      'UUID o identificador externo del solicitante cuando no se envía en la cabecera x-owner-id (o cuando no existe un resolvedor de identidad inyectado).',
  })
  ownerId?: string;
}

export class MaterialSourceSummaryDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador de la fuente registrada.',
  })
  sourceId!: string;

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_SOURCE_TYPES,
    example: 'EXTERNAL_REFERENCE',
    description: 'Tipo de fuente registrada para el material.',
  })
  sourceType!: SyncnotesMaterialSourceType;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'document-001',
    description: 'Referencia autorizada del documento (documentId), o null.',
  })
  documentId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'pdf',
    description: 'Formato o etiqueta de la fuente (pdf o xlsx), o null.',
  })
  format!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'apuntes-calculo-1.pdf',
    description: 'Nombre del archivo declarado en los metadatos de la fuente, o null.',
  })
  fileName!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 245760,
    description: 'Tamaño del archivo en bytes si fue declarado, o null.',
  })
  fileSize!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'study',
    description: 'Finalidad declarada de la incorporación, o null.',
  })
  purpose!: string | null;
}

export class MaterialListItemDto {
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
      'Estado del material; el listado autorizado únicamente expone materiales ACTIVE.',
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
    type: Number,
    nullable: true,
    example: 1,
    description:
      'Número de la última versión registrada del material, o null si aún no existe versión.',
  })
  version!: number | null;

  @ApiProperty({
    type: String,
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    nullable: true,
    example: 'ready',
    description:
      'Estado de la última versión registrada (processing, ready o failed), o null si aún no existe versión.',
  })
  versionStatus!: SyncnotesMaterialVersionStatus | null;

  @ApiProperty({
    example: '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
    description: 'Ruta relativa del recurso de material.',
  })
  url!: string;

  @ApiProperty({
    type: () => MaterialSourceSummaryDto,
    nullable: true,
    description: 'Resumen de la fuente principal del material, o null.',
  })
  source!: MaterialSourceSummaryDto | null;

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

export class ListMaterialsResponseDto {
  @ApiProperty({
    type: () => [MaterialListItemDto],
    description: 'Página de fichas de materiales autorizados que cumplen los filtros.',
  })
  items!: MaterialListItemDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description:
      'Cursor opaco para recuperar la página siguiente, o null si no existen más resultados.',
  })
  nextCursor!: string | null;

  @ApiProperty({
    type: Boolean,
    example: false,
    description: 'Indica si existen más materiales autorizados después de esta página.',
  })
  hasMore!: boolean;
}
