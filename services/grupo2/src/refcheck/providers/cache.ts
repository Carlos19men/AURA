import { Inject, Injectable } from '@nestjs/common';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { fingerprint } from '../../shared/fingerprint.js';
import type { Work } from './works.js';

const day = 86400_000;
const foundMs = 30 * day;
// A new work can appear in an index at any time.
const missingMs = day;

export interface Lookup { works: Work[]; fetched: Date }
export interface WorkCache {
  /** An answer that is not `useful` counts as an absence, so it is only served for a day. */
  get(source: string, key: string, useful: (works: Work[]) => boolean): Promise<Lookup | null>;
  put(source: string, key: string, works: Work[]): Promise<Lookup>;
}

@Injectable()
export class LookupCache implements WorkCache {
  constructor(@Inject(Jobs) private readonly jobs: Jobs, @Inject(CLOCK) private readonly clock: Clock) {}

  async get(source: string, key: string, useful: (works: Work[]) => boolean) {
    const [row] = await this.jobs.transaction(db => db.$queryRaw<Lookup[]>`
      SELECT works, fetched FROM grupo2.lookup_cache
      WHERE source=${source} AND digest=${fingerprint(key)} AND expires>${this.clock()}`);
    if (!row || (+this.clock() - +row.fetched >= missingMs && !useful(row.works))) return null;
    return row;
  }

  async put(source: string, key: string, works: Work[]) {
    const fetched = this.clock();
    const expires = new Date(+fetched + (works.length ? foundMs : missingMs));
    await this.jobs.transaction(db => db.$executeRaw`
      INSERT INTO grupo2.lookup_cache(source,digest,works,fetched,expires)
      VALUES(${source},${fingerprint(key)},${JSON.stringify(works)}::jsonb,${fetched},${expires})
      ON CONFLICT(source,digest) DO UPDATE SET works=excluded.works, fetched=excluded.fetched, expires=excluded.expires`);
    return { works, fetched };
  }

  purge() {
    return this.jobs.transaction(db => db.$executeRaw`DELETE FROM grupo2.lookup_cache WHERE expires<=${this.clock()}`);
  }
}
