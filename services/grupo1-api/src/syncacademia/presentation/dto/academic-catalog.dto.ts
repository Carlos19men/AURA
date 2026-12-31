import { ApiProperty } from '@nestjs/swagger';
import { AcademicPeriodStatus } from '@prisma/client';
import { ResponseCompleteness } from '../../../common/constants/http.constants.js';
import {
  SyncacademiaSwaggerExample,
  SyncacademiaSwaggerText,
} from '../../syncacademia.constants.js';

/** Academic period entry returned by GET /api/v1/syncacademia/catalogo. */
export class AcademicCatalogPeriodDto {
  @ApiProperty({
    description: SyncacademiaSwaggerText.CATALOG_PERIOD_ID_DESCRIPTION,
    example: 'period-2026-1',
  })
  periodId!: string;

  @ApiProperty({
    description: SyncacademiaSwaggerText.CATALOG_PERIOD_NAME_DESCRIPTION,
    example: '2026-1',
  })
  name!: string;

  @ApiProperty({
    enum: AcademicPeriodStatus,
    description: SyncacademiaSwaggerText.CATALOG_PERIOD_STATUS_DESCRIPTION,
    example: AcademicPeriodStatus.ACTIVE,
  })
  status!: AcademicPeriodStatus;
}

/** Subject entry returned by GET /api/v1/syncacademia/catalogo. */
export class AcademicCatalogSubjectDto {
  @ApiProperty({
    description: SyncacademiaSwaggerText.CATALOG_SUBJECT_ID_DESCRIPTION,
    example: 'subject-calculo-1',
  })
  subjectId!: string;

  @ApiProperty({
    description: SyncacademiaSwaggerText.CATALOG_SUBJECT_NAME_DESCRIPTION,
    example: 'Cálculo I',
  })
  name!: string;

  @ApiProperty({
    description: SyncacademiaSwaggerText.CATALOG_PERIOD_ID_DESCRIPTION,
    example: 'period-2026-1',
  })
  periodId!: string;
}

/** Data section of GET /api/v1/syncacademia/catalogo. */
export class AcademicCatalogDataDto {
  @ApiProperty({ type: [AcademicCatalogPeriodDto] })
  periods!: AcademicCatalogPeriodDto[];

  @ApiProperty({ type: [AcademicCatalogSubjectDto] })
  subjects!: AcademicCatalogSubjectDto[];
}

/** Response metadata block for GET /api/v1/syncacademia/catalogo. */
export class AcademicCatalogMetaDto {
  @ApiProperty({ example: SyncacademiaSwaggerExample.REQUEST_ID })
  requestId!: string;

  @ApiProperty({
    format: 'date-time',
    example: SyncacademiaSwaggerExample.GENERATED_AT,
  })
  generatedAt!: string;

  @ApiProperty({
    enum: ResponseCompleteness,
    example: ResponseCompleteness.COMPLETE,
  })
  completeness!: ResponseCompleteness;

  @ApiProperty({ type: [String], example: [] })
  warnings!: string[];

  @ApiProperty({ type: [String], example: [] })
  missingFields!: string[];
}

/** Complete `{ data, meta }` envelope for GET /api/v1/syncacademia/catalogo. */
export class AcademicCatalogEnvelopeDto {
  @ApiProperty({ type: AcademicCatalogDataDto })
  data!: AcademicCatalogDataDto;

  @ApiProperty({ type: AcademicCatalogMetaDto })
  meta!: AcademicCatalogMetaDto;
}
