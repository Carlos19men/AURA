import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashSessionToken } from '../src/auth/domain/session.validator.js';
import { PrismaSessionRepository } from '../src/auth/infrastructure/prisma-session.repository.js';
import { EnvKey } from '../src/common/constants/app.constants.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const hasDatabaseUrl = Boolean(process.env[EnvKey.CHAT_DATABASE_URL]);

describe.skipIf(!hasDatabaseUrl)('PrismaSessionRepository (db)', () => {
  let prisma: PrismaService;
  let repository: PrismaSessionRepository;
  let testUserId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    repository = new PrismaSessionRepository(prisma);

    const user = await prisma.user.create({
      data: {
        googleSub: `session-db-spec-${randomUUID()}`,
        email: 'session-spec@ucab.edu.ve',
        displayName: 'Session Spec User',
      },
    });
    testUserId = user.id;
  });

  afterAll(async () => {
    if (testUserId) {
      await prisma.user.deleteMany({ where: { id: testUserId } });
    }
    await prisma.onModuleDestroy();
  });

  it('should store only the token hash and return the owning user on lookup', async () => {
    // Arrange
    const rawToken = `raw-token-${randomUUID()}`;
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + 60_000);

    // Act
    await repository.createSession({
      userId: testUserId,
      tokenHash,
      expiresAt,
    });

    const foundByHash = await repository.findByTokenHash(tokenHash);
    const foundByRaw = await repository.findByTokenHash(rawToken);

    // Assert
    expect(foundByRaw).toBeNull();
    expect(foundByHash).not.toBeNull();
    expect(foundByHash?.tokenHash).toBe(tokenHash);
    expect(foundByHash?.tokenHash).not.toBe(rawToken);
    expect(foundByHash?.user.id).toBe(testUserId);
    expect(foundByHash?.user.email).toBe('session-spec@ucab.edu.ve');
  });

  it('should persist revocation timestamp when revoking a session', async () => {
    // Arrange
    const tokenHash = hashSessionToken(`revoke-token-${randomUUID()}`);
    const expiresAt = new Date(Date.now() + 60_000);
    await repository.createSession({
      userId: testUserId,
      tokenHash,
      expiresAt,
    });
    const revokedAt = new Date();

    // Act
    await repository.revokeByTokenHash(tokenHash, revokedAt);
    const reloaded = await repository.findByTokenHash(tokenHash);

    // Assert
    expect(reloaded?.revokedAt).not.toBeNull();
  });
});
