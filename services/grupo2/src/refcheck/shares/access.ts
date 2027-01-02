import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { within } from '../../shared/deadline.js';
import type { Call } from '../../shared/http.js';

export interface VerifiedEmails {
  /** Returns the institutional address that the platform verified for this identity, or null. */
  of(subject: string): Promise<string | null>;
}

const EMAIL_MS = 1500;

/** Null until the platform delivers verified addresses (D02). Nobody can share or read as a recipient then. */
export const VERIFIED_EMAILS = Symbol('VERIFIED_EMAILS');

/** Local double with one synthetic tutor. */
export class LocalEmails implements VerifiedEmails {
  private readonly addresses = new Map([['tutor-a', 'tutor.demo@ucab.edu.ve']]);

  set(subject: string, address: string) {
    this.addresses.set(subject, address);
  }

  of(subject: string) {
    return Promise.resolve(this.addresses.get(subject) ?? null);
  }
}

/** The arguments of `grupo2.readable_audits`, which holds the access rule. */
export interface Reader {
  subject: string;
  email: string | null;
}

@Injectable()
export class AuditAccess {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(VERIFIED_EMAILS) private readonly emails: VerifiedEmails | null,
  ) {}

  async emailOf(subject: string) {
    const { emails } = this;
    if (!emails) return null;
    try {
      return (await within(EMAIL_MS, () => emails.of(subject)))?.toLowerCase() ?? null;
    } catch {
      return unavailable();
    }
  }

  /** Reads as the owner first, so a failure of the address service never affects one's own audits. */
  async read<T>({ actor: { subject }, input }: Call, query: (db: Sql, reader: Reader) => Promise<T[]>): Promise<T[]> {
    const own = await this.jobs.transaction(async (db) => {
      const rows = await query(db, { subject, email: null });
      if (rows.length) return rows;
      // The owner of the audit asked for something that it does not have.
      const [audit] = await db.$queryRaw<{ id: string }[]>`SELECT id FROM grupo2.audits WHERE id=${input.path.auditId} AND owner=${subject}`;
      return audit ? rows : null;
    });
    if (own) return own;
    const email = await this.emailOf(subject);
    return email ? this.jobs.transaction((db) => query(db, { subject, email })) : [];
  }
}
