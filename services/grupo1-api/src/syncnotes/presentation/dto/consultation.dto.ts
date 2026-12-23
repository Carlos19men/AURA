import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DEFAULT_MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_QUESTION_LENGTH,
  MIN_CONSULTATION_CITATIONS,
  MIN_CONSULTATION_QUESTION_LENGTH,
  SYNCNOTES_CONSULTATION_ANSWER_STATUSES,
  SYNCNOTES_CONTENT_BLOCK_TYPES,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
  type SyncnotesConsultationAnswerStatus,
  type SyncnotesContentBlockType,
} from '../../syncnotes.constants.js';

export {
  DEFAULT_MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_QUESTION_LENGTH,
  MIN_CONSULTATION_CITATIONS,
  MIN_CONSULTATION_QUESTION_LENGTH,
  SYNCNOTES_CONSULTATION_ANSWER_STATUSES,
  type SyncnotesConsultationAnswerStatus,
};

/** Request body for extractive consultations over authorized study notes. */
export class ConsultationRequestDto {
  @ApiProperty({
    minLength: MIN_CONSULTATION_QUESTION_LENGTH,
    maxLength: MAX_CONSULTATION_QUESTION_LENGTH,
    example: SyncnotesSwaggerExample.QUESTION_DTO,
    description:
      'Academic question to answer strictly from authorized evidence ' +
      '(1 to 2000 characters).',
  })
  question!: string;

  @ApiPropertyOptional({
    minLength: SyncnotesFieldBounds.MIN_ID_LENGTH,
    maxLength: SyncnotesFieldBounds.MAX_ID_LENGTH,
    example: SyncnotesSwaggerExample.SUBJECT_ID,
    description:
      'Optional. Restricts the consultation to authorized materials of an ' +
      'exact subject.',
  })
  subjectId?: string;

  @ApiPropertyOptional({
    minLength: SyncnotesFieldBounds.MIN_ID_LENGTH,
    maxLength: SyncnotesFieldBounds.MAX_ID_LENGTH,
    example: SyncnotesSwaggerExample.PERIOD_ID,
    description:
      'Optional. Restricts the consultation to authorized materials of an ' +
      'exact academic period.',
  })
  periodId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    example: SyncnotesSwaggerExample.MATERIAL_ID,
    description:
      'Optional. Restricts the consultation to a specific authorized material ' +
      'verified via MaterialAccessService.',
  })
  materialId?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: MIN_CONSULTATION_CITATIONS,
    maximum: MAX_CONSULTATION_CITATIONS,
    default: DEFAULT_MAX_CONSULTATION_CITATIONS,
    example: DEFAULT_MAX_CONSULTATION_CITATIONS,
    description:
      'Optional. Maximum number of verifiable citations to return ' +
      '(1 to 10, default 5).',
  })
  maxCitations?: number;

  @ApiPropertyOptional({
    description:
      'Optional. UUID or external identifier of the requester when omitted ' +
      'from x-owner-id header and ownerId query parameter.',
  })
  ownerId?: string;
}

/** Explicit filter set applied to the requester's authorized material scope. */
export class ConsultationAppliedFiltersDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.SUBJECT_ID,
    description: 'Applied subject filter, or null when omitted.',
  })
  subjectId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.PERIOD_ID,
    description: 'Applied academic period filter, or null when omitted.',
  })
  periodId!: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    example: null,
    description: 'Applied specific material filter, or null when omitted.',
  })
  materialId!: string | null;
}

