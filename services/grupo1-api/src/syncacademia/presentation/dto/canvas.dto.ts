import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  CanvasConnectionStatus,
  CanvasInputLimits,
  CanvasSwaggerText,
  CanvasValidationMessage,
} from '../../canvas.constants.js';

/** Request body DTO for connecting a student Canvas personal access token. */
export class ConnectCanvasRequestDto {
  @ApiProperty({
    minLength: CanvasInputLimits.MIN_TOKEN_LENGTH,
    maxLength: CanvasInputLimits.MAX_TOKEN_LENGTH,
    description: CanvasSwaggerText.TOKEN_DESCRIPTION,
  })
  @IsString({ message: CanvasValidationMessage.TOKEN_STRING })
  @IsNotEmpty({ message: CanvasValidationMessage.TOKEN_REQUIRED })
  @MaxLength(CanvasInputLimits.MAX_TOKEN_LENGTH, {
    message: CanvasValidationMessage.TOKEN_MAX_LENGTH,
  })
  token!: string;
}

/** Public Canvas connection status DTO (never contains token material). */
export class CanvasStatusDataDto {
  @ApiProperty({ enum: Object.values(CanvasConnectionStatus) })
  status!: CanvasConnectionStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  canvasUserId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  canvasUserName!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  lastSyncedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastSyncError!: string | null;
}

/** Public Canvas sync result DTO. */
export class CanvasSyncResultDataDto {
  @ApiProperty({ enum: Object.values(CanvasConnectionStatus) })
  status!: CanvasConnectionStatus;

  @ApiProperty()
  syncedCourses!: number;

  @ApiProperty()
  upsertedAssignments!: number;

  @ApiProperty()
  removedAssignments!: number;

  @ApiProperty({ format: 'date-time' })
  syncedAt!: string;
}
