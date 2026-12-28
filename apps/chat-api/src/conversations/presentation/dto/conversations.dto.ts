import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { AgentRunStatus } from '../../../agent/agent.constants.js';
import {
  ChatMessageRole,
  CONVERSATION_TITLE_MAX_LENGTH,
  MESSAGE_CONTENT_MAX_LENGTH,
  MESSAGE_CONTENT_MIN_LENGTH,
} from '../../conversations.constants.js';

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

/** Request payload to append a user message to an existing owned conversation. */
export class SendMessageDto {
  @ApiProperty({
    description: 'Text content of the message sent by the authenticated user.',
    example: 'Hola AURA, necesito revisar mis horarios de esta semana.',
    minLength: MESSAGE_CONTENT_MIN_LENGTH,
    maxLength: MESSAGE_CONTENT_MAX_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MESSAGE_CONTENT_MAX_LENGTH)
  content!: string;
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
    description: 'Monotonic 1-based sequence number defining message order within the conversation.',
    example: 1,
    minimum: 1,
  })
  sequence!: number;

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
