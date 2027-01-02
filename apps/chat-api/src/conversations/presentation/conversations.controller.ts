import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiGatewayTimeoutResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ValidationError } from 'class-validator';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { LimitPerUser } from '../../common/rate-limit/limit-per-user.decorator.js';
import { UserRateLimits } from '../../common/rate-limit/rate-limit.constants.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { ConversationsUseCase } from '../application/conversations.use-case.js';
import {
  CONVERSATION_DETAIL_ROUTE,
  CONVERSATION_ERROR_MESSAGES,
  CONVERSATION_ID_PARAM,
  CONVERSATION_MESSAGES_ROUTE,
  CONVERSATION_RUNS_ROUTE,
  CONVERSATION_STOP_ROUTE,
  CONVERSATION_SYNCNOTES_CONSULTATIONS_ROUTE,
  CONVERSATION_SYNCNOTES_IMPORT_STATUS_ROUTE,
  CONVERSATION_SYNCNOTES_IMPORTS_ROUTE,
  CONVERSATIONS_ROUTE_PREFIX,
  CONVERSATIONS_SWAGGER_TAG,
  ConversationErrorBody,
  ConversationErrorCode,
  IMPORT_ID_PARAM,
} from '../conversations.constants.js';
import {
  AgentRunDto,
  ApiErrorResponseDto,
  ConsultNotesDto,
  ConsultNotesResponseDto,
  ConversationDetailDto,
  ConversationSummaryDto,
  CreateConversationDto,
  CreateNotesImportDto,
  ImportReferenceDto,
  RenameConversationDto,
  SendMessageDto,
  SendMessageResponseDto,
} from './dto/conversations.dto.js';
import { acceptsEventStream, MessageEventStream } from './message-event-stream.js';
import { UserMessageThrottlerGuard } from './user-message-throttler.guard.js';

function flattenValidationErrors(errors: ValidationError[]): string[] {
  const messages: string[] = [];

  for (const error of errors) {
    if (error.constraints) {
      messages.push(...Object.values(error.constraints));
    }

    if (error.children && error.children.length > 0) {
      messages.push(...flattenValidationErrors(error.children));
    }
  }

  return messages;
}

function createConversationsValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) => {
      const body: ConversationErrorBody = {
        code: ConversationErrorCode.CONVERSATION_VALIDATION_ERROR,
        message: CONVERSATION_ERROR_MESSAGES[ConversationErrorCode.CONVERSATION_VALIDATION_ERROR],
        details: {
          errors: flattenValidationErrors(errors),
        },
      };

      return new BadRequestException(body);
    },
  });
}

function createConversationIdPipe(): ParseUUIDPipe {
  return new ParseUUIDPipe({
    exceptionFactory: () => {
      const body: ConversationErrorBody = {
        code: ConversationErrorCode.CONVERSATION_INVALID_ID,
        message: CONVERSATION_ERROR_MESSAGES[ConversationErrorCode.CONVERSATION_INVALID_ID],
      };

      return new BadRequestException(body);
    },
  });
}

function createImportIdPipe(): ParseUUIDPipe {
  return new ParseUUIDPipe({
    exceptionFactory: () => {
      const body: ConversationErrorBody = {
        code: ConversationErrorCode.IMPORT_INVALID_ID,
        message: CONVERSATION_ERROR_MESSAGES[ConversationErrorCode.IMPORT_INVALID_ID],
      };

      return new BadRequestException(body);
    },
  });
}

