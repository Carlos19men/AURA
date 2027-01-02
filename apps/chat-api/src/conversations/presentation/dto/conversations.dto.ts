import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { AgentRunStatus } from '../../../agent/agent.constants.js';
import { isSafeOpaqueIdentifier } from '../../../g1-catalog/domain/g1-validators.js';
import {
  G1ValidationBounds,
  SYNCNOTES_ALLOWED_PURPOSES,
} from '../../../g1-catalog/g1-catalog.constants.js';
import {
  ChatMessageRole,
  CONVERSATION_TITLE_MAX_LENGTH,
  MESSAGE_CONTENT_MAX_LENGTH,
  MESSAGE_CONTENT_MIN_LENGTH,
  NotesAnswerStatus,
  NotesImportStatus,
  SYNCNOTES_MAX_CITATIONS_MAX,
  SYNCNOTES_MAX_CITATIONS_MIN,
  SYNCNOTES_QUESTION_MAX_LENGTH,
  SYNCNOTES_QUESTION_MIN_LENGTH,
} from '../../conversations.constants.js';

@ValidatorConstraint({ name: 'isSafeOpaqueId', async: false })
class SafeOpaqueIdConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isSafeOpaqueIdentifier(value);
  }

  defaultMessage(): string {
    return '$property must be a safe opaque identifier (not a URL or path)';
  }
}

