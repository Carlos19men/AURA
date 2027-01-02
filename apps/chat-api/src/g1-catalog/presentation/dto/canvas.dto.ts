import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  CANVAS_CONNECTION_STATUSES,
  CANVAS_TOKEN_MAX_LENGTH,
  CANVAS_TOKEN_MIN_LENGTH,
} from '../../g1-catalog.constants.js';

/** Request body DTO for connecting a student Canvas personal access token. */
export class ConnectCanvasDto {
  @ApiProperty({
    minLength: CANVAS_TOKEN_MIN_LENGTH,
    maxLength: CANVAS_TOKEN_MAX_LENGTH,
    description: 'Canvas personal access token (never logged or returned).',
  })
  @IsString({ message: 'token must be a string.' })
  @IsNotEmpty({ message: 'token must not be empty.' })
  @MaxLength(CANVAS_TOKEN_MAX_LENGTH, {
    message: `token must not exceed ${CANVAS_TOKEN_MAX_LENGTH} characters.`,
  })
  token!: string;
}

/** Public Canvas connection status payload (never contains token material). */
export class CanvasStatusDataDto {
  @ApiProperty({ enum: [...CANVAS_CONNECTION_STATUSES] })
  status!: (typeof CANVAS_CONNECTION_STATUSES)[number];

  @ApiPropertyOptional({ type: String, nullable: true })
  canvasUserId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  canvasUserName!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  lastSyncedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastSyncError!: string | null;
}

/** Envelope returned by Canvas status, connect, and disconnect routes. */
export class CanvasStatusResponseDto {
  @ApiProperty({ type: CanvasStatusDataDto })
  data!: CanvasStatusDataDto;

  @ApiProperty({ type: Object })
  meta!: Record<string, unknown>;
}

/** Public Canvas sync result payload. */
export class CanvasSyncResultDataDto {
  @ApiProperty({ enum: [...CANVAS_CONNECTION_STATUSES] })
  status!: (typeof CANVAS_CONNECTION_STATUSES)[number];

  @ApiProperty()
  syncedCourses!: number;

  @ApiProperty()
  upsertedAssignments!: number;

  @ApiProperty()
  removedAssignments!: number;

  @ApiProperty({ format: 'date-time' })
  syncedAt!: string;
}

/** Envelope returned by the Canvas sync route. */
export class CanvasSyncResponseDto {
  @ApiProperty({ type: CanvasSyncResultDataDto })
  data!: CanvasSyncResultDataDto;

  @ApiProperty({ type: Object })
  meta!: Record<string, unknown>;
}
