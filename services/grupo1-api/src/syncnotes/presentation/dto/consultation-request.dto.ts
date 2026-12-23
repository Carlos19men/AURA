import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DEFAULT_MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_QUESTION_LENGTH,
  MIN_CONSULTATION_CITATIONS,
  MIN_CONSULTATION_QUESTION_LENGTH,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
} from '../../syncnotes.constants.js';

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
