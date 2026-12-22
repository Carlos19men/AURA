import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@aura/grupo3-db';
import { Fault } from './http.js';

export type Transaction = Prisma.TransactionClient;
type Write = { ownerId: string; operation: string; key: string; digest: string; requestId?: string };

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }

  async purgeExpired() {
    const where = { expiresAt: { lte: new Date() } };
    await this.$transaction([
      this.receipt.deleteMany({ where }),
      this.review.deleteMany({ where }),
      this.studyPlan.deleteMany({ where }),
    ]);
  }

  // Only a verified platform revocation can supply this identifier.
  async purgeOwner(ownerId: string) {
    if (!ownerId?.trim()) throw new Error('Missing owner');
    const where = { ownerId };
    await this.$transaction([
      this.receipt.deleteMany({ where }),
      this.review.deleteMany({ where }),
      this.studyPlan.deleteMany({ where }),
    ]);
  }

  // A committed retry must not depend on the availability of an external provider.
  // once() still serializes concurrent writes and rechecks the digest in the transaction.
  async replayId({ ownerId, operation, key, digest }: Write) {
    const prior = await this.receipt.findUnique({
      where: { ownerId_operation_key: { ownerId, operation, key } },
    });
    if (!prior || prior.expiresAt.getTime() <= Date.now()) return null;
    if (prior.digest !== digest) throw new Fault(409, 'IDEMPOTENCY_CONFLICT');
    return prior.resourceId;
  }

  async once<T>(
    intent: Write,
    create: (tx: Transaction, id: string) => Promise<T>,
    read: (tx: Transaction, id: string) => Promise<T>,
  ) {
    const { ownerId, operation, key, digest } = intent;
    return this.$transaction(async (tx) => {
      const now = new Date();
      const resourceId = randomUUID();
      const where = { ownerId, operation, key };
      await tx.receipt.deleteMany({ where: { ...where, expiresAt: { lte: now } } });
      // The unique constraint serializes simultaneous attempts. A failed write rolls back its reservation.
      const claimed = await tx.receipt.createMany({
        skipDuplicates: true,
        data: [
          {
            ...where,
            digest,
            resourceId,
            requestId: intent.requestId ?? randomUUID(),
            expiresAt: new Date(now.getTime() + 86_400_000),
          },
        ],
      });
      if (claimed.count) return create(tx, resourceId);
      const prior = await tx.receipt.findUniqueOrThrow({ where: { ownerId_operation_key: where } });
      if (prior.digest !== digest) throw new Fault(409, 'IDEMPOTENCY_CONFLICT');
      return read(tx, prior.resourceId);
    });
  }
}
