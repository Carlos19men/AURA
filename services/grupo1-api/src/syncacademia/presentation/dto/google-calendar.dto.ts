import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import {
  GoogleCalendarConnectionStatus,
  GoogleCalendarValidationMessage,
} from '../../google-calendar.constants.js';

/** Request body DTO to exchange an OAuth authorization code. */
export class ConnectGoogleCalendarRequestDto {
  @ApiProperty({ description: 'OAuth authorization code from Google.' })
  @IsString({ message: GoogleCalendarValidationMessage.CODE_STRING })
  @IsNotEmpty({ message: GoogleCalendarValidationMessage.CODE_REQUIRED })
  code!: string;

  @ApiProperty({ description: 'Redirect URI used during consent.' })
  @IsString({ message: GoogleCalendarValidationMessage.REDIRECT_URI_STRING })
  @IsNotEmpty({
    message: GoogleCalendarValidationMessage.REDIRECT_URI_REQUIRED,
  })
  redirectUri!: string;

  @ApiProperty({ description: 'Single-use OAuth state bound to the session.' })
  @IsString({ message: GoogleCalendarValidationMessage.STATE_STRING })
  @IsNotEmpty({ message: GoogleCalendarValidationMessage.STATE_REQUIRED })
  state!: string;
}

/** Response DTO containing the Google OAuth consent URL and state. */
export class GoogleCalendarAuthUrlDataDto {
  @ApiProperty()
  authorizationUrl!: string;

  @ApiProperty()
  state!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

/** Public Google Calendar connection status DTO (never exposes tokens). */
export class GoogleCalendarStatusDataDto {
  @ApiProperty({ enum: Object.values(GoogleCalendarConnectionStatus) })
  status!: GoogleCalendarConnectionStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  calendarId!: string | null;

  @ApiProperty()
  needsReconnection!: boolean;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  lastSyncedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastSyncError!: string | null;
}

/** Public Google Calendar sync result DTO. */
export class GoogleCalendarSyncResultDataDto {
  @ApiProperty({ enum: Object.values(GoogleCalendarConnectionStatus) })
  status!: GoogleCalendarConnectionStatus;

  @ApiProperty()
  calendarId!: string;

  @ApiProperty()
  upsertedEvents!: number;

  @ApiProperty()
  deletedEvents!: number;

  @ApiProperty()
  recreatedCalendar!: boolean;

  @ApiProperty({ format: 'date-time' })
  syncedAt!: string;
}
