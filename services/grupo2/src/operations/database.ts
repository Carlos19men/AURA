import { createRequire } from 'node:module';
import { fingerprint } from '../shared/fingerprint.js';
import { ProblemException } from '../shared/problem.js';
import type { WriteStore, WriteTransaction } from '../shared/write-store.js';

// Narrow subset of Prisma's tagged SQL API. Values are always bound separately.
export interface Sql {
  $queryRaw<T>(sql: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  $executeRaw(sql: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}
export interface Database {
  $transaction<T>(work: (tx: Sql) => Promise<T>): Promise<T>;
  $disconnect(): Promise<void>;
}

export function unavailable(): never {
  throw new ProblemException('DEPENDENCY_UNAVAILABLE', { retryAfterSeconds: 60 });
}

function connection(url: string): Database {
  // Lazy load the dedicated client so a local HTTP double needs no generated client or DB.
  const { PrismaClient } = createRequire(import.meta.url)('../../prisma/client/index.js') as {
    PrismaClient: new (options: { datasourceUrl: string }) => Database;
  };
  return new PrismaClient({ datasourceUrl: url });
}

export class PostgresStore implements WriteStore {
  private db?: Database;

  constructor(private readonly source: Database | string) {}

  async onModuleDestroy() {
    await this.db?.$disconnect();
  }

  async run<T>(work: (tx: Sql) => Promise<T>): Promise<T> {
    try {
      this.db ??= typeof this.source === 'string' ? connection(this.source) : this.source;
      return await this.db.$transaction(work);
    } catch (error) {
      if (error instanceof ProblemException) throw error;
      if (error instanceof Error && (error.name.startsWith('PrismaClient') ||
          ('code' in error && ['MODULE_NOT_FOUND','ECONNREFUSED'].includes(String(error.code))))) unavailable();
      throw error;
    }
  }

  transaction<T>(work: (tx: WriteTransaction) => Promise<T>): Promise<T> {
    return this.run((db) => work({
      db,
      async findReceipt({subject, operationId, idempotencyKey}, now) {
        const key = fingerprint([subject, operationId, idempotencyKey]);
        // Even when there is no receipt yet, serialize requests for this key until commit.
        await db.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
        const rows = await db.$queryRaw<{inputFingerprint: string; result: unknown; expiresAt: Date}[]>`
          SELECT digest AS "inputFingerprint", result, expires AS "expiresAt" FROM grupo2.receipts
          WHERE subject=${subject} AND kind=${operationId} AND key=${idempotencyKey} AND expires>${now}`;
        return rows[0] ?? null;
      },
      async saveReceipt({subject, operationId, idempotencyKey}, receipt) {
        await db.$executeRaw`INSERT INTO grupo2.receipts(subject,kind,key,digest,result,expires)
          VALUES(${subject},${operationId},${idempotencyKey},${receipt.inputFingerprint},${JSON.stringify(receipt.result)}::jsonb,${receipt.expiresAt})
          ON CONFLICT(subject,kind,key) DO UPDATE SET digest=excluded.digest,result=excluded.result,expires=excluded.expires`;
      },
      async consumeConfirmation(id, expiresAt) {
        return (await db.$executeRaw`INSERT INTO grupo2.confirmations(digest,expires)
          VALUES(${fingerprint(id)},${expiresAt}) ON CONFLICT DO NOTHING`) === 1;
      },
    }));
  }
}

/**
 * Keeps the receipts of deletions and of started jobs. They hold no content, and without them a repeated call
 * would delete again or create again what was deleted.
 */
export async function forget(db: Sql, subject: string, service: 'refcheck' | 'boomerang') {
  await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${subject} AND split_part(kind,'_',1)=${service}
    AND split_part(kind,'_',2) NOT IN ('eliminar','iniciar')`;
}
