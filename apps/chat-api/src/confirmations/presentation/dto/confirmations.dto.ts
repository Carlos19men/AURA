import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { ConfirmationStatus } from '../../../../generated/client/index.js';
import {
  CONFIRMATION_HEX_DIGEST_PATTERN,
  CONFIRMATION_IDEMPOTENCY_KEY_MAX_LENGTH,
  CONFIRMATION_OPERATION_MAX_LENGTH,
  CONFIRMATION_OPERATION_PATTERN,
  CONFIRMATION_PARAMETERS_VERSION_MAX_LENGTH,
  CONFIRMATION_PARAMETERS_VERSION_V1,
} from '../../confirmations.constants.js';

/** Request body submitted by the student UI to create a pending confirmation. */
export class RequestConfirmationDto {
  @ApiProperty({
    example: 'syncnotes_retirar_material',
    maxLength: CONFIRMATION_OPERATION_MAX_LENGTH,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(CONFIRMATION_OPERATION_MAX_LENGTH)
  @Matches(CONFIRMATION_OPERATION_PATTERN)
  operation!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: {
      materialId: '00000000-0000-4000-8000-000000000010',
      expectedVersion: 2,
    },
  })
  @IsObject()
  parameters!: Record<string, unknown>;

  @ApiPropertyOptional({
    example: CONFIRMATION_PARAMETERS_VERSION_V1,
    maxLength: CONFIRMATION_PARAMETERS_VERSION_MAX_LENGTH,
  })
  @IsOptional()
  @IsString()
  @MaxLength(CONFIRMATION_PARAMETERS_VERSION_MAX_LENGTH)
  parametersVersion?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  agentRunId?: string;
}

/** Public response DTO representing a student-owned confirmation record. */
export class ConfirmationResponseDto {
  @ApiProperty({ format: 'uuid' })
  confirmationId!: string;

  @ApiProperty({ example: 'syncnotes_retirar_material' })
  operation!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    description:
      'Exact action parameters the student is confirming; null for older records.',
    example: {
      materialId: '00000000-0000-4000-8000-000000000010',
      expectedVersion: 2,
    },
  })
  parameters!: Record<string, unknown> | null;

  @ApiProperty({ example: 'a'.repeat(64) })
  parametersHash!: string;

  @ApiProperty({ example: CONFIRMATION_PARAMETERS_VERSION_V1 })
  parametersVersion!: string;

  @ApiProperty({
    enum: Object.values(ConfirmationStatus),
    example: ConfirmationStatus.PENDING,
  })
  status!: ConfirmationStatus;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  resolvedAt!: string | null;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  consumedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

/** Request body accepted by the HMAC-signed internal verification endpoint. */
export class InternalVerifyConfirmationDto {
  @IsUUID()
  confirmationId!: string;

  @IsUUID()
  userId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(CONFIRMATION_OPERATION_MAX_LENGTH)
  @Matches(CONFIRMATION_OPERATION_PATTERN)
  operation!: string;

  @IsString()
  @Matches(CONFIRMATION_HEX_DIGEST_PATTERN)
  parametersHash!: string;

  @IsOptional()
  @IsString()
  @MaxLength(CONFIRMATION_PARAMETERS_VERSION_MAX_LENGTH)
  parametersVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(CONFIRMATION_IDEMPOTENCY_KEY_MAX_LENGTH)
  idempotencyKey?: string;
}

/** Error payload returned by confirmation endpoints. */
export class ConfirmationErrorResponseDto {
  @ApiProperty({ example: 'CONFIRMATION_OWNER_MISMATCH' })
  code!: string;

  @ApiProperty({ example: 'The confirmation does not belong to this user.' })
  message!: string;
}
