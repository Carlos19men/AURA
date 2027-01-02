import { Inject, Injectable } from '@nestjs/common';
import type { Sql } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import type { Call } from '../../shared/http.js';

export interface VerifiedEmails {
  /** Returns the institutional address that the platform verified for this identity, or null. */
  of(subject: string): Promise<string | null>;
}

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
    return (await this.emails?.of(subject))?.toLowerCase() ?? null;
  }

  /** Reads as the owner first, so a failure of the address service never affects one's own audits. */
  async read<T>({ actor: { subject } }: Call, query: (db: Sql, reader: Reader) => Promise<T[]>): Promise<T[]> {
    const own = await this.jobs.transaction((db) => query(db, { subject, email: null }));
    if (own.length) return own;
    const email = await this.emailOf(subject);
    return email ? this.jobs.transaction((db) => query(db, { subject, email })) : [];
  }
}
