import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { Review } from '@aura/grupo3-db';
import { Access } from '../shared/access.js';
import { Database } from '../shared/database.js';
import { Fault } from '../shared/http.js';
import { Documents, keyFromCitation, METADATA, releaseDraft } from './documents.js';
import type { Send } from './providers.js';
import { RefCheck, reviewWithRefCheck } from './refcheck.js';
import { VeritasReview } from './review.js';

const MAX_ELAPSED = 300_000;
const clearInput = { documentId: null, refCheckStamp: null };
export const resultExpiry = () => new Date(Date.now() + 7 * 86400_000);

function failure(error: unknown) {
  const { status, code } = error instanceof Fault ? error : new Fault(503, 'REVIEW_UNAVAILABLE');
  return { type: 'about:blank', status, code, title: code.replaceAll('_', ' '), requestId: randomUUID() };
}

@Injectable()
export class ReviewQueue implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private unsubscribe?: () => void;
  private busy = false;
  constructor(
    @Inject(Access) private readonly access: Access,
    @Inject(Database) private readonly db: Database,
    @Inject(VeritasReview) private readonly review: VeritasReview,
    @Inject(Documents) private readonly documents: Documents,
    @Inject(RefCheck) private readonly refCheck: RefCheck,
    @Inject(METADATA) private readonly send: Send,
  ) {}

  onApplicationBootstrap() {
    this.unsubscribe = this.access.onRevocation(async (ownerId) => {
      const jobs = await this.db.review.findMany({
        where: { ownerId, documentId: { not: null } },
        select: { id: true },
      });
      await Promise.all(jobs.map(({ id }) => releaseDraft(this.documents, ownerId, id)));
    });
    if (!this.documents.enabled) return;
    this.timer = setInterval(() => {
      this.tick().catch(() => Logger.warn('Review queue unavailable. Retrying on the next tick.'));
    }, 1000);
    this.timer.unref();
  }
  onModuleDestroy() {
    this.unsubscribe?.();
    clearInterval(this.timer);
  }

  // The database owns the queue. Restarting the service never requires replaying the POST.
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const expired = await this.db.review.updateManyAndReturn({
        select: { id: true, ownerId: true },
        where: {
          state: { in: ['queued', 'processing'] },
          createdAt: { lte: new Date(Date.now() - MAX_ELAPSED) },
        },
        data: {
          state: 'failed',
          ...clearInput,
          result: failure(new Fault(503, 'REVIEW_TIMEOUT')),
          expiresAt: resultExpiry(),
        },
      });
      await Promise.all(expired.map(({ ownerId, id }) => releaseDraft(this.documents, ownerId, id)));
      const next = await this.db.review.findFirst({
        where: { state: 'queued' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (next) await this.run(next.id);
    } finally {
      this.busy = false;
    }
  }

  async run(id: string) {
    const claimed = await this.db.review.updateMany({
      where: { id, state: 'queued' },
      data: { state: 'processing' },
    });
    if (!claimed.count) return false;
    const task = await this.db.review.findUnique({ where: { id } });
    if (!task) return false;
    const deadline = task.createdAt.getTime() + MAX_ELAPSED;
    const timeout = new Fault(503, 'REVIEW_TIMEOUT');
    const controller = new AbortController();
    const release = this.access.track(task.ownerId, controller);
    let timer: NodeJS.Timeout | undefined;
    const where = { id, state: 'processing' } as const;
    try {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw timeout;
      const limit = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
        timer = setTimeout(() => controller.abort(timeout), remaining);
      });
      const result = await Promise.race([this.process(task, controller.signal), limit]);
      if (Date.now() >= deadline) throw timeout;
      await this.db.review.updateMany({
        where,
        data: { state: 'succeeded', ...clearInput, result, expiresAt: resultExpiry() },
      });
    } catch (error) {
      await this.db.review.updateMany({
        where,
        data: { state: 'failed', ...clearInput, result: failure(error), expiresAt: resultExpiry() },
      });
    } finally {
      clearTimeout(timer);
      release();
      await releaseDraft(this.documents, task.ownerId, id);
    }
    return true;
  }

  private async process(task: Review, signal: AbortSignal) {
    const { ownerId, documentId, format, refCheckStamp } = task;
    if (!documentId) throw new Fault(403, 'DOCUMENT_ACCESS_DENIED');
    const buffer = await this.documents.read(ownerId, task.id, signal);
    if (!buffer) throw new Fault(403, 'DOCUMENT_ACCESS_DENIED');
    let draft;
    try {
      signal.throwIfAborted();
      draft = await this.review.extract(format, buffer);
    } catch {
      signal.throwIfAborted();
      throw new Fault(422, 'UNREADABLE_OR_OVERSIZED_DRAFT');
    } finally {
      buffer.fill(0);
    }
    signal.throwIfAborted();
    const send: Send = (url, options) => {
      signal.throwIfAborted();
      return this.send(url, {
        ...options,
        signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal,
      });
    };
    if (refCheckStamp !== null && draft.citations.length) {
      let reader;
      try {
        reader = this.refCheck.forStudent?.(ownerId, refCheckStamp, signal);
      } catch {
        throw new Fault(503, 'CONFIRM_INDEPENDENT_REVIEW');
      }
      if (!reader) throw new Fault(403, 'CONFIRM_INDEPENDENT_REVIEW');
      return reviewWithRefCheck(ownerId, documentId, draft, reader, send, {
        binding: { stamp: refCheckStamp, signal },
        review: this.review,
        includeRelated: true,
      });
    }
    return this.review.analyze(draft, draft.citations.map(keyFromCitation), send, true);
  }
}
