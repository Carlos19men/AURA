import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GOOGLE_CALENDAR_CONNECTION_STATUSES } from '../../g1-catalog.constants.js';

/** Public Google Calendar connection status payload (never contains OAuth tokens or codes). */
export class GoogleCalendarStatusDataDto {
  @ApiProperty({ enum: [...GOOGLE_CALENDAR_CONNECTION_STATUSES] })
  status!: (typeof GOOGLE_CALENDAR_CONNECTION_STATUSES)[number];

  @ApiPropertyOptional({ type: String, nullable: true })
  calendarId!: string | null;

  @ApiProperty()
  needsReconnection!: boolean;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  lastSyncedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastSyncError!: string | null;
}

/** Envelope returned by Google Calendar status and disconnect routes. */
export class GoogleCalendarStatusResponseDto {
  @ApiProperty({ type: GoogleCalendarStatusDataDto })
  data!: GoogleCalendarStatusDataDto;

  @ApiProperty({ type: Object })
  meta!: Record<string, unknown>;
}

/** Public Google Calendar sync result payload. */
export class GoogleCalendarSyncResultDataDto {
  @ApiProperty({ enum: [...GOOGLE_CALENDAR_CONNECTION_STATUSES] })
  status!: (typeof GOOGLE_CALENDAR_CONNECTION_STATUSES)[number];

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

/** Envelope returned by the Google Calendar sync route. */
export class GoogleCalendarSyncResponseDto {
  @ApiProperty({ type: GoogleCalendarSyncResultDataDto })
  data!: GoogleCalendarSyncResultDataDto;

  @ApiProperty({ type: Object })
  meta!: Record<string, unknown>;
}
