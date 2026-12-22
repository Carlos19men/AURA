import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE =
  'logical_retirement_only' as const;

export const SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS =
  'not_performed_pending_custody_policy' as const;

export const SYNCNOTES_MATERIAL_STATUSES = [
  'ACTIVE',
  'ARCHIVED',
  'REVOKED',
] as const;

export type SyncnotesMaterialStatus =
  (typeof SYNCNOTES_MATERIAL_STATUSES)[number];

export class RetireMaterialQueryDto {
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    example: 1,
    description:
      'Versión esperada del material para control de concurrencia optimista (entero positivo >= 1). Si no coincide con la versión actual, se responde HTTP 409 VERSION_CONFLICT.',
  })
  expectedVersion!: number | string;

  @ApiPropertyOptional({
    type: Boolean,
    example: true,
    description:
      'Opcional. Bandera explícita de confirmación. Si se envía, debe ser true (enviar false rechaza la retirada con HTTP 422 CONFIRMATION_REQUIRED). La confirmación explícita sigue requiriendo la cabecera X-Confirmation-Id.',
  })
  confirm?: boolean | string;

  @ApiPropertyOptional({
    description:
      'UUID o identificador externo del propietario cuando no se envía en la cabecera x-owner-id (o cuando no existe un resolvedor de identidad inyectado).',
  })
  ownerId?: string;
}

export class MaterialPurgePolicyDto {
  @ApiProperty({
    enum: [SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE],
    example: SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
    description:
      'Modo efectivo aplicado por este endpoint: únicamente retirada lógica (sin borrado físico).',
  })
  mode!: typeof SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE;

  @ApiProperty({
    enum: [SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS],
    example: SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
    description:
      'Estado de la purga física: no ejecutada y pendiente de la política de custodia y retención de la plataforma.',
  })
  status!: typeof SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS;

  @ApiProperty({
    example: false,
    description:
      'Indica explícitamente que este endpoint no ejecuta purga física de registros internos.',
  })
  physicalPurgePerformed!: false;

  @ApiProperty({
    example: false,
    description:
      'Indica explícitamente que SyncNotes no borra ni promete borrar copias/originales externos bajo custodia de la plataforma o terceros.',
  })
  externalOriginalsDeleted!: false;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description:
      'Fecha retentionUntil registrada previamente en StudyMaterial si existía, o null. Su presencia o ausencia no constituye promesa de purga física por este endpoint.',
  })
  retentionUntil!: string | null;

  @ApiProperty({
    example:
      'Logical retirement applied immediately (status REVOKED). Physical purge of internal records and external originals is not performed by this endpoint and remains pending platform custody and retention policy.',
    description:
      'Declaración explícita y auditable de la política de purga aplicada.',
  })
  summary!: string;
}

export class MaterialRetirementAffectedResourcesDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    example: 2,
    description:
      'Cantidad de versiones persistidas del material bloqueadas para lectura tras la revocación.',
  })
  versionsBlocked!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    example: 12,
    description:
      'Cantidad de bloques ContentBlock bloqueados para consulta de contenido y citas.',
  })
  contentBlocksBlocked!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    example: 1,
    description:
      'Cantidad de permisos explícitos VIEWER vigentes cuyo acceso queda denegado inmediatamente por el estado REVOKED.',
  })
  viewerPermissionsBlocked!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    example: 2,
    description:
      'Cantidad de operaciones asociadas al material cuyo acceso queda bloqueado por estado REVOKED.',
  })
  operationsBlocked!: number;

  @ApiProperty({
    type: [String],
    example: ['document-001'],
    description:
      'Referencias documentId externas asociadas al material. Se conservan como trazabilidad; sus archivos originales externos no se eliminan físicamente.',
  })
  externalSourceDocumentIds!: string[];

  @ApiProperty({
    example:
      'Derived study products (guides/transcriptions) are not enabled in this phase; any future derived product referencing this material must remain blocked while status is REVOKED.',
    description:
      'Nota explícita sobre el efecto de la retirada en productos derivados dependientes.',
  })
  derivedProductsNote!: string;
}

export class RetireMaterialResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador UUID del material retirado lógicamente.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID del propietario autorizado del material.',
  })
  ownerId!: string;

  @ApiProperty({
    example: 'student-example-01',
    description: 'Identificador externo del propietario del material.',
  })
  ownerExternalId!: string;

  @ApiProperty({
    enum: ['REVOKED'],
    example: 'REVOKED',
    description:
      'Estado persistido del material en Prisma (REVOKED). Bloquea inmediatamente listado, ficha, contenido, consultas y operaciones.',
  })
  status!: 'REVOKED';

  @ApiProperty({
    enum: ['revoked'],
    example: 'revoked',
    description:
      'Estado lógico alineado con el contrato OpenAPI Withdrawn (revoked).',
  })
  state!: 'revoked';

  @ApiProperty({
    enum: SYNCNOTES_MATERIAL_STATUSES,
    example: 'ACTIVE',
    description:
      'Estado persistido previo al procesamiento de esta solicitud (ACTIVE, ARCHIVED o REVOKED en reintentos idempotentes).',
  })
  previousStatus!: SyncnotesMaterialStatus;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    example: 1,
    description:
      'Número de versión verificado contra expectedVersion al retirar el material.',
  })
  version!: number;

  @ApiProperty({
    example: false,
    description:
      'true cuando el material ya se encontraba en estado REVOKED antes de esta petición; false en la primera transición a REVOKED.',
  })
  alreadyRevoked!: boolean;

  @ApiProperty({
    example: false,
    description:
      'true cuando la petición constituye una repetición idempotente autorizada de una retirada ya efectiva (sin restaurar acceso ni mutar el estado REVOKED).',
  })
  idempotentReplay!: boolean;

  @ApiProperty({
    example: 'confirm-retire-001',
    description:
      'Referencia explícita de confirmación recibida en la cabecera X-Confirmation-Id.',
  })
  confirmationId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'idem-retire-001',
    description:
      'Clave Idempotency-Key recibida en la petición si fue enviada, o null.',
  })
  idempotencyKey!: string | null;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-14T14:30:00.000Z',
    description:
      'Marca temporal ISO 8601 efectiva del estado REVOKED (StudyMaterial.updatedAt), estable ante reintentos idempotentes.',
  })
  retiredAt!: string;

  @ApiProperty({
    type: MaterialRetirementAffectedResourcesDto,
    description:
      'Resumen de recursos internos bloqueados inmediatamente y referencias externas afectadas (sin borrado físico).',
  })
  affectedResources!: MaterialRetirementAffectedResourcesDto;

  @ApiProperty({
    type: MaterialPurgePolicyDto,
    description:
      'Política de purga declarada: retirada lógica únicamente; purga física no realizada y pendiente de política de custodia.',
  })
  purgePolicy!: MaterialPurgePolicyDto;
}