/** HTTP controller exposing private, session-scoped conversation and message endpoints. */
@ApiTags(CONVERSATIONS_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@UsePipes(createConversationsValidationPipe())
@Controller(CONVERSATIONS_ROUTE_PREFIX)
export class ConversationsController {
  constructor(private readonly conversationsUseCase: ConversationsUseCase) {}

  /** Creates a new private conversation owned by the authenticated session user. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a private conversation',
    description:
      'Creates a new conversation owned by the authenticated session user. Client-supplied owner identifiers are rejected.',
  })
  @ApiBody({ type: CreateConversationDto })
  @ApiCreatedResponse({
    description: 'Conversation created successfully.',
    type: ConversationSummaryDto,
  })
  @ApiBadRequestResponse({
    description: 'Request body failed validation or included non-whitelisted properties.',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  async createConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateConversationDto,
  ): Promise<ConversationSummaryDto> {
    return this.conversationsUseCase.createConversation({
      ownerId: user.userId,
      title: body.title,
    });
  }

  /** Lists all private conversations owned by the authenticated session user. */
  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List private conversations',
    description:
      'Returns all conversations owned by the authenticated session user ordered by most recently updated.',
  })
  @ApiOkResponse({
    description: 'Conversations owned by the authenticated user.',
    type: ConversationSummaryDto,
    isArray: true,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  async listConversations(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ConversationSummaryDto[]> {
    return this.conversationsUseCase.listConversations(user.userId);
  }

  /** Retrieves a single owned conversation together with its messages in sequence order. */
  @Get(CONVERSATION_DETAIL_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get conversation detail and ordered messages',
    description:
      'Returns the conversation and all persisted messages ordered by sequence ascending. Returns 404 when the conversation does not exist or belongs to another user.',
  })
  @ApiParam({
    name: CONVERSATION_ID_PARAM,
    description: 'UUID of the conversation to retrieve.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  @ApiOkResponse({
    description: 'Conversation detail with ordered messages.',
    type: ConversationDetailDto,
  })
  @ApiBadRequestResponse({
    description: 'Conversation ID is not a valid UUID.',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Conversation was not found for the authenticated user.',
    type: ApiErrorResponseDto,
  })
  async getConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
  ): Promise<ConversationDetailDto> {
    return this.conversationsUseCase.getConversation(conversationId, user.userId);
  }

  /** Lists persisted agent execution runs for an owned conversation without re-executing the LLM. */
  @Get(CONVERSATION_RUNS_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List persisted agent execution runs for a private conversation',
    description:
      'Returns the persisted agent execution runs linked to an owned conversation in chronological order. Reading runs never re-executes the LLM provider.',
  })
  @ApiParam({
    name: CONVERSATION_ID_PARAM,
    description: 'UUID of the conversation whose runs to inspect.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  @ApiOkResponse({
    description: 'Persisted agent runs for the conversation.',
    type: AgentRunDto,
    isArray: true,
  })
  @ApiBadRequestResponse({
    description: 'Conversation ID is not a valid UUID.',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Conversation was not found for the authenticated user.',
    type: ApiErrorResponseDto,
  })
  async listConversationRuns(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
  ): Promise<AgentRunDto[]> {
    return this.conversationsUseCase.listConversationRuns(conversationId, user.userId);
  }

  /** Persists a new user message, executes the configured LLM adapter, and persists the assistant reply and run state. */
  @Post(CONVERSATION_MESSAGES_ROUTE)
  @UseGuards(UserMessageThrottlerGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Send a message to a private conversation and receive an assistant reply',
    description:
      'Persists the USER message in sequence order, executes the configured backend LLM adapter (Gemini) within context/time/step limits, persists the ASSISTANT reply, and records the AgentRun lifecycle state. With "Accept: text/event-stream" the same turn is reported live as thinking, tool, delta, and a final done or error event.',
  })
  @ApiProduces('application/json', 'text/event-stream')
  @ApiParam({
    name: CONVERSATION_ID_PARAM,
    description: 'UUID of the target conversation.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  @ApiBody({ type: SendMessageDto })
  @ApiCreatedResponse({
    description: 'User message, assistant reply, and succeeded agent run persisted successfully.',
    type: SendMessageResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Conversation ID is invalid or message payload failed validation.',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Conversation was not found for the authenticated user.',
    type: ApiErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description:
      'Message rate limit exceeded (MESSAGE_RATE_LIMIT_EXCEEDED: 20/min per user) or LLM provider quota exhausted (LLM_QUOTA_EXCEEDED).',
    type: ApiErrorResponseDto,
  })
  @ApiBadGatewayResponse({
    description: 'LLM provider failed, rejected credentials, or returned an empty response.',
    type: ApiErrorResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'LLM provider is not configured on the server (LLM_NOT_CONFIGURED).',
    type: ApiErrorResponseDto,
  })
  @ApiGatewayTimeoutResponse({
    description: 'LLM provider exceeded the configured timeout (LLM_TIMEOUT).',
    type: ApiErrorResponseDto,
  })
  async sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
    @Body() body: SendMessageDto,
    @Headers('accept') accept: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const input = { conversationId, user, content: body.content };
    if (!acceptsEventStream(accept)) {
      response.json(await this.conversationsUseCase.sendMessage(input));
      return;
    }

    const stream = new MessageEventStream(response);
    try {
      const result: SendMessageResponseDto = await this.conversationsUseCase.sendMessage({
        ...input,
        onProgress: (event) => stream.send(event),
      });
      stream.end({ type: 'done', result });
    } catch (error) {
      stream.fail(error);
    }
  }

  /** Stops the answer being written; what was already written is kept as the reply. */
  @Post(CONVERSATION_STOP_ROUTE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Stop the answer being written in an owned conversation' })
  @ApiNoContentResponse({ description: 'The answer was stopped, or none was being written.' })
  stopAnswer(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
  ): void {
    this.conversationsUseCase.stopAnswer(conversationId, user.userId);
  }

  /** Renames a conversation owned by the authenticated session user. */
  @Patch(CONVERSATION_DETAIL_ROUTE)
  @ApiOperation({ summary: 'Rename an owned conversation' })
  @ApiBody({ type: RenameConversationDto })
  @ApiOkResponse({ description: 'Conversation renamed.', type: ConversationSummaryDto })
  @ApiBadRequestResponse({ description: 'Invalid ID or title.', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({
    description: 'Conversation was not found for the authenticated user.',
    type: ApiErrorResponseDto,
  })
  async renameConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
    @Body() body: RenameConversationDto,
  ): Promise<ConversationSummaryDto> {
    return this.conversationsUseCase.renameConversation(conversationId, user.userId, body.title);
  }

  /** Deletes an owned conversation and its messages; the imported notes are kept. */
  @Delete(CONVERSATION_DETAIL_ROUTE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an owned conversation with its messages' })
  @ApiNoContentResponse({ description: 'Conversation deleted.' })
  @ApiBadRequestResponse({ description: 'Invalid ID.', type: ApiErrorResponseDto })
  @ApiNotFoundResponse({
    description: 'Conversation was not found for the authenticated user.',
    type: ApiErrorResponseDto,
  })
  async deleteConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
  ): Promise<void> {
    await this.conversationsUseCase.deleteConversation(conversationId, user.userId);
  }

  /** Consults authorized private SyncNotes notes via G1 catalog and persists the cited answer. */
  @Post(CONVERSATION_SYNCNOTES_CONSULTATIONS_ROUTE)
  @LimitPerUser(UserRateLimits.CONSULTATION)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Consult private SyncNotes notes with verifiable citations',
    description:
      'Verifies conversation ownership, invokes SyncNotes through the closed Grupo 1 catalog (syncnotes_consultar_apuntes) using delegated identity without calling Gemini, and persists USER and ASSISTANT messages with answerStatus, citations, and limitations only on success.',
  })
  @ApiParam({
    name: CONVERSATION_ID_PARAM,
    description: 'UUID of the target conversation.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  @ApiBody({ type: ConsultNotesDto })
  @ApiCreatedResponse({
    description:
      'Consultation succeeded (including answered and insufficient_evidence) and both messages were persisted.',
    type: ConsultNotesResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Conversation ID is invalid or consultation payload failed validation.',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Grupo 1 denied access to the requested notes or operation.',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description:
      'Conversation was not found for the authenticated user, or requested material was not found.',
    type: ApiErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'Grupo 1 rate limit exceeded.',
    type: ApiErrorResponseDto,
  })
  @ApiBadGatewayResponse({
    description: 'Grupo 1 returned an upstream error or invalid output payload.',
    type: ApiErrorResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'Grupo 1 service or delegated identity configuration is unavailable.',
    type: ApiErrorResponseDto,
  })
  @ApiGatewayTimeoutResponse({
    description: 'Grupo 1 service did not respond within the configured timeout.',
    type: ApiErrorResponseDto,
  })
  async consultNotes(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
    @Body() body: ConsultNotesDto,
  ): Promise<ConsultNotesResponseDto> {
    return this.conversationsUseCase.consultNotes({
      conversationId,
      user,
      question: body.question,
      subjectId: body.subjectId,
      periodId: body.periodId,
      materialId: body.materialId,
      maxCitations: body.maxCitations,
      nrc: body.nrc,
      teacherName: body.teacherName,
      termCut: body.termCut,
      topic: body.topic,
      createdFrom: body.createdFrom,
      createdTo: body.createdTo,
    });
  }

  /** Registers an asynchronous SyncNotes material import for an owned private document. */
  @Post(CONVERSATION_SYNCNOTES_IMPORTS_ROUTE)
  @LimitPerUser(UserRateLimits.IMPORT)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Register an asynchronous SyncNotes material import from a private document',
    description:
      'Verifies conversation and private document ownership, invokes SyncNotes through the closed Grupo 1 catalog (syncnotes_incorporar_material) with a server-generated Idempotency-Key, and persists an ImportReference only when Grupo 1 accepts the operation.',
  })
  @ApiParam({
    name: CONVERSATION_ID_PARAM,
    description: 'UUID of the target conversation.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  @ApiBody({ type: CreateNotesImportDto })
  @ApiCreatedResponse({
    description: 'Import operation accepted by Grupo 1 and persisted as an ImportReference.',
    type: ImportReferenceDto,
  })
  @ApiBadRequestResponse({
    description: 'Conversation ID is invalid or import payload failed validation.',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Grupo 1 denied access to the import operation.',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description:
      'Conversation or private document was not found, belongs to another user, or has expired.',
    type: ApiErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'Grupo 1 rate limit exceeded.',
    type: ApiErrorResponseDto,
  })
  @ApiBadGatewayResponse({
    description: 'Grupo 1 returned an upstream error or invalid output payload.',
    type: ApiErrorResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'Grupo 1 service or delegated identity configuration is unavailable.',
    type: ApiErrorResponseDto,
  })
  @ApiGatewayTimeoutResponse({
    description: 'Grupo 1 service did not respond within the configured timeout.',
    type: ApiErrorResponseDto,
  })
  async createNotesImport(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
    @Body() body: CreateNotesImportDto,
  ): Promise<ImportReferenceDto> {
    return this.conversationsUseCase.createNotesImport({
      conversationId,
      user,
      documentId: body.documentId,
      subjectId: body.subjectId,
      periodId: body.periodId,
      purpose: body.purpose,
      nrc: body.nrc,
      teacherName: body.teacherName,
      termCut: body.termCut,
      topic: body.topic,
    });
  }

  /** Lists persisted SyncNotes import references for an owned conversation without invoking Grupo 1. */
  @Get(CONVERSATION_SYNCNOTES_IMPORTS_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List persisted SyncNotes import references for a private conversation',
    description:
      'Returns all persisted import references belonging to the authenticated user within the conversation ordered by most recent first. Never invokes Grupo 1.',
  })
  @ApiParam({
    name: CONVERSATION_ID_PARAM,
    description: 'UUID of the target conversation.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  @ApiOkResponse({
    description: 'Persisted import references owned by the authenticated user.',
    type: ImportReferenceDto,
    isArray: true,
  })
  @ApiBadRequestResponse({
    description: 'Conversation ID is not a valid UUID.',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Conversation was not found for the authenticated user.',
    type: ApiErrorResponseDto,
  })
  async listNotesImports(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
  ): Promise<ImportReferenceDto[]> {
    return this.conversationsUseCase.listNotesImports(conversationId, user.userId);
  }

  /** Refreshes the persisted status of a SyncNotes import via syncnotes_consultar_operacion. */
  @Get(CONVERSATION_SYNCNOTES_IMPORT_STATUS_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Refresh the status of a persisted SyncNotes import operation',
    description:
      'Verifies conversation and import ownership, polls Grupo 1 exclusively via syncnotes_consultar_operacion (never re-invoking syncnotes_incorporar_material), updates the persisted ImportReference, and returns its latest state.',
  })
  @ApiParam({
    name: CONVERSATION_ID_PARAM,
    description: 'UUID of the target conversation.',
    format: 'uuid',
    example: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
  })
  @ApiParam({
    name: IMPORT_ID_PARAM,
    description: 'UUID of the persisted import reference to refresh.',
    format: 'uuid',
    example: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22',
  })
  @ApiOkResponse({
    description: 'Updated import reference status retrieved from Grupo 1.',
    type: ImportReferenceDto,
  })
  @ApiBadRequestResponse({
    description: 'Conversation ID or Import ID is not a valid UUID.',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Session cookie is missing, invalid, expired, or revoked.',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Grupo 1 denied access while polling the operation status.',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Conversation or import reference was not found for the authenticated user.',
    type: ApiErrorResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'Grupo 1 rate limit exceeded.',
    type: ApiErrorResponseDto,
  })
  @ApiBadGatewayResponse({
    description: 'Grupo 1 returned an upstream error or invalid operation status payload.',
    type: ApiErrorResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'Grupo 1 service or delegated identity configuration is unavailable.',
    type: ApiErrorResponseDto,
  })
  @ApiGatewayTimeoutResponse({
    description: 'Grupo 1 service did not respond within the configured timeout.',
    type: ApiErrorResponseDto,
  })
  async refreshNotesImportStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param(CONVERSATION_ID_PARAM, createConversationIdPipe()) conversationId: string,
    @Param(IMPORT_ID_PARAM, createImportIdPipe()) importId: string,
  ): Promise<ImportReferenceDto> {
    return this.conversationsUseCase.refreshNotesImportStatus({
      conversationId,
      importId,
      user,
    });
  }
}
