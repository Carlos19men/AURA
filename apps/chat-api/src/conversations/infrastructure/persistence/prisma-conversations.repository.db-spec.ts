import { randomUUID } from 'node:crypto';
import { EnvKey } from '../../../common/constants/app.constants.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import {
  ChatMessageRole,
  IMPORT_SERVICE_SYNCNOTES,
  NotesAnswerStatus,
  NotesImportStatus,
} from '../../conversations.constants.js';
import { PrismaConversationsRepository } from './prisma-conversations.repository.js';

if (!process.env[EnvKey.CHAT_DATABASE_URL]) {
  throw new Error(`${EnvKey.CHAT_DATABASE_URL} must be set to run db-spec tests.`);
}

describe('PrismaConversationsRepository persistence', () => {
  let prisma: PrismaService;
  let repository: PrismaConversationsRepository;
  let createdUserIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaConversationsRepository(prisma);
  });

  afterEach(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
      createdUserIds = [];
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should persist ordered messages across a new client instance when owned by the user', async () => {
    const user = await repository.getOrCreateUserByGoogleSub({
      googleSub: `google-sub-${randomUUID()}`,
      email: 'student@example.com',
      displayName: 'Test Student',
    });
    createdUserIds.push(user.id);

    const conversation = await repository.createConversation({
      ownerId: user.id,
      title: 'Persistence test',
    });

    await repository.addMessage({
      conversationId: conversation.id,
      ownerId: user.id,
      role: ChatMessageRole.USER,
      content: 'First message',
    });
    await repository.addMessage({
      conversationId: conversation.id,
      ownerId: user.id,
      role: ChatMessageRole.ASSISTANT,
      content: 'Second message',
    });

    const freshPrisma = new PrismaService();
    await freshPrisma.$connect();
    const freshRepository = new PrismaConversationsRepository(freshPrisma);

    try {
      const persisted = await freshRepository.getConversationWithMessages(conversation.id, user.id);

      expect(persisted).not.toBeNull();
      expect(persisted?.messages.map((message) => message.sequence)).toEqual([1, 2]);
      expect(persisted?.messages.map((message) => message.content)).toEqual([
        'First message',
        'Second message',
      ]);
      expect(persisted?.messages.map((message) => message.role)).toEqual([
        ChatMessageRole.USER,
        ChatMessageRole.ASSISTANT,
      ]);
    } finally {
      await freshPrisma.$disconnect();
    }
  });

  it('should isolate conversations between users when reading or writing messages', async () => {
    const owner = await repository.getOrCreateUserByGoogleSub({
      googleSub: `google-sub-${randomUUID()}`,
      email: 'owner@example.com',
    });
    const otherUser = await repository.getOrCreateUserByGoogleSub({
      googleSub: `google-sub-${randomUUID()}`,
      email: 'other@example.com',
    });
    createdUserIds.push(owner.id, otherUser.id);

    const conversation = await repository.createConversation({
      ownerId: owner.id,
      title: 'Private conversation',
    });

    const unauthorizedRead = await repository.getConversationWithMessages(
      conversation.id,
      otherUser.id,
    );
    const unauthorizedWrite = await repository.addMessage({
      conversationId: conversation.id,
      ownerId: otherUser.id,
      role: ChatMessageRole.USER,
      content: 'Unauthorized write',
    });
    const otherUserConversations = await repository.listConversationsByOwner(otherUser.id);

    expect(owner.id).not.toBe(otherUser.id);
    expect(unauthorizedRead).toBeNull();
    expect(unauthorizedWrite).toBeNull();
    expect(otherUserConversations).toEqual([]);
  });

  it('should allow two distinct users to share the same email when googleSub differs', async () => {
    const sharedEmail = 'shared@example.com';

    const firstUser = await repository.getOrCreateUserByGoogleSub({
      googleSub: `google-sub-${randomUUID()}`,
      email: sharedEmail,
    });
    const secondUser = await repository.getOrCreateUserByGoogleSub({
      googleSub: `google-sub-${randomUUID()}`,
      email: sharedEmail,
    });
    createdUserIds.push(firstUser.id, secondUser.id);

    expect(firstUser.id).not.toBe(secondUser.id);
    expect(firstUser.email).toBe(sharedEmail);
    expect(secondUser.email).toBe(sharedEmail);
  });

  it('should assign unique sequential numbers when adding 10 messages concurrently', async () => {
    const user = await repository.getOrCreateUserByGoogleSub({
      googleSub: `google-sub-${randomUUID()}`,
      email: 'concurrent@example.com',
    });
    createdUserIds.push(user.id);

    const conversation = await repository.createConversation({
      ownerId: user.id,
      title: 'Concurrency test',
    });

    const totalMessages = 10;
    const results = await Promise.all(
      Array.from({ length: totalMessages }, (_, index) =>
        repository.addMessage({
          conversationId: conversation.id,
          ownerId: user.id,
          role: ChatMessageRole.USER,
          content: `Concurrent message ${index + 1}`,
        }),
      ),
    );

    expect(results).toHaveLength(totalMessages);
    expect(results.every((message) => message !== null)).toBe(true);

    const sequences = results.map((message) => message!.sequence).sort((a, b) => a - b);

    expect(sequences).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('should persist answerStatus, citations, and limitations while keeping regular messages null', async () => {
    const user = await repository.getOrCreateUserByGoogleSub({
      googleSub: `google-sub-${randomUUID()}`,
      email: 'citations-db@example.com',
    });
    createdUserIds.push(user.id);

    const conversation = await repository.createConversation({
      ownerId: user.id,
      title: 'Citations persistence test',
    });

    await repository.addMessage({
      conversationId: conversation.id,
      ownerId: user.id,
      role: ChatMessageRole.USER,
      content: '¿Qué es serverless?',
    });
    await repository.addMessage({
      conversationId: conversation.id,
      ownerId: user.id,
      role: ChatMessageRole.ASSISTANT,
      content: 'Serverless delega la gestión de servidores al proveedor.',
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [
        {
          materialId: '33333333-3333-4333-8333-333333333331',
          fragmentId: '44444444-4444-4444-8444-444444444441',
          versionNumber: 1,
          title: 'Apuntes Nube',
          subjectId: 'INF-101',
          periodId: '2026-1',
          locator: 'página 2',
          excerpt: 'Serverless delega la gestión de servidores al proveedor.',
          documentId: 'doc-1',
        },
      ],
      limitations: ['Respuesta basada en apuntes de INF-101.'],
    });

    const freshPrisma = new PrismaService();
    await freshPrisma.$connect();
    const freshRepository = new PrismaConversationsRepository(freshPrisma);

    try {
      const persisted = await freshRepository.getConversationWithMessages(conversation.id, user.id);

      expect(persisted).not.toBeNull();
      expect(persisted?.messages).toHaveLength(2);
      expect(persisted?.messages[0]).toMatchObject({
        role: ChatMessageRole.USER,
        answerStatus: null,
        citations: null,
        limitations: null,
      });
      expect(persisted?.messages[1]).toMatchObject({
        role: ChatMessageRole.ASSISTANT,
        answerStatus: NotesAnswerStatus.ANSWERED,
        citations: [
          {
            materialId: '33333333-3333-4333-8333-333333333331',
            fragmentId: '44444444-4444-4444-8444-444444444441',
            versionNumber: 1,
            title: 'Apuntes Nube',
            subjectId: 'INF-101',
            periodId: '2026-1',
            locator: 'página 2',
            excerpt: 'Serverless delega la gestión de servidores al proveedor.',
            documentId: 'doc-1',
          },
        ],
        limitations: ['Respuesta basada en apuntes de INF-101.'],
      });
    } finally {
      await freshPrisma.$disconnect();
    }
  });

  it('should persist, list, update, and isolate ImportReference records across a fresh Prisma client', async () => {
    const owner = await repository.getOrCreateUserByGoogleSub({
      googleSub: `import-owner-${randomUUID()}`,
      email: 'import-owner@example.com',
    });
    const otherUser = await repository.getOrCreateUserByGoogleSub({
      googleSub: `import-other-${randomUUID()}`,
      email: 'import-other@example.com',
    });
    createdUserIds.push(owner.id, otherUser.id);

    const conversation = await repository.createConversation({
      ownerId: owner.id,
      title: 'Importaciones DB',
    });

    const documentId = randomUUID();
    const operationId = `op-repo-${randomUUID()}`;
    const created = await repository.createImportReference({
      ownerId: owner.id,
      conversationId: conversation.id,
      documentId,
      documentName: 'apuntes-db.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId,
      statusUrl: `/api/v1/syncnotes/operations/${operationId}`,
      materialId: 'mat-repo-1',
      status: NotesImportStatus.QUEUED,
      errorCode: null,
      errorMessage: null,
      expiresAt: new Date('2027-01-15T00:00:00.000Z'),
    });

    const updated = await repository.updateImportReferenceStatus({
      id: created.id,
      conversationId: conversation.id,
      ownerId: owner.id,
      status: NotesImportStatus.FAILED,
      statusUrl: created.statusUrl,
      materialId: 'mat-repo-1',
      errorCode: 'PARSE_ERROR',
      errorMessage: 'No se pudo procesar el PDF.',
      expiresAt: created.expiresAt,
    });
    expect(updated?.status).toBe(NotesImportStatus.FAILED);
    expect(updated?.errorCode).toBe('PARSE_ERROR');

    const freshPrisma = new PrismaService();
    await freshPrisma.$connect();
    const freshRepository = new PrismaConversationsRepository(freshPrisma);

    try {
      const ownerImports = await freshRepository.listImportReferencesByConversation(
        conversation.id,
        owner.id,
      );
      const otherImports = await freshRepository.listImportReferencesByConversation(
        conversation.id,
        otherUser.id,
      );
      const otherFind = await freshRepository.findImportReferenceById(
        created.id,
        conversation.id,
        otherUser.id,
      );

      expect(ownerImports).toHaveLength(1);
      expect(ownerImports[0]).toMatchObject({
        id: created.id,
        documentId,
        documentName: 'apuntes-db.pdf',
        operationId,
        status: NotesImportStatus.FAILED,
        errorCode: 'PARSE_ERROR',
        errorMessage: 'No se pudo procesar el PDF.',
      });
      expect(otherImports).toEqual([]);
      expect(otherFind).toBeNull();
    } finally {
      await freshPrisma.$disconnect();
    }
  });
});