/** Verifiable citation pointing to a persisted authorized content block. */
export class ConsultationCitationDto {
  @ApiProperty({
    format: 'uuid',
    description: 'UUID identifier of the cited study material.',
  })
  materialId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID identifier of the cited fragment (equivalent to blockId).',
  })
  fragmentId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID identifier of the persisted ContentBlock.',
  })
  blockId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID identifier of the cited material version.',
  })
  versionId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description: 'Version number of the material containing the fragment.',
  })
  versionNumber!: number;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    example: SyncnotesFieldBounds.MIN_VERSION_NUMBER,
    description: 'Source version number of the citation.',
  })
  sourceVersion!: number;

  @ApiProperty({
    format: 'uuid',
    description: 'UUID of the registered owner/author of the cited material.',
  })
  ownerId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
    description: 'External identifier of the cited material owner.',
  })
  ownerExternalId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.OWNER_DISPLAY_NAME,
    description: 'Display name of the owner/author if present, or null.',
  })
  ownerDisplayName!: string | null;

  @ApiProperty({
    example: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
    description: 'Attributed author identifier (owner externalId).',
  })
  authorId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.TITLE_PDF,
    description: 'Title of the cited study material.',
  })
  title!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.SUBJECT_ID,
    description: 'Subject identifier of the cited material.',
  })
  subjectId!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.PERIOD_ID,
    description: 'Academic period identifier of the cited material.',
  })
  periodId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesFieldBounds.MIN_ORDINAL,
    example: SyncnotesFieldBounds.MIN_ORDINAL,
    description: 'Deterministic sequential order of the block in the version.',
  })
  ordinal!: number;

  @ApiProperty({
    enum: SYNCNOTES_CONTENT_BLOCK_TYPES,
    example: SYNCNOTES_CONTENT_BLOCK_TYPES[0],
    description: 'Structured persisted block type (TEXT, CODE, FORMULA, TABLE).',
  })
  blockType!: SyncnotesContentBlockType;

  @ApiProperty({
    example: SyncnotesSwaggerExample.KIND_PARAGRAPH,
    description: 'Preserved semantic block subtype.',
  })
  kind!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.LOCATOR_PDF,
    description: 'Canonical readable locator derived from sourceLocator.',
  })
  locator!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    example: {
      normalized: true,
      schemaVersion: 1,
      format: SyncnotesSwaggerExample.FORMAT_PDF,
      page: 1,
      blockIndexOnPage: 1,
      localizer: SyncnotesSwaggerExample.LOCATOR_PDF,
      locator: SyncnotesSwaggerExample.LOCATOR_READABLE,
      documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
    },
    description: 'Persisted JSONB sourceLocator with exact location metadata.',
  })
  sourceLocator!: Record<string, unknown> | string | null;

  @ApiProperty({
    example: SyncnotesSwaggerExample.CONTENT_URL_V1,
    description:
      'Protected relative link to the material content (never bypasses access).',
  })
  url!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.CONTENT_URL_V1,
    description: 'Alias of url aligned with content response conventions.',
  })
  contentUrl!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'UUID identifier of the primary material source, or null.',
  })
  sourceId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.DOCUMENT_ID,
    description: 'documentId reference preserved from block or source, or null.',
  })
  documentId!: string | null;

  @ApiProperty({
    example: SyncnotesSwaggerExample.EXCERPT_SAMPLE,
    description: 'Literal extractive excerpt from the authorized block.',
  })
  excerpt!: string;
}

/** Response payload for extractive consultations over authorized notes. */
export class ConsultationResponseDto {
  @ApiProperty({
    enum: SYNCNOTES_CONSULTATION_ANSWER_STATUSES,
    example: SYNCNOTES_CONSULTATION_ANSWER_STATUSES[0],
    description:
      'Consultation status: answered with citations, or insufficient_evidence.',
  })
  answerStatus!: SyncnotesConsultationAnswerStatus;

  @ApiProperty({
    example: SyncnotesSwaggerExample.ANSWER_SAMPLE,
    description:
      'Deterministic extractive answer built strictly from authorized ' +
      'fragments, or explicit insufficient evidence statement.',
  })
  answer!: string;

  @ApiProperty({
    type: () => [ConsultationCitationDto],
    description:
      'Verifiable citations supporting the answer (empty when ' +
      'insufficient_evidence).',
  })
  citations!: ConsultationCitationDto[];

  @ApiProperty({
    type: [String],
    example: [],
    description:
      'Explicit consultation limitations (at least 1 when ' +
      'insufficient_evidence).',
  })
  limitations!: string[];

  @ApiProperty({
    example: SyncnotesSwaggerExample.QUESTION_DTO,
    description: 'Normalized question that was evaluated.',
  })
  question!: string;

  @ApiProperty({
    type: () => ConsultationAppliedFiltersDto,
    description: 'Explicit filters applied to the authorized material scope.',
  })
  appliedFilters!: ConsultationAppliedFiltersDto;
}
