import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChatMessageRole,
  ConversationErrorCode,
} from '../conversations.constants.js';
import type {
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
} from '../domain/conversations.types.js';
import type { ConversationsRepositoryPort } from './conversations.repository.port.js';
import { ConversationsUseCase } from './conversations.use-case.js';

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const CONVERSATION_ID = '2f7f3822-2ce4-4b2c-9881-51a653924c72';

describe('ConversationsUseCase', () => {
  let createConversationMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['createConversation']>
  >;
  let listConversationsByOwnerMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['listConversationsByOwner']>
  >;
  let addMessageMock: ReturnType<typeof vi.fn<ConversationsRepositoryPort['addMessage']>>;
  let getConversationWithMessagesMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['getConversationWithMessages']>
  >;
  let useCase: ConversationsUseCase;

  beforeEach(() => {
    createConversationMock = vi.fn<ConversationsRepositoryPort['createConversation']>();
    listConversationsByOwnerMock = vi.fn<ConversationsRepositoryPort['listConversationsByOwner']>();
    addMessageMock = vi.fn<ConversationsRepositoryPort['addMessage']>();
    getConversationWithMessagesMock =
      vi.fn<ConversationsRepositoryPort['getConversationWithMessages']>();

    const repository: ConversationsRepositoryPort = {
      getOrCreateUserByGoogleSub: vi.fn<ConversationsRepositoryPort['getOrCreateUserByGoogleSub']>(),
      createConversation: createConversationMock,
      listConversationsByOwner: listConversationsByOwnerMock,
      addMessage: addMessageMock,
      getConversationWithMessages: getConversationWithMessagesMock,
    };
    useCase = new ConversationsUseCase(repository);
  });

  it('should create a conversation with normalized title for the given ownerId', async () => {
    const created: ConversationSummary = {
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Calculo II',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:00:00.000Z'),
    };
    createConversationMock.mockResolvedValue(created);

    const result = await useCase.createConversation({
      ownerId: OWNER_ID,
      title: '   Calculo II   ',
    });

    expect(createConversationMock).toHaveBeenCalledWith({
      ownerId: OWNER_ID,
      title: 'Calculo II',
    });
    expect(result).toEqual(created);
  });

  it('should normalize whitespace-only title to null when creating a conversation', async () => {
    const created: ConversationSummary = {
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: null,
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:00:00.000Z'),
    };
    createConversationMock.mockResolvedValue(created);

    await useCase.createConversation({
      ownerId: OWNER_ID,
      title: '   ',
    });

    expect(createConversationMock).toHaveBeenCalledWith({
      ownerId: OWNER_ID,
      title: null,
    });
  });

  it('should list conversations scoped to the authenticated ownerId', async () => {
    const expected: ConversationSummary[] = [
      {
        id: CONVERSATION_ID,
        ownerId: OWNER_ID,
        title: 'Mi horario',
        createdAt: new Date('2026-12-26T22:00:00.000Z'),
        updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      },
    ];
    listConversationsByOwnerMock.mockResolvedValue(expected);

    const result = await useCase.listConversations(OWNER_ID);

    expect(listConversationsByOwnerMock).toHaveBeenCalledWith(OWNER_ID);
    expect(result).toEqual(expected);
  });

  it('should return conversation detail when owned by the user', async () => {
    const detail: ConversationWithMessages = {
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Mi horario',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [
        {
          id: '6c4598c4-ef7f-4a45-8c04-7bc49f359e0d',
          conversationId: CONVERSATION_ID,
          role: ChatMessageRole.USER,
          content: 'Hola AURA',
          sequence: 1,
          createdAt: new Date('2026-12-26T22:05:00.000Z'),
        },
      ],
    };
    getConversationWithMessagesMock.mockResolvedValue(detail);

    const result = await useCase.getConversation(CONVERSATION_ID, OWNER_ID);

    expect(getConversationWithMessagesMock).toHaveBeenCalledWith(CONVERSATION_ID, OWNER_ID);
    expect(result).toEqual(detail);
  });

  it('should throw NotFoundException when conversation does not exist or belongs to another user', async () => {
    getConversationWithMessagesMock.mockResolvedValue(null);

    await expect(useCase.getConversation(CONVERSATION_ID, OTHER_USER_ID)).rejects.toThrow(
      NotFoundException,
    );

    try {
      await useCase.getConversation(CONVERSATION_ID, OTHER_USER_ID);
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        code: ConversationErrorCode.CONVERSATION_NOT_FOUND,
      });
    }
  });

  it('should persist a USER message with trimmed content for an owned conversation', async () => {
    const persisted: ConversationMessage = {
      id: '6c4598c4-ef7f-4a45-8c04-7bc49f359e0d',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Primer mensaje',
      sequence: 1,
      createdAt: new Date('2026-12-26T22:05:00.000Z'),
    };
    addMessageMock.mockResolvedValue(persisted);

    const result = await useCase.sendMessage({
      conversationId: CONVERSATION_ID,
      ownerId: OWNER_ID,
      content: '  Primer mensaje  ',
    });

    expect(addMessageMock).toHaveBeenCalledWith({
      conversationId: CONVERSATION_ID,
      ownerId: OWNER_ID,
      role: ChatMessageRole.USER,
      content: 'Primer mensaje',
    });
    expect(result).toEqual(persisted);
  });

  it('should throw NotFoundException when sending a message to a conversation owned by another user', async () => {
    addMessageMock.mockResolvedValue(null);

    try {
      await useCase.sendMessage({
        conversationId: CONVERSATION_ID,
        ownerId: OTHER_USER_ID,
        content: 'Intento no autorizado',
      });
      expect.unreachable('Expected NotFoundException to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        code: ConversationErrorCode.CONVERSATION_NOT_FOUND,
      });
    }
  });
});
