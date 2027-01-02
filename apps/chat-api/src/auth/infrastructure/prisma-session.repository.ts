import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SessionRepositoryPort } from '../application/session.repository.port.js';
import { CreateSessionInput, StoredSessionWithUser } from '../domain/session.types.js';

const USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  role: true,
} as const;

/** Prisma implementation of the session repository port. */
@Injectable()
export class PrismaSessionRepository implements SessionRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async createSession(input: CreateSessionInput): Promise<StoredSessionWithUser> {
    return this.prisma.session.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      },
      include: {
        user: { select: USER_SELECT },
      },
    });
  }

  async findByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null> {
    return this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: { select: USER_SELECT },
      },
    });
  }

  async revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void> {
    await this.prisma.session.updateMany({
      where: {
        tokenHash,
        revokedAt: null,
      },
      data: { revokedAt },
    });
  }
}
