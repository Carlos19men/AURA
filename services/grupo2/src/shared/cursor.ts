import { fingerprint } from './fingerprint.js';
import { ProblemException } from './problem.js';

/**
 * A cursor only marks a position in one listing. It grants nothing: the query must filter by the actor first.
 * `listing` identifies the operation, actor and filters, so a cursor cannot continue a different listing.
 */
export const encodeCursor = (listing: unknown, position: string) =>
  Buffer.from(JSON.stringify([fingerprint(listing), position])).toString('base64url');

export function decodeCursor(listing: unknown, cursor: string): string {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(value) && value.length === 2 && value[0] === fingerprint(listing) && typeof value[1] === 'string') return value[1];
  } catch {
    // Reported below with the other malformed cursors.
  }
  throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors: [{ path: '/cursor', message: 'no corresponde a este listado' }] });
}