/** Request payload to create a new private conversation for the authenticated user. */
export class CreateConversationDto {
  @ApiPropertyOptional({
    description:
      'Optional title for the conversation. Blank or whitespace-only values are stored as null.',
    example: 'Consultas de Calculo II',
    maxLength: CONVERSATION_TITLE_MAX_LENGTH,
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') {
      return value;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  @IsOptional()
  @IsString()
  @MaxLength(CONVERSATION_TITLE_MAX_LENGTH)
  title?: string | null;
}

/** Request payload to rename an owned conversation. */
export class RenameConversationDto {
  @ApiProperty({
    description: 'New title for the conversation.',
    example: 'Repaso de serverless',
    minLength: 1,
    maxLength: CONVERSATION_TITLE_MAX_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(CONVERSATION_TITLE_MAX_LENGTH)
  title!: string;
}

/** Request payload to append a user message to an existing owned conversation. */
export class SendMessageDto {
  @ApiProperty({
    description: 'Text content of the message sent by the authenticated user.',
    example: 'Hola AURA, necesito revisar mis horarios de esta semana.',
    minLength: MESSAGE_CONTENT_MIN_LENGTH,
    maxLength: MESSAGE_CONTENT_MAX_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(MESSAGE_CONTENT_MAX_LENGTH)
  content!: string;
}

/** Request payload to consult private SyncNotes notes with verifiable citations. */
export class ConsultNotesDto {
  @ApiProperty({
    description: 'Academic question to evaluate strictly against authorized SyncNotes materials.',
    example: '¿Qué es computación serverless según mis apuntes?',
    minLength: SYNCNOTES_QUESTION_MIN_LENGTH,
    maxLength: SYNCNOTES_QUESTION_MAX_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(SYNCNOTES_QUESTION_MIN_LENGTH)
  @MaxLength(SYNCNOTES_QUESTION_MAX_LENGTH)
  question!: string;

  @ApiPropertyOptional({
    description: 'Optional safe opaque subject identifier to scope the consultation.',
    example: 'INF-101',
    minLength: G1ValidationBounds.MIN_ID_LENGTH,
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Validate(SafeOpaqueIdConstraint)
  subjectId?: string;

  @ApiPropertyOptional({
    description: 'Optional safe opaque academic period identifier to scope the consultation.',
    example: '2026-1',
    minLength: G1ValidationBounds.MIN_ID_LENGTH,
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Validate(SafeOpaqueIdConstraint)
  periodId?: string;

  @ApiPropertyOptional({
    description: 'Optional safe opaque material identifier to scope the consultation.',
    example: '33333333-3333-4333-8333-333333333331',
    minLength: G1ValidationBounds.MIN_ID_LENGTH,
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Validate(SafeOpaqueIdConstraint)
  materialId?: string;

  @ApiPropertyOptional({
    description: 'Optional maximum number of citations requested from SyncNotes (1 to 10).',
    type: 'integer',
    minimum: SYNCNOTES_MAX_CITATIONS_MIN,
    maximum: SYNCNOTES_MAX_CITATIONS_MAX,
    example: 3,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsInt()
  @Min(SYNCNOTES_MAX_CITATIONS_MIN)
  @Max(SYNCNOTES_MAX_CITATIONS_MAX)
  maxCitations?: number;

  @ApiPropertyOptional({
    description: 'Optional NRC filter.',
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(G1ValidationBounds.MAX_ID_LENGTH)
  nrc?: string;

  @ApiPropertyOptional({
    description: 'Optional teacher name filter (case-insensitive contains).',
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(G1ValidationBounds.MAX_ID_LENGTH)
  teacherName?: string;

  @ApiPropertyOptional({
    description: 'Optional term cut filter (1 to 4).',
    type: 'integer',
    minimum: 1,
    maximum: 4,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(4)
  termCut?: number;

  @ApiPropertyOptional({
    description: 'Optional topic filter (case-insensitive contains).',
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(G1ValidationBounds.MAX_ID_LENGTH)
  topic?: string;

  @ApiPropertyOptional({
    description: 'Optional inclusive lower bound ISO date on material createdAt.',
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  createdFrom?: string;

  @ApiPropertyOptional({
    description: 'Optional inclusive upper bound ISO date on material createdAt.',
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  createdTo?: string;
}

/** Request payload to register an asynchronous SyncNotes material import from a private uploaded document. */
export class CreateNotesImportDto {
  @ApiProperty({
    description: 'UUID of the private document previously uploaded by the authenticated user.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsUUID()
  documentId!: string;

  @ApiProperty({
    description: 'Safe opaque subject identifier associated with the imported study material.',
    example: 'INF-101',
    minLength: G1ValidationBounds.MIN_ID_LENGTH,
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Validate(SafeOpaqueIdConstraint)
  subjectId!: string;

  @ApiProperty({
    description: 'Safe opaque academic period identifier associated with the imported material.',
    example: '2026-1',
    minLength: G1ValidationBounds.MIN_ID_LENGTH,
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Validate(SafeOpaqueIdConstraint)
  periodId!: string;

  @ApiPropertyOptional({
    description:
      'Optional SyncNotes import purpose. When omitted, defaults to the uploaded document purpose if valid for SyncNotes, otherwise study.',
    enum: SYNCNOTES_ALLOWED_PURPOSES,
    example: 'study',
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsIn(SYNCNOTES_ALLOWED_PURPOSES)
  purpose?: string;

  @ApiPropertyOptional({
    description: 'Optional NRC (course offering code) associated with the material.',
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(G1ValidationBounds.MAX_ID_LENGTH)
  nrc?: string;

  @ApiPropertyOptional({
    description: 'Optional teacher name associated with the material.',
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(G1ValidationBounds.MAX_ID_LENGTH)
  teacherName?: string;

  @ApiPropertyOptional({
    description: 'Optional term cut (1 to 4) associated with the material.',
    type: 'integer',
    minimum: 1,
    maximum: 4,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(4)
  termCut?: number;

  @ApiPropertyOptional({
    description: 'Optional topic associated with the material.',
    maxLength: G1ValidationBounds.MAX_ID_LENGTH,
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(G1ValidationBounds.MAX_ID_LENGTH)
  topic?: string;
}

/** Sanitized public representation of a persisted SyncNotes asynchronous import reference. */
export class ImportReferenceDto {
  @ApiProperty({
    description: 'Unique identifier of the persisted import reference in chat-api.',
    format: 'uuid',
    example: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22',
  })
  importId!: string;

  @ApiProperty({
    description: 'UUID of the private document associated with this import.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  documentId!: string;

  @ApiProperty({
    description: 'Sanitized original filename of the imported document.',
    example: 'apuntes-nube.pdf',
  })
  documentName!: string;

  @ApiProperty({
    description: 'Asynchronous operation identifier returned by Grupo 1 SyncNotes.',
    example: 'op-syncnotes-001',
  })
  operationId!: string;

  @ApiProperty({
    description: 'Relative operation status polling path returned by Grupo 1 SyncNotes.',
    example: '/api/v1/syncnotes/operations/op-syncnotes-001',
  })
  statusUrl!: string;

  @ApiPropertyOptional({
    description: 'Identifier of the SyncNotes material when assigned by Grupo 1.',
    type: String,
    nullable: true,
    example: '33333333-3333-4333-8333-333333333331',
  })
  materialId!: string | null;

  @ApiProperty({
    description: 'Current normalized asynchronous import status.',
    enum: Object.values(NotesImportStatus),
    example: NotesImportStatus.QUEUED,
  })
  status!: NotesImportStatus;

  @ApiPropertyOptional({
    description: 'Machine-readable failure code reported by Grupo 1 when status is failed.',
    type: String,
    nullable: true,
    example: null,
  })
  errorCode!: string | null;

  @ApiPropertyOptional({
    description: 'Human-readable failure detail reported by Grupo 1 when status is failed.',
    type: String,
    nullable: true,
    example: null,
  })
  errorMessage!: string | null;

  @ApiPropertyOptional({
    description: 'ISO-8601 operation retention timestamp reported by Grupo 1, if available.',
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2027-01-04T16:00:00.000Z',
  })
  expiresAt!: Date | null;

  @ApiProperty({
    description: 'ISO-8601 timestamp when the import reference was persisted in chat-api.',
    type: String,
    format: 'date-time',
    example: '2026-12-28T16:00:00.000Z',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'ISO-8601 timestamp when the import reference was last updated in chat-api.',
    type: String,
    format: 'date-time',
    example: '2026-12-28T16:01:00.000Z',
  })
  updatedAt!: Date;
}

/** Sanitized verifiable citation persisted on an assistant message. */
export class MessageCitationDto {
  @ApiProperty({
    description: 'Identifier of the cited SyncNotes material.',
    example: '33333333-3333-4333-8333-333333333331',
  })
  materialId!: string;

  @ApiPropertyOptional({
    description: 'Identifier of the cited fragment.',
    example: '44444444-4444-4444-8444-444444444441',
  })
  fragmentId?: string;

  @ApiPropertyOptional({
    description: 'Identifier of the persisted content block.',
    example: '44444444-4444-4444-8444-444444444441',
  })
  blockId?: string;

  @ApiPropertyOptional({
    description: 'Identifier of the cited material version.',
    example: '55555555-5555-4555-8555-555555555551',
  })
  versionId?: string;

  @ApiPropertyOptional({
    description: 'Version number of the cited material.',
    type: 'integer',
    example: 1,
  })
  versionNumber?: number;

  @ApiProperty({
    description: 'Title of the cited study material.',
    example: 'Apuntes Nube - Unidad 2',
  })
  title!: string;

  @ApiPropertyOptional({
    description: 'Subject identifier of the cited material.',
    example: 'INF-101',
  })
  subjectId?: string;

  @ApiPropertyOptional({
    description: 'Academic period identifier of the cited material.',
    example: '2026-1',
  })
  periodId?: string;

  @ApiPropertyOptional({
    description: 'Readable locator within the material (e.g., page or sheet reference).',
    example: 'página 4',
  })
  locator?: string;

  @ApiPropertyOptional({
    description: 'Literal extractive excerpt from the authorized note fragment.',
    example: 'Serverless delega la gestión de servidores al proveedor cloud.',
  })
  excerpt?: string;

  @ApiPropertyOptional({
    description: 'External document identifier if available.',
    type: String,
    nullable: true,
    example: 'doc-apuntes-01',
  })
  documentId?: string | null;

  @ApiPropertyOptional({
    description: 'Protected relative reference path if available.',
    example: '/api/v1/syncnotes/materials/33333333-3333-4333-8333-333333333331/content?version=1',
  })
  url?: string;
}

/** Summary representation of a private conversation. */
export class ConversationSummaryDto {
  @ApiProperty({
    description: 'Unique identifier of the conversation.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  id!: string;

  @ApiProperty({
    description: 'Identifier of the authenticated user who owns the conversation.',
    format: 'uuid',
    example: '00000000-0000-4000-8000-000000000001',
  })
  ownerId!: string;

  @ApiPropertyOptional({
    description: 'Optional conversation title.',
    example: 'Consultas de Calculo II',
    nullable: true,
    type: String,
  })
  title!: string | null;

  @ApiProperty({
    description: 'ISO-8601 timestamp when the conversation was created.',
    type: String,
    format: 'date-time',
    example: '2026-12-26T22:00:00.000Z',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'ISO-8601 timestamp when the conversation was last updated.',
    type: String,
    format: 'date-time',
    example: '2026-12-26T22:05:00.000Z',
  })
  updatedAt!: Date;
}

/** Representation of a single persisted message ordered within a conversation. */
export class ConversationMessageDto {
  @ApiProperty({
    description: 'Unique identifier of the message.',
    format: 'uuid',
    example: '6c4598c4-ef7f-4a45-8c04-7bc49f359e0d',
  })
  id!: string;

  @ApiProperty({
    description: 'Identifier of the parent conversation.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  conversationId!: string;

  @ApiProperty({
    description: 'Role of the message author.',
    enum: Object.values(ChatMessageRole),
    example: ChatMessageRole.USER,
  })
  role!: ChatMessageRole;

  @ApiProperty({
    description: 'Persisted text content of the message.',
    example: 'Hola AURA, necesito revisar mis horarios de esta semana.',
  })
  content!: string;

  @ApiProperty({
    description:
      'Monotonic 1-based sequence number defining message order within the conversation.',
    example: 1,
    minimum: 1,
  })
  sequence!: number;

  @ApiPropertyOptional({
    description:
      'Consultation answer status when the message came from SyncNotes (answered or insufficient_evidence), or null for regular messages.',
    enum: Object.values(NotesAnswerStatus),
    nullable: true,
    type: String,
    example: null,
  })
  answerStatus?: string | null;

  @ApiPropertyOptional({
    description:
      'Sanitized verifiable citations attached to a SyncNotes consultation reply, or null for regular messages.',
    type: () => [MessageCitationDto],
    nullable: true,
    example: null,
  })
  citations?: MessageCitationDto[] | null;

  @ApiPropertyOptional({
    description:
      'Explicit consultation limitations returned by SyncNotes, or null for regular messages.',
    type: [String],
    nullable: true,
    example: null,
  })
  limitations?: string[] | null;

  @ApiProperty({
    description: 'ISO-8601 timestamp when the message was created.',
    type: String,
    format: 'date-time',
    example: '2026-12-26T22:05:00.000Z',
  })
  createdAt!: Date;
}

/** Detailed representation of a private conversation including its ordered messages. */
export class ConversationDetailDto extends ConversationSummaryDto {
  @ApiProperty({
    description: 'Messages belonging to the conversation ordered by sequence ascending.',
    type: () => [ConversationMessageDto],
  })
  messages!: ConversationMessageDto[];
}

/** Representation of a persisted agent execution run linked to a conversation. */
export class AgentRunDto {
  @ApiProperty({
    description: 'Unique identifier of the agent execution run.',
    format: 'uuid',
    example: '91a1c3f4-51a4-4f6a-8c3e-6b4e93db1a22',
  })
  id!: string;

  @ApiProperty({
    description: 'Identifier of the conversation associated with this run.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  conversationId!: string;

  @ApiProperty({
    description: 'Persisted lifecycle status of the agent run.',
    enum: Object.values(AgentRunStatus),
    example: AgentRunStatus.SUCCEEDED,
  })
  status!: AgentRunStatus;

  @ApiPropertyOptional({
    description: 'ISO-8601 timestamp when execution started.',
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-27T15:00:00.000Z',
  })
  startedAt!: Date | null;

  @ApiPropertyOptional({
    description: 'ISO-8601 timestamp when execution finished.',
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-27T15:00:01.200Z',
  })
  finishedAt!: Date | null;

  @ApiPropertyOptional({
    description: 'Sanitized machine-readable error code when status is FAILED.',
    type: String,
    nullable: true,
    example: null,
  })
  errorCode!: string | null;

  @ApiProperty({
    description: 'ISO-8601 timestamp when the run record was created.',
    type: String,
    format: 'date-time',
    example: '2026-12-27T15:00:00.000Z',
  })
  createdAt!: Date;
}

/** Response returned after persisting a user message and generating an assistant reply. */
export class SendMessageResponseDto {
  @ApiProperty({
    description: 'The persisted user message.',
    type: () => ConversationMessageDto,
  })
  userMessage!: ConversationMessageDto;

  @ApiProperty({
    description: 'The persisted assistant reply generated by the configured LLM provider.',
    type: () => ConversationMessageDto,
  })
  assistantMessage!: ConversationMessageDto;

  @ApiProperty({
    description: 'The persisted agent execution run record.',
    type: () => AgentRunDto,
  })
  agentRun!: AgentRunDto;
}

/** Response returned after consulting private SyncNotes notes and persisting the cited answer. */
export class ConsultNotesResponseDto {
  @ApiProperty({
    description: 'The persisted USER message containing the submitted question.',
    type: () => ConversationMessageDto,
  })
  userMessage!: ConversationMessageDto;

  @ApiProperty({
    description:
      'The persisted ASSISTANT message containing the SyncNotes answer, answerStatus, citations, and limitations.',
    type: () => ConversationMessageDto,
  })
  assistantMessage!: ConversationMessageDto;
}

/** Standardized error response payload returned by chat-api endpoints. */
export class ApiErrorResponseDto {
  @ApiProperty({
    description: 'Stable machine-readable error code.',
    example: 'CONVERSATION_NOT_FOUND',
  })
  code!: string;

  @ApiProperty({
    description: 'Human-readable error explanation.',
    example: 'Conversation was not found.',
  })
  message!: string;

  @ApiPropertyOptional({
    description: 'Optional structured error details such as validation messages.',
    type: 'object',
    additionalProperties: true,
    example: { errors: ['content should not be empty'] },
  })
  details?: Record<string, unknown>;
}
