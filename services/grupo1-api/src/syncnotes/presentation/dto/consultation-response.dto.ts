import { ApiProperty } from '@nestjs/swagger';
import {
  SYNCNOTES_CONSULTATION_ANSWER_STATUSES,
  SYNCNOTES_CONTENT_BLOCK_TYPES,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
  type SyncnotesConsultationAnswerStatus,
  type SyncnotesContentBlockType,
} from '../../syncnotes.constants.js';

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

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Applied NRC filter, or null when omitted.',
  })
  nrc?: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Applied teacherName filter, or null when omitted.',
  })
  teacherName?: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    required: false,
    description: 'Applied termCut filter, or null when omitted.',
  })
  termCut?: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Applied topic filter, or null when omitted.',
  })
  topic?: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Applied createdFrom ISO date filter, or null when omitted.',
  })
  createdFrom?: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Applied createdTo ISO date filter, or null when omitted.',
  })
  createdTo?: string | null;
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
    type: String,
    nullable: true,
    example: SyncnotesSwaggerExample.OWNER_DISPLAY_NAME,
    description: 'Display name of the contributing owner, or null.',
  })
  contributorName!: string | null;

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
    type: String,
    nullable: true,
    required: false,
    description: 'Optional NRC (course offering code) of the cited material.',
  })
  nrc?: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Optional teacher name of the cited material.',
  })
  teacherName?: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    required: false,
    description: 'Optional term cut (1 to 4) of the cited material.',
  })
  termCut?: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description: 'Optional topic of the cited material.',
  })
  topic?: string | null;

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
