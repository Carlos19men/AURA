import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../../generated/client/index.js';
import type {
  ImportReference as PrismaImportReference,
  Message as PrismaMessage,
} from '../../../../generated/client/index.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { ConversationsRepositoryPort } from '../../application/conversations.repository.port.js';
import { INITIAL_MESSAGE_SEQUENCE, NotesImportStatus } from '../../conversations.constants.js';
import {
  AddMessageInput,
  ChatUser,
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
  CreateConversationInput,
  CreateImportReferenceInput,
  GetOrCreateUserInput,
  ImportReferenceRecord,
  UpdateImportReferenceStatusInput,
} from '../../domain/conversations.types.js';
import {
  normalizeStoredCitations,
  normalizeStoredLimitations,
} from '../../domain/notes-consultation.sanitizer.js';
import { normalizeNotesImportStatus } from '../../domain/notes-import.mapper.js';

function mapPrismaImportReference(row: PrismaImportReference): ImportReferenceRecord {
  const status = normalizeNotesImportStatus(row.status) ?? NotesImportStatus.FAILED;
  return {
    id: row.id,
    ownerId: row.ownerId,
    conversationId: row.conversationId,
    documentId: row.documentId,
    documentName: row.documentName,
    service: row.service,
    operationId: row.operationId,
    statusUrl: row.statusUrl,
    materialId: row.materialId ?? null,
    status,
    errorCode: row.errorCode ?? null,
    errorMessage: row.errorMessage ?? null,
    expiresAt: row.expiresAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapPrismaMessage(row: PrismaMessage): ConversationMessage {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: row.role,
    content: row.content,
    sequence: row.sequence,
    answerStatus: row.answerStatus ?? null,
    citations: normalizeStoredCitations(row.citations),
    limitations: normalizeStoredLimitations(row.limitations),
    createdAt: row.createdAt,
  };
}

/** Prisma implementation of the conversations repository port. */
@Injectable()
export class PrismaConversationsRepository implements ConversationsRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async getOrCreateUserByGoogleSub(input: GetOrCreateUserInput): Promise<ChatUser> {
    return this.prisma.user.upsert({
      where: { googleSub: input.googleSub },
      create: {
        googleSub: input.googleSub,
        email: input.email,
        displayName: input.displayName ?? null,
      },
      update: {
        email: input.email,
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      },
    });
  }

  async createConversation(input: CreateConversationInput): Promise<ConversationSummary> {
    return this.prisma.conversation.create({
      data: {
        ownerId: input.ownerId,
        title: input.title ?? null,
      },
    });
  }

  async listConversationsByOwner(ownerId: string): Promise<ConversationSummary[]> {
    return this.prisma.conversation.findMany({
      where: { ownerId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async renameConversation(
    conversationId: string,
    ownerId: string,
    title: string,
  ): Promise<ConversationSummary | null> {
    const current = await this.prisma.conversation.findFirst({
      where: { id: conversationId, ownerId },
    });
    if (!current) {
      return null;
    }
    const { updatedAt } = current;
    const renamed = await this.prisma.conversation.updateMany({
      where: { id: conversationId, ownerId },
      data: { title, updatedAt },
    });
    return renamed.count > 0 ? { ...current, title } : null;
  }

  async deleteConversation(conversationId: string, ownerId: string): Promise<boolean> {
    const deleted = await this.prisma.conversation.deleteMany({
      where: { id: conversationId, ownerId },
    });
    return deleted.count > 0;
  }

  async addMessage(input: AddMessageInput): Promise<ConversationMessage | null> {
    return this.prisma.$transaction(async (transaction) => {
      // Lock the conversation row first so concurrent appends serialize on sequence allocation.
      const updated = await transaction.conversation.updateMany({
        where: {
          id: input.conversationId,
          ownerId: input.ownerId,
        },
        data: { updatedAt: new Date() },
      });

      if (updated.count === 0) {
        return null;
      }

      const lastMessage = await transaction.message.aggregate({
        where: { conversationId: input.conversationId },
        _max: { sequence: true },
      });

      const nextSequence = (lastMessage._max.sequence ?? 0) + INITIAL_MESSAGE_SEQUENCE;
      const citationsData: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput =
        input.citations !== undefined && input.citations !== null
          ? (input.citations as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull;
      const limitationsData: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput =
        input.limitations !== undefined && input.limitations !== null
          ? (input.limitations as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull;

      const created = await transaction.message.create({
        data: {
          conversationId: input.conversationId,
          role: input.role,
          content: input.content,
          sequence: nextSequence,
          answerStatus: input.answerStatus ?? null,
          citations: citationsData,
          limitations: limitationsData,
        },
      });

      return mapPrismaMessage(created);
    });
  }

  async getConversationWithMessages(
    conversationId: string,
    ownerId: string,
  ): Promise<ConversationWithMessages | null> {
    const conversation = await this.prisma.conversation.findFirst({
      where: {
        id: conversationId,
        ownerId,
      },
      include: {
        messages: {
          orderBy: { sequence: 'asc' },
        },
      },
    });

    if (!conversation) {
      return null;
    }

    return {
      ...conversation,
      messages: conversation.messages.map(mapPrismaMessage),
    };
  }

  async createImportReference(input: CreateImportReferenceInput): Promise<ImportReferenceRecord> {
    const created = await this.prisma.importReference.create({
      data: {
        ownerId: input.ownerId,
        conversationId: input.conversationId,
        documentId: input.documentId,
        documentName: input.documentName,
        service: input.service,
        operationId: input.operationId,
        statusUrl: input.statusUrl,
        materialId: input.materialId,
        status: input.status,
        errorCode: input.errorCode,
        errorMessage: input.errorMessage,
        expiresAt: input.expiresAt,
      },
    });

    return mapPrismaImportReference(created);
  }

  async listImportReferencesByConversation(
    conversationId: string,
    ownerId: string,
  ): Promise<ImportReferenceRecord[]> {
    const rows = await this.prisma.importReference.findMany({
      where: {
        conversationId,
        ownerId,
      },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map(mapPrismaImportReference);
  }

  async listImportReferencesByOwner(ownerId: string): Promise<ImportReferenceRecord[]> {
    const rows = await this.prisma.importReference.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map(mapPrismaImportReference);
  }

  async findImportReferenceById(
    importId: string,
    conversationId: string,
    ownerId: string,
  ): Promise<ImportReferenceRecord | null> {
    const row = await this.prisma.importReference.findFirst({
      where: {
        id: importId,
        conversationId,
        ownerId,
      },
    });

    return row ? mapPrismaImportReference(row) : null;
  }

  async findImportReferenceByOperationId(
    operationId: string,
    ownerId: string,
  ): Promise<ImportReferenceRecord | null> {
    const row = await this.prisma.importReference.findFirst({
      where: {
        operationId,
        ownerId,
      },
    });

    return row ? mapPrismaImportReference(row) : null;
  }

  async updateImportReferenceStatus(
    input: UpdateImportReferenceStatusInput,
  ): Promise<ImportReferenceRecord | null> {
    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.importReference.updateMany({
        where: {
          id: input.id,
          conversationId: input.conversationId,
          ownerId: input.ownerId,
        },
        data: {
          status: input.status,
          statusUrl: input.statusUrl,
          materialId: input.materialId,
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
          expiresAt: input.expiresAt,
        },
      });

      if (updated.count === 0) {
        return null;
      }

      const row = await transaction.importReference.findFirst({
        where: {
          id: input.id,
          conversationId: input.conversationId,
          ownerId: input.ownerId,
        },
      });

      return row ? mapPrismaImportReference(row) : null;
    });
  }
}
