import type { SessionSummary } from '../api/chat-api.types';

import { APP_COPY } from '../constants/copy';

const FALLBACK_INITIALS = 'UC';

/** Name to show for an account, falling back to the email prefix. */
export function getAccountName(displayName: string | null, email: string): string {
  return displayName?.trim() || email.split('@')[0]?.trim() || APP_COPY.PROFILE_DEFAULT_NAME;
}

/** Two-letter initials for an account name. */
export function getAccountInitials(name: string): string {
  const [first, second] = name.trim().split(/\s+/).filter(Boolean);
  const initials = second ? `${first[0]}${second[0]}` : name.slice(0, 2);
  return initials.toUpperCase() || FALLBACK_INITIALS;
}

/** Tells whether the session may maintain the institutional information. */
export function isAdmin(session: SessionSummary | null): boolean {
  return session?.role === 'ADMIN';
}
