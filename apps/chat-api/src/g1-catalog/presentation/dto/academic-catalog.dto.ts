import { ApiProperty } from '@nestjs/swagger';
import { SYNCACADEMIA_ALLOWED_COMPLETENESS } from '../../g1-catalog.constants.js';

/** Academic period entry returned by GET /g1/syncacademia/catalog. */
export class AcademicCatalogPeriodDto {
  @ApiProperty({ example: 'period-2026-1' })
  periodId!: string;

  @ApiProperty({ example: '2026-1' })
  name!: string;

  @ApiProperty({ example: 'ACTIVE' })
  status!: string;
}

/** Subject entry returned by GET /g1/syncacademia/catalog. */
export class AcademicCatalogSubjectDto {
  @ApiProperty({ example: 'subject-calculo-1' })
  subjectId!: string;

  @ApiProperty({ example: 'Cálculo I' })
  name!: string;

  @ApiProperty({ example: 'period-2026-1' })
  periodId!: string;
}

/** Data section of GET /g1/syncacademia/catalog. */
export class AcademicCatalogDataDto {
  @ApiProperty({ type: [AcademicCatalogPeriodDto] })
  periods!: AcademicCatalogPeriodDto[];

  @ApiProperty({ type: [AcademicCatalogSubjectDto] })
  subjects!: AcademicCatalogSubjectDto[];
}

/** Metadata block returned by SyncAcademia catalog endpoint. */
export class AcademicCatalogMetaDto {
  @ApiProperty({ example: 'req-cat-001' })
  requestId!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-30T16:00:00.000Z' })
  generatedAt!: string;

  @ApiProperty({
    enum: SYNCACADEMIA_ALLOWED_COMPLETENESS,
    example: 'complete',
  })
  completeness!: (typeof SYNCACADEMIA_ALLOWED_COMPLETENESS)[number];

  @ApiProperty({ type: [String], example: [] })
  warnings!: string[];

  @ApiProperty({ type: [String], example: [] })
  missingFields!: string[];
}

/** Standard `{ data, meta }` envelope returned by GET /g1/syncacademia/catalog. */
export class AcademicCatalogResponseDto {
  @ApiProperty({ type: AcademicCatalogDataDto })
  data!: AcademicCatalogDataDto;

  @ApiProperty({ type: AcademicCatalogMetaDto })
  meta!: AcademicCatalogMetaDto;
}
